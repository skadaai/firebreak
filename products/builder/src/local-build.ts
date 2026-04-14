import { Buffer } from "node:buffer"
import { spawn } from "node:child_process"

import { publishBuildOutputsToAttic } from "./attic-cache"
import type { PreparedPublication } from "./prepared-publication"
import { createNixProgressReporter } from "./nix-progress"

type BuildPreparedPublicationInput = {
  preparedPublication: PreparedPublication
  targetSystem: string
  env: NodeJS.ProcessEnv
  firebreakInputRef?: string
}

type NixBuildJson = Array<{
  outputs?: Record<string, string>
}>

type NixPathInfoJson = {
  version: number
  storeDir: string
  info: Record<string, {
    narHash: string
  }>
}

type LegacyNixPathInfoJson = Record<string, {
  narHash: string
}>

const isNixPathInfoJson = (value: NixPathInfoJson | LegacyNixPathInfoJson): value is NixPathInfoJson => (
  typeof value === "object"
  && value !== null
  && "version" in value
  && "info" in value
)

const sriToHexDigest = (sriHash: string): string => {
  if (!sriHash.startsWith("sha256-")) {
    throw new Error("nix path-info narHash must use SRI sha256- format")
  }

  let decoded: Buffer
  try {
    decoded = Buffer.from(sriHash.slice("sha256-".length), "base64")
  } catch (error) {
    throw new Error(`nix path-info narHash is not valid base64: ${error instanceof Error ? error.message : String(error)}`)
  }

  if (decoded.byteLength !== 32) {
    throw new Error(`nix path-info narHash must decode to 32 bytes for sha256, received ${decoded.byteLength}`)
  }

  return `sha256:${decoded.toString("hex")}`
}

const resolveLocalSystem = (): string => {
  if (process.platform === "linux" && process.arch === "x64") {
    return "x86_64-linux"
  }

  if (process.platform === "linux" && process.arch === "arm64") {
    return "aarch64-linux"
  }

  throw new Error(`local build is unsupported on ${process.platform}/${process.arch}`)
}

const runNix = (
  args: string[],
  env: NodeJS.ProcessEnv,
  onStderr: ((chunk: string) => void) | undefined,
): Promise<string> => new Promise((resolve, reject) => {
  const progressReporter = createNixProgressReporter((message) => {
    onStderr?.(message)
  })
  const child = spawn("nix", [
    "--accept-flake-config",
    "--extra-experimental-features",
    "nix-command flakes",
    ...args,
  ], {
    env,
    stdio: ["ignore", "pipe", "pipe"],
  })

  let stdout = ""
  let stderr = ""

  child.stdout.on("data", (chunk) => {
    stdout += chunk.toString()
  })
  child.stderr.on("data", (chunk) => {
    const rendered = chunk.toString()
    stderr += rendered
    progressReporter.push(rendered)
  })
  child.on("error", (error) => {
    const processError = error as NodeJS.ErrnoException
    if (processError.code === "ENOENT") {
      reject(new Error("nix is required for local builds"))
      return
    }

    reject(processError)
  })
  child.on("close", (status) => {
    progressReporter.flush()
    if (status !== 0) {
      reject(new Error(stderr.trim() || `nix ${args[0]} failed`))
      return
    }

    resolve(stdout)
  })
})

const parseBuildOutputs = (stdout: string): string[] => {
  const payload = JSON.parse(stdout) as NixBuildJson
  const outputPaths = payload.flatMap((entry) => Object.values(entry.outputs ?? {}))

  if (outputPaths.length === 0) {
    throw new Error("nix build returned no output paths")
  }

  return outputPaths
}

const parsePathInfo = (stdout: string, outputPaths: string[]): string[] => {
  const payload = JSON.parse(stdout) as NixPathInfoJson | LegacyNixPathInfoJson

  if (isNixPathInfoJson(payload)) {
    if (payload.version !== 3) {
      throw new Error("nix path-info version must be 3")
    }

    return outputPaths.map((outputPath) => {
      const storeName = outputPath.split("/").pop()
      if (!storeName) {
        throw new Error(`invalid output path: ${outputPath}`)
      }

      const info = payload.info[storeName]
      if (!info) {
        throw new Error(`missing path-info for ${storeName}`)
      }

      return sriToHexDigest(info.narHash)
    })
  }

  const legacyPayload = payload as LegacyNixPathInfoJson
  return outputPaths.map((outputPath) => {
    const info = legacyPayload[outputPath]
    if (!info) {
      throw new Error(`missing path-info for ${outputPath}`)
    }

    return sriToHexDigest(info.narHash)
  })
}

export const buildPreparedPublication = async ({
  preparedPublication,
  targetSystem,
  env,
  firebreakInputRef,
  onProgress,
}: BuildPreparedPublicationInput & {
  onProgress?: (message: string) => void
}) => {
  if (!preparedPublication.publicationCandidate.systems.includes(targetSystem)) {
    throw new Error(`target system ${targetSystem} is not declared by the prepared publication`)
  }

  const localSystem = resolveLocalSystem()
  if (targetSystem !== localSystem) {
    throw new Error(`local build only supports the current host system ${localSystem}; requested ${targetSystem}`)
  }

  const installable = `${preparedPublication.packageVersionRecord.launch.flakeRef}#${preparedPublication.packageVersionRecord.launch.packageName}`
  const overrideInputArgs = firebreakInputRef
    ? ["--override-input", "firebreak", firebreakInputRef]
    : []
  const buildStdout = await runNix([
    "build",
    "--json",
    "--no-link",
    "--impure",
    "--log-format",
    "internal-json",
    "-L",
    ...overrideInputArgs,
    installable,
  ], env, onProgress)
  const outputPaths = parseBuildOutputs(buildStdout)
  const pathInfoStdout = await runNix([
    "path-info",
    "--json",
    ...outputPaths,
  ], env, onProgress)
  const outputDigests = parsePathInfo(pathInfoStdout, outputPaths)
  const cachePublicationState = publishBuildOutputsToAttic({
    outputPaths,
    env,
    onProgress,
  })

  return {
    package: preparedPublication.packageVersionRecord.package,
    version: preparedPublication.packageVersionRecord.version,
    targetSystem,
    outputPaths,
    outputDigests,
    sourceDigest: preparedPublication.sourceRecord.sourceDigest,
    cache: "attic" as const,
    cachePublicationState,
  }
}
