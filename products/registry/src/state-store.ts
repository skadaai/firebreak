import { mkdirSync, readFileSync } from "node:fs"
import { randomUUID } from "node:crypto"
import path from "node:path"

import { Database } from "bun:sqlite"
import {
  getVersionSourceBundlePath,
} from "../../../platform/contracts/lib/registry-state-layout.js"
import { parsePackageReference } from "../../../platform/contracts/lib/package-refs.js"

import {
  validateHostValidationRecord,
  validatePackageBuildRecord,
  validateReleaseRecord,
} from "../../../platform/contracts/lib/build-records.js"
import { validateBuildSubmissionRecord } from "../../../platform/contracts/lib/build-submissions.js"
import {
  validatePackageVersionRecord,
  validatePublicationRecord,
  validateSourceRecord,
} from "../../../platform/contracts/lib/publication-records.js"
import type { PublicationPreparation } from "./publication-preparation"
import { buildSourceBundleFileFlakeRef } from "./source-bundle"
import { validateNamespaceRecord, type NamespaceRecord } from "./namespace-records"

export const resolveRegistryDatabasePath = (stateRoot: string): string => (
  path.join(path.resolve(stateRoot), "registry.sqlite")
)

type SubmittedPublication = {
  packageVersionRecord: ReturnType<typeof validatePackageVersionRecord>
  sourceRecord: ReturnType<typeof validateSourceRecord>
  publicationRecord: ReturnType<typeof validatePublicationRecord>
}

type PackageVersionRow = {
  record_json: string
}

type SourceRecordRow = {
  record_json: string
}

type PublicationRecordRow = {
  record_json: string
}

type BuildRecordRow = {
  record_json: string
}

type ValidationRecordRow = {
  record_json: string
}

type ReleaseRecordRow = {
  record_json: string
}

type PackageVersionListRow = {
  version: string
}

type ReleaseListRow = {
  package_name: string
  version: string
  record_json: string
}

type RecordListRow = {
  record_json: string
}

type NamespaceRecordRow = {
  record_json: string
}

type BuildSubmissionRow = {
  record_json: string
}

type InternalBuildSubmissionRow = {
  record_json: string
  prepared_publication_json: string
  source_bundle_path: string
}

type PendingBuildSubmissionRow = {
  submission_id: string
  record_json: string
  prepared_publication_json: string
  source_bundle_path: string
}

type BuildSubmission = ReturnType<typeof validateBuildSubmissionRecord>

const createSchema = (db: Database) => {
  db.exec(`
    PRAGMA journal_mode = WAL;

    CREATE TABLE IF NOT EXISTS package_versions (
      package_name TEXT NOT NULL,
      version TEXT NOT NULL,
      description TEXT NOT NULL,
      repository_url TEXT NOT NULL,
      record_json TEXT NOT NULL,
      PRIMARY KEY (package_name, version)
    );

    CREATE TABLE IF NOT EXISTS source_records (
      package_name TEXT NOT NULL,
      version TEXT NOT NULL,
      source_digest TEXT NOT NULL,
      manifest_digest TEXT NOT NULL,
      record_json TEXT NOT NULL,
      PRIMARY KEY (package_name, version)
    );

    CREATE TABLE IF NOT EXISTS publication_records (
      package_name TEXT NOT NULL,
      version TEXT NOT NULL,
      author TEXT NOT NULL,
      channel TEXT NOT NULL,
      submitted_at TEXT NOT NULL,
      source_digest TEXT NOT NULL,
      record_json TEXT NOT NULL,
      PRIMARY KEY (package_name, version)
    );

    CREATE TABLE IF NOT EXISTS package_build_records (
      package_name TEXT NOT NULL,
      version TEXT NOT NULL,
      target_system TEXT NOT NULL,
      status TEXT NOT NULL,
      source_digest TEXT NOT NULL,
      cache_publication_state TEXT NOT NULL,
      record_json TEXT NOT NULL,
      PRIMARY KEY (package_name, version, target_system)
    );

    CREATE TABLE IF NOT EXISTS host_validation_records (
      package_name TEXT NOT NULL,
      version TEXT NOT NULL,
      host_system TEXT NOT NULL,
      status TEXT NOT NULL,
      runtime_backend TEXT NOT NULL,
      record_json TEXT NOT NULL,
      PRIMARY KEY (package_name, version, host_system)
    );

    CREATE TABLE IF NOT EXISTS release_records (
      package_name TEXT NOT NULL,
      version TEXT NOT NULL,
      channel TEXT NOT NULL,
      status TEXT NOT NULL,
      source_digest TEXT,
      record_json TEXT NOT NULL,
      PRIMARY KEY (package_name, version)
    );

    CREATE TABLE IF NOT EXISTS namespace_records (
      namespace TEXT NOT NULL,
      owner_kind TEXT NOT NULL,
      owner_external_id TEXT NOT NULL,
      reserved INTEGER NOT NULL,
      record_json TEXT NOT NULL,
      PRIMARY KEY (namespace)
    );

    CREATE TABLE IF NOT EXISTS build_submission_records (
      submission_id TEXT NOT NULL,
      package_name TEXT NOT NULL,
      version TEXT NOT NULL,
      target_system TEXT NOT NULL,
      status TEXT NOT NULL,
      submitted_by TEXT NOT NULL,
      claimed_by TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      source_digest TEXT NOT NULL,
      source_bundle_digest TEXT NOT NULL,
      failure_reason TEXT,
      prepared_publication_json TEXT NOT NULL,
      source_bundle_path TEXT NOT NULL,
      record_json TEXT NOT NULL,
      PRIMARY KEY (submission_id)
    );

    CREATE INDEX IF NOT EXISTS idx_package_versions_package_name
      ON package_versions (package_name);

    CREATE INDEX IF NOT EXISTS idx_release_records_package_name_status_channel
      ON release_records (package_name, status, channel);

    CREATE INDEX IF NOT EXISTS idx_namespace_records_owner_external_id
      ON namespace_records (owner_external_id);

    CREATE INDEX IF NOT EXISTS idx_build_submission_records_status_created_at
      ON build_submission_records (status, created_at);
  `)
}

const serializeRecord = (record: unknown): string => JSON.stringify(record)

const semverPattern = /^(?<major>0|[1-9]\d*)\.(?<minor>0|[1-9]\d*)\.(?<patch>0|[1-9]\d*)(?:-(?<prerelease>[0-9A-Za-z.-]+))?$/u

const parseSemver = (value: string) => {
  const match = semverPattern.exec(value)
  if (!match) {
    throw new Error(`registry version is not supported for ordered resolution: ${value}`)
  }

  const groups = match.groups
  if (!groups) {
    throw new Error(`registry version is not supported for ordered resolution: ${value}`)
  }

  return {
    major: Number(groups.major),
    minor: Number(groups.minor),
    patch: Number(groups.patch),
    prerelease: groups.prerelease || null,
  }
}

const compareSemverIdentifiers = (left: string, right: string) => {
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

const compareSemver = (leftValue: string, rightValue: string) => {
  const left = parseSemver(leftValue)
  const right = parseSemver(rightValue)

  for (const field of ["major", "minor", "patch"] as const) {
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

const sortVersionsDescending = (versions: string[]) => [...versions].sort(compareSemver).reverse()

const namespaceRecordMatches = (left: NamespaceRecord, right: NamespaceRecord) => (
  left.namespace === right.namespace
  && left.owner.kind === right.owner.kind
  && left.owner.externalId === right.owner.externalId
  && left.reserved === right.reserved
)

const buildResolvedLaunch = ({
  stateRoot,
  packageName,
  version,
  releaseRecord,
}: {
  stateRoot: string
  packageName: string
  version: string
  releaseRecord: ReturnType<typeof validateReleaseRecord>
}) => {
  if (!releaseRecord.launch) {
    return null
  }

  const sourceBundlePath = getVersionSourceBundlePath(stateRoot, packageName, version)

  return {
    ...releaseRecord.launch,
    flakeRef: buildSourceBundleFileFlakeRef(sourceBundlePath),
    sourceBundlePath,
  }
}

export const readPreparedPublicationFile = (filePath: string): PublicationPreparation => (
  JSON.parse(readFileSync(filePath, "utf8")) as PublicationPreparation
)

const readPreparedPublicationFileFromJson = (value: string): PublicationPreparation => (
  JSON.parse(value) as PublicationPreparation
)

export const submitPreparedPublication = (
  preparedPublication: PublicationPreparation,
  author: string,
  authorKeyId: string | null,
  authorSignature: string | null,
  submittedAt: string,
): SubmittedPublication => {
  const packageVersionRecord = validatePackageVersionRecord(preparedPublication.packageVersionRecord)
  const sourceRecord = validateSourceRecord(preparedPublication.sourceRecord)
  const publicationRecord = validatePublicationRecord({
    package: packageVersionRecord.package,
    version: packageVersionRecord.version,
    author,
    submittedAt,
    channel: preparedPublication.publicationCandidate.channel,
    sourceDigest: sourceRecord.sourceDigest,
    manifestDigest: sourceRecord.manifestDigest,
    systems: preparedPublication.publicationCandidate.systems,
    hostSystems: preparedPublication.publicationCandidate.hostSystems,
    requiredCapabilities: preparedPublication.publicationCandidate.requiredCapabilities,
    authorSignature: authorKeyId && authorSignature
      ? {
          keyId: authorKeyId,
          signature: authorSignature,
        }
      : null,
  })

  return {
    packageVersionRecord,
    sourceRecord,
    publicationRecord,
  }
}

export const openRegistryStateStore = (
  stateRoot: string,
  options: {
    reservedNamespaces?: NamespaceRecord[]
  } = {},
) => {
  mkdirSync(path.resolve(stateRoot), { recursive: true })
  const db = new Database(resolveRegistryDatabasePath(stateRoot), {
    create: true,
    strict: true,
  })
  createSchema(db)

  const upsertPackageVersionStatement = db.prepare(`
    INSERT INTO package_versions (
      package_name,
      version,
      description,
      repository_url,
      record_json
    ) VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(package_name, version) DO UPDATE SET
      description = excluded.description,
      repository_url = excluded.repository_url,
      record_json = excluded.record_json
  `)

  const upsertSourceRecordStatement = db.prepare(`
    INSERT INTO source_records (
      package_name,
      version,
      source_digest,
      manifest_digest,
      record_json
    ) VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(package_name, version) DO UPDATE SET
      source_digest = excluded.source_digest,
      manifest_digest = excluded.manifest_digest,
      record_json = excluded.record_json
  `)

  const upsertPublicationRecordStatement = db.prepare(`
    INSERT INTO publication_records (
      package_name,
      version,
      author,
      channel,
      submitted_at,
      source_digest,
      record_json
    ) VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(package_name, version) DO UPDATE SET
      author = excluded.author,
      channel = excluded.channel,
      submitted_at = excluded.submitted_at,
      source_digest = excluded.source_digest,
      record_json = excluded.record_json
  `)

  const upsertBuildRecordStatement = db.prepare(`
    INSERT INTO package_build_records (
      package_name,
      version,
      target_system,
      status,
      source_digest,
      cache_publication_state,
      record_json
    ) VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(package_name, version, target_system) DO UPDATE SET
      status = excluded.status,
      source_digest = excluded.source_digest,
      cache_publication_state = excluded.cache_publication_state,
      record_json = excluded.record_json
  `)

  const upsertValidationRecordStatement = db.prepare(`
    INSERT INTO host_validation_records (
      package_name,
      version,
      host_system,
      status,
      runtime_backend,
      record_json
    ) VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(package_name, version, host_system) DO UPDATE SET
      status = excluded.status,
      runtime_backend = excluded.runtime_backend,
      record_json = excluded.record_json
  `)

  const upsertReleaseRecordStatement = db.prepare(`
    INSERT INTO release_records (
      package_name,
      version,
      channel,
      status,
      source_digest,
      record_json
    ) VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(package_name, version) DO UPDATE SET
      channel = excluded.channel,
      status = excluded.status,
      source_digest = excluded.source_digest,
      record_json = excluded.record_json
  `)

  const upsertNamespaceRecordStatement = db.prepare(`
    INSERT INTO namespace_records (
      namespace,
      owner_kind,
      owner_external_id,
      reserved,
      record_json
    ) VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(namespace) DO UPDATE SET
      owner_kind = excluded.owner_kind,
      owner_external_id = excluded.owner_external_id,
      reserved = excluded.reserved,
      record_json = excluded.record_json
  `)

  const insertBuildSubmissionStatement = db.prepare(`
    INSERT INTO build_submission_records (
      submission_id,
      package_name,
      version,
      target_system,
      status,
      submitted_by,
      claimed_by,
      created_at,
      updated_at,
      source_digest,
      source_bundle_digest,
      failure_reason,
      prepared_publication_json,
      source_bundle_path,
      record_json
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `)

  const updateBuildSubmissionStatement = db.prepare(`
    UPDATE build_submission_records
    SET
      status = ?,
      claimed_by = ?,
      updated_at = ?,
      failure_reason = ?,
      record_json = ?
    WHERE submission_id = ?
  `)

  const persistPublicationTransaction = db.transaction((submittedPublication: SubmittedPublication) => {
    const packageVersionPackageName = requirePackageName(
      submittedPublication.packageVersionRecord.package,
      "package version record",
    )
    const sourceRecordPackageName = requirePackageName(
      submittedPublication.sourceRecord.package,
      "source record",
    )
    const publicationRecordPackageName = requirePackageName(
      submittedPublication.publicationRecord.package,
      "publication record",
    )
    upsertPackageVersionStatement.run(
      packageVersionPackageName,
      submittedPublication.packageVersionRecord.version,
      submittedPublication.packageVersionRecord.description,
      submittedPublication.packageVersionRecord.repositoryUrl,
      serializeRecord(submittedPublication.packageVersionRecord),
    )
    upsertSourceRecordStatement.run(
      sourceRecordPackageName,
      submittedPublication.sourceRecord.version,
      submittedPublication.sourceRecord.sourceDigest,
      submittedPublication.sourceRecord.manifestDigest,
      serializeRecord(submittedPublication.sourceRecord),
    )
    upsertPublicationRecordStatement.run(
      publicationRecordPackageName,
      submittedPublication.publicationRecord.version,
      submittedPublication.publicationRecord.author,
      submittedPublication.publicationRecord.channel,
      submittedPublication.publicationRecord.submittedAt,
      submittedPublication.publicationRecord.sourceDigest,
      serializeRecord(submittedPublication.publicationRecord),
    )
  })

  const getPackageVersionStatement = db.query<PackageVersionRow, [string, string]>(`
    SELECT record_json
    FROM package_versions
    WHERE package_name = ? AND version = ?
  `)

  const getSourceRecordStatement = db.query<SourceRecordRow, [string, string]>(`
    SELECT record_json
    FROM source_records
    WHERE package_name = ? AND version = ?
  `)

  const getPublicationRecordStatement = db.query<PublicationRecordRow, [string, string]>(`
    SELECT record_json
    FROM publication_records
    WHERE package_name = ? AND version = ?
  `)

  const listPackageVersionsStatement = db.query<PackageVersionListRow, [string]>(`
    SELECT version
    FROM package_versions
    WHERE package_name = ?
  `)

  const getBuildRecordStatement = db.query<BuildRecordRow, [string, string, string]>(`
    SELECT record_json
    FROM package_build_records
    WHERE package_name = ? AND version = ? AND target_system = ?
  `)

  const getValidationRecordStatement = db.query<ValidationRecordRow, [string, string, string]>(`
    SELECT record_json
    FROM host_validation_records
    WHERE package_name = ? AND version = ? AND host_system = ?
  `)

  const getReleaseRecordStatement = db.query<ReleaseRecordRow, [string, string]>(`
    SELECT record_json
    FROM release_records
    WHERE package_name = ? AND version = ?
  `)

  const getNamespaceRecordStatement = db.query<NamespaceRecordRow, [string]>(`
    SELECT record_json
    FROM namespace_records
    WHERE namespace = ?
  `)

  const getBuildSubmissionStatement = db.query<BuildSubmissionRow, [string]>(`
    SELECT record_json
    FROM build_submission_records
    WHERE submission_id = ?
  `)

  const getInternalBuildSubmissionStatement = db.query<InternalBuildSubmissionRow, [string]>(`
    SELECT record_json, prepared_publication_json, source_bundle_path
    FROM build_submission_records
    WHERE submission_id = ?
  `)

  const getPendingBuildSubmissionStatement = db.query<PendingBuildSubmissionRow, []>(`
    SELECT submission_id, record_json, prepared_publication_json, source_bundle_path
    FROM build_submission_records
    WHERE status = 'submitted'
    ORDER BY created_at ASC
    LIMIT 1
  `)

  const claimBuildSubmissionStatement = db.query<{ changes: number }, [string, string, string, string]>(`
    UPDATE build_submission_records
    SET status = 'running',
        claimed_by = ?,
        updated_at = ?,
        failure_reason = NULL,
        record_json = ?
    WHERE submission_id = ?
      AND status = 'submitted'
  `)

  const listPublishedStableReleaseRecordsStatement = db.query<ReleaseListRow, []>(`
    SELECT package_name, version, record_json
    FROM release_records
    WHERE status = 'published' AND channel = 'stable'
  `)

  const listBuildRecordsByVersionStatement = db.query<RecordListRow, [string, string]>(`
    SELECT record_json
    FROM package_build_records
    WHERE package_name = ? AND version = ?
  `)

  const listValidationRecordsByVersionStatement = db.query<RecordListRow, [string, string]>(`
    SELECT record_json
    FROM host_validation_records
    WHERE package_name = ? AND version = ?
  `)

  const listNamespaceRecordsStatement = db.query<RecordListRow, []>(`
    SELECT record_json
    FROM namespace_records
    ORDER BY namespace ASC
  `)

  const requirePackageName = (value: string | undefined, label: string): string => {
    if (!value) {
      throw new Error(`${label} package name is missing`)
    }

    return value
  }

  const persistBuildSubmission = ({
    submission,
    preparedPublication,
    sourceBundlePath,
  }: {
    submission: BuildSubmission
    preparedPublication: PublicationPreparation
    sourceBundlePath: string
  }) => {
    insertBuildSubmissionStatement.run(
      submission.submissionId,
      requirePackageName(submission.package, "build submission"),
      submission.version,
      submission.targetSystem,
      submission.status,
      submission.submittedBy,
      submission.claimedBy,
      submission.createdAt,
      submission.updatedAt,
      submission.sourceDigest,
      submission.sourceBundleDigest,
      submission.failureReason,
      serializeRecord(preparedPublication),
      sourceBundlePath,
      serializeRecord(submission),
    )
  }

  const assertBuildSubmissionTransition = ({
    current,
    nextStatus,
    failureReason,
  }: {
    current: BuildSubmission
    nextStatus: "running" | "failed" | "published"
    failureReason: string | null
  }) => {
    if (nextStatus === "running") {
      if (current.status !== "submitted") {
        throw new Error(`cannot claim build submission from status ${current.status}`)
      }
      return
    }

    if (current.status === nextStatus) {
      return
    }

    if (current.status !== "running") {
      throw new Error(`cannot transition build submission from ${current.status} to ${nextStatus}`)
    }

    if (!current.claimedBy) {
      throw new Error(`cannot transition build submission from ${current.status} without claimedBy`)
    }

    if (nextStatus === "failed" && !failureReason) {
      throw new Error("failed build submissions require a failureReason")
    }
  }

  const claimNextBuildSubmissionTransaction = db.transaction((claimedBy: string, updatedAt: string) => {
    while (true) {
      const pendingRow = getPendingBuildSubmissionStatement.get()
      if (!pendingRow) {
        return null
      }

      const currentSubmission = validateBuildSubmissionRecord(JSON.parse(pendingRow.record_json))
      assertBuildSubmissionTransition({
        current: currentSubmission,
        nextStatus: "running",
        failureReason: null,
      })
      const runningSubmission = validateBuildSubmissionRecord({
        ...currentSubmission,
        status: "running",
        claimedBy,
        updatedAt,
      })

      const result = claimBuildSubmissionStatement.run(
        requirePackageName(runningSubmission.claimedBy ?? undefined, "running build submission claimedBy"),
        runningSubmission.updatedAt,
        serializeRecord(runningSubmission),
        runningSubmission.submissionId,
      )
      if (result.changes === 0) {
        continue
      }

      return {
        submission: runningSubmission,
        preparedPublication: readPreparedPublicationFileFromJson(pendingRow.prepared_publication_json),
        sourceBundlePath: pendingRow.source_bundle_path,
      }
    }
  })

  const updateBuildSubmissionStatus = ({
    current,
    status,
    updatedAt,
    failureReason,
  }: {
    current: BuildSubmission
    status: "failed" | "published"
    updatedAt: string
    failureReason: string | null
  }) => {
    assertBuildSubmissionTransition({
      current,
      nextStatus: status,
      failureReason,
    })

    const nextSubmission = validateBuildSubmissionRecord({
      ...current,
      status,
      updatedAt,
      failureReason,
    })

    updateBuildSubmissionStatement.run(
      nextSubmission.status,
      nextSubmission.claimedBy,
      nextSubmission.updatedAt,
      nextSubmission.failureReason,
      serializeRecord(nextSubmission),
      nextSubmission.submissionId,
    )

    return nextSubmission
  }

  const initializeReservedNamespace = (record: NamespaceRecord) => {
    const current = getNamespaceRecordStatement.get(record.namespace)
    if (!current) {
      upsertNamespaceRecordStatement.run(
        record.namespace,
        record.owner.kind,
        record.owner.externalId,
        record.reserved ? 1 : 0,
        serializeRecord(record),
      )
      return
    }

    const currentRecord = validateNamespaceRecord(JSON.parse(current.record_json))
    if (!namespaceRecordMatches(currentRecord, record)) {
      throw new Error(`reserved namespace configuration does not match stored namespace: ${record.namespace}`)
    }
  }

  for (const reservedNamespace of options.reservedNamespaces ?? []) {
    initializeReservedNamespace(reservedNamespace)
  }

  return {
    close() {
      db.close()
    },

    persistPreparedPublication(submittedPublication: SubmittedPublication) {
      persistPublicationTransaction(submittedPublication)
    },

    enqueueBuildSubmission({
      submissionId = randomUUID(),
      preparedPublication,
      targetSystem,
      submittedBy,
      sourceBundleDigest,
      sourceBundlePath,
      createdAt = new Date().toISOString(),
    }: {
      submissionId?: string
      preparedPublication: PublicationPreparation
      targetSystem: string
      submittedBy: string
      sourceBundleDigest: string
      sourceBundlePath: string
      createdAt?: string
    }) {
      const submission = validateBuildSubmissionRecord({
        submissionId,
        package: requirePackageName(preparedPublication.packageVersionRecord.package, "prepared publication"),
        version: preparedPublication.packageVersionRecord.version,
        sourceDigest: preparedPublication.sourceRecord.sourceDigest,
        sourceBundleDigest,
        targetSystem,
        status: "submitted",
        submittedBy,
        claimedBy: null,
        createdAt,
        updatedAt: createdAt,
        failureReason: null,
      })

      persistBuildSubmission({
        submission,
        preparedPublication,
        sourceBundlePath,
      })
      return submission
    },

    getBuildSubmission(submissionId: string) {
      const row = getBuildSubmissionStatement.get(submissionId)
      return row ? validateBuildSubmissionRecord(JSON.parse(row.record_json)) : null
    },

    getBuildSubmissionMaterials(submissionId: string) {
      const row = getInternalBuildSubmissionStatement.get(submissionId)
      if (!row) {
        return null
      }

      return {
        submission: validateBuildSubmissionRecord(JSON.parse(row.record_json)),
        preparedPublication: readPreparedPublicationFileFromJson(row.prepared_publication_json),
        sourceBundlePath: row.source_bundle_path,
      }
    },

    claimNextBuildSubmission(claimedBy: string, updatedAt = new Date().toISOString()) {
      return claimNextBuildSubmissionTransaction(claimedBy, updatedAt)
    },

    markBuildSubmissionFailed(submissionId: string, failureReason: string, updatedAt = new Date().toISOString()) {
      const row = getBuildSubmissionStatement.get(submissionId)
      if (!row) {
        throw new Error(`unknown build submission: ${submissionId}`)
      }

      return updateBuildSubmissionStatus({
        current: validateBuildSubmissionRecord(JSON.parse(row.record_json)),
        status: "failed",
        updatedAt,
        failureReason,
      })
    },

    markBuildSubmissionPublished(submissionId: string, updatedAt = new Date().toISOString()) {
      const row = getBuildSubmissionStatement.get(submissionId)
      if (!row) {
        throw new Error(`unknown build submission: ${submissionId}`)
      }

      return updateBuildSubmissionStatus({
        current: validateBuildSubmissionRecord(JSON.parse(row.record_json)),
        status: "published",
        updatedAt,
        failureReason: null,
      })
    },

    getPackageVersion(packageName: string, version: string) {
      const row = getPackageVersionStatement.get(packageName, version)
      return row ? validatePackageVersionRecord(JSON.parse(row.record_json)) : null
    },

    getSourceRecord(packageName: string, version: string) {
      const row = getSourceRecordStatement.get(packageName, version)
      return row ? validateSourceRecord(JSON.parse(row.record_json)) : null
    },

    getPublicationRecord(packageName: string, version: string) {
      const row = getPublicationRecordStatement.get(packageName, version)
      return row ? validatePublicationRecord(JSON.parse(row.record_json)) : null
    },

    upsertNamespaceRecord(record: unknown) {
      const normalizedRecord = validateNamespaceRecord(record)
      const current = getNamespaceRecordStatement.get(normalizedRecord.namespace)
      if (current) {
        const currentRecord = validateNamespaceRecord(JSON.parse(current.record_json))
        if (currentRecord.reserved && !namespaceRecordMatches(currentRecord, normalizedRecord)) {
          throw new Error(`reserved namespace cannot be changed: ${normalizedRecord.namespace}`)
        }
      }

      upsertNamespaceRecordStatement.run(
        normalizedRecord.namespace,
        normalizedRecord.owner.kind,
        normalizedRecord.owner.externalId,
        normalizedRecord.reserved ? 1 : 0,
        serializeRecord(normalizedRecord),
      )
      return normalizedRecord
    },

    getNamespaceRecord(namespace: string) {
      const row = getNamespaceRecordStatement.get(namespace)
      return row ? validateNamespaceRecord(JSON.parse(row.record_json)) : null
    },

    listNamespaceRecords() {
      return listNamespaceRecordsStatement.all()
        .map((row) => validateNamespaceRecord(JSON.parse(row.record_json)))
    },

    listPackageVersions(packageName: string) {
      return sortVersionsDescending(listPackageVersionsStatement.all(packageName).map((row) => row.version))
    },

    upsertBuildRecord(record: unknown) {
      const normalizedRecord = validatePackageBuildRecord(record)
      const packageName = requirePackageName(normalizedRecord.package, "build record")
      upsertBuildRecordStatement.run(
        packageName,
        normalizedRecord.version,
        normalizedRecord.targetSystem,
        normalizedRecord.status,
        normalizedRecord.sourceDigest,
        normalizedRecord.cachePublicationState,
        serializeRecord(normalizedRecord),
      )
      return normalizedRecord
    },

    getBuildRecord(packageName: string, version: string, targetSystem: string) {
      const row = getBuildRecordStatement.get(packageName, version, targetSystem)
      return row ? validatePackageBuildRecord(JSON.parse(row.record_json)) : null
    },

    listBuildRecords(packageName: string, version: string) {
      return listBuildRecordsByVersionStatement.all(packageName, version)
        .map((row) => validatePackageBuildRecord(JSON.parse(row.record_json)))
    },

    upsertValidationRecord(record: unknown) {
      const normalizedRecord = validateHostValidationRecord(record)
      const packageName = requirePackageName(normalizedRecord.package, "validation record")
      upsertValidationRecordStatement.run(
        packageName,
        normalizedRecord.version,
        normalizedRecord.hostSystem,
        normalizedRecord.status,
        normalizedRecord.runtimeBackend,
        serializeRecord(normalizedRecord),
      )
      return normalizedRecord
    },

    getValidationRecord(packageName: string, version: string, hostSystem: string) {
      const row = getValidationRecordStatement.get(packageName, version, hostSystem)
      return row ? validateHostValidationRecord(JSON.parse(row.record_json)) : null
    },

    upsertReleaseRecord(record: unknown) {
      const normalizedRecord = validateReleaseRecord(record)
      const packageName = requirePackageName(normalizedRecord.package, "release record")
      upsertReleaseRecordStatement.run(
        packageName,
        normalizedRecord.version,
        normalizedRecord.channel,
        normalizedRecord.status,
        normalizedRecord.sourceDigest,
        serializeRecord(normalizedRecord),
      )
      return normalizedRecord
    },

    getReleaseRecord(packageName: string, version: string) {
      const row = getReleaseRecordStatement.get(packageName, version)
      return row ? validateReleaseRecord(JSON.parse(row.record_json)) : null
    },

    listCatalogReleases(reference: string | null = null) {
      const publishedStableRows = listPublishedStableReleaseRecordsStatement.all()
      const latestByPackage = new Map<string, { version: string, releaseRecord: ReturnType<typeof validateReleaseRecord> }>()

      for (const row of publishedStableRows) {
        const releaseRecord = validateReleaseRecord(JSON.parse(row.record_json))
        const current = latestByPackage.get(row.package_name)
        if (!current || compareSemver(row.version, current.version) > 0) {
          latestByPackage.set(row.package_name, {
            version: row.version,
            releaseRecord,
          })
        }
      }

      if (!reference) {
        return [...latestByPackage.entries()]
          .sort(([left], [right]) => left.localeCompare(right))
          .map(([packageName, entry]) => {
            const resolvedLaunch = buildResolvedLaunch({
              stateRoot: path.resolve(stateRoot),
              packageName,
              version: entry.version,
              releaseRecord: entry.releaseRecord,
            })

            return {
              package: packageName,
              version: entry.version,
              description: resolvedLaunch?.description ?? "",
              flakeRef: resolvedLaunch?.flakeRef ?? "",
              packageName: resolvedLaunch?.packageName ?? "",
              sourceBundlePath: resolvedLaunch?.sourceBundlePath ?? null,
              sourceBundleDigest: entry.releaseRecord.sourceBundleDigest,
              deprecation: entry.releaseRecord.deprecation,
            }
          })
      }

      const parsedReference = parsePackageReference(reference)
      const packageName = requirePackageName(parsedReference.package, "catalog release reference")
      const releaseRecord = parsedReference.version
        ? this.getReleaseRecord(packageName, parsedReference.version)
        : latestByPackage.get(packageName)?.releaseRecord ?? null

      if (!releaseRecord || releaseRecord.status !== "published") {
        return []
      }

      const version = parsedReference.version
        ?? latestByPackage.get(packageName)?.version
        ?? releaseRecord.version

      if (!releaseRecord.launch) {
        return []
      }

      const resolvedLaunch = buildResolvedLaunch({
        stateRoot: path.resolve(stateRoot),
        packageName,
        version,
        releaseRecord,
      })

      return [{
        package: releaseRecord.package,
        version,
        description: resolvedLaunch?.description ?? "",
        flakeRef: resolvedLaunch?.flakeRef ?? "",
        packageName: resolvedLaunch?.packageName ?? "",
        sourceBundlePath: resolvedLaunch?.sourceBundlePath ?? null,
        sourceBundleDigest: releaseRecord.sourceBundleDigest,
        deprecation: releaseRecord.deprecation,
      }]
    },

    inspectPackage(reference: string) {
      const parsedReference = parsePackageReference(reference)
      const packageName = requirePackageName(parsedReference.package, "inspect package reference")
      const versions = this.listPackageVersions(packageName)
      if (versions.length === 0) {
        return null
      }

      const effectiveVersion = parsedReference.version ?? versions[0]!
      const releaseRecord = this.getReleaseRecord(packageName, effectiveVersion)

      return {
        package: packageName,
        version: effectiveVersion,
        versions,
        packageVersionRecord: this.getPackageVersion(packageName, effectiveVersion),
        sourceRecord: this.getSourceRecord(packageName, effectiveVersion),
        publicationRecord: this.getPublicationRecord(packageName, effectiveVersion),
        releaseRecord,
        resolvedLaunch: releaseRecord ? buildResolvedLaunch({
          stateRoot: path.resolve(stateRoot),
          packageName,
          version: effectiveVersion,
          releaseRecord,
        }) : null,
        buildRecords: listBuildRecordsByVersionStatement.all(packageName, effectiveVersion)
          .map((row) => validatePackageBuildRecord(JSON.parse(row.record_json))),
        validationRecords: listValidationRecordsByVersionStatement.all(packageName, effectiveVersion)
          .map((row) => validateHostValidationRecord(JSON.parse(row.record_json))),
      }
    },
  }
}
