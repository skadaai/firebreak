import { builderServiceInfo } from "./service-info"
import { createBuildPlan } from "./build-plan"
import { buildPreparedPublication } from "./local-build"
import { readPreparedPublication } from "./prepared-publication"
import { buildPreparedPublicationFromSourceBundle } from "./source-bundle-build"
import { runBuilderWorker } from "./worker"

type BuilderIo = {
  stdout: (line: string) => void
  stderr: (line: string) => void
}

type BuilderCommand =
  | { kind: "doctor" }
  | {
      kind: "build-local"
      publicationPath: string
      targetSystem: string
      firebreakInputRef: string | null
    }
  | {
      kind: "build-source-bundle"
      publicationPath: string
      sourceBundlePath: string
      targetSystem: string
      firebreakInputRef: string | null
    }
  | {
      kind: "plan-build"
      releaseReference: string
      targetSystem: string
      hostSystem: string
    }
  | {
      kind: "work"
      registryUrl: string
      once: boolean
      pollIntervalMs: number
    }

const usage = [
  "usage:",
  "  firebreak-builder doctor",
  "  firebreak-builder build-local <prepared-publication.json> --target-system <system> [--firebreak-input-ref <ref>]",
  "  firebreak-builder build-source-bundle <prepared-publication.json> <source-bundle.tar.gz> --target-system <system> [--firebreak-input-ref <ref>]",
  "  firebreak-builder plan-build <scope/name@version> --target-system <system> --host-system <system>",
  "  firebreak-builder work --registry-url <url> [--once] [--poll-interval-ms <ms>]",
].join("\n")

const defaultIo: BuilderIo = {
  stdout: (line) => process.stdout.write(`${line}\n`),
  stderr: (line) => process.stderr.write(`${line}\n`),
}

const takeFlagValue = (args: string[], flagName: string): string => {
  const flagIndex = args.indexOf(flagName)
  if (flagIndex === -1) {
    throw new Error(`${flagName} is required`)
  }

  const value = args[flagIndex + 1]
  if (!value || value.startsWith("--")) {
    throw new Error(`${flagName} requires a value`)
  }

  args.splice(flagIndex, 2)
  return value
}

export const parseBuilderCommand = (argv: readonly string[]): BuilderCommand => {
  const [subcommand, ...rest] = argv

  if (subcommand === "doctor" && rest.length === 0) {
    return { kind: "doctor" }
  }

  if (subcommand === "plan-build") {
    const mutableArgs = [...rest]
    const releaseReference = mutableArgs.shift()

    if (!releaseReference) {
      throw new Error("plan-build requires an exact release reference")
    }

    const targetSystem = takeFlagValue(mutableArgs, "--target-system")
    const hostSystem = takeFlagValue(mutableArgs, "--host-system")

    if (mutableArgs.length > 0) {
      throw new Error(usage)
    }

    return {
      kind: "plan-build",
      releaseReference,
      targetSystem,
      hostSystem,
    }
  }

  if (subcommand === "work") {
    const mutableArgs = [...rest]
    const registryUrl = takeFlagValue(mutableArgs, "--registry-url")
    let once = false
    let pollIntervalMs = 1000

    const onceIndex = mutableArgs.indexOf("--once")
    if (onceIndex !== -1) {
      once = true
      mutableArgs.splice(onceIndex, 1)
    }

    const pollIndex = mutableArgs.indexOf("--poll-interval-ms")
    if (pollIndex !== -1) {
      const value = mutableArgs[pollIndex + 1]
      if (!value || value.startsWith("--")) {
        throw new Error("--poll-interval-ms requires a value")
      }

      pollIntervalMs = Number.parseInt(value, 10)
      if (!Number.isInteger(pollIntervalMs) || pollIntervalMs < 1) {
        throw new Error("--poll-interval-ms must be a positive integer")
      }

      mutableArgs.splice(pollIndex, 2)
    }

    if (mutableArgs.length > 0) {
      throw new Error(usage)
    }

    return {
      kind: "work",
      registryUrl,
      once,
      pollIntervalMs,
    }
  }

  if (subcommand === "build-local") {
    const mutableArgs = [...rest]
    const publicationPath = mutableArgs.shift()

    if (!publicationPath) {
      throw new Error("build-local requires a prepared-publication JSON path")
    }

    const targetSystem = takeFlagValue(mutableArgs, "--target-system")
    let firebreakInputRef = null

    const inputFlagIndex = mutableArgs.indexOf("--firebreak-input-ref")
    if (inputFlagIndex !== -1) {
      const value = mutableArgs[inputFlagIndex + 1]
      if (!value || value.startsWith("--")) {
        throw new Error("--firebreak-input-ref requires a value")
      }

      firebreakInputRef = value
      mutableArgs.splice(inputFlagIndex, 2)
    }

    if (mutableArgs.length > 0) {
      throw new Error(usage)
    }

    return {
      kind: "build-local",
      publicationPath,
      targetSystem,
      firebreakInputRef,
    }
  }

  if (subcommand === "build-source-bundle") {
    const mutableArgs = [...rest]
    const publicationPath = mutableArgs.shift()
    const sourceBundlePath = mutableArgs.shift()

    if (!publicationPath || !sourceBundlePath) {
      throw new Error("build-source-bundle requires a prepared-publication JSON path and a source bundle path")
    }

    const targetSystem = takeFlagValue(mutableArgs, "--target-system")
    let firebreakInputRef = null

    const inputFlagIndex = mutableArgs.indexOf("--firebreak-input-ref")
    if (inputFlagIndex !== -1) {
      const value = mutableArgs[inputFlagIndex + 1]
      if (!value || value.startsWith("--")) {
        throw new Error("--firebreak-input-ref requires a value")
      }

      firebreakInputRef = value
      mutableArgs.splice(inputFlagIndex, 2)
    }

    if (mutableArgs.length > 0) {
      throw new Error(usage)
    }

    return {
      kind: "build-source-bundle",
      publicationPath,
      sourceBundlePath,
      targetSystem,
      firebreakInputRef,
    }
  }

  throw new Error(usage)
}

export const runBuilderCli = async (
  argv: readonly string[],
  io: BuilderIo = defaultIo,
  env: NodeJS.ProcessEnv = process.env,
): Promise<number> => {
  try {
    const command = parseBuilderCommand(argv)

    if (command.kind === "doctor") {
      io.stdout(JSON.stringify(builderServiceInfo, null, 2))
      return 0
    }

    if (command.kind === "build-local") {
      io.stderr(`firebreak-builder: starting local Nix build for ${command.targetSystem}`)
      const result = await buildPreparedPublication({
        preparedPublication: readPreparedPublication(command.publicationPath),
        targetSystem: command.targetSystem,
        env,
        firebreakInputRef: command.firebreakInputRef ?? undefined,
        onProgress: (message) => io.stderr(`firebreak-builder: ${message}`),
      })
      io.stderr("firebreak-builder: collecting output metadata")
      io.stdout(JSON.stringify(result, null, 2))
      io.stderr(`firebreak-builder: completed local Nix build for ${command.targetSystem}`)
      return 0
    }

    if (command.kind === "build-source-bundle") {
      io.stderr(`firebreak-builder: starting trusted source-bundle build for ${command.targetSystem}`)
      const result = await buildPreparedPublicationFromSourceBundle({
        preparedPublication: readPreparedPublication(command.publicationPath),
        sourceBundlePath: command.sourceBundlePath,
        targetSystem: command.targetSystem,
        env,
        firebreakInputRef: command.firebreakInputRef ?? undefined,
        onProgress: (message) => io.stderr(`firebreak-builder: ${message}`),
      })
      io.stderr("firebreak-builder: collecting output metadata")
      io.stdout(JSON.stringify(result, null, 2))
      io.stderr(`firebreak-builder: completed trusted source-bundle build for ${command.targetSystem}`)
      return 0
    }

    if (command.kind === "work") {
      return await runBuilderWorker({
        registryUrl: command.registryUrl,
        once: command.once,
        pollIntervalMs: command.pollIntervalMs,
        io,
        env,
      })
    }

    io.stdout(JSON.stringify(createBuildPlan(command), null, 2))
    return 0
  } catch (error) {
    io.stderr(`firebreak-builder: ${error instanceof Error ? error.message : String(error)}`)
    return 1
  }
}
