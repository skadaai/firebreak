import path from "node:path"

export const getNamespacePath = (stateRoot, namespace) => path.join(stateRoot, "namespaces", `${namespace}.json`)

export const getPackageRoot = (stateRoot, packageName) => {
  const [scope, name] = packageName.split("/")
  return path.join(stateRoot, "packages", scope, name)
}

export const getPackageMetadataPath = (stateRoot, packageName) => (
  path.join(getPackageRoot(stateRoot, packageName), "package.json")
)

export const getVersionRoot = (stateRoot, packageName, version) => (
  path.join(getPackageRoot(stateRoot, packageName), "versions", version)
)

export const getBuildSubmissionRoot = (stateRoot, submissionId) => (
  path.join(path.resolve(stateRoot), "build-submissions", submissionId)
)

export const getBuildSubmissionSourceBundlePath = (stateRoot, submissionId) => (
  path.join(getBuildSubmissionRoot(stateRoot, submissionId), "source-bundle.tar.gz")
)

export const getVersionRecordPath = (stateRoot, packageName, version, recordName) => (
  path.join(getVersionRoot(stateRoot, packageName, version), `${recordName}.json`)
)

export const getVersionSourceSnapshotRoot = (stateRoot, packageName, version) => (
  path.join(getVersionRoot(stateRoot, packageName, version), "source-snapshot")
)

export const getVersionSourceBundlePath = (stateRoot, packageName, version) => (
  path.join(getVersionRoot(stateRoot, packageName, version), "source-bundle.tar.gz")
)

export const getVersionBuildPath = (stateRoot, packageName, version, targetSystem) => (
  path.join(getVersionRoot(stateRoot, packageName, version), "builds", `${targetSystem}.json`)
)

export const getVersionArtifactPath = (stateRoot, packageName, version, targetSystem) => (
  path.join(getVersionRoot(stateRoot, packageName, version), "artifacts", `${targetSystem}.json`)
)

export const getVersionValidationPath = (stateRoot, packageName, version, hostSystem) => (
  path.join(getVersionRoot(stateRoot, packageName, version), "validations", `${hostSystem}.json`)
)

export const getVersionReleasePath = (stateRoot, packageName, version) => (
  path.join(getVersionRoot(stateRoot, packageName, version), "release.json")
)

export const getVersionYankPath = (stateRoot, packageName, version) => (
  path.join(getVersionRoot(stateRoot, packageName, version), "yank.json")
)

export const getGuestArtifactPath = ({
  stateRoot,
  guestArchitecture,
  bootBase,
  artifactDigest,
}) => path.join(
  stateRoot,
  "guest-artifacts",
  guestArchitecture,
  bootBase,
  `${artifactDigest.replace(":", "-")}.json`
)
