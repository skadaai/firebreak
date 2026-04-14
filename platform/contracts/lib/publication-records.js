import {
  expectEnum,
  expectNonEmptyString,
  expectOptionalString,
  expectPlainObject,
  expectStringArray,
} from "./assertions.js"
import {
  parsePackageReference,
} from "./package-refs.js"

export const PUBLICATION_CHANNELS = [
  "stable",
  "preview",
]

export const normalizeLaunchRecord = (value, label) => {
  expectPlainObject(value, label)

  return {
    type: expectEnum(value.type, `${label}.type`, ["nix-package"]),
    description: expectNonEmptyString(value.description, `${label}.description`),
    flakeRef: expectNonEmptyString(value.flakeRef, `${label}.flakeRef`),
    packageName: expectNonEmptyString(value.packageName, `${label}.packageName`),
  }
}

export const normalizePublishedLaunchRecord = (value, label) => {
  expectPlainObject(value, label)

  return {
    type: expectEnum(value.type, `${label}.type`, ["nix-package"]),
    description: expectNonEmptyString(value.description, `${label}.description`),
    packageName: expectNonEmptyString(value.packageName, `${label}.packageName`),
  }
}

export const normalizeDigest = (value, label) => {
  const normalizedValue = expectNonEmptyString(value, label)
  if (!/^sha256:[a-f0-9]{64}$/u.test(normalizedValue)) {
    throw new Error(`${label} must use sha256:<64 hex chars>`)
  }

  return normalizedValue
}

const semverPattern = /^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)(?:-[0-9A-Za-z.-]+)?$/u

export const normalizeSemverVersion = (value, label) => {
  const normalizedValue = expectNonEmptyString(value, label)
  if (!semverPattern.test(normalizedValue)) {
    throw new Error(`${label} must use semver major.minor.patch with optional prerelease`)
  }

  return normalizedValue
}

const normalizeSignatureRecord = (value, label) => {
  expectPlainObject(value, label)

  return {
    keyId: expectNonEmptyString(value.keyId, `${label}.keyId`),
    signature: expectNonEmptyString(value.signature, `${label}.signature`),
  }
}

export const validatePackageVersionRecord = (value) => {
  expectPlainObject(value, "packageVersionRecord")

  return {
    package: parsePackageReference(value.package).package,
    version: normalizeSemverVersion(value.version, "packageVersionRecord.version"),
    description: expectNonEmptyString(value.description, "packageVersionRecord.description"),
    license: expectNonEmptyString(value.license, "packageVersionRecord.license"),
    homepage: expectNonEmptyString(value.homepage, "packageVersionRecord.homepage"),
    repositoryUrl: expectNonEmptyString(value.repositoryUrl, "packageVersionRecord.repositoryUrl"),
    launch: normalizeLaunchRecord(value.launch, "packageVersionRecord.launch"),
  }
}

export const validateSourceRecord = (value) => {
  expectPlainObject(value, "sourceRecord")

  return {
    package: parsePackageReference(value.package).package,
    version: normalizeSemverVersion(value.version, "sourceRecord.version"),
    repositoryUrl: expectNonEmptyString(value.repositoryUrl, "sourceRecord.repositoryUrl"),
    commit: expectNonEmptyString(value.commit, "sourceRecord.commit"),
    packageRoot: expectNonEmptyString(value.packageRoot, "sourceRecord.packageRoot"),
    sourceDigest: normalizeDigest(value.sourceDigest, "sourceRecord.sourceDigest"),
    manifestPath: expectNonEmptyString(value.manifestPath, "sourceRecord.manifestPath"),
    manifestDigest: normalizeDigest(value.manifestDigest, "sourceRecord.manifestDigest"),
  }
}

export const validatePublicationRecord = (value) => {
  expectPlainObject(value, "publicationRecord")

  const systems = expectStringArray(value.systems, "publicationRecord.systems")

  return {
    package: parsePackageReference(value.package).package,
    version: normalizeSemverVersion(value.version, "publicationRecord.version"),
    author: expectNonEmptyString(value.author, "publicationRecord.author"),
    submittedAt: expectNonEmptyString(value.submittedAt, "publicationRecord.submittedAt"),
    channel: expectEnum(value.channel, "publicationRecord.channel", PUBLICATION_CHANNELS),
    sourceDigest: normalizeDigest(value.sourceDigest, "publicationRecord.sourceDigest"),
    manifestDigest: normalizeDigest(value.manifestDigest, "publicationRecord.manifestDigest"),
    systems,
    hostSystems: expectStringArray(value.hostSystems || systems, "publicationRecord.hostSystems"),
    requiredCapabilities: expectStringArray(
      value.requiredCapabilities || [],
      "publicationRecord.requiredCapabilities"
    ),
    authorSignature: value.authorSignature
      ? normalizeSignatureRecord(value.authorSignature, "publicationRecord.authorSignature")
      : null,
  }
}

export const validatePublicArtifactRecord = (value) => {
  expectPlainObject(value, "publicArtifactRecord")

  return {
    package: parsePackageReference(value.package).package,
    version: normalizeSemverVersion(value.version, "publicArtifactRecord.version"),
    system: expectNonEmptyString(value.system, "publicArtifactRecord.system"),
    sourceDigest: normalizeDigest(value.sourceDigest, "publicArtifactRecord.sourceDigest"),
    outputDigests: expectStringArray(value.outputDigests, "publicArtifactRecord.outputDigests").map((digest, index) => (
      normalizeDigest(digest, `publicArtifactRecord.outputDigests[${index}]`)
    )),
    validationStatus: expectEnum(
      value.validationStatus,
      "publicArtifactRecord.validationStatus",
      ["passed", "failed", "blocked"]
    ),
    firebreakSignature: normalizeSignatureRecord(
      value.firebreakSignature,
      "publicArtifactRecord.firebreakSignature"
    ),
    cacheUrl: expectOptionalString(value.cacheUrl, "publicArtifactRecord.cacheUrl"),
  }
}

export const validateYankRecord = (value) => {
  expectPlainObject(value, "yankRecord")

  return {
    package: parsePackageReference(value.package).package,
    version: normalizeSemverVersion(value.version, "yankRecord.version"),
    reason: expectNonEmptyString(value.reason, "yankRecord.reason"),
    yankedAt: expectNonEmptyString(value.yankedAt, "yankRecord.yankedAt"),
  }
}
