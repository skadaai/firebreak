import {
  expectEnum,
  expectNonEmptyString,
  expectOptionalString,
  expectPlainObject,
} from "./assertions.js"
import { normalizeDigest } from "./publication-records.js"

const buildSubmissionStatuses = ["submitted", "running", "failed", "published"]

export const validateBuildSubmissionRecord = (value) => {
  expectPlainObject(value, "buildSubmissionRecord")

  return {
    submissionId: expectNonEmptyString(value.submissionId, "buildSubmissionRecord.submissionId"),
    package: expectNonEmptyString(value.package, "buildSubmissionRecord.package"),
    version: expectNonEmptyString(value.version, "buildSubmissionRecord.version"),
    sourceDigest: normalizeDigest(value.sourceDigest, "buildSubmissionRecord.sourceDigest"),
    sourceBundleDigest: normalizeDigest(value.sourceBundleDigest, "buildSubmissionRecord.sourceBundleDigest"),
    targetSystem: expectNonEmptyString(value.targetSystem, "buildSubmissionRecord.targetSystem"),
    status: expectEnum(value.status, "buildSubmissionRecord.status", buildSubmissionStatuses),
    submittedBy: expectNonEmptyString(value.submittedBy, "buildSubmissionRecord.submittedBy"),
    claimedBy: expectOptionalString(value.claimedBy, "buildSubmissionRecord.claimedBy"),
    createdAt: expectNonEmptyString(value.createdAt, "buildSubmissionRecord.createdAt"),
    updatedAt: expectNonEmptyString(value.updatedAt, "buildSubmissionRecord.updatedAt"),
    failureReason: expectOptionalString(value.failureReason, "buildSubmissionRecord.failureReason"),
  }
}
