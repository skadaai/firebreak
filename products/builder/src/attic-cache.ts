import { mkdtempSync, rmSync } from "node:fs"
import { spawnSync } from "node:child_process"
import { tmpdir } from "node:os"
import path from "node:path"

export type CachePublicationState = "published" | "skipped"

type AtticConfig =
  | { mode: "disabled" }
  | {
      mode: "enabled"
      serverName: string
      serverUrl: string
      cache: string
      token: string
    }

const ATTIC_COMMAND_TIMEOUT_MS = 30_000

const parseAtticConfig = (env: NodeJS.ProcessEnv): AtticConfig => {
  const serverUrl = env.FIREBREAK_BUILDER_ATTIC_SERVER_URL
  const cache = env.FIREBREAK_BUILDER_ATTIC_CACHE
  const token = env.FIREBREAK_BUILDER_ATTIC_TOKEN

  if (!serverUrl && !cache && !token) {
    return { mode: "disabled" }
  }

  if (!serverUrl || !cache || !token) {
    throw new Error(
      "FIREBREAK_BUILDER_ATTIC_SERVER_URL, FIREBREAK_BUILDER_ATTIC_CACHE, and FIREBREAK_BUILDER_ATTIC_TOKEN must be set together",
    )
  }

  return {
    mode: "enabled",
    serverName: env.FIREBREAK_BUILDER_ATTIC_SERVER_NAME || "firebreak-builder",
    serverUrl,
    cache,
    token,
  }
}

const runAttic = ({
  args,
  env,
  failureLabel,
}: {
  args: string[]
  env: NodeJS.ProcessEnv
  failureLabel: string
}) => {
  const result = spawnSync("attic", args, {
    encoding: "utf8",
    env,
    timeout: ATTIC_COMMAND_TIMEOUT_MS,
  })

  if (result.error) {
    const processError = result.error as NodeJS.ErrnoException
    if (processError.code === "ENOENT") {
      throw new Error("attic is required when Attic publication is configured")
    }
    if (processError.code === "ETIMEDOUT") {
      throw new Error(`${failureLabel}: attic command timed out after ${ATTIC_COMMAND_TIMEOUT_MS}ms`)
    }

    throw processError
  }

  if (result.signal) {
    throw new Error(`${failureLabel}: attic command terminated by ${result.signal}`)
  }

  if (result.status !== 0 || result.status == null) {
    throw new Error((result.stderr || result.stdout || failureLabel).trim())
  }
}

export const publishBuildOutputsToAttic = ({
  outputPaths,
  env,
  onProgress,
}: {
  outputPaths: string[]
  env: NodeJS.ProcessEnv
  onProgress?: (message: string) => void
}): CachePublicationState => {
  const config = parseAtticConfig(env)
  if (config.mode === "disabled") {
    return "skipped"
  }

  const xdgConfigHome = mkdtempSync(path.join(tmpdir(), "firebreak-builder-attic-"))
  const atticEnv = {
    ...env,
    XDG_CONFIG_HOME: xdgConfigHome,
  }

  try {
    onProgress?.(`authenticating to Attic cache ${config.cache}`)
    runAttic({
      args: ["login", "--set-default", config.serverName, config.serverUrl, config.token],
      env: atticEnv,
      failureLabel: "attic login failed",
    })

    onProgress?.(`publishing ${outputPaths.length} build outputs to Attic cache ${config.cache}`)
    runAttic({
      args: ["push", `${config.serverName}:${config.cache}`, ...outputPaths],
      env: atticEnv,
      failureLabel: "attic push failed",
    })

    onProgress?.(`published build outputs to Attic cache ${config.cache}`)
    return "published"
  } finally {
    rmSync(xdgConfigHome, { recursive: true, force: true })
  }
}
