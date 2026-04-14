import { createHash } from "node:crypto"
import { lstatSync, readdirSync, readFileSync } from "node:fs"
import path from "node:path"

const toPosixPath = (value: string) => value.split(path.sep).join(path.posix.sep)

const ensureInsideRoot = (packageRoot: string, candidatePath: string, label: string) => {
  const relativePath = path.relative(packageRoot, candidatePath)
  if (relativePath.startsWith("..") || path.isAbsolute(relativePath)) {
    throw new Error(`${label} must stay inside the package root`)
  }

  return relativePath
}

const collectFiles = (packageRoot: string, absolutePath: string): string[] => {
  const stats = lstatSync(absolutePath)
  if (stats.isSymbolicLink()) {
    throw new Error(`source path must not contain symbolic links: ${absolutePath}`)
  }

  if (stats.isFile()) {
    return [toPosixPath(ensureInsideRoot(packageRoot, absolutePath, "source path"))]
  }

  if (!stats.isDirectory()) {
    throw new Error(`unsupported source path type: ${absolutePath}`)
  }

  return readdirSync(absolutePath, { withFileTypes: true })
    .sort((left, right) => left.name.localeCompare(right.name))
    .flatMap((entry) => collectFiles(packageRoot, path.join(absolutePath, entry.name)))
}

const digestBytes = (parts: Uint8Array[]): string => {
  const hash = createHash("sha256")
  for (const part of parts) {
    hash.update(part)
  }

  return `sha256:${hash.digest("hex")}`
}

export type SourceClosure = {
  files: string[]
  sourceDigest: string
  manifestDigest: string
}

export const resolveSourceClosure = (
  packageRoot: string,
  includePaths: readonly string[],
  manifestFileName: string,
): SourceClosure => {
  const files = new Set<string>()

  includePaths.forEach((includePath, index) => {
    if (!includePath || path.isAbsolute(includePath)) {
      throw new Error(`source.include[${index}] must be a non-empty relative path`)
    }

    const resolvedPath = path.resolve(packageRoot, includePath)
    ensureInsideRoot(packageRoot, resolvedPath, `source.include[${index}]`)
    for (const filePath of collectFiles(packageRoot, resolvedPath)) {
      files.add(filePath)
    }
  })

  const sortedFiles = [...files].sort((left, right) => left.localeCompare(right))
  if (!sortedFiles.includes(manifestFileName)) {
    throw new Error(`${manifestFileName} must be included in source.include`)
  }
  if (!sortedFiles.includes("firebreak.nix")) {
    throw new Error("firebreak.nix must be included in source.include")
  }

  const sourceDigest = digestBytes(sortedFiles.flatMap((filePath) => {
    const contents = readFileSync(path.join(packageRoot, filePath))
    return [
      Buffer.from(`${filePath}\0`, "utf8"),
      contents,
      Buffer.from("\0", "utf8"),
    ]
  }))
  const manifestDigest = digestBytes([readFileSync(path.join(packageRoot, manifestFileName))])

  return {
    files: sortedFiles,
    sourceDigest,
    manifestDigest,
  }
}
