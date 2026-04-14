import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { spawnSync } from "node:child_process"

import type { PreparedPublication } from "./prepared-publication"
import { buildPreparedPublication } from "./local-build"

const ensureExtractionEntryIsSafe = (entryPath: string, outputDir: string) => {
  if (entryPath.length === 0) {
    throw new Error("tar archive contains an empty entry path")
  }

  if (path.posix.isAbsolute(entryPath)) {
    throw new Error(`tar archive contains an absolute entry path: ${entryPath}`)
  }

  const segments = entryPath.split("/")
  if (segments.includes("..")) {
    throw new Error(`tar archive contains a traversal entry path: ${entryPath}`)
  }

  const resolvedPath = path.resolve(outputDir, entryPath)
  const relativePath = path.relative(outputDir, resolvedPath)
  if (relativePath.startsWith("..") || path.isAbsolute(relativePath)) {
    throw new Error(`tar archive entry escapes the extraction root: ${entryPath}`)
  }
}

const validateTarGz = ({
  archivePath,
  outputDir,
}: {
  archivePath: string
  outputDir: string
}) => {
  const entriesResult = spawnSync("tar", ["-tzf", archivePath], {
    encoding: "utf8",
  })
  if (entriesResult.error) {
    throw new Error(`unable to inspect tar archive: ${entriesResult.error.message}`)
  }
  if (entriesResult.status !== 0) {
    throw new Error((entriesResult.stderr || entriesResult.stdout || "tar inspection failed").trim())
  }

  const verboseResult = spawnSync("tar", ["-tvzf", archivePath], {
    encoding: "utf8",
  })
  if (verboseResult.error) {
    throw new Error(`unable to inspect tar archive metadata: ${verboseResult.error.message}`)
  }
  if (verboseResult.status !== 0) {
    throw new Error((verboseResult.stderr || verboseResult.stdout || "tar metadata inspection failed").trim())
  }

  for (const line of verboseResult.stdout.split("\n")) {
    if (line.startsWith("l") || line.startsWith("h")) {
      throw new Error("tar archive must not contain symlinks or hard links")
    }
  }

  for (const entryPath of entriesResult.stdout.split("\n").filter((entry) => entry.length > 0)) {
    ensureExtractionEntryIsSafe(entryPath, outputDir)
  }
}

const extractTarGz = ({
  archivePath,
  outputDir,
}: {
  archivePath: string
  outputDir: string
}) => {
  validateTarGz({
    archivePath,
    outputDir,
  })

  const result = spawnSync("tar", ["-xzf", archivePath, "-C", outputDir], {
    encoding: "utf8",
  })

  if (result.error) {
    throw new Error(`unable to execute tar: ${result.error.message}`)
  }

  if (result.status !== 0) {
    throw new Error((result.stderr || result.stdout || "tar extraction failed").trim())
  }
}

const rewritePreparedPublicationForExtractedRoot = (
  preparedPublication: PreparedPublication,
  extractedRoot: string,
): PreparedPublication => ({
  ...preparedPublication,
  packageVersionRecord: {
    ...preparedPublication.packageVersionRecord,
    launch: {
      ...preparedPublication.packageVersionRecord.launch,
      flakeRef: `path:${extractedRoot}`,
    },
  },
  sourceRecord: {
    ...preparedPublication.sourceRecord,
    packageRoot: extractedRoot,
  },
})

export const buildPreparedPublicationFromSourceBundle = async ({
  preparedPublication,
  sourceBundlePath,
  targetSystem,
  env,
  firebreakInputRef,
  onProgress,
}: {
  preparedPublication: PreparedPublication
  sourceBundlePath: string
  targetSystem: string
  env: NodeJS.ProcessEnv
  firebreakInputRef?: string
  onProgress?: (message: string) => void
}) => {
  const extractionRoot = mkdtempSync(path.join(tmpdir(), "firebreak-builder-source-bundle-"))

  try {
    extractTarGz({
      archivePath: sourceBundlePath,
      outputDir: extractionRoot,
    })

    return await buildPreparedPublication({
      preparedPublication: rewritePreparedPublicationForExtractedRoot(preparedPublication, extractionRoot),
      targetSystem,
      env,
      firebreakInputRef,
      onProgress,
    })
  } finally {
    rmSync(extractionRoot, { recursive: true, force: true })
  }
}

export const writeSourceBundleFixture = ({
  archivePath,
  files,
}: {
  archivePath: string
  files: Record<string, string>
}) => {
  const fixtureRoot = mkdtempSync(path.join(tmpdir(), "firebreak-builder-source-bundle-fixture-"))

  try {
    for (const [relativePath, contents] of Object.entries(files)) {
      const filePath = path.join(fixtureRoot, relativePath)
      mkdirSync(path.dirname(filePath), { recursive: true })
      writeFileSync(filePath, contents)
    }

    const result = spawnSync("tar", ["-czf", archivePath, ...Object.keys(files)], {
      cwd: fixtureRoot,
      encoding: "utf8",
    })

    if (result.error) {
      throw new Error(`unable to execute tar: ${result.error.message}`)
    }

    if (result.status !== 0) {
      throw new Error((result.stderr || result.stdout || "tar archive creation failed").trim())
    }
  } finally {
    rmSync(fixtureRoot, { recursive: true, force: true })
  }
}
