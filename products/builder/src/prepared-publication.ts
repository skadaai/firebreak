import { readFileSync } from "node:fs"

import { Schema } from "effect"

const PreparedPublicationSchema = Schema.Struct({
  packageVersionRecord: Schema.Struct({
    package: Schema.String,
    version: Schema.String,
    description: Schema.String,
    license: Schema.String,
    homepage: Schema.String,
    repositoryUrl: Schema.String,
    launch: Schema.Struct({
      type: Schema.Literal("nix-package"),
      description: Schema.String,
      flakeRef: Schema.String,
      packageName: Schema.String,
    }),
  }),
  sourceRecord: Schema.Struct({
    package: Schema.String,
    version: Schema.String,
    repositoryUrl: Schema.String,
    commit: Schema.String,
    packageRoot: Schema.String,
    sourceDigest: Schema.String,
    manifestPath: Schema.String,
    manifestDigest: Schema.String,
  }),
  publicationCandidate: Schema.Struct({
    package: Schema.String,
    version: Schema.String,
    channel: Schema.Literal("stable", "preview"),
    sourceDigest: Schema.String,
    manifestDigest: Schema.String,
    systems: Schema.Array(Schema.String),
    hostSystems: Schema.Array(Schema.String),
    requiredCapabilities: Schema.Array(Schema.String),
  }),
  sourceClosure: Schema.Struct({
    files: Schema.Array(Schema.String),
  }),
})

export type PreparedPublication = Schema.Schema.Type<typeof PreparedPublicationSchema>

const requireNonEmptyString = (value: string, label: string): string => {
  if (value.trim().length === 0) {
    throw new Error(`${label} must be a non-empty string`)
  }

  return value
}

const requireNonEmptyStringArray = (values: readonly string[], label: string): string[] => values.map((value, index) => (
  requireNonEmptyString(value, `${label}[${index}]`)
))

const validatePreparedPublication = (value: PreparedPublication): PreparedPublication => ({
  packageVersionRecord: {
    package: requireNonEmptyString(value.packageVersionRecord.package, "preparedPublication.packageVersionRecord.package"),
    version: requireNonEmptyString(value.packageVersionRecord.version, "preparedPublication.packageVersionRecord.version"),
    description: requireNonEmptyString(value.packageVersionRecord.description, "preparedPublication.packageVersionRecord.description"),
    license: requireNonEmptyString(value.packageVersionRecord.license, "preparedPublication.packageVersionRecord.license"),
    homepage: requireNonEmptyString(value.packageVersionRecord.homepage, "preparedPublication.packageVersionRecord.homepage"),
    repositoryUrl: requireNonEmptyString(value.packageVersionRecord.repositoryUrl, "preparedPublication.packageVersionRecord.repositoryUrl"),
    launch: {
      type: value.packageVersionRecord.launch.type,
      description: requireNonEmptyString(value.packageVersionRecord.launch.description, "preparedPublication.packageVersionRecord.launch.description"),
      flakeRef: requireNonEmptyString(value.packageVersionRecord.launch.flakeRef, "preparedPublication.packageVersionRecord.launch.flakeRef"),
      packageName: requireNonEmptyString(value.packageVersionRecord.launch.packageName, "preparedPublication.packageVersionRecord.launch.packageName"),
    },
  },
  sourceRecord: {
    package: requireNonEmptyString(value.sourceRecord.package, "preparedPublication.sourceRecord.package"),
    version: requireNonEmptyString(value.sourceRecord.version, "preparedPublication.sourceRecord.version"),
    repositoryUrl: requireNonEmptyString(value.sourceRecord.repositoryUrl, "preparedPublication.sourceRecord.repositoryUrl"),
    commit: requireNonEmptyString(value.sourceRecord.commit, "preparedPublication.sourceRecord.commit"),
    packageRoot: requireNonEmptyString(value.sourceRecord.packageRoot, "preparedPublication.sourceRecord.packageRoot"),
    sourceDigest: requireNonEmptyString(value.sourceRecord.sourceDigest, "preparedPublication.sourceRecord.sourceDigest"),
    manifestPath: requireNonEmptyString(value.sourceRecord.manifestPath, "preparedPublication.sourceRecord.manifestPath"),
    manifestDigest: requireNonEmptyString(value.sourceRecord.manifestDigest, "preparedPublication.sourceRecord.manifestDigest"),
  },
  publicationCandidate: {
    package: requireNonEmptyString(value.publicationCandidate.package, "preparedPublication.publicationCandidate.package"),
    version: requireNonEmptyString(value.publicationCandidate.version, "preparedPublication.publicationCandidate.version"),
    channel: value.publicationCandidate.channel,
    sourceDigest: requireNonEmptyString(value.publicationCandidate.sourceDigest, "preparedPublication.publicationCandidate.sourceDigest"),
    manifestDigest: requireNonEmptyString(value.publicationCandidate.manifestDigest, "preparedPublication.publicationCandidate.manifestDigest"),
    systems: requireNonEmptyStringArray(value.publicationCandidate.systems, "preparedPublication.publicationCandidate.systems"),
    hostSystems: requireNonEmptyStringArray(value.publicationCandidate.hostSystems, "preparedPublication.publicationCandidate.hostSystems"),
    requiredCapabilities: requireNonEmptyStringArray(
      value.publicationCandidate.requiredCapabilities,
      "preparedPublication.publicationCandidate.requiredCapabilities",
    ),
  },
  sourceClosure: {
    files: requireNonEmptyStringArray(value.sourceClosure.files, "preparedPublication.sourceClosure.files"),
  },
})

export const decodePreparedPublication = (value: unknown): PreparedPublication =>
  validatePreparedPublication(Schema.decodeUnknownSync(PreparedPublicationSchema)(value))

export const readPreparedPublication = (filePath: string): PreparedPublication =>
  decodePreparedPublication(JSON.parse(readFileSync(filePath, "utf8")))
