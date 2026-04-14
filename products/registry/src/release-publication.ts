import { validatePackageBuildRecord, validateReleaseRecord } from "../../../platform/contracts/lib/build-records.js"
import { normalizeDigest } from "../../../platform/contracts/lib/publication-records.js"
import type { PublicationPreparation } from "./publication-preparation"
import { openRegistryStateStore } from "./state-store"
import { storeUploadedSourceBundle, writeStateSourceBundle } from "./source-bundle"

type LocalBuildResult = {
  package: string
  version: string
  targetSystem: string
  outputPaths: string[]
  outputDigests: string[]
  sourceDigest: string
  cache: "attic"
  cachePublicationState: "published" | "skipped"
}

const expectNonEmptyString = (value: unknown, label: string): string => {
  if (typeof value !== "string" || value.length === 0) {
    throw new Error(`${label} must be a non-empty string`)
  }

  return value
}

const expectStringArray = (value: unknown, label: string): string[] => {
  if (!Array.isArray(value) || value.some((entry) => typeof entry !== "string" || entry.length === 0)) {
    throw new Error(`${label} must be an array of non-empty strings`)
  }

  return [...value]
}

export const validateLocalBuildResult = (value: unknown): LocalBuildResult => {
  if (typeof value !== "object" || value === null) {
    throw new Error("local build result must be a plain object")
  }

  const candidate = value as Record<string, unknown>
  const outputDigests = expectStringArray(candidate.outputDigests, "local build result outputDigests").map((digest, index) => (
    normalizeDigest(digest, `local build result outputDigests[${index}]`)
  ))

  const cache = expectNonEmptyString(candidate.cache, "local build result cache")
  if (cache !== "attic") {
    throw new Error("local build result cache must be attic")
  }
  const cachePublicationState = candidate.cachePublicationState
  if (
    typeof cachePublicationState !== "undefined"
    && cachePublicationState !== "published"
    && cachePublicationState !== "skipped"
  ) {
    throw new Error("local build result cachePublicationState must be published or skipped when present")
  }

  return {
    package: expectNonEmptyString(candidate.package, "local build result package"),
    version: expectNonEmptyString(candidate.version, "local build result version"),
    targetSystem: expectNonEmptyString(candidate.targetSystem, "local build result targetSystem"),
    outputPaths: expectStringArray(candidate.outputPaths, "local build result outputPaths"),
    outputDigests,
    sourceDigest: normalizeDigest(candidate.sourceDigest, "local build result sourceDigest"),
    cache,
    cachePublicationState: cachePublicationState === "published" ? "published" : "skipped",
  }
}

const createBuildRecord = (
  preparedPublication: PublicationPreparation,
  buildResult: LocalBuildResult,
) => {
  if (buildResult.package !== preparedPublication.packageVersionRecord.package) {
    throw new Error("local build result package does not match the prepared publication")
  }
  if (buildResult.version !== preparedPublication.packageVersionRecord.version) {
    throw new Error("local build result version does not match the prepared publication")
  }
  if (buildResult.sourceDigest !== preparedPublication.sourceRecord.sourceDigest) {
    throw new Error("local build result sourceDigest does not match the prepared publication")
  }

  return validatePackageBuildRecord({
    package: buildResult.package,
    version: buildResult.version,
    sourceDigest: buildResult.sourceDigest,
    targetSystem: buildResult.targetSystem,
    status: "passed",
    outputDigests: buildResult.outputDigests,
    cachePublicationState: buildResult.cachePublicationState,
    failureReason: null,
  })
}

const createReleaseRecord = ({
  store,
  preparedPublication,
  buildRecord,
  sourceBundleDigest,
}: {
  store: ReturnType<typeof openRegistryStateStore>
  preparedPublication: PublicationPreparation
  buildRecord: ReturnType<typeof validatePackageBuildRecord>
  sourceBundleDigest: string
}) => {
  const packageName = expectNonEmptyString(
    preparedPublication.packageVersionRecord.package,
    "prepared publication package",
  )
  const version = expectNonEmptyString(
    preparedPublication.packageVersionRecord.version,
    "prepared publication version",
  )
  const completedSystems = new Set(
    store
      .listBuildRecords(packageName, version)
      .filter((record) => (
        record.status === "passed"
        && record.sourceDigest === preparedPublication.sourceRecord.sourceDigest
      ))
      .map((record) => record.targetSystem),
  )
  completedSystems.add(buildRecord.targetSystem)

  const missingSystems = preparedPublication.publicationCandidate.systems.filter((system) => !completedSystems.has(system))

  return validateReleaseRecord({
    package: preparedPublication.packageVersionRecord.package,
    version: preparedPublication.packageVersionRecord.version,
    channel: preparedPublication.publicationCandidate.channel,
    status: missingSystems.length === 0 ? "published" : "rejected",
    sourceDigest: preparedPublication.sourceRecord.sourceDigest,
    sourceBundleDigest,
    missingSystems,
    failureReasons: missingSystems.length === 0
      ? []
      : [`missing successful builds for: ${missingSystems.join(", ")}`],
    launch: missingSystems.length === 0
      ? {
          type: preparedPublication.packageVersionRecord.launch.type,
          description: preparedPublication.packageVersionRecord.launch.description,
          packageName: preparedPublication.packageVersionRecord.launch.packageName,
        }
      : null,
  })
}

const persistRelease = ({
  stateRoot,
  preparedPublication,
  buildResult,
  sourceBundleDigest,
}: {
  stateRoot: string
  preparedPublication: PublicationPreparation
  buildResult: LocalBuildResult
  sourceBundleDigest: string
}) => {
  const store = openRegistryStateStore(stateRoot)
  try {
    const buildRecord = createBuildRecord(preparedPublication, buildResult)
    store.upsertBuildRecord(buildRecord)
    const releaseRecord = createReleaseRecord({
      store,
      preparedPublication,
      buildRecord,
      sourceBundleDigest,
    })

    store.upsertReleaseRecord(releaseRecord)

    return {
      stored: "release" as const,
      package: releaseRecord.package,
      version: releaseRecord.version,
      status: releaseRecord.status,
      targetSystem: buildRecord.targetSystem,
      sourceBundleDigest,
      missingSystems: releaseRecord.missingSystems,
    }
  } finally {
    store.close()
  }
}

export const publishLocalRelease = async ({
  stateRoot,
  preparedPublication,
  buildResult,
}: {
  stateRoot: string
  preparedPublication: PublicationPreparation
  buildResult: LocalBuildResult
}) => {
  const { sourceBundleDigest } = await writeStateSourceBundle({
    stateRoot,
    preparedPublication,
  })

  return persistRelease({
    stateRoot,
    preparedPublication,
    buildResult,
    sourceBundleDigest,
  })
}

export const publishUploadedLocalRelease = async ({
  stateRoot,
  preparedPublication,
  buildResult,
  sourceBundle,
}: {
  stateRoot: string
  preparedPublication: PublicationPreparation
  buildResult: LocalBuildResult
  sourceBundle: Blob | ArrayBuffer | Uint8Array
}) => {
  const { sourceBundleDigest } = await storeUploadedSourceBundle({
    stateRoot,
    packageName: expectNonEmptyString(preparedPublication.packageVersionRecord.package, "prepared publication package"),
    version: expectNonEmptyString(preparedPublication.packageVersionRecord.version, "prepared publication version"),
    bundle: sourceBundle,
  })

  return persistRelease({
    stateRoot,
    preparedPublication,
    buildResult,
    sourceBundleDigest,
  })
}
