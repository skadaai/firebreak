import { describe, expect, test } from "bun:test"
import { existsSync, mkdtempSync, mkdirSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { getVersionSourceBundlePath } from "../../../platform/contracts/lib/registry-state-layout.js"

import { preparePublication } from "../src/publication-preparation"
import { publishLocalRelease, validateLocalBuildResult } from "../src/release-publication"
import { openRegistryStateStore } from "../src/state-store"

const makePackageRoot = () => {
  const packageRoot = mkdtempSync(path.join(tmpdir(), "firebreak-registry-release-package-"))
  mkdirSync(path.join(packageRoot, "tests"), { recursive: true })
  writeFileSync(path.join(packageRoot, "firebreak.nix"), "{ }\n")
  writeFileSync(path.join(packageRoot, "flake.nix"), "{ }\n")
  writeFileSync(path.join(packageRoot, "tests", "smoke.nix"), "{ }\n")
  writeFileSync(
    path.join(packageRoot, "firebreak.package.json"),
    `${JSON.stringify({
      package: "community/example",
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

describe("publishLocalRelease", () => {
  test("stores a source bundle and publishes a local release for a complete single-system build", async () => {
    const packageRoot = makePackageRoot()
    const stateRoot = mkdtempSync(path.join(tmpdir(), "firebreak-registry-release-state-"))
    const preparedPublication = preparePublication({
      packageRoot,
      version: "0.1.0",
      repositoryUrl: "https://github.com/firebreak/example",
      commit: "abc123def456",
      systems: ["x86_64-linux"],
      hostSystems: ["x86_64-linux"],
    })

    const result = await publishLocalRelease({
      stateRoot,
      preparedPublication,
      buildResult: validateLocalBuildResult({
        package: "community/example",
        version: "0.1.0",
        targetSystem: "x86_64-linux",
        outputPaths: ["/nix/store/firebreak-example"],
        outputDigests: [`sha256:${"b".repeat(64)}`],
        sourceDigest: preparedPublication.sourceRecord.sourceDigest,
        cache: "attic",
      }),
    })

    expect(result).toEqual({
      stored: "release",
      package: "community/example",
      version: "0.1.0",
      status: "published",
      targetSystem: "x86_64-linux",
      sourceBundleDigest: result.sourceBundleDigest,
      missingSystems: [],
    })
    expect(existsSync(getVersionSourceBundlePath(stateRoot, "community/example", "0.1.0"))).toBe(true)

    const store = openRegistryStateStore(stateRoot)
    expect(store.getBuildRecord("community/example", "0.1.0", "x86_64-linux")).toMatchObject({
      status: "passed",
      cachePublicationState: "skipped",
    })
    expect(store.getReleaseRecord("community/example", "0.1.0")).toMatchObject({
      status: "published",
      sourceBundleDigest: result.sourceBundleDigest,
      launch: {
        packageName: "firebreak-example",
      },
    })
    store.close()
  })

  test("rejects the release when declared systems are missing", async () => {
    const packageRoot = makePackageRoot()
    const stateRoot = mkdtempSync(path.join(tmpdir(), "firebreak-registry-release-state-"))
    const preparedPublication = preparePublication({
      packageRoot,
      version: "0.1.0",
      repositoryUrl: "https://github.com/firebreak/example",
      commit: "abc123def456",
      systems: ["x86_64-linux", "aarch64-linux"],
      hostSystems: ["x86_64-linux"],
    })

    const result = await publishLocalRelease({
      stateRoot,
      preparedPublication,
      buildResult: validateLocalBuildResult({
        package: "community/example",
        version: "0.1.0",
        targetSystem: "x86_64-linux",
        outputPaths: ["/nix/store/firebreak-example"],
        outputDigests: [`sha256:${"b".repeat(64)}`],
        sourceDigest: preparedPublication.sourceRecord.sourceDigest,
        cache: "attic",
      }),
    })

    expect(result.status).toBe("rejected")
    expect(result.missingSystems).toEqual(["aarch64-linux"])
  })

  test("publishes once all declared systems have passed across multiple builds", async () => {
    const packageRoot = makePackageRoot()
    const stateRoot = mkdtempSync(path.join(tmpdir(), "firebreak-registry-release-state-"))
    const preparedPublication = preparePublication({
      packageRoot,
      version: "0.1.0",
      repositoryUrl: "https://github.com/firebreak/example",
      commit: "abc123def456",
      systems: ["x86_64-linux", "aarch64-linux"],
      hostSystems: ["x86_64-linux"],
    })

    const firstResult = await publishLocalRelease({
      stateRoot,
      preparedPublication,
      buildResult: validateLocalBuildResult({
        package: "community/example",
        version: "0.1.0",
        targetSystem: "x86_64-linux",
        outputPaths: ["/nix/store/firebreak-example-x86_64"],
        outputDigests: [`sha256:${"b".repeat(64)}`],
        sourceDigest: preparedPublication.sourceRecord.sourceDigest,
        cache: "attic",
      }),
    })

    expect(firstResult.status).toBe("rejected")
    expect(firstResult.missingSystems).toEqual(["aarch64-linux"])

    const secondResult = await publishLocalRelease({
      stateRoot,
      preparedPublication,
      buildResult: validateLocalBuildResult({
        package: "community/example",
        version: "0.1.0",
        targetSystem: "aarch64-linux",
        outputPaths: ["/nix/store/firebreak-example-aarch64"],
        outputDigests: [`sha256:${"c".repeat(64)}`],
        sourceDigest: preparedPublication.sourceRecord.sourceDigest,
        cache: "attic",
      }),
    })

    expect(secondResult.status).toBe("published")
    expect(secondResult.missingSystems).toEqual([])
  })
})
