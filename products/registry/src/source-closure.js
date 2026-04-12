import crypto from "node:crypto"
import fs from "node:fs"
import path from "node:path"

import {
  pathExists,
} from "./fs-utils.js"

const normalizeRelativePath = (value) => value.split(path.sep).join("/")

const collectFiles = (rootPath, relativePath, fileSet) => {
  const absolutePath = path.join(rootPath, relativePath)
  const stats = fs.statSync(absolutePath)

  if (stats.isDirectory()) {
    const entries = fs.readdirSync(absolutePath).sort()
    for (const entry of entries) {
      collectFiles(rootPath, path.join(relativePath, entry), fileSet)
    }
    return
  }

  if (!stats.isFile()) {
    throw new Error(`unsupported source entry type: ${normalizeRelativePath(relativePath)}`)
  }

  fileSet.add(normalizeRelativePath(relativePath))
}

export const buildSourceClosure = ({
  packageRoot,
  includeEntries,
}) => {
  if (!Array.isArray(includeEntries) || includeEntries.length === 0) {
    throw new Error("publish manifest source.include must declare at least one file or directory")
  }

  const fileSet = new Set()
  for (const includeEntry of includeEntries) {
    if (typeof includeEntry !== "string" || includeEntry.trim() === "") {
      throw new Error("publish manifest source.include entries must be non-empty strings")
    }

    const normalizedEntry = includeEntry.trim()
    if (path.isAbsolute(normalizedEntry) || normalizedEntry.startsWith("../")) {
      throw new Error(`publish manifest source.include entry escapes package root: ${normalizedEntry}`)
    }

    const absoluteEntry = path.join(packageRoot, normalizedEntry)
    if (!pathExists(absoluteEntry)) {
      throw new Error(`publish manifest source.include entry is missing: ${normalizedEntry}`)
    }

    collectFiles(packageRoot, normalizedEntry, fileSet)
  }

  const files = Array.from(fileSet).sort()
  const hasRecipe = files.includes("firebreak.nix")
  if (!hasRecipe) {
    throw new Error("public package publication requires firebreak.nix to be included in the source closure")
  }

  const hasPublishManifest = files.includes("firebreak.publish.json")
  if (!hasPublishManifest) {
    throw new Error("public package publication requires firebreak.publish.json to be included in the source closure")
  }

  const hash = crypto.createHash("sha256")
  for (const relativeFile of files) {
    hash.update(`${relativeFile}\n`)
    hash.update(fs.readFileSync(path.join(packageRoot, relativeFile)))
    hash.update("\n")
  }

  return {
    files,
    sourceDigest: `sha256:${hash.digest("hex")}`,
  }
}

export const copySourceClosure = ({
  packageRoot,
  files,
  destinationRoot,
}) => {
  fs.rmSync(destinationRoot, { recursive: true, force: true })
  fs.mkdirSync(destinationRoot, { recursive: true })

  for (const relativeFile of files) {
    const sourcePath = path.join(packageRoot, relativeFile)
    const destinationPath = path.join(destinationRoot, relativeFile)
    fs.mkdirSync(path.dirname(destinationPath), { recursive: true })
    fs.copyFileSync(sourcePath, destinationPath)
  }
}

export const hashFile = (targetPath) => {
  const hash = crypto.createHash("sha256")
  hash.update(fs.readFileSync(targetPath))
  return `sha256:${hash.digest("hex")}`
}
