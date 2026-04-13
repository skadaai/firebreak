import { mkdirSync, readFileSync } from "node:fs"
import path from "node:path"

import { Database } from "bun:sqlite"

import {
  validateHostValidationRecord,
  validatePackageBuildRecord,
  validateReleaseRecord,
} from "../../../platform/contracts/lib/build-records.js"
import {
  validatePackageVersionRecord,
  validatePublicationRecord,
  validateSourceRecord,
} from "../../../platform/contracts/lib/publication-records.js"
import type { PublicationPreparation } from "./publication-preparation"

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

    CREATE INDEX IF NOT EXISTS idx_package_versions_package_name
      ON package_versions (package_name);

    CREATE INDEX IF NOT EXISTS idx_release_records_package_name_status_channel
      ON release_records (package_name, status, channel);
  `)
}

const serializeRecord = (record: unknown): string => JSON.stringify(record)

export const readPreparedPublicationFile = (filePath: string): PublicationPreparation => (
  JSON.parse(readFileSync(filePath, "utf8")) as PublicationPreparation
)

export const submitPreparedPublication = (
  preparedPublication: PublicationPreparation,
  author: string,
  authorKeyId: string,
  authorSignature: string,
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
    authorSignature: {
      keyId: authorKeyId,
      signature: authorSignature,
    },
  })

  return {
    packageVersionRecord,
    sourceRecord,
    publicationRecord,
  }
}

export const openRegistryStateStore = (stateRoot: string) => {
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

  const listPackageVersionsStatement = db.query<{ version: string }, [string]>(`
    SELECT version
    FROM package_versions
    WHERE package_name = ?
    ORDER BY version DESC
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

  const requirePackageName = (value: string | undefined, label: string): string => {
    if (!value) {
      throw new Error(`${label} package name is missing`)
    }

    return value
  }

  return {
    close() {
      db.close()
    },

    persistPreparedPublication(submittedPublication: SubmittedPublication) {
      persistPublicationTransaction(submittedPublication)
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

    listPackageVersions(packageName: string) {
      return listPackageVersionsStatement.all(packageName).map((row) => row.version)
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
  }
}
