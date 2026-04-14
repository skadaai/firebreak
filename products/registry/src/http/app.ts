import { randomUUID } from "node:crypto"

import { Elysia, t } from "elysia"

import type { RegistryConfig } from "../config"
import {
  createRegistryAuthProvider,
  describeRegistryAuth,
  type RegistryAuthProvider,
  RegistryAuthenticationError,
  requireAuthenticatedSubject,
  requireSubjectRole,
} from "../auth"
import { findPublishableNamespaces, requireNamespacePublishAuthorization } from "../authorization"
import { publishUploadedLocalRelease, validateLocalBuildResult } from "../release-publication"
import { registryServiceInfo } from "../service-info"
import {
  openRegistryStateStore,
  submitPreparedPublication,
} from "../state-store"
import {
  buildSourceBundleHttpFlakeRef,
  buildSourceBundleUrlPath,
  storeUploadedBuildSubmissionSourceBundle,
} from "../source-bundle"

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

const buildMetaPayload = (config: RegistryConfig) => ({
  ...registryServiceInfo,
  host: config.host,
  port: config.port,
  authMode: config.auth.mode,
  auth: describeRegistryAuth(config.auth),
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
const notFound = (message: string) => new Response(message, { status: 404 })
const serviceUnavailable = (message: string) => new Response(message, { status: 503 })

const authenticationFailureResponse = (error: unknown, fallbackMessage: string): Response => {
  if (error instanceof RegistryAuthenticationError) {
    if (error.statusCode === 503) {
      return serviceUnavailable(error.message)
    }

    return unauthorized(error.message)
  }

  return unauthorized(fallbackMessage)
}

const requireBuilderSubject = async (
  authProvider: RegistryAuthProvider,
  request: Request,
) => requireSubjectRole(await requireAuthenticatedSubject(authProvider, request), "builder")

const requireClaimedBuildSubmissionOwner = ({
  builderSubjectId,
  submissionId,
  store,
}: {
  builderSubjectId: string
  submissionId: string
  store: ReturnType<typeof openRegistryStateStore>
}) => {
  const materials = store.getBuildSubmissionMaterials(submissionId)
  if (!materials) {
    return { response: notFound(`unknown build submission: ${submissionId}`), materials: null }
  }

  if (materials.submission.claimedBy !== builderSubjectId) {
    return { response: forbidden("caller did not claim this build submission"), materials: null }
  }

  return { response: null, materials }
}

export const createRegistryApp = (config: RegistryConfig) => {
  const authProvider = createRegistryAuthProvider(config.auth)

  return new Elysia({ name: "firebreak-registry" })
    .get("/health", () => buildHealthPayload(config))
    .group("/v1", (app) =>
      app
        .get("/health", () => buildHealthPayload(config))
        .get("/meta", () => buildMetaPayload(config))
        .get("/whoami", async ({ request }) => {
          if (authProvider.mode === "none") {
            return badRequest("registry auth is not configured")
          }

          let subject
          try {
            subject = await requireAuthenticatedSubject(authProvider, request)
          } catch (error) {
            return authenticationFailureResponse(error, "registry authentication required")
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
            subject = await requireAuthenticatedSubject(authProvider, request)
          } catch (error) {
            return authenticationFailureResponse(error, "registry authentication required")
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
        .post("/build-submissions", async ({ request }) => {
          if (authProvider.mode === "none") {
            return badRequest("registry auth is not configured")
          }

          let subject
          try {
            subject = await requireAuthenticatedSubject(authProvider, request)
          } catch (error) {
            return authenticationFailureResponse(error, "registry authentication required")
          }

          const formData = await request.formData()
          const preparedPublicationField = formData.get("preparedPublication")
          const targetSystemField = formData.get("targetSystem")
          const sourceBundle = formData.get("sourceBundle")

          if (typeof preparedPublicationField !== "string") {
            return badRequest("preparedPublication must be a JSON string form field")
          }
          if (typeof targetSystemField !== "string" || targetSystemField.length === 0) {
            return badRequest("targetSystem must be a non-empty string form field")
          }
          if (!(sourceBundle instanceof File)) {
            return badRequest("sourceBundle must be an uploaded file")
          }

          try {
            const submissionId = randomUUID()
            const preparedPublication = JSON.parse(preparedPublicationField)
            requireNamespacePublishAuthorization({
              subject,
              packageName: preparedPublication.packageVersionRecord.package,
              namespaceRecord: withStore(config, (store) => store.getNamespaceRecord(preparedPublication.packageVersionRecord.package.split("/")[0]!)),
            })
            const storedSourceBundle = await storeUploadedBuildSubmissionSourceBundle({
              stateRoot: config.stateRoot,
              submissionId,
              bundle: sourceBundle,
            })

            return withStore(config, (store) => store.enqueueBuildSubmission({
              submissionId,
              preparedPublication,
              targetSystem: targetSystemField,
              submittedBy: subject.subjectId,
              sourceBundleDigest: storedSourceBundle.sourceBundleDigest,
              sourceBundlePath: storedSourceBundle.sourceBundlePath,
            }))
          } catch (error) {
            const message = error instanceof Error ? error.message : "build submission failed"
            if (message.includes("is not allowed to publish") || message.includes("unknown namespace")) {
              return forbidden(message)
            }

            return badRequest(message)
          }
        })
        .get("/build-submissions/:submissionId", async ({ params, request }) => {
          if (authProvider.mode === "none") {
            return badRequest("registry auth is not configured")
          }

          let subject
          try {
            subject = await requireAuthenticatedSubject(authProvider, request)
          } catch (error) {
            return authenticationFailureResponse(error, "registry authentication required")
          }

          const submission = withStore(config, (store) => store.getBuildSubmission(params.submissionId))
          if (!submission) {
            return notFound(`unknown build submission: ${params.submissionId}`)
          }

          if (!subject.roles.includes("builder")) {
            try {
              requireNamespacePublishAuthorization({
                subject,
                packageName: submission.package,
                namespaceRecord: withStore(config, (store) => store.getNamespaceRecord(submission.package.split("/")[0]!)),
              })
            } catch (error) {
              return forbidden(error instanceof Error ? error.message : "build submission access denied")
            }
          }

          return submission
        })
        .post("/build-submissions/claim-next", async ({ request }) => {
          if (authProvider.mode === "none") {
            return badRequest("registry auth is not configured")
          }

          try {
            const subject = await requireBuilderSubject(authProvider, request)
            const claimed = withStore(config, (store) => store.claimNextBuildSubmission(subject.subjectId))
            if (!claimed) {
              return new Response(null, { status: 204 })
            }

            return {
              submission: claimed.submission,
              preparedPublication: claimed.preparedPublication,
              sourceBundleUrl: new URL(
                `/v1/build-submissions/${encodeURIComponent(claimed.submission.submissionId)}/source-bundle.tar.gz`,
                request.url,
              ).toString(),
            }
          } catch (error) {
            if (error instanceof Error && error.message.includes("missing required role")) {
              return forbidden(error.message)
            }

            return authenticationFailureResponse(error, "builder authentication required")
          }
        })
        .get("/build-submissions/:submissionId/source-bundle.tar.gz", async ({ params, request }) => {
          if (authProvider.mode === "none") {
            return badRequest("registry auth is not configured")
          }

          let builderSubject
          try {
            builderSubject = await requireBuilderSubject(authProvider, request)
          } catch (error) {
            if (error instanceof RegistryAuthenticationError && error.statusCode === 403) {
              return forbidden(error.message)
            }

            return authenticationFailureResponse(error, "builder authentication required")
          }

          const owned = withStore(config, (store) => requireClaimedBuildSubmissionOwner({
            builderSubjectId: builderSubject.subjectId,
            submissionId: params.submissionId,
            store,
          }))
          if (owned.response) {
            return owned.response
          }

          return new Response(Bun.file(owned.materials.sourceBundlePath), {
            headers: {
              "content-type": "application/gzip",
            },
          })
        })
        .post("/build-submissions/:submissionId/complete", async ({ params, request }) => {
          if (authProvider.mode === "none") {
            return badRequest("registry auth is not configured")
          }

          let builderSubject
          try {
            builderSubject = await requireBuilderSubject(authProvider, request)
          } catch (error) {
            if (error instanceof RegistryAuthenticationError && error.statusCode === 403) {
              return forbidden(error.message)
            }

            return authenticationFailureResponse(error, "builder authentication required")
          }

          try {
            const body = await request.json() as {
              status: "failed" | "published"
              failureReason?: string
              buildResult?: unknown
            }

            if (body.status === "failed") {
              if (!body.failureReason || body.failureReason.length === 0) {
                return badRequest("failed build submission completion requires failureReason")
              }

              const failureReason = body.failureReason
              return withStore(config, (store) => {
                const owned = requireClaimedBuildSubmissionOwner({
                  builderSubjectId: builderSubject.subjectId,
                  submissionId: params.submissionId,
                  store,
                })
                if (owned.response) {
                  return owned.response
                }

                return store.markBuildSubmissionFailed(
                  params.submissionId,
                  failureReason,
                )
              })
            }

            const owned = withStore(config, (store) => requireClaimedBuildSubmissionOwner({
              builderSubjectId: builderSubject.subjectId,
              submissionId: params.submissionId,
              store,
            }))
            if (owned.response) {
              return owned.response
            }

            const release = await publishUploadedLocalRelease({
              stateRoot: config.stateRoot,
              preparedPublication: owned.materials.preparedPublication,
              buildResult: validateLocalBuildResult(body.buildResult),
              sourceBundle: Bun.file(owned.materials.sourceBundlePath),
            })
            const submission = withStore(config, (store) => store.markBuildSubmissionPublished(params.submissionId))

            return {
              submission,
              release,
            }
          } catch (error) {
            return badRequest(error instanceof Error ? error.message : "build submission completion failed")
          }
        }),
    )
}
