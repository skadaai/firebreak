import {
  expectEnum,
  expectNonEmptyString,
  expectOptionalString,
  expectPlainObject,
} from "./assertions.js"
import { normalizeDigest, normalizeSemverVersion } from "./publication-records.js"

const buildSubmissionStatuses = ["submitted", "running", "failed", "published"]

export const validateBuildSubmissionRecord = (value) => {
  expectPlainObject(value, "buildSubmissionRecord")

  const status = expectEnum(value.status, "buildSubmissionRecord.status", buildSubmissionStatuses)
  const claimedBy = expectOptionalString(value.claimedBy, "buildSubmissionRecord.claimedBy")
  const failureReason = expectOptionalString(value.failureReason, "buildSubmissionRecord.failureReason")

  if (status === "submitted") {
    if (claimedBy !== null) {
      throw new Error("buildSubmissionRecord.claimedBy must be absent while status is submitted")
    }
    if (failureReason !== null) {
      throw new Error("buildSubmissionRecord.failureReason must be absent while status is submitted")
    }
  }

  if (status === "running" && claimedBy === null) {
    throw new Error("buildSubmissionRecord.claimedBy is required while status is running")
  }

  if (status === "failed") {
    if (claimedBy === null) {
      throw new Error("buildSubmissionRecord.claimedBy is required while status is failed")
    }
    if (failureReason === null) {
      throw new Error("buildSubmissionRecord.failureReason is required while status is failed")
    }
  }

  if (status === "published" && claimedBy === null) {
    throw new Error("buildSubmissionRecord.claimedBy is required while status is published")
  }

  return {
    submissionId: expectNonEmptyString(value.submissionId, "buildSubmissionRecord.submissionId"),
    package: expectNonEmptyString(value.package, "buildSubmissionRecord.package"),
    version: normalizeSemverVersion(value.version, "buildSubmissionRecord.version"),
    sourceDigest: normalizeDigest(value.sourceDigest, "buildSubmissionRecord.sourceDigest"),
    sourceBundleDigest: normalizeDigest(value.sourceBundleDigest, "buildSubmissionRecord.sourceBundleDigest"),
    targetSystem: expectNonEmptyString(value.targetSystem, "buildSubmissionRecord.targetSystem"),
    status,
    submittedBy: expectNonEmptyString(value.submittedBy, "buildSubmissionRecord.submittedBy"),
    claimedBy,
    createdAt: expectNonEmptyString(value.createdAt, "buildSubmissionRecord.createdAt"),
    updatedAt: expectNonEmptyString(value.updatedAt, "buildSubmissionRecord.updatedAt"),
    failureReason,
  }
}
