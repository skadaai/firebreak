import fs from "node:fs"
import path from "node:path"

import {
  ensureDirectory,
  pathExists,
  readJsonFile,
  writeJsonFile,
} from "./fs-utils.js"

const getNamespacePath = (stateRoot, namespace) => path.join(stateRoot, "namespaces", `${namespace}.json`)

const getPackageRoot = (stateRoot, packageName) => {
  const [scope, name] = packageName.split("/")
  return path.join(stateRoot, "packages", scope, name)
}

const getPackageMetadataPath = (stateRoot, packageName) => (
  path.join(getPackageRoot(stateRoot, packageName), "package.json")
)

const getVersionRoot = (stateRoot, packageName, version) => (
  path.join(getPackageRoot(stateRoot, packageName), "versions", version)
)

export const createRegistryState = (stateRoot) => {
  ensureDirectory(path.join(stateRoot, "namespaces"))
  ensureDirectory(path.join(stateRoot, "packages"))
}

export const createNamespace = ({
  stateRoot,
  namespace,
  owner,
}) => {
  const namespacePath = getNamespacePath(stateRoot, namespace)
  if (pathExists(namespacePath)) {
    throw new Error(`namespace already exists: ${namespace}`)
  }

  const record = {
    namespace,
    owner,
  }
  writeJsonFile(namespacePath, record)
  return record
}

export const readNamespace = ({
  stateRoot,
  namespace,
}) => {
  const namespacePath = getNamespacePath(stateRoot, namespace)
  if (!pathExists(namespacePath)) {
    throw new Error(`unknown namespace: ${namespace}`)
  }

  return readJsonFile(namespacePath)
}

export const upsertPackageVersion = ({
  stateRoot,
  packageVersionRecord,
  sourceRecord,
  publicationRecord,
  sourceFiles,
}) => {
  const packageRoot = getPackageRoot(stateRoot, packageVersionRecord.package)
  const packageMetadataPath = getPackageMetadataPath(stateRoot, packageVersionRecord.package)
  const versionRoot = getVersionRoot(stateRoot, packageVersionRecord.package, packageVersionRecord.version)

  ensureDirectory(packageRoot)
  ensureDirectory(versionRoot)

  const existingMetadata = pathExists(packageMetadataPath)
    ? readJsonFile(packageMetadataPath)
    : {
      package: packageVersionRecord.package,
      versions: [],
    }

  if (existingMetadata.versions.includes(packageVersionRecord.version)) {
    throw new Error(`package version already exists: ${packageVersionRecord.package}@${packageVersionRecord.version}`)
  }

  existingMetadata.description = packageVersionRecord.description
  existingMetadata.license = packageVersionRecord.license
  existingMetadata.homepage = packageVersionRecord.homepage
  existingMetadata.repositoryUrl = packageVersionRecord.repositoryUrl
  existingMetadata.versions = [...existingMetadata.versions, packageVersionRecord.version].sort()

  writeJsonFile(packageMetadataPath, existingMetadata)
  writeJsonFile(path.join(versionRoot, "package-version.json"), packageVersionRecord)
  writeJsonFile(path.join(versionRoot, "source.json"), sourceRecord)
  writeJsonFile(path.join(versionRoot, "publication.json"), publicationRecord)
  writeJsonFile(path.join(versionRoot, "source-files.json"), sourceFiles)
}

export const readPackageVersion = ({
  stateRoot,
  packageName,
  version,
}) => {
  const versionRoot = getVersionRoot(stateRoot, packageName, version)
  if (!pathExists(versionRoot)) {
    throw new Error(`unknown package version: ${packageName}@${version}`)
  }

  return {
    packageVersionRecord: readJsonFile(path.join(versionRoot, "package-version.json")),
    sourceRecord: readJsonFile(path.join(versionRoot, "source.json")),
    publicationRecord: readJsonFile(path.join(versionRoot, "publication.json")),
    sourceFiles: readJsonFile(path.join(versionRoot, "source-files.json")),
  }
}

export const listPackages = ({
  stateRoot,
}) => {
  const packagesRoot = path.join(stateRoot, "packages")
  if (!pathExists(packagesRoot)) {
    return []
  }

  const scopes = fs.readdirSync(packagesRoot).sort()
  const packages = []
  for (const scope of scopes) {
    const scopeRoot = path.join(packagesRoot, scope)
    const names = fs.readdirSync(scopeRoot).sort()
    for (const name of names) {
      packages.push(readJsonFile(path.join(scopeRoot, name, "package.json")))
    }
  }
  return packages
}
