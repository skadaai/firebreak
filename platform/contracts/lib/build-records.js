const {
  expectEnum,
  expectNonEmptyString,
  expectPlainObject,
  expectStringArray,
} = require("./assertions")
const {
  normalizeDigest,
} = require("./publication-records")
const {
  parsePackageReference,
} = require("./package-refs")

const validateGuestArtifactRecord = (value) => {
  expectPlainObject(value, "guestArtifactRecord")

  return {
    runtimeVersion: expectNonEmptyString(value.runtimeVersion, "guestArtifactRecord.runtimeVersion"),
    guestArchitecture: expectNonEmptyString(value.guestArchitecture, "guestArtifactRecord.guestArchitecture"),
    bootBase: expectNonEmptyString(value.bootBase, "guestArtifactRecord.bootBase"),
    contractVersion: expectNonEmptyString(value.contractVersion, "guestArtifactRecord.contractVersion"),
    artifactDigest: normalizeDigest(value.artifactDigest, "guestArtifactRecord.artifactDigest"),
  }
}

const validatePackageBuildRecord = (value) => {
  expectPlainObject(value, "packageBuildRecord")

  return {
    package: parsePackageReference(value.package).package,
    version: expectNonEmptyString(value.version, "packageBuildRecord.version"),
    sourceDigest: normalizeDigest(value.sourceDigest, "packageBuildRecord.sourceDigest"),
    targetSystem: expectNonEmptyString(value.targetSystem, "packageBuildRecord.targetSystem"),
    status: expectEnum(value.status, "packageBuildRecord.status", ["passed", "failed", "blocked"]),
    outputDigests: expectStringArray(value.outputDigests || [], "packageBuildRecord.outputDigests").map((digest, index) => (
      normalizeDigest(digest, `packageBuildRecord.outputDigests[${index}]`)
    )),
    cachePublicationState: expectEnum(
      value.cachePublicationState,
      "packageBuildRecord.cachePublicationState",
      ["pending", "published", "skipped"]
    ),
    failureReason: value.failureReason ? expectNonEmptyString(value.failureReason, "packageBuildRecord.failureReason") : null,
  }
}

const validateHostValidationRecord = (value) => {
  expectPlainObject(value, "hostValidationRecord")

  return {
    package: parsePackageReference(value.package).package,
    version: expectNonEmptyString(value.version, "hostValidationRecord.version"),
    hostSystem: expectNonEmptyString(value.hostSystem, "hostValidationRecord.hostSystem"),
    runtimeBackend: expectNonEmptyString(value.runtimeBackend, "hostValidationRecord.runtimeBackend"),
    requiredCapabilities: expectStringArray(
      value.requiredCapabilities || [],
      "hostValidationRecord.requiredCapabilities"
    ),
    status: expectEnum(value.status, "hostValidationRecord.status", ["passed", "failed", "blocked"]),
    evidenceLinks: expectStringArray(value.evidenceLinks || [], "hostValidationRecord.evidenceLinks"),
    failureReason: value.failureReason ? expectNonEmptyString(value.failureReason, "hostValidationRecord.failureReason") : null,
  }
}

const validateReleaseRecord = (value) => {
  expectPlainObject(value, "releaseRecord")

  return {
    package: parsePackageReference(value.package).package,
    version: expectNonEmptyString(value.version, "releaseRecord.version"),
    channel: expectEnum(value.channel, "releaseRecord.channel", ["stable", "preview"]),
    status: expectEnum(value.status, "releaseRecord.status", ["published", "rejected"]),
    missingSystems: expectStringArray(value.missingSystems || [], "releaseRecord.missingSystems"),
    failureReasons: expectStringArray(value.failureReasons || [], "releaseRecord.failureReasons"),
  }
}

module.exports = {
  validateGuestArtifactRecord,
  validateHostValidationRecord,
  validatePackageBuildRecord,
  validateReleaseRecord,
}
