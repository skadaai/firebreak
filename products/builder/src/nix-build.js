import { spawnSync } from "node:child_process"

const runNixJsonCommand = (args) => {
  const result = spawnSync("nix", args, {
    encoding: "utf8",
  })

  if (result.error) {
    throw new Error(`unable to execute nix: ${result.error.message}`)
  }

  if (result.status !== 0) {
    throw new Error((result.stderr || result.stdout || "nix command failed").trim())
  }

  try {
    return JSON.parse(result.stdout)
  } catch (error) {
    throw new Error(`nix returned invalid JSON: ${error.message}`)
  }
}

const collectStorePaths = (buildResult) => {
  if (!Array.isArray(buildResult) || buildResult.length === 0) {
    throw new Error("nix build returned no build outputs")
  }

  const storePaths = []
  for (const entry of buildResult) {
    if (typeof entry?.outPath === "string" && entry.outPath !== "") {
      storePaths.push(entry.outPath)
      continue
    }

    if (entry?.outputs && typeof entry.outputs === "object") {
      for (const outputPath of Object.values(entry.outputs)) {
        if (typeof outputPath === "string" && outputPath !== "") {
          storePaths.push(outputPath)
        }
      }
    }
  }

  if (storePaths.length === 0) {
    throw new Error("nix build JSON did not include any store paths")
  }

  return Array.from(new Set(storePaths))
}

const normalizeNarHash = (value) => {
  if (typeof value !== "string" || value === "") {
    throw new Error("nix path-info did not include narHash")
  }

  if (/^sha256:[a-f0-9]{64}$/u.test(value)) {
    return value
  }

  const match = /^sha256-(?<base64>[A-Za-z0-9+/=]+)$/u.exec(value)
  if (!match) {
    throw new Error(`unsupported nix narHash format: ${value}`)
  }

  return `sha256:${Buffer.from(match.groups.base64, "base64").toString("hex")}`
}

export const buildNixPackage = ({
  flakeRef,
  packageName,
}) => {
  const buildResult = runNixJsonCommand([
    "build",
    "--json",
    "--no-link",
    `${flakeRef}#${packageName}`,
  ])
  const storePaths = collectStorePaths(buildResult)
  const pathInfoResult = runNixJsonCommand([
    "path-info",
    "--json",
    ...storePaths,
  ])

  const pathInfoEntries = Array.isArray(pathInfoResult)
    ? pathInfoResult
    : Object.entries(pathInfoResult).map(([path, value]) => ({
      path,
      ...value,
    }))

  const outputDigests = []
  for (const storePath of storePaths) {
    const pathInfoEntry = pathInfoEntries.find((entry) => entry.path === storePath)
    if (!pathInfoEntry) {
      throw new Error(`nix path-info did not return metadata for ${storePath}`)
    }

    outputDigests.push(normalizeNarHash(pathInfoEntry.narHash))
  }

  return {
    storePaths,
    outputDigests,
  }
}
