import {
  validateReleaseRecord,
} from "../../../platform/contracts/index.js"

export const evaluateReleaseGate = ({
  packageName,
  version,
  packageVersionRecord,
  sourceRecord,
  sourceSnapshotPath,
  publicationRecord,
  buildRecords,
  validationRecords,
}) => {
  const missingSystems = []
  const failureReasons = []

  for (const targetSystem of publicationRecord.systems) {
    const buildRecord = buildRecords[targetSystem]
    if (!buildRecord || buildRecord.status !== "passed") {
      missingSystems.push(targetSystem)
      failureReasons.push(`missing passing build for ${targetSystem}`)
    }
  }

  for (const hostSystem of publicationRecord.hostSystems) {
    const validationRecord = validationRecords[hostSystem]
    if (!validationRecord || validationRecord.status !== "passed") {
      missingSystems.push(hostSystem)
      failureReasons.push(`missing passing validation for ${hostSystem}`)
    }
  }

  const dedupedMissingSystems = Array.from(new Set(missingSystems))
  const status = publicationRecord.channel === "preview"
    ? "published"
    : (dedupedMissingSystems.length === 0 ? "published" : "rejected")

  return validateReleaseRecord({
    package: packageName,
    version,
    channel: publicationRecord.channel,
    status,
    sourceDigest: sourceRecord.sourceDigest,
    missingSystems: dedupedMissingSystems,
    failureReasons,
    launch: status === "published" ? packageVersionRecord.launch : null,
    sourceSnapshotPath: status === "published" ? sourceSnapshotPath : null,
  })
}
