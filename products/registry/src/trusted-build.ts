import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { spawn } from "node:child_process"
import { tmpdir } from "node:os"
import path from "node:path"

import type { RegistryConfig } from "./config"
import type { PublicationPreparation } from "./publication-preparation"
import { publishUploadedLocalRelease, validateLocalBuildResult } from "./release-publication"

const requireNonEmptyString = (value: string | undefined, label: string): string => {
  if (!value) {
    throw new Error(`${label} is required`)
  }

  return value
}

const resolveFirebreakInputRef = (config: RegistryConfig, packageName: string): string | null => {
  if (!packageName.startsWith("community/")) {
    return null
  }

  return config.builder.communityFirebreakInputRef
}

const runTrustedBuilderCommand = async ({
  config,
  publicationPath,
  sourceBundlePath,
  targetSystem,
  packageName,
}: {
  config: RegistryConfig
  publicationPath: string
  sourceBundlePath: string
  targetSystem: string
  packageName: string
}) => {
  const [command, ...baseArgs] = config.builder.command
  if (!command) {
    throw new Error("registry builder command is not configured")
  }

  const firebreakInputRef = resolveFirebreakInputRef(config, packageName)

  return await new Promise<string>((resolve, reject) => {
    const child = spawn(command, [
      ...baseArgs,
      "build-source-bundle",
      publicationPath,
      sourceBundlePath,
      "--target-system",
      targetSystem,
      ...(firebreakInputRef ? ["--firebreak-input-ref", firebreakInputRef] : []),
    ], {
      env: process.env,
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
      process.stderr.write(rendered)
    })
    child.on("error", (error) => {
      const processError = error as NodeJS.ErrnoException
      if (processError.code === "ENOENT") {
        reject(new Error(`unable to execute trusted builder command: ${command}`))
        return
      }

      reject(processError)
    })
    child.on("close", (status) => {
      if (status !== 0) {
        reject(new Error(stderr.trim() || "trusted builder failed"))
        return
      }

      resolve(stdout)
    })
  })
}

export const publishTrustedBuildFromSourceBundle = async ({
  config,
  preparedPublication,
  sourceBundle,
  targetSystem,
}: {
  config: RegistryConfig
  preparedPublication: PublicationPreparation
  sourceBundle: Blob
  targetSystem: string
}) => {
  const workingRoot = mkdtempSync(path.join(tmpdir(), "firebreak-registry-trusted-build-"))
  const publicationPath = path.join(workingRoot, "prepared-publication.json")
  const sourceBundlePath = path.join(workingRoot, "source-bundle.tar.gz")

  try {
    writeFileSync(publicationPath, `${JSON.stringify(preparedPublication, null, 2)}\n`)
    await Bun.write(sourceBundlePath, sourceBundle)

    const builderStdout = await runTrustedBuilderCommand({
      config,
      publicationPath,
      sourceBundlePath,
      targetSystem,
      packageName: requireNonEmptyString(
        preparedPublication.packageVersionRecord.package,
        "prepared publication package",
      ),
    })

    const buildResult = validateLocalBuildResult(JSON.parse(builderStdout))
    return await publishUploadedLocalRelease({
      stateRoot: config.stateRoot,
      preparedPublication,
      buildResult,
      sourceBundle,
    })
  } finally {
    rmSync(workingRoot, { recursive: true, force: true })
  }
}
