import { describe, expect, test } from "bun:test"
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"

import { parseBuilderCommand, runBuilderCli } from "../src/cli"
import { writeSourceBundleFixture } from "../src/source-bundle-build"

const makePreparedPublicationFile = () => {
  const root = mkdtempSync(path.join(tmpdir(), "firebreak-builder-cli-"))
  const filePath = path.join(root, "prepared-publication.json")

  writeFileSync(
    filePath,
    `${JSON.stringify({
      packageVersionRecord: {
        package: "firebreak/example",
        version: "0.1.0",
        description: "Example package",
        license: "FSL-1.1-MIT",
        homepage: "https://github.com/firebreak/example",
        repositoryUrl: "https://github.com/firebreak/example",
        launch: {
          type: "nix-package",
          description: "Example Firebreak VM",
          flakeRef: "path:/tmp/example",
          packageName: "firebreak-example",
        },
      },
      sourceRecord: {
        package: "firebreak/example",
        version: "0.1.0",
        repositoryUrl: "https://github.com/firebreak/example",
        commit: "abc123def456",
        packageRoot: "/tmp/example",
        sourceDigest: `sha256:${"a".repeat(64)}`,
        manifestPath: "firebreak.package.json",
        manifestDigest: `sha256:${"b".repeat(64)}`,
      },
      publicationCandidate: {
        package: "firebreak/example",
        version: "0.1.0",
        channel: "stable",
        sourceDigest: `sha256:${"a".repeat(64)}`,
        manifestDigest: `sha256:${"b".repeat(64)}`,
        systems: ["x86_64-linux"],
        hostSystems: ["aarch64-darwin"],
        requiredCapabilities: [],
      },
      sourceClosure: {
        files: ["firebreak.nix", "firebreak.package.json"],
      },
    }, null, 2)}\n`,
  )

  return filePath
}

const makeFakeNixDir = () => {
  const root = mkdtempSync(path.join(tmpdir(), "firebreak-builder-cli-fake-nix-"))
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
  printf '%s\\n' '@nix {"action":"start","id":2,"type":105,"text":"building '\\''/nix/store/example.drv'\\''"}' >&2
  printf '%s\\n' '@nix {"action":"result","id":2,"type":105,"fields":[0,1,1,0]}' >&2
  printf '%s\\n' '@nix {"action":"stop","id":2}' >&2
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

const makeSourceBundleArchive = () => {
  const root = mkdtempSync(path.join(tmpdir(), "firebreak-builder-cli-source-bundle-"))
  const archivePath = path.join(root, "source-bundle.tar.gz")

  writeSourceBundleFixture({
    archivePath,
    files: {
      "firebreak.nix": "{ }\n",
      "firebreak.package.json": `${JSON.stringify({ package: "firebreak/example" }, null, 2)}\n`,
      "nested/flake.nix": "{ }\n",
    },
  })

  return archivePath
}

describe("parseBuilderCommand", () => {
  test("parses plan-build commands", () => {
    expect(parseBuilderCommand([
      "plan-build",
      "firebreak/example@0.1.0",
      "--target-system",
      "x86_64-linux",
      "--host-system",
      "aarch64-darwin",
    ])).toEqual({
      kind: "plan-build",
      releaseReference: "firebreak/example@0.1.0",
      targetSystem: "x86_64-linux",
      hostSystem: "aarch64-darwin",
    })
  })

  test("parses build-local commands", () => {
    expect(parseBuilderCommand([
      "build-local",
      "/tmp/prepared-publication.json",
      "--target-system",
      "x86_64-linux",
      "--firebreak-input-ref",
      "path:/tmp/firebreak",
    ])).toEqual({
      kind: "build-local",
      publicationPath: "/tmp/prepared-publication.json",
      targetSystem: "x86_64-linux",
      firebreakInputRef: "path:/tmp/firebreak",
    })
  })

  test("parses build-source-bundle commands", () => {
    expect(parseBuilderCommand([
      "build-source-bundle",
      "/tmp/prepared-publication.json",
      "/tmp/source-bundle.tar.gz",
      "--target-system",
      "x86_64-linux",
      "--firebreak-input-ref",
      "path:/tmp/firebreak",
    ])).toEqual({
      kind: "build-source-bundle",
      publicationPath: "/tmp/prepared-publication.json",
      sourceBundlePath: "/tmp/source-bundle.tar.gz",
      targetSystem: "x86_64-linux",
      firebreakInputRef: "path:/tmp/firebreak",
    })
  })

  test("parses work commands", () => {
    expect(parseBuilderCommand([
      "work",
      "--registry-url",
      "http://127.0.0.1:3100",
      "--once",
      "--poll-interval-ms",
      "250",
    ])).toEqual({
      kind: "work",
      registryUrl: "http://127.0.0.1:3100",
      once: true,
      pollIntervalMs: 250,
    })
  })
})

describe("runBuilderCli", () => {
  test("emits doctor output as JSON", async () => {
    const stdout: string[] = []
    const stderr: string[] = []

    const exitCode = await runBuilderCli(["doctor"], {
      stdout: (line) => stdout.push(line),
      stderr: (line) => stderr.push(line),
    })

    expect(exitCode).toBe(0)
    expect(stderr).toEqual([])
    expect(JSON.parse(stdout[0]!)).toEqual({
      service: "builder",
      runtime: "bun",
      artifactCache: "attic",
      metadataSource: "registry-release",
    })
  })

  test("emits build-local output as JSON", async () => {
    const stdout: string[] = []
    const stderr: string[] = []
    const publicationPath = makePreparedPublicationFile()
    const fakeNixDir = makeFakeNixDir()

    const exitCode = await runBuilderCli([
      "build-local",
      publicationPath,
      "--target-system",
      "x86_64-linux",
    ], {
      stdout: (line) => stdout.push(line),
      stderr: (line) => stderr.push(line),
    }, {
      ...process.env,
      PATH: `${fakeNixDir}${path.delimiter}${process.env.PATH ?? ""}`,
    })

    expect(exitCode).toBe(0)
    expect(stderr).toEqual([
      "firebreak-builder: starting local Nix build for x86_64-linux",
      "firebreak-builder: nix: building /nix/store/example.drv",
      "firebreak-builder: nix: build progress done=0 expected=1 running=1 failed=0",
      "firebreak-builder: nix: finished building /nix/store/example.drv",
      "firebreak-builder: collecting output metadata",
      "firebreak-builder: completed local Nix build for x86_64-linux",
    ])
    expect(JSON.parse(stdout[0]!)).toEqual({
      package: "firebreak/example",
      version: "0.1.0",
      targetSystem: "x86_64-linux",
      outputPaths: ["/nix/store/firebreak-example"],
      outputDigests: [`sha256:${"abab".repeat(16)}`],
      sourceDigest: `sha256:${"a".repeat(64)}`,
      cache: "attic",
      cachePublicationState: "skipped",
    })
  })

  test("emits build-source-bundle output as JSON", async () => {
    const stdout: string[] = []
    const stderr: string[] = []
    const publicationPath = makePreparedPublicationFile()
    const sourceBundlePath = makeSourceBundleArchive()
    const fakeNixDir = makeFakeNixDir()

    const exitCode = await runBuilderCli([
      "build-source-bundle",
      publicationPath,
      sourceBundlePath,
      "--target-system",
      "x86_64-linux",
    ], {
      stdout: (line) => stdout.push(line),
      stderr: (line) => stderr.push(line),
    }, {
      ...process.env,
      PATH: `${fakeNixDir}${path.delimiter}${process.env.PATH ?? ""}`,
    })

    expect(exitCode).toBe(0)
    expect(stderr).toEqual([
      "firebreak-builder: starting trusted source-bundle build for x86_64-linux",
      "firebreak-builder: nix: building /nix/store/example.drv",
      "firebreak-builder: nix: build progress done=0 expected=1 running=1 failed=0",
      "firebreak-builder: nix: finished building /nix/store/example.drv",
      "firebreak-builder: collecting output metadata",
      "firebreak-builder: completed trusted source-bundle build for x86_64-linux",
    ])
    expect(JSON.parse(stdout[0]!)).toEqual({
      package: "firebreak/example",
      version: "0.1.0",
      targetSystem: "x86_64-linux",
      outputPaths: ["/nix/store/firebreak-example"],
      outputDigests: [`sha256:${"abab".repeat(16)}`],
      sourceDigest: `sha256:${"a".repeat(64)}`,
      cache: "attic",
      cachePublicationState: "skipped",
    })
  })
})
