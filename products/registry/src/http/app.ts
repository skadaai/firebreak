import { Elysia, t } from "elysia"

import type { RegistryConfig } from "../config"
import { createRegistryAuthProvider, requireAuthenticatedSubject } from "../auth"
import { findPublishableNamespaces, requireNamespacePublishAuthorization } from "../authorization"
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
  authMode: config.auth.mode,
})

const withStore = <T>(config: RegistryConfig, fn: (store: ReturnType<typeof openRegistryStateStore>) => T): T => {
  const store = openRegistryStateStore(config.stateRoot, {
    reservedNamespaces: config.reservedNamespaces,
  })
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

const unauthorized = (message: string) => new Response(message, { status: 401 })
const forbidden = (message: string) => new Response(message, { status: 403 })
const badRequest = (message: string) => new Response(message, { status: 400 })

export const createRegistryApp = (config: RegistryConfig) => {
  const authProvider = createRegistryAuthProvider(config.auth)

  return new Elysia({ name: "firebreak-registry" })
    .get("/health", () => buildHealthPayload(config))
    .group("/v1", (app) =>
      app
        .get("/health", () => buildHealthPayload(config))
        .get("/meta", () => ({
          ...registryServiceInfo,
          host: config.host,
          port: config.port,
          authMode: config.auth.mode,
        }))
        .get("/whoami", ({ request }) => {
          if (authProvider.mode === "none") {
            return badRequest("registry auth is not configured")
          }

          let subject
          try {
            subject = requireAuthenticatedSubject(authProvider, request)
          } catch (error) {
            return unauthorized(error instanceof Error ? error.message : "registry authentication required")
          }

          return withStore(config, (store) => ({
            subject,
            publishNamespaces: findPublishableNamespaces({
              subject,
              namespaceRecords: store.listNamespaceRecords(),
            }),
          }))
        })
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
          if (authProvider.mode === "none") {
            return badRequest("registry auth is not configured")
          }

          let subject
          try {
            subject = requireAuthenticatedSubject(authProvider, request)
          } catch (error) {
            return unauthorized(error instanceof Error ? error.message : "registry authentication required")
          }

          const body = await request.json() as {
            preparedPublication: unknown
            submittedAt?: string | null
          }

          try {
            const persistedPublication = withStore(config, (store) => {
              const result = submitPreparedPublication(
                body.preparedPublication as never,
                subject.subjectId,
                null,
                null,
                body.submittedAt ?? new Date().toISOString(),
              )
              const packageName = requireNonEmptyString(
                result.packageVersionRecord.package,
                "prepared publication package",
              )
              requireNamespacePublishAuthorization({
                subject,
                packageName,
                namespaceRecord: store.getNamespaceRecord(packageName.split("/")[0] || ""),
              })
              store.persistPreparedPublication(result)
              return result
            })

            return {
              stored: "publication" as const,
              package: requireNonEmptyString(
                persistedPublication.packageVersionRecord.package,
                "persisted publication package",
              ),
              version: requireNonEmptyString(
                persistedPublication.packageVersionRecord.version,
                "persisted publication version",
              ),
              submittedBy: subject.subjectId,
            }
          } catch (error) {
            const message = error instanceof Error ? error.message : "publication submission failed"
            if (message.includes("is not allowed to publish") || message.includes("unknown namespace")) {
              return forbidden(message)
            }

            return badRequest(message)
          }
        })
        .post("/releases/local", async ({ request }) => {
          if (authProvider.mode === "none") {
            return badRequest("registry auth is not configured")
          }

          let subject
          try {
            subject = requireAuthenticatedSubject(authProvider, request)
          } catch (error) {
            return unauthorized(error instanceof Error ? error.message : "registry authentication required")
          }

          const formData = await request.formData()
          const preparedPublicationField = formData.get("preparedPublication")
          const buildResultField = formData.get("buildResult")
          const sourceBundle = formData.get("sourceBundle")

          if (typeof preparedPublicationField !== "string") {
            return badRequest("preparedPublication must be a JSON string form field")
          }
          if (typeof buildResultField !== "string") {
            return badRequest("buildResult must be a JSON string form field")
          }
          if (!(sourceBundle instanceof File)) {
            return badRequest("sourceBundle must be an uploaded file")
          }

          try {
            const preparedPublication = JSON.parse(preparedPublicationField)
            requireNamespacePublishAuthorization({
              subject,
              packageName: preparedPublication.packageVersionRecord.package,
              namespaceRecord: withStore(config, (store) => store.getNamespaceRecord(preparedPublication.packageVersionRecord.package.split("/")[0]!)),
            })
            const buildResult = validateLocalBuildResult(JSON.parse(buildResultField))
            const result = await publishUploadedLocalRelease({
              stateRoot: config.stateRoot,
              preparedPublication,
              buildResult,
              sourceBundle,
            })

            return result
          } catch (error) {
            const message = error instanceof Error ? error.message : "release publication failed"
            if (message.includes("is not allowed to publish") || message.includes("unknown namespace")) {
              return forbidden(message)
            }

            return badRequest(message)
          }
        }),
    )
}
