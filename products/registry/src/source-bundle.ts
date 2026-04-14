import { createHash } from "node:crypto"
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import path from "node:path"
import { spawnSync } from "node:child_process"
import { pathToFileURL } from "node:url"

import {
  getBuildSubmissionSourceBundlePath,
  getVersionSourceBundlePath,
} from "../../../platform/contracts/lib/registry-state-layout.js"
import { normalizeDigest } from "../../../platform/contracts/lib/publication-records.js"
import type { PublicationPreparation } from "./publication-preparation"

const packageNamePattern = /^(?<scope>[^/]+)\/(?<name>[^/]+)$/u

const parsePackageName = (packageName: string) => {
  const match = packageNamePattern.exec(packageName)
  const scope = match?.groups?.scope
  const name = match?.groups?.name
  if (!scope || !name) {
    throw new Error(`package name must use scope/name: ${packageName}`)
  }

  return { scope, name }
}

const toDigest = (value: Buffer | ArrayBuffer | Uint8Array): string => {
  const bytes = Buffer.isBuffer(value)
    ? value
    : value instanceof ArrayBuffer
      ? Buffer.from(value)
      : Buffer.from(value)

  return normalizeDigest(`sha256:${createHash("sha256").update(bytes).digest("hex")}`, "source bundle digest")
}

const writeTarGz = ({
  cwd,
  outputPath,
  includedPaths,
}: {
  cwd: string
  outputPath: string
  includedPaths: string[]
}) => {
  const tarResult = spawnSync("tar", [
    "--sort=name",
    "--mtime=@0",
    "--clamp-mtime",
    "--owner=0",
    "--group=0",
    "--numeric-owner",
    "-cf",
    "-",
    ...includedPaths,
  ], {
    cwd,
    encoding: null,
  })

  if (tarResult.error) {
    throw new Error(`unable to execute tar: ${tarResult.error.message}`)
  }

  if (tarResult.status !== 0) {
    throw new Error((tarResult.stderr?.toString("utf8") || tarResult.stdout?.toString("utf8") || "tar failed").trim())
  }

  const gzipResult = spawnSync("gzip", ["-n", "-c"], {
    input: tarResult.stdout,
    encoding: null,
  })

  if (gzipResult.error) {
    throw new Error(`unable to execute gzip: ${gzipResult.error.message}`)
  }

  if (gzipResult.status !== 0 || !gzipResult.stdout) {
    throw new Error((gzipResult.stderr?.toString("utf8") || gzipResult.stdout?.toString("utf8") || "gzip failed").trim())
  }

  writeFileSync(outputPath, gzipResult.stdout)
}

export const buildSourceBundleUrlPath = (packageName: string, version: string): string => {
  const { scope, name } = parsePackageName(packageName)
  return `/v1/packages/${encodeURIComponent(scope)}/${encodeURIComponent(name)}/versions/${encodeURIComponent(version)}/source-bundle.tar.gz`
}

export const buildSourceBundleHttpFlakeRef = (baseUrl: string, packageName: string, version: string): string => {
  const sourceBundleUrl = new URL(buildSourceBundleUrlPath(packageName, version), baseUrl).toString()
  return `tarball+${sourceBundleUrl}`
}

export const buildSourceBundleFileFlakeRef = (sourceBundlePath: string): string => (
  `tarball+${pathToFileURL(sourceBundlePath).toString()}`
)

export const writePreparedPublicationSourceBundle = async (
  preparedPublication: PublicationPreparation,
  outputPath: string,
) => {
  mkdirSync(path.dirname(outputPath), { recursive: true })
  writeTarGz({
    cwd: preparedPublication.sourceRecord.packageRoot,
    outputPath,
    includedPaths: preparedPublication.sourceClosure.files,
  })
  const sourceBundleDigest = toDigest(readFileSync(outputPath))
  return {
    sourceBundlePath: outputPath,
    sourceBundleDigest,
  }
}

export const writeStateSourceBundle = async ({
  stateRoot,
  preparedPublication,
}: {
  stateRoot: string
  preparedPublication: PublicationPreparation
}) => {
  const sourceBundlePath = getVersionSourceBundlePath(
    path.resolve(stateRoot),
    preparedPublication.packageVersionRecord.package,
    preparedPublication.packageVersionRecord.version,
  )

  return writePreparedPublicationSourceBundle(preparedPublication, sourceBundlePath)
}

export const storeUploadedSourceBundle = async ({
  stateRoot,
  packageName,
  version,
  bundle,
}: {
  stateRoot: string
  packageName: string
  version: string
  bundle: Blob | ArrayBuffer | Uint8Array
}) => {
  const sourceBundlePath = getVersionSourceBundlePath(path.resolve(stateRoot), packageName, version)
  mkdirSync(path.dirname(sourceBundlePath), { recursive: true })
  await Bun.write(sourceBundlePath, bundle)
  const sourceBundleDigest = toDigest(bundle instanceof Blob ? await bundle.arrayBuffer() : bundle)
  return {
    sourceBundlePath,
    sourceBundleDigest,
  }
}

export const storeUploadedBuildSubmissionSourceBundle = async ({
  stateRoot,
  submissionId,
  bundle,
}: {
  stateRoot: string
  submissionId: string
  bundle: Blob | ArrayBuffer | Uint8Array
}) => {
  const sourceBundlePath = getBuildSubmissionSourceBundlePath(path.resolve(stateRoot), submissionId)
  mkdirSync(path.dirname(sourceBundlePath), { recursive: true })
  await Bun.write(sourceBundlePath, bundle)
  const sourceBundleDigest = toDigest(bundle instanceof Blob ? await bundle.arrayBuffer() : bundle)
  return {
    sourceBundlePath,
    sourceBundleDigest,
  }
}
