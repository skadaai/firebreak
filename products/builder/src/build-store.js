import fs from "node:fs"

import {
  getGuestArtifactPath,
  getVersionArtifactPath,
  getVersionBuildPath,
  getVersionRecordPath,
  getVersionReleasePath,
  getVersionValidationPath,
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

  return readJsonFile(publicationPath)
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

  requirePublication({
    stateRoot,
    packageName: normalizedBuildRecord.package,
    version: normalizedBuildRecord.version,
  })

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
  const buildRoot = getVersionBuildPath(stateRoot, packageName, version, "_bootstrap").replace(/\/_bootstrap\.json$/u, "")
  const validationRoot = getVersionValidationPath(stateRoot, packageName, version, "_bootstrap").replace(/\/_bootstrap\.json$/u, "")

  const buildRecords = {}
  if (pathExists(buildRoot)) {
    for (const entry of fs.readdirSync(buildRoot).sort()) {
      const targetSystem = entry.replace(/\.json$/u, "")
      buildRecords[targetSystem] = readJsonFile(getVersionBuildPath(stateRoot, packageName, version, targetSystem))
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
    publicationRecord,
    buildRecords,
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
