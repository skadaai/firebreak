#!/usr/bin/env node

import { spawnSync } from "node:child_process"
import { fileURLToPath } from "node:url"

const entrypointPath = fileURLToPath(new URL("../src/main.ts", import.meta.url))
const result = spawnSync("bun", ["run", entrypointPath, ...process.argv.slice(2)], {
  stdio: "inherit",
})

if (result.error) {
  if (result.error.code === "ENOENT") {
    process.stderr.write("firebreak-registry: Bun is required to run this product\n")
    process.exit(1)
  }

  throw result.error
}

process.exit(result.status ?? 1)
