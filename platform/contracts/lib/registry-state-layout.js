import path from "node:path"

const pathSeparatorPattern = /[\\/]/u

const normalizeSegment = (value, label) => {
  if (typeof value !== "string" || value.length === 0) {
    throw new Error(`${label} must be a non-empty string`)
  }

  if (value === "." || value === ".." || pathSeparatorPattern.test(value)) {
    throw new Error(`${label} must not contain path separators or traversal segments`)
  }

  return value
}

const parsePackageName = (packageName) => {
  if (typeof packageName !== "string" || packageName.length === 0) {
    throw new Error("packageName must be a non-empty scope/name string")
  }

  const parts = packageName.split("/")
  if (parts.length !== 2) {
    throw new Error(`packageName must use exactly one scope/name separator: ${packageName}`)
  }

  const [scope, name] = parts
  return {
    scope: normalizeSegment(scope, "packageName scope"),
    name: normalizeSegment(name, "packageName name"),
  }
}

const safeJoinWithinRoot = (stateRoot, ...segments) => {
  const resolvedRoot = path.resolve(stateRoot)
  const resolvedPath = path.resolve(resolvedRoot, ...segments)
  if (resolvedPath !== resolvedRoot && !resolvedPath.startsWith(`${resolvedRoot}${path.sep}`)) {
    throw new Error(`path escapes the state root: ${resolvedPath}`)
  }

  return resolvedPath
}

export const getNamespacePath = (stateRoot, namespace) => (
  safeJoinWithinRoot(stateRoot, "namespaces", `${normalizeSegment(namespace, "namespace")}.json`)
)

export const getPackageRoot = (stateRoot, packageName) => {
  const { scope, name } = parsePackageName(packageName)
  return safeJoinWithinRoot(stateRoot, "packages", scope, name)
}

export const getPackageMetadataPath = (stateRoot, packageName) => (
  safeJoinWithinRoot(getPackageRoot(stateRoot, packageName), "package.json")
)

export const getVersionRoot = (stateRoot, packageName, version) => (
  safeJoinWithinRoot(getPackageRoot(stateRoot, packageName), "versions", normalizeSegment(version, "version"))
)

export const getBuildSubmissionRoot = (stateRoot, submissionId) => (
  safeJoinWithinRoot(stateRoot, "build-submissions", normalizeSegment(submissionId, "submissionId"))
)

export const getBuildSubmissionSourceBundlePath = (stateRoot, submissionId) => (
  safeJoinWithinRoot(getBuildSubmissionRoot(stateRoot, submissionId), "source-bundle.tar.gz")
)

export const getVersionRecordPath = (stateRoot, packageName, version, recordName) => (
  safeJoinWithinRoot(getVersionRoot(stateRoot, packageName, version), `${normalizeSegment(recordName, "recordName")}.json`)
)

export const getVersionSourceSnapshotRoot = (stateRoot, packageName, version) => (
  safeJoinWithinRoot(getVersionRoot(stateRoot, packageName, version), "source-snapshot")
)

export const getVersionSourceBundlePath = (stateRoot, packageName, version) => (
  safeJoinWithinRoot(getVersionRoot(stateRoot, packageName, version), "source-bundle.tar.gz")
)

export const getVersionBuildPath = (stateRoot, packageName, version, targetSystem) => (
  safeJoinWithinRoot(getVersionRoot(stateRoot, packageName, version), "builds", `${normalizeSegment(targetSystem, "targetSystem")}.json`)
)

export const getVersionArtifactPath = (stateRoot, packageName, version, targetSystem) => (
  safeJoinWithinRoot(getVersionRoot(stateRoot, packageName, version), "artifacts", `${normalizeSegment(targetSystem, "targetSystem")}.json`)
)

export const getVersionValidationPath = (stateRoot, packageName, version, hostSystem) => (
  safeJoinWithinRoot(getVersionRoot(stateRoot, packageName, version), "validations", `${normalizeSegment(hostSystem, "hostSystem")}.json`)
)

export const getVersionReleasePath = (stateRoot, packageName, version) => (
  safeJoinWithinRoot(getVersionRoot(stateRoot, packageName, version), "release.json")
)

export const getVersionYankPath = (stateRoot, packageName, version) => (
  safeJoinWithinRoot(getVersionRoot(stateRoot, packageName, version), "yank.json")
)

export const getGuestArtifactPath = ({
  stateRoot,
  guestArchitecture,
  bootBase,
  artifactDigest,
}) => safeJoinWithinRoot(
  stateRoot,
  "guest-artifacts",
  normalizeSegment(guestArchitecture, "guestArchitecture"),
  normalizeSegment(bootBase, "bootBase"),
  `${normalizeSegment(artifactDigest, "artifactDigest").replaceAll(":", "-")}.json`
)
