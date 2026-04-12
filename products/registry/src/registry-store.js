import fs from "node:fs"
import path from "node:path"

import {
  ensureDirectory,
  pathExists,
  readJsonFile,
  writeJsonFile,
} from "./fs-utils.js"
import {
  getNamespacePath as getSharedNamespacePath,
  getPackageMetadataPath as getSharedPackageMetadataPath,
  getPackageRoot as getSharedPackageRoot,
  getVersionReleasePath as getSharedVersionReleasePath,
  getVersionRoot as getSharedVersionRoot,
  getVersionSourceSnapshotRoot as getSharedVersionSourceSnapshotRoot,
  getVersionYankPath as getSharedVersionYankPath,
  parsePackageReference,
  validateYankRecord,
} from "../../../platform/contracts/index.js"

const SEMVER_PATTERN = /^(?<major>0|[1-9]\d*)\.(?<minor>0|[1-9]\d*)\.(?<patch>0|[1-9]\d*)(?:-(?<prerelease>[0-9A-Za-z.-]+))?$/u

const parseSemver = (value) => {
  const match = SEMVER_PATTERN.exec(value)
  if (!match) {
    throw new Error(`version is not supported for ordered resolution: ${value}`)
  }

  return {
    raw: value,
    major: Number(match.groups.major),
    minor: Number(match.groups.minor),
    patch: Number(match.groups.patch),
    prerelease: match.groups.prerelease || null,
  }
}

const compareSemverIdentifiers = (left, right) => {
  const leftNumeric = /^\d+$/u.test(left)
  const rightNumeric = /^\d+$/u.test(right)

  if (leftNumeric && rightNumeric) {
    return Number(left) - Number(right)
  }

  if (leftNumeric) {
    return -1
  }

  if (rightNumeric) {
    return 1
  }

  return left.localeCompare(right)
}

const compareSemver = (leftValue, rightValue) => {
  const left = parseSemver(leftValue)
  const right = parseSemver(rightValue)

  for (const field of ["major", "minor", "patch"]) {
    const delta = left[field] - right[field]
    if (delta !== 0) {
      return delta
    }
  }

  if (left.prerelease === right.prerelease) {
    return 0
  }

  if (left.prerelease === null) {
    return 1
  }

  if (right.prerelease === null) {
    return -1
  }

  const leftParts = left.prerelease.split(".")
  const rightParts = right.prerelease.split(".")
  const length = Math.max(leftParts.length, rightParts.length)

  for (let index = 0; index < length; index += 1) {
    const leftPart = leftParts[index]
    const rightPart = rightParts[index]

    if (leftPart === undefined) {
      return -1
    }

    if (rightPart === undefined) {
      return 1
    }

    const delta = compareSemverIdentifiers(leftPart, rightPart)
    if (delta !== 0) {
      return delta
    }
  }

  return 0
}

export const createRegistryState = (stateRoot) => {
  ensureDirectory(path.dirname(getSharedNamespacePath(stateRoot, "_bootstrap")))
  ensureDirectory(path.dirname(path.dirname(getSharedPackageRoot(stateRoot, "bootstrap/example"))))
}

export const createNamespace = ({
  stateRoot,
  namespace,
  owner,
  publicKey,
}) => {
  const namespacePath = getSharedNamespacePath(stateRoot, namespace)
  if (pathExists(namespacePath)) {
    throw new Error(`namespace already exists: ${namespace}`)
  }

  const record = {
    namespace,
    owner,
    publicKey,
  }
  writeJsonFile(namespacePath, record)
  return record
}

export const readNamespace = ({
  stateRoot,
  namespace,
}) => {
  const namespacePath = getSharedNamespacePath(stateRoot, namespace)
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
  persistSourceSnapshot,
}) => {
  const packageRoot = getSharedPackageRoot(stateRoot, packageVersionRecord.package)
  const packageMetadataPath = getSharedPackageMetadataPath(stateRoot, packageVersionRecord.package)
  const versionRoot = getSharedVersionRoot(stateRoot, packageVersionRecord.package, packageVersionRecord.version)
  const sourceSnapshotRoot = getSharedVersionSourceSnapshotRoot(
    stateRoot,
    packageVersionRecord.package,
    packageVersionRecord.version
  )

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
  existingMetadata.launch = packageVersionRecord.launch
  existingMetadata.versions = [...existingMetadata.versions, packageVersionRecord.version].sort(compareSemver)

  writeJsonFile(packageMetadataPath, existingMetadata)
  writeJsonFile(path.join(versionRoot, "package-version.json"), packageVersionRecord)
  writeJsonFile(path.join(versionRoot, "source.json"), sourceRecord)
  writeJsonFile(path.join(versionRoot, "publication.json"), publicationRecord)
  writeJsonFile(path.join(versionRoot, "source-files.json"), sourceFiles)
  persistSourceSnapshot(sourceSnapshotRoot)
}

export const readPackageVersion = ({
  stateRoot,
  packageName,
  version,
}) => {
  const versionRoot = getSharedVersionRoot(stateRoot, packageName, version)
  if (!pathExists(versionRoot)) {
    throw new Error(`unknown package version: ${packageName}@${version}`)
  }

  return {
    packageVersionRecord: readJsonFile(path.join(versionRoot, "package-version.json")),
    sourceRecord: readJsonFile(path.join(versionRoot, "source.json")),
    publicationRecord: readJsonFile(path.join(versionRoot, "publication.json")),
    sourceFiles: readJsonFile(path.join(versionRoot, "source-files.json")),
    sourceSnapshotPath: getSharedVersionSourceSnapshotRoot(stateRoot, packageName, version),
    releaseRecord: pathExists(getSharedVersionReleasePath(stateRoot, packageName, version))
      ? readJsonFile(getSharedVersionReleasePath(stateRoot, packageName, version))
      : null,
    yankRecord: pathExists(getSharedVersionYankPath(stateRoot, packageName, version))
      ? readJsonFile(getSharedVersionYankPath(stateRoot, packageName, version))
      : null,
  }
}

export const listPackages = ({
  stateRoot,
}) => {
  const packagesRoot = getSharedPackageRoot(stateRoot, "bootstrap/example").replace("/bootstrap/example", "")
  if (!pathExists(packagesRoot)) {
    return []
  }

  const scopes = fs.readdirSync(packagesRoot).sort()
  const packages = []
  for (const scope of scopes) {
    const scopeRoot = path.join(packagesRoot, scope)
    const names = fs.readdirSync(scopeRoot).sort()
    for (const name of names) {
      const packageMetadata = readJsonFile(path.join(scopeRoot, name, "package.json"))
      const yankedVersions = packageMetadata.versions.filter((version) => (
        pathExists(getSharedVersionYankPath(stateRoot, `${scope}/${name}`, version))
      ))
      let latestStableVersion = null
      try {
        latestStableVersion = resolvePackageRelease({
          stateRoot,
          reference: `${scope}/${name}`,
        }).packageVersionRecord.version
      } catch {
      }

      packages.push({
        ...packageMetadata,
        latestStableVersion,
        yankedVersions,
      })
    }
  }
  return packages
}

export const yankPackageVersion = ({
  stateRoot,
  packageName,
  version,
  reason,
}) => {
  readPackageVersion({ stateRoot, packageName, version })
  const yankRecord = validateYankRecord({
    package: packageName,
    version,
    reason,
    yankedAt: new Date().toISOString(),
  })
  writeJsonFile(getSharedVersionYankPath(stateRoot, packageName, version), yankRecord)
  return yankRecord
}

export const resolvePackageRelease = ({
  stateRoot,
  reference,
}) => {
  const parsedReference = parsePackageReference(reference)
  const packageMetadataPath = getSharedPackageMetadataPath(stateRoot, parsedReference.package)
  if (!pathExists(packageMetadataPath)) {
    throw new Error(`unknown package: ${parsedReference.package}`)
  }

  const packageMetadata = readJsonFile(packageMetadataPath)
  const candidateVersions = parsedReference.version
    ? [parsedReference.version]
    : [...packageMetadata.versions].sort(compareSemver).reverse()

  for (const version of candidateVersions) {
    const versionState = readPackageVersion({
      stateRoot,
      packageName: parsedReference.package,
      version,
    })
    const releasePath = getSharedVersionReleasePath(stateRoot, parsedReference.package, version)
    if (!pathExists(releasePath)) {
      if (parsedReference.version) {
        throw new Error(`package version is not released: ${parsedReference.package}@${version}`)
      }
      continue
    }

    const releaseRecord = readJsonFile(releasePath)
    if (releaseRecord.status !== "published") {
      if (parsedReference.version) {
        throw new Error(`package version is not released: ${parsedReference.package}@${version}`)
      }
      continue
    }

    if (!parsedReference.version && releaseRecord.channel !== "stable") {
      continue
    }

    if (!parsedReference.version && pathExists(getSharedVersionYankPath(stateRoot, parsedReference.package, version))) {
      continue
    }

    return {
      packageMetadata,
      releaseRecord,
      ...versionState,
    }
  }

  if (parsedReference.version) {
    throw new Error(`package version is not released: ${parsedReference.package}@${parsedReference.version}`)
  }

  throw new Error(`package has no published stable release: ${parsedReference.package}`)
}
