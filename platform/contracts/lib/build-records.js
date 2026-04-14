import {
  expectEnum,
  expectNonEmptyString,
  expectOptionalString,
  expectPlainObject,
  expectStringArray,
} from "./assertions.js"
import {
  normalizePublishedLaunchRecord,
  normalizeDigest,
  normalizeSemverVersion,
} from "./publication-records.js"
import {
  parsePackageReference,
} from "./package-refs.js"

export const validateGuestArtifactRecord = (value) => {
  expectPlainObject(value, "guestArtifactRecord")

  return {
    runtimeVersion: expectNonEmptyString(value.runtimeVersion, "guestArtifactRecord.runtimeVersion"),
    guestArchitecture: expectNonEmptyString(value.guestArchitecture, "guestArtifactRecord.guestArchitecture"),
    bootBase: expectNonEmptyString(value.bootBase, "guestArtifactRecord.bootBase"),
    contractVersion: expectNonEmptyString(value.contractVersion, "guestArtifactRecord.contractVersion"),
    artifactDigest: normalizeDigest(value.artifactDigest, "guestArtifactRecord.artifactDigest"),
  }
}

export const validatePackageBuildRecord = (value) => {
  expectPlainObject(value, "packageBuildRecord")

  return {
    package: parsePackageReference(value.package).package,
    version: normalizeSemverVersion(value.version, "packageBuildRecord.version"),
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
    failureReason: value.failureReason == null
      ? null
      : expectNonEmptyString(value.failureReason, "packageBuildRecord.failureReason"),
  }
}

export const validateHostValidationRecord = (value) => {
  expectPlainObject(value, "hostValidationRecord")

  return {
    package: parsePackageReference(value.package).package,
    version: normalizeSemverVersion(value.version, "hostValidationRecord.version"),
    hostSystem: expectNonEmptyString(value.hostSystem, "hostValidationRecord.hostSystem"),
    runtimeBackend: expectNonEmptyString(value.runtimeBackend, "hostValidationRecord.runtimeBackend"),
    requiredCapabilities: expectStringArray(
      value.requiredCapabilities || [],
      "hostValidationRecord.requiredCapabilities"
    ),
    status: expectEnum(value.status, "hostValidationRecord.status", ["passed", "failed", "blocked"]),
    evidenceLinks: expectStringArray(value.evidenceLinks || [], "hostValidationRecord.evidenceLinks"),
    failureReason: value.failureReason == null
      ? null
      : expectNonEmptyString(value.failureReason, "hostValidationRecord.failureReason"),
  }
}

const normalizeDeprecationRecord = (value, label) => {
  expectPlainObject(value, label)

  return {
    replacementReference: expectOptionalString(value.replacementReference, `${label}.replacementReference`),
    reason: expectNonEmptyString(value.reason, `${label}.reason`),
    effectiveAt: expectNonEmptyString(value.effectiveAt, `${label}.effectiveAt`),
  }
}

export const validateReleaseRecord = (value) => {
  expectPlainObject(value, "releaseRecord")

  return {
    package: parsePackageReference(value.package).package,
    version: normalizeSemverVersion(value.version, "releaseRecord.version"),
    channel: expectEnum(value.channel, "releaseRecord.channel", ["stable", "preview"]),
    status: expectEnum(value.status, "releaseRecord.status", ["published", "rejected"]),
    sourceDigest: value.sourceDigest == null ? null : normalizeDigest(value.sourceDigest, "releaseRecord.sourceDigest"),
    sourceBundleDigest: value.sourceBundleDigest == null
      ? null
      : normalizeDigest(value.sourceBundleDigest, "releaseRecord.sourceBundleDigest"),
    missingSystems: expectStringArray(value.missingSystems || [], "releaseRecord.missingSystems"),
    failureReasons: expectStringArray(value.failureReasons || [], "releaseRecord.failureReasons"),
    launch: value.launch ? normalizePublishedLaunchRecord(value.launch, "releaseRecord.launch") : null,
    deprecation: value.deprecation ? normalizeDeprecationRecord(value.deprecation, "releaseRecord.deprecation") : null,
  }
}
