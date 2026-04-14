import { afterEach, describe, expect, test } from "bun:test"
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"

import { preparePublication } from "../src/publication-preparation"

const createdRoots: string[] = []

const makePackageRoot = () => {
  const packageRoot = mkdtempSync(path.join(tmpdir(), "firebreak-registry-package-root-"))
  createdRoots.push(packageRoot)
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

afterEach(() => {
  while (createdRoots.length > 0) {
    rmSync(createdRoots.pop()!, { recursive: true, force: true })
  }
})

describe("preparePublication", () => {
  test("creates a deterministic publication candidate from a package root", () => {
    const packageRoot = makePackageRoot()

    const publication = preparePublication({
      packageRoot,
      version: "0.1.0",
      repositoryUrl: "https://github.com/firebreak/example",
      commit: "abc123def456",
      systems: ["x86_64-linux"],
      hostSystems: ["x86_64-linux", "aarch64-darwin"],
    })

    expect(publication.packageVersionRecord).toEqual({
      package: "firebreak/example",
      version: "0.1.0",
      description: "Example package",
      license: "FSL-1.1-MIT",
      homepage: "https://github.com/firebreak/example",
      repositoryUrl: "https://github.com/firebreak/example",
      launch: {
        type: "nix-package",
        description: "Example Firebreak VM",
        flakeRef: `path:${packageRoot}`,
        packageName: "firebreak-example",
      },
    })

    expect(publication.sourceRecord.packageRoot).toBe(packageRoot)
    expect(publication.sourceRecord.manifestPath).toBe("firebreak.package.json")
    expect(publication.sourceRecord.sourceDigest).toMatch(/^sha256:[a-f0-9]{64}$/)
    expect(publication.sourceRecord.manifestDigest).toMatch(/^sha256:[a-f0-9]{64}$/)
    expect(publication.publicationCandidate).toEqual({
      package: "firebreak/example",
      version: "0.1.0",
      channel: "stable",
      sourceDigest: publication.sourceRecord.sourceDigest,
      manifestDigest: publication.sourceRecord.manifestDigest,
      systems: ["x86_64-linux"],
      hostSystems: ["x86_64-linux", "aarch64-darwin"],
      requiredCapabilities: ["interactive-console"],
    })
    expect(publication.sourceClosure.files).toEqual([
      "firebreak.nix",
      "firebreak.package.json",
      "flake.nix",
      "tests/smoke.nix",
    ])
  })

  test("fails fast when the source closure escapes the package root", () => {
    const packageRoot = makePackageRoot()
    writeFileSync(
      path.join(packageRoot, "firebreak.package.json"),
      `${JSON.stringify({
        package: "firebreak/example",
        description: "Example package",
        license: "FSL-1.1-MIT",
        homepage: "https://github.com/firebreak/example",
        channel: "stable",
        requiredCapabilities: [],
        launch: {
          type: "nix-package",
          description: "Example Firebreak VM",
          packageName: "firebreak-example",
        },
        source: {
          include: ["../escape"],
        },
      }, null, 2)}\n`,
    )

    expect(() =>
      preparePublication({
        packageRoot,
        version: "0.1.0",
        repositoryUrl: "https://github.com/firebreak/example",
        commit: "abc123def456",
        systems: ["x86_64-linux"],
        hostSystems: ["x86_64-linux"],
      }),
    ).toThrow("source.include[0] must stay inside the package root")
  })

  test("fails fast when the repository URL is not public https", () => {
    const packageRoot = makePackageRoot()

    expect(() =>
      preparePublication({
        packageRoot,
        version: "0.1.0",
        repositoryUrl: "git@github.com:firebreak/example.git",
        commit: "abc123def456",
        systems: ["x86_64-linux"],
        hostSystems: ["x86_64-linux"],
      }),
    ).toThrow("repositoryUrl must use https://")
  })

  test("fails fast when the source closure includes a symbolic link", () => {
    const packageRoot = makePackageRoot()
    symlinkSync(path.join(packageRoot, "tests", "smoke.nix"), path.join(packageRoot, "linked-smoke.nix"))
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
            "linked-smoke.nix",
          ],
        },
      }, null, 2)}\n`,
    )

    expect(() =>
      preparePublication({
        packageRoot,
        version: "0.1.0",
        repositoryUrl: "https://github.com/firebreak/example",
        commit: "abc123def456",
        systems: ["x86_64-linux"],
        hostSystems: ["x86_64-linux"],
      }),
    ).toThrow("source path must not contain symbolic links")
  })
})
