import path from "node:path"

import {
  validatePackageVersionRecord,
  validateSourceRecord,
} from "../../../platform/contracts/lib/publication-records.js"

import { authorManifestFileName, readAuthorPackageManifest } from "./package-root"
import { resolveSourceClosure } from "./source-closure"

export type PublicationPreparationInput = {
  packageRoot: string
  version: string
  repositoryUrl: string
  commit: string
  systems: string[]
  hostSystems: string[]
}

export type PublicationPreparation = {
  packageVersionRecord: ReturnType<typeof validatePackageVersionRecord>
  sourceRecord: ReturnType<typeof validateSourceRecord>
  publicationCandidate: {
    package: string
    version: string
    channel: "stable" | "preview"
    sourceDigest: string
    manifestDigest: string
    systems: string[]
    hostSystems: string[]
    requiredCapabilities: string[]
  }
  sourceClosure: {
    files: string[]
  }
}

const validateRepositoryUrl = (repositoryUrl: string): string => {
  if (!repositoryUrl.startsWith("https://")) {
    throw new Error("repositoryUrl must use https://")
  }

  return repositoryUrl
}

export const preparePublication = (input: PublicationPreparationInput): PublicationPreparation => {
  if (input.systems.length === 0) {
    throw new Error("at least one --system is required")
  }
  if (input.hostSystems.length === 0) {
    throw new Error("at least one --host-system is required")
  }

  const packageRoot = path.resolve(input.packageRoot)
  const manifest = readAuthorPackageManifest(packageRoot)
  const sourceClosure = resolveSourceClosure(
    packageRoot,
    manifest.source.include,
    authorManifestFileName,
  )
  const repositoryUrl = validateRepositoryUrl(input.repositoryUrl)

  const packageVersionRecord = validatePackageVersionRecord({
    package: manifest.package,
    version: input.version,
    description: manifest.description,
    license: manifest.license,
    homepage: manifest.homepage,
    repositoryUrl,
    launch: {
      type: manifest.launch.type,
      description: manifest.launch.description,
      flakeRef: `path:${packageRoot}`,
      packageName: manifest.launch.packageName,
    },
  })

  const sourceRecord = validateSourceRecord({
    package: manifest.package,
    version: input.version,
    repositoryUrl,
    commit: input.commit,
    packageRoot,
    sourceDigest: sourceClosure.sourceDigest,
    manifestPath: authorManifestFileName,
    manifestDigest: sourceClosure.manifestDigest,
  })

  return {
    packageVersionRecord,
    sourceRecord,
    publicationCandidate: {
      package: manifest.package,
      version: input.version,
      channel: manifest.channel as "stable" | "preview",
      sourceDigest: sourceRecord.sourceDigest,
      manifestDigest: sourceRecord.manifestDigest,
      systems: [...input.systems],
      hostSystems: [...input.hostSystems],
      requiredCapabilities: [...manifest.requiredCapabilities],
    },
    sourceClosure: {
      files: sourceClosure.files,
    },
  }
}
