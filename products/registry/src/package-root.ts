import { readFileSync } from "node:fs"
import path from "node:path"

import { Schema } from "effect"

import { parsePackageReference } from "../../../platform/contracts/lib/package-refs.js"
import { PUBLICATION_CHANNELS } from "../../../platform/contracts/lib/publication-records.js"

const AuthorLaunchSchema = Schema.Struct({
  type: Schema.Literal("nix-package"),
  description: Schema.String,
  packageName: Schema.String,
})

const SourceSchema = Schema.Struct({
  include: Schema.Array(Schema.String),
})

const AuthorPackageManifestSchema = Schema.Struct({
  package: Schema.String,
  description: Schema.String,
  license: Schema.String,
  homepage: Schema.String,
  channel: Schema.Literal(...PUBLICATION_CHANNELS),
  requiredCapabilities: Schema.optionalWith(Schema.Array(Schema.String), {
    default: () => [],
  }),
  launch: AuthorLaunchSchema,
  source: SourceSchema,
})

export type AuthorPackageManifest = Schema.Schema.Type<typeof AuthorPackageManifestSchema>

const manifestFileName = "firebreak.package.json"

export const readAuthorPackageManifest = (packageRoot: string): AuthorPackageManifest => {
  const manifestPath = path.join(packageRoot, manifestFileName)
  const manifestContents = readFileSync(manifestPath, "utf8")
  const manifest = Schema.decodeUnknownSync(AuthorPackageManifestSchema)(JSON.parse(manifestContents))
  const parsedPackage = parsePackageReference(manifest.package)

  if (parsedPackage.version !== null || parsedPackage.digest !== null) {
    throw new Error("firebreak.package.json package must use canonical scope/name without version or digest")
  }

  return manifest
}

export const authorManifestFileName = manifestFileName
