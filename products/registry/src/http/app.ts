import { Elysia, t } from "elysia"

import type { RegistryConfig } from "../config"
import { publishUploadedLocalRelease, validateLocalBuildResult } from "../release-publication"
import { registryServiceInfo } from "../service-info"
import {
  openRegistryStateStore,
  submitPreparedPublication,
} from "../state-store"
import { buildSourceBundleHttpFlakeRef, buildSourceBundleUrlPath } from "../source-bundle"

const buildHealthPayload = (config: RegistryConfig) => ({
  status: "ok",
  service: registryServiceInfo.service,
  runtime: registryServiceInfo.runtime,
  framework: registryServiceInfo.framework,
  cacheBackend: registryServiceInfo.cacheBackend,
  metadataBackend: registryServiceInfo.metadataBackend,
  stateRoot: config.stateRoot,
})

const withStore = <T>(config: RegistryConfig, fn: (store: ReturnType<typeof openRegistryStateStore>) => T): T => {
  const store = openRegistryStateStore(config.stateRoot)
  try {
    return fn(store)
  } finally {
    store.close()
  }
}

const requireNonEmptyString = (value: string | undefined, label: string): string => {
  if (!value) {
    throw new Error(`${label} is required`)
  }

  return value
}

const requirePackageVersion = ({
  scope,
  name,
  version,
}: {
  scope: string
  name: string
  version?: string
}) => {
  if (!version) {
    throw new Error(`source bundle requires an explicit version for ${scope}/${name}`)
  }

  return `${scope}/${name}@${version}`
}

export const createRegistryApp = (config: RegistryConfig) =>
  new Elysia({ name: "firebreak-registry" })
    .get("/health", () => buildHealthPayload(config))
    .group("/v1", (app) =>
      app
        .get("/health", () => buildHealthPayload(config))
        .get("/meta", () => ({
          ...registryServiceInfo,
          host: config.host,
          port: config.port,
        }))
        .get("/catalog/releases", ({ query, request }) => {
          const entries = withStore(config, (store) => store.listCatalogReleases(query.reference ?? null))
          const baseUrl = new URL(request.url).origin

          return entries.map((entry) => ({
            ...entry,
            flakeRef: buildSourceBundleHttpFlakeRef(
              baseUrl,
              requireNonEmptyString(entry.package, "catalog package"),
              requireNonEmptyString(entry.version, "catalog version"),
            ),
            sourceBundleUrl: new URL(
              buildSourceBundleUrlPath(
                requireNonEmptyString(entry.package, "catalog package"),
                requireNonEmptyString(entry.version, "catalog version"),
              ),
              baseUrl,
            ).toString(),
          }))
        }, {
          query: t.Object({
            reference: t.Optional(t.String()),
          }),
        })
        .get("/packages/:scope/:name/versions", ({ params }) => ({
          package: `${params.scope}/${params.name}`,
          versions: withStore(config, (store) => store.listPackageVersions(`${params.scope}/${params.name}`)),
        }))
        .get("/packages/:scope/:name", ({ params, query, request }) => {
          const packageName = `${params.scope}/${params.name}`
          const payload = withStore(config, (store) => store.inspectPackage(
            query.version ? `${packageName}@${query.version}` : packageName,
          ))

          if (!payload) {
            return new Response(`unknown published Firebreak package: ${packageName}`, { status: 404 })
          }

          const effectiveVersion = payload.version
          const baseUrl = new URL(request.url).origin
          return {
            ...payload,
            resolvedLaunch: payload.resolvedLaunch
              ? {
                  ...payload.resolvedLaunch,
                  flakeRef: buildSourceBundleHttpFlakeRef(baseUrl, packageName, effectiveVersion),
                  sourceBundleUrl: new URL(buildSourceBundleUrlPath(packageName, effectiveVersion), baseUrl).toString(),
                }
              : null,
          }
        }, {
          query: t.Object({
            version: t.Optional(t.String()),
          }),
        })
        .get("/packages/:scope/:name/versions/:version/source-bundle.tar.gz", ({ params }) => {
          const packageName = `${params.scope}/${params.name}`
          const reference = requirePackageVersion(params)
          const payload = withStore(config, (store) => store.inspectPackage(reference))
          if (!payload?.resolvedLaunch?.sourceBundlePath) {
            return new Response(`unknown published Firebreak package: ${packageName}@${params.version}`, { status: 404 })
          }

          return new Response(Bun.file(payload.resolvedLaunch.sourceBundlePath), {
            headers: {
              "content-type": "application/gzip",
              "cache-control": "public, max-age=31536000, immutable",
            },
          })
        })
        .post("/publications", async ({ request }) => {
          const body = await request.json() as {
            preparedPublication: unknown
            author: string
            authorKeyId: string
            authorSignature: string
            submittedAt?: string | null
          }

          const persistedPublication = withStore(config, (store) => {
            const result = submitPreparedPublication(
              body.preparedPublication as never,
              body.author,
              body.authorKeyId,
              body.authorSignature,
              body.submittedAt ?? new Date().toISOString(),
            )
            store.persistPreparedPublication(result)
            return result
          })

          return {
            stored: "publication" as const,
            package: persistedPublication.packageVersionRecord.package,
            version: persistedPublication.packageVersionRecord.version,
          }
        })
        .post("/releases/local", async ({ request }) => {
          const formData = await request.formData()
          const preparedPublicationField = formData.get("preparedPublication")
          const buildResultField = formData.get("buildResult")
          const sourceBundle = formData.get("sourceBundle")

          if (typeof preparedPublicationField !== "string") {
            throw new Error("preparedPublication must be a JSON string form field")
          }
          if (typeof buildResultField !== "string") {
            throw new Error("buildResult must be a JSON string form field")
          }
          if (!(sourceBundle instanceof File)) {
            throw new Error("sourceBundle must be an uploaded file")
          }

          const preparedPublication = JSON.parse(preparedPublicationField)
          const buildResult = validateLocalBuildResult(JSON.parse(buildResultField))
          const result = await publishUploadedLocalRelease({
            stateRoot: config.stateRoot,
            preparedPublication,
            buildResult,
            sourceBundle,
          })

          return result
        }),
    )
