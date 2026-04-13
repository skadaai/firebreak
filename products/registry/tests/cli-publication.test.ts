import { describe, expect, test } from "bun:test"
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"

import { parseRegistryCommand, runRegistryCli } from "../src/cli"
import { openRegistryStateStore } from "../src/state-store"

const makePackageRoot = () => {
  const packageRoot = mkdtempSync(path.join(tmpdir(), "firebreak-registry-cli-package-root-"))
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

  test("parses submit-publication commands", () => {
    expect(parseRegistryCommand([
      "submit-publication",
      "/tmp/prepared.json",
      "--author",
      "community-maintainers",
      "--author-key-id",
      "community-key",
      "--author-signature",
      "signed-publication",
      "--submitted-at",
      "2026-04-13T00:00:00Z",
    ])).toEqual({
      kind: "submit-publication",
      publicationPath: "/tmp/prepared.json",
      author: "community-maintainers",
      authorKeyId: "community-key",
      authorSignature: "signed-publication",
      submittedAt: "2026-04-13T00:00:00Z",
    })
  })

  test("parses publish-local-release commands", () => {
    expect(parseRegistryCommand([
      "publish-local-release",
      "/tmp/prepared.json",
      "/tmp/build-result.json",
    ])).toEqual({
      kind: "publish-local-release",
      publicationPath: "/tmp/prepared.json",
      buildResultPath: "/tmp/build-result.json",
    })
  })

  test("parses bundle-publication-source commands", () => {
    expect(parseRegistryCommand([
      "bundle-publication-source",
      "/tmp/prepared.json",
      "/tmp/source-bundle.tar.gz",
    ])).toEqual({
      kind: "bundle-publication-source",
      publicationPath: "/tmp/prepared.json",
      outputPath: "/tmp/source-bundle.tar.gz",
    })
  })

  test("parses record-namespace commands", () => {
    expect(parseRegistryCommand([
      "record-namespace",
      "/tmp/openai-namespace.json",
    ])).toEqual({
      kind: "record-namespace",
      recordPath: "/tmp/openai-namespace.json",
    })
  })

  test("parses versions commands", () => {
    expect(parseRegistryCommand([
      "versions",
      "community/example",
    ])).toEqual({
      kind: "versions",
      packageName: "community/example",
    })
  })

  test("parses inspect commands", () => {
    expect(parseRegistryCommand([
      "inspect",
      "community/example@0.1.0",
    ])).toEqual({
      kind: "inspect",
      reference: "community/example@0.1.0",
    })
  })

  test("parses build-submission commands", () => {
    expect(parseRegistryCommand([
      "build-submission",
      "submission-123",
    ])).toEqual({
      kind: "build-submission",
      submissionId: "submission-123",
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
        package: "community/example",
        version: "0.1.0",
      },
      publicationCandidate: {
        systems: ["x86_64-linux"],
        hostSystems: ["aarch64-darwin"],
      },
    })
  })

  test("persists a prepared publication into the registry state store", async () => {
    const packageRoot = makePackageRoot()
    const stateRoot = mkdtempSync(path.join(tmpdir(), "firebreak-registry-cli-state-root-"))
    const preparedOutput: string[] = []

    const prepareExitCode = await runRegistryCli([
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
      stdout: (line) => preparedOutput.push(line),
      stderr: () => {},
    }, {
      FIREBREAK_REGISTRY_STATE_ROOT: stateRoot,
    })

    expect(prepareExitCode).toBe(0)

    const preparedPath = path.join(stateRoot, "prepared-publication.json")
    writeFileSync(preparedPath, preparedOutput[0]!)

    const stdout: string[] = []
    const stderr: string[] = []
    const submitExitCode = await runRegistryCli([
      "submit-publication",
      preparedPath,
      "--author",
      "community-maintainers",
      "--author-key-id",
      "community-key",
      "--author-signature",
      "signed-publication",
      "--submitted-at",
      "2026-04-13T00:00:00Z",
    ], {
      stdout: (line) => stdout.push(line),
      stderr: (line) => stderr.push(line),
    }, {
      FIREBREAK_REGISTRY_STATE_ROOT: stateRoot,
    })

    expect(submitExitCode).toBe(0)
    expect(stderr).toEqual([])
    expect(JSON.parse(stdout[0]!)).toEqual({
      stored: "publication",
      package: "community/example",
      version: "0.1.0",
      stateRoot,
    })

    const store = openRegistryStateStore(stateRoot)
    expect(store.getPublicationRecord("community/example", "0.1.0")).toMatchObject({
      author: "community-maintainers",
      channel: "stable",
      sourceDigest: expect.any(String),
    })
    store.close()
  })

  test("publishes a local release from prepared publication and build result JSON", async () => {
    const packageRoot = makePackageRoot()
    const stateRoot = mkdtempSync(path.join(tmpdir(), "firebreak-registry-cli-release-state-root-"))
    const preparedOutput: string[] = []

    const prepareExitCode = await runRegistryCli([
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
      stdout: (line) => preparedOutput.push(line),
      stderr: () => {},
    }, {
      FIREBREAK_REGISTRY_STATE_ROOT: stateRoot,
    })

    expect(prepareExitCode).toBe(0)

    const preparedPath = path.join(stateRoot, "prepared-publication.json")
    writeFileSync(preparedPath, preparedOutput[0]!)

    const buildResultPath = path.join(stateRoot, "build-result.json")
    writeFileSync(buildResultPath, `${JSON.stringify({
      package: "community/example",
      version: "0.1.0",
      targetSystem: "x86_64-linux",
      outputPaths: ["/nix/store/firebreak-example"],
      outputDigests: [`sha256:${"b".repeat(64)}`],
      sourceDigest: JSON.parse(preparedOutput[0]!).sourceRecord.sourceDigest,
      cache: "attic",
    }, null, 2)}\n`)

    const stdout: string[] = []
    const stderr: string[] = []
    const publishExitCode = await runRegistryCli([
      "publish-local-release",
      preparedPath,
      buildResultPath,
    ], {
      stdout: (line) => stdout.push(line),
      stderr: (line) => stderr.push(line),
    }, {
      FIREBREAK_REGISTRY_STATE_ROOT: stateRoot,
    })

    expect(publishExitCode).toBe(0)
    expect(stderr).toEqual([])
    expect(JSON.parse(stdout[0]!)).toMatchObject({
      stored: "release",
      package: "community/example",
      version: "0.1.0",
      status: "published",
      targetSystem: "x86_64-linux",
      sourceBundleDigest: expect.stringMatching(/^sha256:[a-f0-9]{64}$/),
    })
  })

  test("records namespace ownership metadata", async () => {
    const stateRoot = mkdtempSync(path.join(tmpdir(), "firebreak-registry-cli-namespace-state-root-"))
    const namespacePath = path.join(stateRoot, "namespace.json")
    writeFileSync(namespacePath, `${JSON.stringify({
      namespace: "openai",
      owner: {
        kind: "subject",
        externalId: "subject/openai-maintainer",
      },
      reserved: false,
    }, null, 2)}\n`)

    const stdout: string[] = []

    expect(await runRegistryCli([
      "record-namespace",
      namespacePath,
    ], {
      stdout: (line) => stdout.push(line),
      stderr: () => {},
    }, {
      FIREBREAK_REGISTRY_STATE_ROOT: stateRoot,
    })).toBe(0)

    expect(JSON.parse(stdout[0]!)).toEqual({
      stored: "namespace",
      namespace: "openai",
      owner: {
        kind: "subject",
        externalId: "subject/openai-maintainer",
      },
      reserved: false,
    })
  })

  test("reads versions and inspect payloads from persisted registry state", async () => {
    const packageRoot = makePackageRoot()
    const stateRoot = mkdtempSync(path.join(tmpdir(), "firebreak-registry-cli-inspect-state-root-"))
    const preparedOutput: string[] = []

    const prepareExitCode = await runRegistryCli([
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
      stdout: (line) => preparedOutput.push(line),
      stderr: () => {},
    }, {
      FIREBREAK_REGISTRY_STATE_ROOT: stateRoot,
    })

    expect(prepareExitCode).toBe(0)

    const preparedPath = path.join(stateRoot, "prepared-publication.json")
    writeFileSync(preparedPath, preparedOutput[0]!)
    const buildResultPath = path.join(stateRoot, "build-result.json")
    writeFileSync(buildResultPath, `${JSON.stringify({
      package: "community/example",
      version: "0.1.0",
      targetSystem: "x86_64-linux",
      outputPaths: ["/nix/store/firebreak-example"],
      outputDigests: [`sha256:${"b".repeat(64)}`],
      sourceDigest: JSON.parse(preparedOutput[0]!).sourceRecord.sourceDigest,
      cache: "attic",
    }, null, 2)}\n`)

    await runRegistryCli([
      "submit-publication",
      preparedPath,
      "--author",
      "community-maintainers",
      "--author-key-id",
      "community-key",
      "--author-signature",
      "signed-publication",
      "--submitted-at",
      "2026-04-13T00:00:00Z",
    ], {
      stdout: () => {},
      stderr: () => {},
    }, {
      FIREBREAK_REGISTRY_STATE_ROOT: stateRoot,
    })

    await runRegistryCli([
      "publish-local-release",
      preparedPath,
      buildResultPath,
    ], {
      stdout: () => {},
      stderr: () => {},
    }, {
      FIREBREAK_REGISTRY_STATE_ROOT: stateRoot,
    })

    const versionsOutput: string[] = []
    const inspectOutput: string[] = []

    expect(await runRegistryCli([
      "versions",
      "community/example",
    ], {
      stdout: (line) => versionsOutput.push(line),
      stderr: () => {},
    }, {
      FIREBREAK_REGISTRY_STATE_ROOT: stateRoot,
    })).toBe(0)

    expect(await runRegistryCli([
      "inspect",
      "community/example",
    ], {
      stdout: (line) => inspectOutput.push(line),
      stderr: () => {},
    }, {
      FIREBREAK_REGISTRY_STATE_ROOT: stateRoot,
    })).toBe(0)

    expect(JSON.parse(versionsOutput[0]!)).toEqual({
      package: "community/example",
      versions: ["0.1.0"],
    })
    expect(JSON.parse(inspectOutput[0]!)).toMatchObject({
      package: "community/example",
      version: "0.1.0",
      releaseRecord: {
        status: "published",
      },
    })
  })
})
