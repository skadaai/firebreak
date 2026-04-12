const {
  expectEnum,
  expectNonEmptyString,
  expectOptionalString,
  expectPlainObject,
  expectStringArray,
} = require("./assertions")
const {
  parsePackageReference,
} = require("./package-refs")

const PUBLICATION_CHANNELS = [
  "stable",
  "preview",
]

const normalizeDigest = (value, label) => {
  const normalizedValue = expectNonEmptyString(value, label)
  if (!/^sha256:[a-f0-9]{64}$/u.test(normalizedValue)) {
    throw new Error(`${label} must use sha256:<64 hex chars>`)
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

const validatePackageVersionRecord = (value) => {
  expectPlainObject(value, "packageVersionRecord")

  return {
    package: parsePackageReference(value.package).package,
    version: expectNonEmptyString(value.version, "packageVersionRecord.version"),
    description: expectNonEmptyString(value.description, "packageVersionRecord.description"),
    license: expectNonEmptyString(value.license, "packageVersionRecord.license"),
    homepage: expectNonEmptyString(value.homepage, "packageVersionRecord.homepage"),
    repositoryUrl: expectNonEmptyString(value.repositoryUrl, "packageVersionRecord.repositoryUrl"),
  }
}

const validateSourceRecord = (value) => {
  expectPlainObject(value, "sourceRecord")

  return {
    package: parsePackageReference(value.package).package,
    version: expectNonEmptyString(value.version, "sourceRecord.version"),
    repositoryUrl: expectNonEmptyString(value.repositoryUrl, "sourceRecord.repositoryUrl"),
    commit: expectNonEmptyString(value.commit, "sourceRecord.commit"),
    packageRoot: expectNonEmptyString(value.packageRoot, "sourceRecord.packageRoot"),
    sourceDigest: normalizeDigest(value.sourceDigest, "sourceRecord.sourceDigest"),
    manifestPath: expectNonEmptyString(value.manifestPath, "sourceRecord.manifestPath"),
    manifestDigest: normalizeDigest(value.manifestDigest, "sourceRecord.manifestDigest"),
  }
}

const validatePublicationRecord = (value) => {
  expectPlainObject(value, "publicationRecord")

  return {
    package: parsePackageReference(value.package).package,
    version: expectNonEmptyString(value.version, "publicationRecord.version"),
    author: expectNonEmptyString(value.author, "publicationRecord.author"),
    submittedAt: expectNonEmptyString(value.submittedAt, "publicationRecord.submittedAt"),
    channel: expectEnum(value.channel, "publicationRecord.channel", PUBLICATION_CHANNELS),
    sourceDigest: normalizeDigest(value.sourceDigest, "publicationRecord.sourceDigest"),
    manifestDigest: normalizeDigest(value.manifestDigest, "publicationRecord.manifestDigest"),
    systems: expectStringArray(value.systems, "publicationRecord.systems"),
    requiredCapabilities: expectStringArray(
      value.requiredCapabilities || [],
      "publicationRecord.requiredCapabilities"
    ),
    authorSignature: normalizeSignatureRecord(value.authorSignature, "publicationRecord.authorSignature"),
  }
}

const validatePublicArtifactRecord = (value) => {
  expectPlainObject(value, "publicArtifactRecord")

  return {
    package: parsePackageReference(value.package).package,
    version: expectNonEmptyString(value.version, "publicArtifactRecord.version"),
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

module.exports = {
  PUBLICATION_CHANNELS,
  normalizeDigest,
  validatePackageVersionRecord,
  validatePublicationRecord,
  validatePublicArtifactRecord,
  validateSourceRecord,
}
