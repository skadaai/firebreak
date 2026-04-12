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

export const decodePreparedPublication = (value: unknown): PreparedPublication =>
  Schema.decodeUnknownSync(PreparedPublicationSchema)(value)

export const readPreparedPublication = (filePath: string): PreparedPublication =>
  decodePreparedPublication(JSON.parse(readFileSync(filePath, "utf8")))
