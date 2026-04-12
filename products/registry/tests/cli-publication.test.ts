import { describe, expect, test } from "bun:test"
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"

import { parseRegistryCommand, runRegistryCli } from "../src/cli"

const makePackageRoot = () => {
  const packageRoot = mkdtempSync(path.join(tmpdir(), "firebreak-registry-cli-package-root-"))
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

describe("parseRegistryCommand", () => {
  test("parses prepare-publication commands", () => {
    expect(parseRegistryCommand([
      "prepare-publication",
      "/tmp/pkg",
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
    ])).toEqual({
      kind: "prepare-publication",
      packageRoot: "/tmp/pkg",
      version: "0.1.0",
      repositoryUrl: "https://github.com/firebreak/example",
      commit: "abc123def456",
      systems: ["x86_64-linux"],
      hostSystems: ["aarch64-darwin"],
    })
  })
})

describe("runRegistryCli", () => {
  test("emits publication preparation output as JSON", async () => {
    const packageRoot = makePackageRoot()
    const stdout: string[] = []
    const stderr: string[] = []

    const exitCode = await runRegistryCli([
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
      stdout: (line) => stdout.push(line),
      stderr: (line) => stderr.push(line),
    })

    expect(exitCode).toBe(0)
    expect(stderr).toEqual([])
    expect(JSON.parse(stdout[0]!)).toMatchObject({
      packageVersionRecord: {
        package: "firebreak/example",
        version: "0.1.0",
      },
      publicationCandidate: {
        systems: ["x86_64-linux"],
        hostSystems: ["aarch64-darwin"],
      },
    })
  })
})
