import { describe, expect, test } from "bun:test"
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { spawnSync } from "node:child_process"

const monorepoRoot = path.resolve(import.meta.dir, "..", "..", "..")
const registryBin = path.join(monorepoRoot, "products", "registry", "bin", "firebreak-registry.js")
const builderBin = path.join(monorepoRoot, "products", "builder", "bin", "firebreak-builder.js")

const makePackageRoot = () => {
  const packageRoot = mkdtempSync(path.join(tmpdir(), "firebreak-registry-handshake-"))
  mkdirSync(path.join(packageRoot, "tests"), { recursive: true })
  writeFileSync(path.join(packageRoot, "firebreak.nix"), "{ }\n")
  writeFileSync(path.join(packageRoot, "flake.nix"), "{ }\n")
  writeFileSync(path.join(packageRoot, "tests", "smoke.nix"), "{ }\n")
  writeFileSync(
    path.join(packageRoot, "firebreak.package.json"),
    `${JSON.stringify({
      package: "firebreak/example",
      description: "Example package",
      license: "FSL-1.1-MIT",
      homepage: "https://github.com/firebreak/example",
      channel: "stable",
      requiredCapabilities: ["interactive-console"],
      launch: {
        type: "nix-package",
        description: "Example Firebreak VM",
        packageName: "firebreak-example",
      },
      source: {
        include: [
          "firebreak.nix",
          "firebreak.package.json",
          "flake.nix",
          "tests",
        ],
      },
    }, null, 2)}\n`,
  )

  return packageRoot
}

const makeFakeNixDir = () => {
  const root = mkdtempSync(path.join(tmpdir(), "firebreak-builder-handshake-nix-"))
  const binDir = path.join(root, "bin")

  mkdirSync(binDir, { recursive: true })
  writeFileSync(
    path.join(binDir, "nix"),
    `#!/usr/bin/env sh
set -eu
while [ "$#" -gt 0 ]; do
  case "$1" in
    --accept-flake-config)
      shift
      ;;
    --extra-experimental-features)
      shift 2
      ;;
    --override-input)
      shift 3
      ;;
    *)
      break
      ;;
  esac
done
if [ "$1" = "build" ]; then
  printf '%s\\n' '[{"drvPath":"/nix/store/example.drv","outputs":{"out":"/nix/store/firebreak-example"}}]'
  exit 0
fi
if [ "$1" = "path-info" ]; then
  printf '%s\\n' '{"/nix/store/firebreak-example":{"narHash":"sha256-q6urq6urq6urq6urq6urq6urq6urq6urq6urq6urq6s=","narSize":123,"references":[],"signatures":[]}}'
  exit 0
fi
printf '%s\\n' "unexpected nix invocation: $*" >&2
exit 1
`,
    { mode: 0o755 },
  )

  return binDir
}

describe("registry-builder handshake", () => {
  test("builds a prepared publication produced by the registry CLI", () => {
    const packageRoot = makePackageRoot()
    const preparedPath = path.join(packageRoot, "prepared-publication.json")
    const fakeNixDir = makeFakeNixDir()

    const prepareResult = spawnSync(process.execPath, [
      registryBin,
      "prepare-publication",
      packageRoot,
      "--version",
      "0.1.0",
      "--repository-url",
      "https://github.com/firebreak/example",
      "--commit",
      "abc123def456",
      "--system",
      "x86_64-linux",
      "--host-system",
      "aarch64-darwin",
    ], {
      cwd: monorepoRoot,
      encoding: "utf8",
    })

    expect(prepareResult.status).toBe(0)
    writeFileSync(preparedPath, prepareResult.stdout)

    const buildResult = spawnSync(process.execPath, [
      builderBin,
      "build-local",
      preparedPath,
      "--target-system",
      "x86_64-linux",
    ], {
      cwd: monorepoRoot,
      encoding: "utf8",
      env: {
        ...process.env,
        PATH: `${fakeNixDir}${path.delimiter}${process.env.PATH ?? ""}`,
      },
    })

    expect(buildResult.status).toBe(0)
    expect(JSON.parse(buildResult.stdout)).toEqual({
      package: "firebreak/example",
      version: "0.1.0",
      targetSystem: "x86_64-linux",
      outputPaths: ["/nix/store/firebreak-example"],
      outputDigests: [`sha256:${"abab".repeat(16)}`],
      sourceDigest: expect.any(String),
      cache: "attic",
      cachePublicationState: "skipped",
    })
  }, 20000)
})
