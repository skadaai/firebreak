import { copyFileSync, mkdirSync, rmSync } from "node:fs"
import path from "node:path"

import { validatePackageBuildRecord, validateReleaseRecord } from "../../../platform/contracts/lib/build-records.js"
import { normalizeDigest } from "../../../platform/contracts/lib/publication-records.js"
import { getVersionSourceSnapshotRoot } from "../../../platform/contracts/lib/registry-state-layout.js"
import type { PublicationPreparation } from "./publication-preparation"
import { openRegistryStateStore } from "./state-store"

type LocalBuildResult = {
  package: string
  version: string
  targetSystem: string
  outputPaths: string[]
  outputDigests: string[]
  sourceDigest: string
  cache: "attic"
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

  return {
    package: expectNonEmptyString(candidate.package, "local build result package"),
    version: expectNonEmptyString(candidate.version, "local build result version"),
    targetSystem: expectNonEmptyString(candidate.targetSystem, "local build result targetSystem"),
    outputPaths: expectStringArray(candidate.outputPaths, "local build result outputPaths"),
    outputDigests,
    sourceDigest: normalizeDigest(candidate.sourceDigest, "local build result sourceDigest"),
    cache,
  }
}

const stageSourceSnapshot = (
  stateRoot: string,
  preparedPublication: PublicationPreparation,
): string => {
  const snapshotRoot = getVersionSourceSnapshotRoot(
    path.resolve(stateRoot),
    preparedPublication.packageVersionRecord.package,
    preparedPublication.packageVersionRecord.version,
  )

  rmSync(snapshotRoot, { recursive: true, force: true })

  for (const relativeFile of preparedPublication.sourceClosure.files) {
    const sourcePath = path.join(preparedPublication.sourceRecord.packageRoot, relativeFile)
    const targetPath = path.join(snapshotRoot, relativeFile)
    mkdirSync(path.dirname(targetPath), { recursive: true })
    copyFileSync(sourcePath, targetPath)
  }

  return snapshotRoot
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
    cachePublicationState: "skipped",
    failureReason: null,
  })
}

const createReleaseRecord = (
  preparedPublication: PublicationPreparation,
  buildRecord: ReturnType<typeof validatePackageBuildRecord>,
  sourceSnapshotPath: string,
) => {
  const missingSystems = preparedPublication.publicationCandidate.systems.filter(
    (system) => system !== buildRecord.targetSystem,
  )

  return validateReleaseRecord({
    package: preparedPublication.packageVersionRecord.package,
    version: preparedPublication.packageVersionRecord.version,
    channel: preparedPublication.publicationCandidate.channel,
    status: missingSystems.length === 0 ? "published" : "rejected",
    sourceDigest: preparedPublication.sourceRecord.sourceDigest,
    missingSystems,
    failureReasons: missingSystems.length === 0
      ? []
      : [`missing successful builds for: ${missingSystems.join(", ")}`],
    launch: missingSystems.length === 0
      ? {
          type: preparedPublication.packageVersionRecord.launch.type,
          description: preparedPublication.packageVersionRecord.launch.description,
          flakeRef: `path:${sourceSnapshotPath}`,
          packageName: preparedPublication.packageVersionRecord.launch.packageName,
        }
      : null,
    sourceSnapshotPath,
  })
}

export const publishLocalRelease = ({
  stateRoot,
  preparedPublication,
  buildResult,
}: {
  stateRoot: string
  preparedPublication: PublicationPreparation
  buildResult: LocalBuildResult
}) => {
  const store = openRegistryStateStore(stateRoot)
  try {
    const buildRecord = createBuildRecord(preparedPublication, buildResult)
    const sourceSnapshotPath = stageSourceSnapshot(stateRoot, preparedPublication)
    const releaseRecord = createReleaseRecord(preparedPublication, buildRecord, sourceSnapshotPath)

    store.upsertBuildRecord(buildRecord)
    store.upsertReleaseRecord(releaseRecord)

    return {
      stored: "release" as const,
      package: releaseRecord.package,
      version: releaseRecord.version,
      status: releaseRecord.status,
      targetSystem: buildRecord.targetSystem,
      sourceSnapshotPath,
      missingSystems: releaseRecord.missingSystems,
    }
  } finally {
    store.close()
  }
}
