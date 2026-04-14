import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"

import type { PreparedPublication } from "./prepared-publication"
import { buildPreparedPublicationFromSourceBundle } from "./source-bundle-build"

type WorkerIo = {
  stdout: (line: string) => void
  stderr: (line: string) => void
}

const normalizeRegistryUrl = (value: string): string => value.replace(/\/$/u, "")
const FETCH_TIMEOUT_MS = 30_000

const buildHeaders = (token: string) => ({
  authorization: `Bearer ${token}`,
})

const fetchWithTimeout = async (
  input: string | URL | Request,
  init: RequestInit | undefined,
  label: string,
) => {
  try {
    return await fetch(input, {
      ...init,
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    })
  } catch (error) {
    if (error instanceof DOMException && error.name === "TimeoutError") {
      throw new Error(`${label} timed out after ${FETCH_TIMEOUT_MS}ms`)
    }
    if (error instanceof DOMException && error.name === "AbortError") {
      throw new Error(`${label} timed out after ${FETCH_TIMEOUT_MS}ms`)
    }

    throw error
  }
}

const requireRegistryToken = (env: NodeJS.ProcessEnv): string => {
  const token = env.FIREBREAK_BUILDER_REGISTRY_TOKEN
  if (!token) {
    throw new Error("FIREBREAK_BUILDER_REGISTRY_TOKEN is required for builder worker mode")
  }

  return token
}

const requireCommunityFirebreakInputRef = (env: NodeJS.ProcessEnv, packageName: string): string | undefined => {
  if (!packageName.startsWith("community/")) {
    return undefined
  }

  return env.FIREBREAK_BUILDER_COMMUNITY_FIREBREAK_INPUT_REF
}

const sleep = async (delayMs: number) => {
  await new Promise((resolve) => setTimeout(resolve, delayMs))
}

const claimNextBuildSubmission = async ({
  registryUrl,
  token,
}: {
  registryUrl: string
  token: string
}): Promise<null | {
  submission: {
    submissionId: string
    targetSystem: string
    package: string
  }
  preparedPublication: PreparedPublication
  sourceBundleUrl: string
}> => {
  const response = await fetchWithTimeout(new URL("/v1/build-submissions/claim-next", registryUrl), {
    method: "POST",
    headers: buildHeaders(token),
  }, "build submission claim")

  if (response.status === 204) {
    return null
  }

  const bodyText = await response.text()
  if (!response.ok) {
    throw new Error(bodyText.trim() || "build submission claim failed")
  }

  return JSON.parse(bodyText) as {
    submission: {
      submissionId: string
      targetSystem: string
      package: string
    }
    preparedPublication: PreparedPublication
    sourceBundleUrl: string
  }
}

const completeBuildSubmission = async ({
  registryUrl,
  token,
  submissionId,
  body,
}: {
  registryUrl: string
  token: string
  submissionId: string
  body: Record<string, unknown>
}) => {
  const response = await fetchWithTimeout(new URL(`/v1/build-submissions/${encodeURIComponent(submissionId)}/complete`, registryUrl), {
    method: "POST",
    headers: {
      ...buildHeaders(token),
      "content-type": "application/json",
    },
    body: JSON.stringify(body),
  }, "build submission completion")

  const bodyText = await response.text()
  if (!response.ok) {
    throw new Error(bodyText.trim() || "build submission completion failed")
  }
}

const downloadSourceBundle = async ({
  registryUrl,
  token,
  sourceBundleUrl,
}: {
  registryUrl: string
  token: string
  sourceBundleUrl: string
}) => {
  const response = await fetchWithTimeout(new URL(sourceBundleUrl, registryUrl), {
    headers: buildHeaders(token),
  }, "source bundle download")

  const bytes = await response.arrayBuffer()
  if (!response.ok) {
    throw new Error(Buffer.from(bytes).toString("utf8").trim() || "source bundle download failed")
  }

  return Buffer.from(bytes)
}

export const runBuilderWorker = async ({
  registryUrl,
  once,
  pollIntervalMs,
  io,
  env,
}: {
  registryUrl: string
  once: boolean
  pollIntervalMs: number
  io: WorkerIo
  env: NodeJS.ProcessEnv
}): Promise<number> => {
  const normalizedRegistryUrl = normalizeRegistryUrl(registryUrl)
  const token = requireRegistryToken(env)

  while (true) {
    const claimed = await claimNextBuildSubmission({
      registryUrl: normalizedRegistryUrl,
      token,
    })

    if (!claimed) {
      if (once) {
        return 0
      }

      await sleep(pollIntervalMs)
      continue
    }

    io.stderr(`firebreak-builder: claimed build submission ${claimed.submission.submissionId}`)

    const workingRoot = mkdtempSync(path.join(tmpdir(), "firebreak-builder-worker-"))
    const sourceBundlePath = path.join(workingRoot, "source-bundle.tar.gz")

    try {
      const sourceBundle = await downloadSourceBundle({
        registryUrl: normalizedRegistryUrl,
        token,
        sourceBundleUrl: claimed.sourceBundleUrl,
      })
      writeFileSync(sourceBundlePath, sourceBundle)

      const buildResult = await buildPreparedPublicationFromSourceBundle({
        preparedPublication: claimed.preparedPublication,
        sourceBundlePath,
        targetSystem: claimed.submission.targetSystem,
        env,
        firebreakInputRef: requireCommunityFirebreakInputRef(env, claimed.submission.package),
        onProgress: (message) => io.stderr(`firebreak-builder: ${message}`),
      })

      await completeBuildSubmission({
        registryUrl: normalizedRegistryUrl,
        token,
        submissionId: claimed.submission.submissionId,
        body: {
          status: "published",
          buildResult,
        },
      })
      io.stderr(`firebreak-builder: completed build submission ${claimed.submission.submissionId}`)
    } catch (error) {
      const failureReason = error instanceof Error ? error.message : String(error)
      try {
        await completeBuildSubmission({
          registryUrl: normalizedRegistryUrl,
          token,
          submissionId: claimed.submission.submissionId,
          body: {
            status: "failed",
            failureReason,
          },
        })
      } catch (completionError) {
        const normalizedCompletionError = completionError instanceof Error
          ? completionError.message
          : String(completionError)
        io.stderr(
          `firebreak-builder: unable to report failed build submission ${claimed.submission.submissionId}: ${normalizedCompletionError}`,
        )
      }
      io.stderr(`firebreak-builder: failed build submission ${claimed.submission.submissionId}: ${failureReason}`)
    } finally {
      rmSync(workingRoot, { recursive: true, force: true })
    }

    if (once) {
      return 0
    }
  }
}
