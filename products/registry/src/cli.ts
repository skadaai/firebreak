import path from "node:path"
import { readFileSync } from "node:fs"

import {
  validateHostValidationRecord,
  validatePackageBuildRecord,
  validateReleaseRecord,
} from "../../../platform/contracts/lib/build-records.js"
import { loadRegistryConfig } from "./config"
import { createRegistryApp } from "./http/app"
import { validateNamespaceRecord } from "./namespace-records"
import { preparePublication } from "./publication-preparation"
import { publishLocalRelease, validateLocalBuildResult } from "./release-publication"
import { registryServiceInfo } from "./service-info"
import {
  openRegistryStateStore,
  readPreparedPublicationFile,
  resolveRegistryDatabasePath,
  submitPreparedPublication,
} from "./state-store"
import { writePreparedPublicationSourceBundle } from "./source-bundle"

type RegistryIo = {
  stdout: (line: string) => void
  stderr: (line: string) => void
}

type RegistryCommand =
  | { kind: "doctor" }
  | {
      kind: "prepare-publication"
      packageRoot: string
      version: string
      repositoryUrl: string
      commit: string
      systems: string[]
      hostSystems: string[]
    }
  | {
      kind: "submit-publication"
      publicationPath: string
      author: string
      authorKeyId: string
      authorSignature: string
      submittedAt: string | null
    }
  | {
      kind: "record-build"
      recordPath: string
    }
  | {
      kind: "record-validation"
      recordPath: string
    }
  | {
      kind: "record-release"
      recordPath: string
    }
  | {
      kind: "record-namespace"
      recordPath: string
    }
  | {
      kind: "publish-local-release"
      publicationPath: string
      buildResultPath: string
    }
  | {
      kind: "bundle-publication-source"
      publicationPath: string
      outputPath: string
    }
  | {
      kind: "catalog-releases"
      reference: string | null
    }
  | {
      kind: "versions"
      packageName: string
    }
  | {
      kind: "inspect"
      reference: string
    }
  | {
      kind: "build-submission"
      submissionId: string
    }
  | { kind: "serve" }

const usage = [
  "usage:",
  "  firebreak-registry doctor",
  "  firebreak-registry serve",
  "  firebreak-registry prepare-publication <path> --version <version> --repository-url <https-url> --commit <commit> --system <system> [--system <system> ...] --host-system <system> [--host-system <system> ...]",
  "  firebreak-registry submit-publication <prepared-publication.json> --author <author> --author-key-id <key-id> --author-signature <signature> [--submitted-at <iso8601>]",
  "  firebreak-registry record-build <build-record.json>",
  "  firebreak-registry record-validation <validation-record.json>",
  "  firebreak-registry record-release <release-record.json>",
  "  firebreak-registry record-namespace <namespace-record.json>",
  "  firebreak-registry bundle-publication-source <prepared-publication.json> <output.tar.gz>",
  "  firebreak-registry publish-local-release <prepared-publication.json> <build-result.json>",
  "  firebreak-registry catalog-releases [scope/name|scope/name@version]",
  "  firebreak-registry versions <scope/name>",
  "  firebreak-registry inspect <scope/name|scope/name@version>",
  "  firebreak-registry build-submission <submission-id>",
].join("\n")

const defaultIo: RegistryIo = {
  stdout: (line) => process.stdout.write(`${line}\n`),
  stderr: (line) => process.stderr.write(`${line}\n`),
}

const readJsonFile = (filePath: string): unknown => JSON.parse(readFileSync(filePath, "utf8"))

export const parseRegistryCommand = (argv: readonly string[]): RegistryCommand => {
  const [subcommand, ...rest] = argv

  switch (subcommand) {
    case "doctor":
      if (rest.length > 0) {
        throw new Error(usage)
      }
      return { kind: "doctor" }
    case "prepare-publication": {
      const mutableArgs = [...rest]
      const packageRoot = mutableArgs.shift()

      if (!packageRoot) {
        throw new Error("prepare-publication requires a package root path")
      }

      const systems: string[] = []
      const hostSystems: string[] = []
      let version: string | null = null
      let repositoryUrl: string | null = null
      let commit: string | null = null

      while (mutableArgs.length > 0) {
        const token = mutableArgs.shift()!
        const value = mutableArgs.shift()

        if (!value || value.startsWith("--")) {
          throw new Error(`${token} requires a value`)
        }

        switch (token) {
          case "--version":
            version = value
            break
          case "--repository-url":
            repositoryUrl = value
            break
          case "--commit":
            commit = value
            break
          case "--system":
            systems.push(value)
            break
          case "--host-system":
            hostSystems.push(value)
            break
          default:
            throw new Error(usage)
        }
      }

      if (!version) {
        throw new Error("--version is required")
      }
      if (!repositoryUrl) {
        throw new Error("--repository-url is required")
      }
      if (!commit) {
        throw new Error("--commit is required")
      }
      if (systems.length === 0) {
        throw new Error("at least one --system is required")
      }
      if (hostSystems.length === 0) {
        throw new Error("at least one --host-system is required")
      }

      return {
        kind: "prepare-publication",
        packageRoot,
        version,
        repositoryUrl,
        commit,
        systems,
        hostSystems,
      }
    }
    case "serve":
      if (rest.length > 0) {
        throw new Error(usage)
      }
      return { kind: "serve" }
    case "submit-publication": {
      const mutableArgs = [...rest]
      const publicationPath = mutableArgs.shift()

      if (!publicationPath) {
        throw new Error("submit-publication requires a prepared-publication JSON path")
      }

      let author: string | null = null
      let authorKeyId: string | null = null
      let authorSignature: string | null = null
      let submittedAt: string | null = null

      while (mutableArgs.length > 0) {
        const token = mutableArgs.shift()!
        const value = mutableArgs.shift()

        if (!value || value.startsWith("--")) {
          throw new Error(`${token} requires a value`)
        }

        switch (token) {
          case "--author":
            author = value
            break
          case "--author-key-id":
            authorKeyId = value
            break
          case "--author-signature":
            authorSignature = value
            break
          case "--submitted-at":
            submittedAt = value
            break
          default:
            throw new Error(usage)
        }
      }

      if (!author) {
        throw new Error("--author is required")
      }
      if (!authorKeyId) {
        throw new Error("--author-key-id is required")
      }
      if (!authorSignature) {
        throw new Error("--author-signature is required")
      }

      return {
        kind: "submit-publication",
        publicationPath,
        author,
        authorKeyId,
        authorSignature,
        submittedAt,
      }
    }
    case "record-build": {
      if (rest.length !== 1) {
        throw new Error("record-build requires a build-record JSON path")
      }

      return {
        kind: "record-build",
        recordPath: rest[0]!,
      }
    }
    case "record-validation": {
      if (rest.length !== 1) {
        throw new Error("record-validation requires a validation-record JSON path")
      }

      return {
        kind: "record-validation",
        recordPath: rest[0]!,
      }
    }
    case "record-release": {
      if (rest.length !== 1) {
        throw new Error("record-release requires a release-record JSON path")
      }

      return {
        kind: "record-release",
        recordPath: rest[0]!,
      }
    }
    case "record-namespace": {
      if (rest.length !== 1) {
        throw new Error("record-namespace requires a namespace-record JSON path")
      }

      return {
        kind: "record-namespace",
        recordPath: rest[0]!,
      }
    }
    case "publish-local-release": {
      if (rest.length !== 2) {
        throw new Error("publish-local-release requires a prepared-publication JSON path and a build-result JSON path")
      }

      return {
        kind: "publish-local-release",
        publicationPath: rest[0]!,
        buildResultPath: rest[1]!,
      }
    }
    case "bundle-publication-source": {
      if (rest.length !== 2) {
        throw new Error("bundle-publication-source requires a prepared-publication JSON path and an output tar.gz path")
      }

      return {
        kind: "bundle-publication-source",
        publicationPath: rest[0]!,
        outputPath: rest[1]!,
      }
    }
    case "catalog-releases": {
      if (rest.length > 1) {
        throw new Error(usage)
      }

      return {
        kind: "catalog-releases",
        reference: rest[0] ?? null,
      }
    }
    case "versions": {
      if (rest.length !== 1) {
        throw new Error("versions requires a scope/name package reference")
      }

      return {
        kind: "versions",
        packageName: rest[0]!,
      }
    }
    case "inspect": {
      if (rest.length !== 1) {
        throw new Error("inspect requires a scope/name package reference")
      }

      return {
        kind: "inspect",
        reference: rest[0]!,
      }
    }
    case "build-submission": {
      if (rest.length !== 1) {
        throw new Error("build-submission requires a submission id")
      }

      return {
        kind: "build-submission",
        submissionId: rest[0]!,
      }
    }
    default:
      throw new Error(usage)
  }
}

export const runRegistryCli = async (
  argv: readonly string[],
  io: RegistryIo = defaultIo,
  env: Record<string, string | undefined> = Bun.env,
): Promise<number> => {
  try {
    const command = parseRegistryCommand(argv)
    const config = loadRegistryConfig(env)

    if (command.kind === "doctor") {
      io.stdout(JSON.stringify({
        ...registryServiceInfo,
        host: config.host,
        port: config.port,
        stateRoot: config.stateRoot,
        databasePath: resolveRegistryDatabasePath(config.stateRoot),
        authMode: config.auth.mode,
      }, null, 2))
      return 0
    }

    if (command.kind === "prepare-publication") {
      io.stdout(JSON.stringify(preparePublication(command), null, 2))
      return 0
    }

    if (command.kind === "submit-publication") {
      const store = openRegistryStateStore(config.stateRoot, {
        reservedNamespaces: config.reservedNamespaces,
      })
      try {
        const persistedPublication = submitPreparedPublication(
          readPreparedPublicationFile(command.publicationPath),
          command.author,
          command.authorKeyId,
          command.authorSignature,
          command.submittedAt ?? new Date().toISOString(),
        )
        store.persistPreparedPublication(persistedPublication)
        io.stdout(JSON.stringify({
          stored: "publication",
          package: persistedPublication.packageVersionRecord.package,
          version: persistedPublication.packageVersionRecord.version,
          stateRoot: config.stateRoot,
        }, null, 2))
        return 0
      } finally {
        store.close()
      }
    }

    if (command.kind === "record-build") {
      const store = openRegistryStateStore(config.stateRoot, {
        reservedNamespaces: config.reservedNamespaces,
      })
      try {
        const record = store.upsertBuildRecord(
          validatePackageBuildRecord(readJsonFile(command.recordPath)),
        )
        io.stdout(JSON.stringify({
          stored: "build",
          package: record.package,
          version: record.version,
          targetSystem: record.targetSystem,
        }, null, 2))
        return 0
      } finally {
        store.close()
      }
    }

    if (command.kind === "record-validation") {
      const store = openRegistryStateStore(config.stateRoot, {
        reservedNamespaces: config.reservedNamespaces,
      })
      try {
        const record = store.upsertValidationRecord(
          validateHostValidationRecord(readJsonFile(command.recordPath)),
        )
        io.stdout(JSON.stringify({
          stored: "validation",
          package: record.package,
          version: record.version,
          hostSystem: record.hostSystem,
        }, null, 2))
        return 0
      } finally {
        store.close()
      }
    }

    if (command.kind === "record-release") {
      const store = openRegistryStateStore(config.stateRoot, {
        reservedNamespaces: config.reservedNamespaces,
      })
      try {
        const record = store.upsertReleaseRecord(
          validateReleaseRecord(readJsonFile(command.recordPath)),
        )
        io.stdout(JSON.stringify({
          stored: "release",
          package: record.package,
          version: record.version,
          channel: record.channel,
          status: record.status,
        }, null, 2))
        return 0
      } finally {
        store.close()
      }
    }

    if (command.kind === "record-namespace") {
      const store = openRegistryStateStore(config.stateRoot, {
        reservedNamespaces: config.reservedNamespaces,
      })
      try {
        const record = store.upsertNamespaceRecord(
          validateNamespaceRecord(readJsonFile(command.recordPath)),
        )
        io.stdout(JSON.stringify({
          stored: "namespace",
          namespace: record.namespace,
          owner: record.owner,
          reserved: record.reserved,
        }, null, 2))
        return 0
      } finally {
        store.close()
      }
    }

    if (command.kind === "publish-local-release") {
      io.stdout(JSON.stringify(await publishLocalRelease({
        stateRoot: config.stateRoot,
        preparedPublication: readPreparedPublicationFile(command.publicationPath),
        buildResult: validateLocalBuildResult(readJsonFile(command.buildResultPath)),
      }), null, 2))
      return 0
    }

    if (command.kind === "bundle-publication-source") {
      const preparedPublication = readPreparedPublicationFile(command.publicationPath)
      const outputPath = path.resolve(command.outputPath)
      const result = await writePreparedPublicationSourceBundle(preparedPublication, outputPath)
      io.stdout(JSON.stringify(result, null, 2))
      return 0
    }

    if (command.kind === "catalog-releases") {
      const store = openRegistryStateStore(config.stateRoot, {
        reservedNamespaces: config.reservedNamespaces,
      })
      try {
        io.stdout(JSON.stringify(store.listCatalogReleases(command.reference), null, 2))
        return 0
      } finally {
        store.close()
      }
    }

    if (command.kind === "versions") {
      const store = openRegistryStateStore(config.stateRoot, {
        reservedNamespaces: config.reservedNamespaces,
      })
      try {
        io.stdout(JSON.stringify({
          package: command.packageName,
          versions: store.listPackageVersions(command.packageName),
        }, null, 2))
        return 0
      } finally {
        store.close()
      }
    }

    if (command.kind === "inspect") {
      const store = openRegistryStateStore(config.stateRoot, {
        reservedNamespaces: config.reservedNamespaces,
      })
      try {
        const payload = store.inspectPackage(command.reference)
        if (!payload) {
          throw new Error(`unknown published Firebreak package: ${command.reference}`)
        }
        io.stdout(JSON.stringify(payload, null, 2))
        return 0
      } finally {
        store.close()
      }
    }

    if (command.kind === "build-submission") {
      const store = openRegistryStateStore(config.stateRoot, {
        reservedNamespaces: config.reservedNamespaces,
      })
      try {
        const payload = store.getBuildSubmission(command.submissionId)
        if (!payload) {
          throw new Error(`unknown build submission: ${command.submissionId}`)
        }
        io.stdout(JSON.stringify(payload, null, 2))
        return 0
      } finally {
        store.close()
      }
    }

    const app = createRegistryApp(config).listen({
      hostname: config.host,
      port: config.port,
    })

    io.stdout(`firebreak-registry listening on http://${app.server?.hostname}:${app.server?.port}`)
    return await new Promise<number>(() => {})
  } catch (error) {
    io.stderr(`firebreak-registry: ${error instanceof Error ? error.message : String(error)}`)
    return 1
  }
}
