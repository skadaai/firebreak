import fs from "node:fs"

import {
  getGuestArtifactPath,
  getNamespacePath,
  getVersionRecordPath,
  getVersionArtifactPath,
  getVersionBuildPath,
  getVersionReleasePath,
  getVersionSourceSnapshotRoot,
  getVersionValidationPath,
  verifyRecordSignature,
  validateGuestArtifactRecord,
  validateHostValidationRecord,
  validatePackageBuildRecord,
  validatePublicArtifactRecord,
  validateReleaseRecord,
} from "../../../platform/contracts/index.js"
import {
  ensureDirectory,
  pathExists,
  readJsonFile,
  writeJsonFile,
} from "./fs-utils.js"

const requirePublication = ({ stateRoot, packageName, version }) => {
  const publicationPath = getVersionRecordPath(stateRoot, packageName, version, "publication")
  if (!pathExists(publicationPath)) {
    throw new Error(`unknown published package version: ${packageName}@${version}`)
  }

  const publicationRecord = readJsonFile(publicationPath)
  const [scope] = packageName.split("/")
  const namespaceRecord = readJsonFile(getNamespacePath(stateRoot, scope))
  const publicationPayload = {
    package: publicationRecord.package,
    version: publicationRecord.version,
    author: publicationRecord.author,
    submittedAt: publicationRecord.submittedAt,
    channel: publicationRecord.channel,
    sourceDigest: publicationRecord.sourceDigest,
    manifestDigest: publicationRecord.manifestDigest,
    systems: publicationRecord.systems,
    hostSystems: publicationRecord.hostSystems,
    requiredCapabilities: publicationRecord.requiredCapabilities,
  }

  if (!verifyRecordSignature({
    value: publicationPayload,
    publicKey: namespaceRecord.publicKey,
    signature: publicationRecord.authorSignature.signature,
  })) {
    throw new Error(`invalid author signature for published package version: ${packageName}@${version}`)
  }

  return publicationRecord
}

const requirePackageVersionState = ({ stateRoot, packageName, version }) => {
  const packageVersionPath = getVersionRecordPath(stateRoot, packageName, version, "package-version")
  const sourcePath = getVersionRecordPath(stateRoot, packageName, version, "source")
  const sourceSnapshotPath = getVersionSourceSnapshotRoot(stateRoot, packageName, version)

  if (!pathExists(packageVersionPath) || !pathExists(sourcePath) || !pathExists(sourceSnapshotPath)) {
    throw new Error(`published package version is missing required source state: ${packageName}@${version}`)
  }

  return {
    packageVersionRecord: readJsonFile(packageVersionPath),
    sourceRecord: readJsonFile(sourcePath),
    sourceSnapshotPath,
  }
}

export const recordGuestArtifact = ({ stateRoot, record }) => {
  const guestArtifactRecord = validateGuestArtifactRecord(record)
  const artifactPath = getGuestArtifactPath({
    stateRoot,
    guestArchitecture: guestArtifactRecord.guestArchitecture,
    bootBase: guestArtifactRecord.bootBase,
    artifactDigest: guestArtifactRecord.artifactDigest,
  })

  writeJsonFile(artifactPath, guestArtifactRecord)
  return guestArtifactRecord
}

export const recordPackageBuild = ({ stateRoot, buildRecord, artifactRecord }) => {
  const normalizedBuildRecord = validatePackageBuildRecord(buildRecord)
  const normalizedArtifactRecord = validatePublicArtifactRecord(artifactRecord)

  const publicationRecord = requirePublication({
    stateRoot,
    packageName: normalizedBuildRecord.package,
    version: normalizedBuildRecord.version,
  })

  if (normalizedBuildRecord.sourceDigest !== publicationRecord.sourceDigest) {
    throw new Error(
      `build source digest does not match published source digest for ${normalizedBuildRecord.package}@${normalizedBuildRecord.version}`
    )
  }

  if (normalizedArtifactRecord.package !== normalizedBuildRecord.package
    || normalizedArtifactRecord.version !== normalizedBuildRecord.version
    || normalizedArtifactRecord.system !== normalizedBuildRecord.targetSystem
    || normalizedArtifactRecord.sourceDigest !== normalizedBuildRecord.sourceDigest) {
    throw new Error("public artifact record does not match the package build record")
  }

  writeJsonFile(
    getVersionBuildPath(
      stateRoot,
      normalizedBuildRecord.package,
      normalizedBuildRecord.version,
      normalizedBuildRecord.targetSystem
    ),
    normalizedBuildRecord
  )

  writeJsonFile(
    getVersionArtifactPath(
      stateRoot,
      normalizedArtifactRecord.package,
      normalizedArtifactRecord.version,
      normalizedArtifactRecord.system
    ),
    normalizedArtifactRecord
  )

  return {
    buildRecord: normalizedBuildRecord,
    artifactRecord: normalizedArtifactRecord,
  }
}

export const recordHostValidation = ({ stateRoot, record }) => {
  const normalizedRecord = validateHostValidationRecord(record)

  requirePublication({
    stateRoot,
    packageName: normalizedRecord.package,
    version: normalizedRecord.version,
  })

  writeJsonFile(
    getVersionValidationPath(
      stateRoot,
      normalizedRecord.package,
      normalizedRecord.version,
      normalizedRecord.hostSystem
    ),
    normalizedRecord
  )

  return normalizedRecord
}

export const readBuilderState = ({ stateRoot, packageName, version }) => {
  const publicationRecord = requirePublication({ stateRoot, packageName, version })
  const packageVersionState = requirePackageVersionState({ stateRoot, packageName, version })
  const buildRoot = getVersionBuildPath(stateRoot, packageName, version, "_bootstrap").replace(/\/_bootstrap\.json$/u, "")
  const artifactRoot = getVersionArtifactPath(stateRoot, packageName, version, "_bootstrap").replace(/\/_bootstrap\.json$/u, "")
  const validationRoot = getVersionValidationPath(stateRoot, packageName, version, "_bootstrap").replace(/\/_bootstrap\.json$/u, "")

  const buildRecords = {}
  if (pathExists(buildRoot)) {
    for (const entry of fs.readdirSync(buildRoot).sort()) {
      const targetSystem = entry.replace(/\.json$/u, "")
      buildRecords[targetSystem] = readJsonFile(getVersionBuildPath(stateRoot, packageName, version, targetSystem))
    }
  }

  const artifactRecords = {}
  if (pathExists(artifactRoot)) {
    for (const entry of fs.readdirSync(artifactRoot).sort()) {
      const targetSystem = entry.replace(/\.json$/u, "")
      artifactRecords[targetSystem] = readJsonFile(getVersionArtifactPath(stateRoot, packageName, version, targetSystem))
    }
  }

  const validationRecords = {}
  if (pathExists(validationRoot)) {
    for (const entry of fs.readdirSync(validationRoot).sort()) {
      const hostSystem = entry.replace(/\.json$/u, "")
      validationRecords[hostSystem] = readJsonFile(getVersionValidationPath(stateRoot, packageName, version, hostSystem))
    }
  }

  const releasePath = getVersionReleasePath(stateRoot, packageName, version)
  const releaseRecord = pathExists(releasePath) ? readJsonFile(releasePath) : null

  return {
    ...packageVersionState,
    publicationRecord,
    buildRecords,
    artifactRecords,
    validationRecords,
    releaseRecord,
  }
}

export const writeReleaseRecord = ({ stateRoot, record }) => {
  const normalizedRecord = validateReleaseRecord(record)
  ensureDirectory(getVersionReleasePath(stateRoot, normalizedRecord.package, normalizedRecord.version).replace(/\/release\.json$/u, ""))
  writeJsonFile(
    getVersionReleasePath(stateRoot, normalizedRecord.package, normalizedRecord.version),
    normalizedRecord
  )
  return normalizedRecord
}
