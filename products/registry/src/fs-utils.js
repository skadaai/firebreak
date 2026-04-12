import fs from "node:fs"
import path from "node:path"

export const ensureDirectory = (targetDirectory) => {
  fs.mkdirSync(targetDirectory, { recursive: true })
}

export const writeJsonFile = (targetPath, value) => {
  ensureDirectory(path.dirname(targetPath))
  fs.writeFileSync(targetPath, `${JSON.stringify(value, null, 2)}\n`)
}

export const readJsonFile = (targetPath) => JSON.parse(fs.readFileSync(targetPath, "utf8"))

export const pathExists = (targetPath) => {
  try {
    fs.accessSync(targetPath)
    return true
  } catch {
    return false
  }
}
