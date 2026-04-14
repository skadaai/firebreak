import { describe, expect, test } from "bun:test"
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"

import { buildPreparedPublication } from "../src/local-build"
import type { PreparedPublication } from "../src/prepared-publication"

const makePreparedPublication = (): PreparedPublication => {
  const packageRoot = mkdtempSync(path.join(tmpdir(), "firebreak-builder-package-root-"))
  mkdirSync(packageRoot, { recursive: true })
  writeFileSync(path.join(packageRoot, "firebreak.nix"), "{ }\n")

  return {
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
        flakeRef: `path:${packageRoot}`,
        packageName: "firebreak-example",
      },
    },
    sourceRecord: {
      package: "firebreak/example",
      version: "0.1.0",
      repositoryUrl: "https://github.com/firebreak/example",
      commit: "abc123def456",
      packageRoot,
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
      hostSystems: ["x86_64-linux", "aarch64-darwin"],
      requiredCapabilities: ["interactive-console"],
    },
    sourceClosure: {
      files: ["firebreak.nix", "firebreak.package.json"],
    },
  }
}

const makeFakeNixDir = () => {
  const root = mkdtempSync(path.join(tmpdir(), "firebreak-builder-fake-nix-"))
  const binDir = path.join(root, "bin")
  const logPath = path.join(root, "nix.log")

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
printf '%s\\n' "$@" >>"${logPath}"
if [ "$1" = "build" ]; then
  printf '%s\\n' '@nix {"action":"msg","level":0,"msg":"\\u001b[35;1mwarning:\\u001b[0m test warning"}' >&2
  printf '%s\\n' '@nix {"action":"start","id":1,"type":0,"text":"querying info about missing paths"}' >&2
  printf '%s\\n' '@nix {"action":"stop","id":1}' >&2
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

  return {
    binDir,
    logPath,
  }
}

const makeFakeAtticDir = () => {
  const root = mkdtempSync(path.join(tmpdir(), "firebreak-builder-fake-attic-"))
  const binDir = path.join(root, "bin")
  const logPath = path.join(root, "attic.log")

  mkdirSync(binDir, { recursive: true })
  writeFileSync(
    path.join(binDir, "attic"),
    `#!/usr/bin/env sh
set -eu
printf '%s\\n' "$*" >>"${logPath}"
exit 0
`,
    { mode: 0o755 },
  )

  return {
    binDir,
    logPath,
  }
}

describe("buildPreparedPublication", () => {
  test("builds a declared system through nix and reports digests", async () => {
    const publication = makePreparedPublication()
    const fakeNix = makeFakeNixDir()
    const progress: string[] = []

    const result = await buildPreparedPublication({
      preparedPublication: publication,
      targetSystem: "x86_64-linux",
      env: {
        ...process.env,
        PATH: `${fakeNix.binDir}${path.delimiter}${process.env.PATH ?? ""}`,
      },
      onProgress: (message) => {
        progress.push(message)
      },
    })

    expect(result).toEqual({
      package: "firebreak/example",
      version: "0.1.0",
      targetSystem: "x86_64-linux",
      outputPaths: ["/nix/store/firebreak-example"],
      outputDigests: [`sha256:${"abab".repeat(16)}`],
      sourceDigest: publication.sourceRecord.sourceDigest,
      cache: "attic",
      cachePublicationState: "skipped",
    })
    expect(readFileSync(fakeNix.logPath, "utf8")).toContain("--impure")
    expect(progress).toEqual([
      "warning: test warning",
      "nix: checking cache availability",
      "nix: building /nix/store/example.drv",
      "nix: build progress done=0 expected=1 running=1 failed=0",
      "nix: finished building /nix/store/example.drv",
    ])
  })

  test("fails fast when the target system is not declared", async () => {
    await expect(
      buildPreparedPublication({
        preparedPublication: makePreparedPublication(),
        targetSystem: "aarch64-linux",
        env: process.env,
      }),
    ).rejects.toThrow("target system aarch64-linux is not declared by the prepared publication")
  })

  test("fails fast when the requested target differs from the current host system", async () => {
    const fixture = makePreparedPublication()

    await expect(
      buildPreparedPublication({
        preparedPublication: {
          ...fixture,
          publicationCandidate: {
            ...fixture.publicationCandidate,
            systems: ["aarch64-linux"],
          },
        },
        targetSystem: "aarch64-linux",
        env: process.env,
      }),
    ).rejects.toThrow(/local build only supports the current host system/)
  })

  test("publishes build outputs to Attic when configured", async () => {
    const publication = makePreparedPublication()
    const fakeNix = makeFakeNixDir()
    const fakeAttic = makeFakeAtticDir()
    const progress: string[] = []

    const result = await buildPreparedPublication({
      preparedPublication: publication,
      targetSystem: "x86_64-linux",
      env: {
        ...process.env,
        PATH: `${fakeAttic.binDir}${path.delimiter}${fakeNix.binDir}${path.delimiter}${process.env.PATH ?? ""}`,
        FIREBREAK_BUILDER_ATTIC_SERVER_URL: "https://attic.firebreak.test",
        FIREBREAK_BUILDER_ATTIC_CACHE: "public",
        FIREBREAK_BUILDER_ATTIC_TOKEN: "builder-token",
      },
      onProgress: (message) => {
        progress.push(message)
      },
    })

    expect(result.cachePublicationState).toBe("published")
    expect(readFileSync(fakeAttic.logPath, "utf8")).toEqual(
      "login --set-default firebreak-builder https://attic.firebreak.test builder-token\n"
      + "push firebreak-builder:public /nix/store/firebreak-example\n",
    )
    expect(progress).toContain("authenticating to Attic cache public")
    expect(progress).toContain("publishing 1 build outputs to Attic cache public")
    expect(progress).toContain("published build outputs to Attic cache public")
  })
})
