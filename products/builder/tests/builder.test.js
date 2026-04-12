import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import crypto from "node:crypto"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import test from "node:test"
import { fileURLToPath } from "node:url"

const testFilePath = fileURLToPath(import.meta.url)
const testDirectory = path.dirname(testFilePath)
const monorepoRoot = path.resolve(testDirectory, "..", "..", "..")
const registryBin = path.join(monorepoRoot, "products", "registry", "bin", "firebreak-registry.js")
const builderBin = path.join(monorepoRoot, "products", "builder", "bin", "firebreak-builder.js")

const makeTempRoot = () => fs.mkdtempSync(path.join(os.tmpdir(), "firebreak-builder-test-"))

const runRegistry = (args) => spawnSync(process.execPath, [registryBin, ...args], {
  cwd: monorepoRoot,
  encoding: "utf8",
})

const runBuilder = (args, env = {}) => spawnSync(process.execPath, [builderBin, ...args], {
  cwd: monorepoRoot,
  encoding: "utf8",
  env: {
    ...process.env,
    ...env,
  },
})

const createSigningKeys = (tmpRoot, prefix) => {
  fs.mkdirSync(tmpRoot, { recursive: true })
  const keyPair = crypto.generateKeyPairSync("rsa", {
    modulusLength: 2048,
  })

  const privateKeyPath = path.join(tmpRoot, `${prefix}-private.pem`)
  const publicKeyPath = path.join(tmpRoot, `${prefix}-public.pem`)
  fs.writeFileSync(privateKeyPath, keyPair.privateKey.export({ format: "pem", type: "pkcs1" }))
  fs.writeFileSync(publicKeyPath, keyPair.publicKey.export({ format: "pem", type: "pkcs1" }))

  return {
    privateKeyPath,
    publicKeyPath,
  }
}

const makeFakeNixDir = (tmpRoot) => {
  const binDir = path.join(tmpRoot, "bin")
  const argsFile = path.join(tmpRoot, "nix.args.json")

  fs.mkdirSync(binDir, { recursive: true })
  fs.writeFileSync(
    path.join(binDir, "nix"),
    `#!/usr/bin/env sh
set -eu
printf '%s\\n' "$@" >"${argsFile}"
if [ "\${1:-}" = "build" ]; then
  printf '%s\\n' '[{"outputs":{"out":"/nix/store/fake-codex-out"}}]'
  exit 0
fi
if [ "\${1:-}" = "path-info" ]; then
  printf '%s\\n' '{"/nix/store/fake-codex-out":{"narHash":"sha256-q6urq6urq6urq6urq6urq6urq6urq6urq6urq6urq6s="}}'
  exit 0
fi
printf '%s\\n' "unexpected nix invocation: $*" >&2
exit 1
`,
    { mode: 0o755 }
  )

  return {
    binDir,
    argsFile,
  }
}

const createPackageRoot = (tmpRoot, manifestOverrides = {}) => {
  const packageRoot = path.join(tmpRoot, "package")
  fs.mkdirSync(path.join(packageRoot, "src"), { recursive: true })
  fs.writeFileSync(path.join(packageRoot, "firebreak.nix"), "{ }\n")
  fs.writeFileSync(path.join(packageRoot, "README.md"), "# Example\n")
  fs.writeFileSync(path.join(packageRoot, "src", "tool.sh"), "echo ok\n")
  fs.mkdirSync(path.join(packageRoot, ".git"))
  fs.writeFileSync(path.join(packageRoot, "firebreak.publish.json"), `${JSON.stringify({
    package: "firebreak/codex",
    version: "1.2.3",
    description: "Codex package",
    license: "MIT",
    homepage: "https://example.com/codex",
    repositoryUrl: "https://github.com/firebreak/codex",
    commit: "abc123def456",
    channel: "stable",
    systems: ["x86_64-linux", "aarch64-linux"],
    hostSystems: ["x86_64-linux", "aarch64-linux", "aarch64-darwin"],
    requiredCapabilities: ["interactive-console"],
    launch: {
      type: "nix-package",
      description: "Codex local Firebreak VM",
      flakeRef: "github:skadaai/firebreak?dir=products/runner",
      packageName: "firebreak-codex",
    },
    source: {
      include: ["firebreak.nix", "firebreak.publish.json", "README.md", "src"],
    },
    ...manifestOverrides,
  }, null, 2)}\n`)

  return packageRoot
}

const publishPackage = ({ stateRoot, packageRoot, authorKey }) => {
  let result = runRegistry(["init", "--state-root", stateRoot])
  assert.equal(result.status, 0)
  result = runRegistry([
    "create-namespace",
    "--state-root", stateRoot,
    "--namespace", "firebreak",
    "--owner", "maintainer@example.com",
    "--public-key", authorKey.publicKeyPath,
  ])
  assert.equal(result.status, 0)
  result = runRegistry([
    "publish",
    "--state-root", stateRoot,
    "--package-root", packageRoot,
    "--author", "maintainer@example.com",
    "--signing-key", authorKey.privateKeyPath,
    "--signing-key-id", "author-key",
  ])
  assert.equal(result.status, 0)
  return JSON.parse(result.stdout)
}

test("publishes a stable release only after all declared builds and validations pass", () => {
  const tmpRoot = makeTempRoot()
  const stateRoot = path.join(tmpRoot, "state")
  const packageRoot = createPackageRoot(tmpRoot)
  const authorKey = createSigningKeys(tmpRoot, "author")
  const firebreakKey = createSigningKeys(tmpRoot, "firebreak")
  const publication = publishPackage({ stateRoot, packageRoot, authorKey })

  let result = runBuilder([
    "record-guest-artifact",
    "--state-root", stateRoot,
    "--guest-architecture", "x86_64-linux",
    "--boot-base", "interactive",
    "--runtime-version", "2026.04",
    "--contract-version", "1",
    "--artifact-digest", `sha256:${"1".repeat(64)}`,
  ])
  assert.equal(result.status, 0)

  result = runBuilder([
    "record-guest-artifact",
    "--state-root", stateRoot,
    "--guest-architecture", "aarch64-linux",
    "--boot-base", "interactive",
    "--runtime-version", "2026.04",
    "--contract-version", "1",
    "--artifact-digest", `sha256:${"2".repeat(64)}`,
  ])
  assert.equal(result.status, 0)

  for (const targetSystem of publication.publicationRecord.systems) {
    result = runBuilder([
      "record-build",
      "--state-root", stateRoot,
      "--system", targetSystem,
      "--status", "passed",
      "--cache-publication-state", "published",
      "--output-digest", `sha256:${targetSystem.startsWith("x86_64") ? "a".repeat(64) : "b".repeat(64)}`,
      "--source-digest", publication.sourceRecord.sourceDigest,
      "--signing-key", firebreakKey.privateKeyPath,
      "--signing-key-id", "firebreak-key",
      "--cache-url", "https://cache.firebreak.dev",
      "firebreak/codex@1.2.3",
    ])
    assert.equal(result.status, 0)
  }

  const backends = {
    "x86_64-linux": "cloud-hypervisor",
    "aarch64-linux": "cloud-hypervisor",
    "aarch64-darwin": "vfkit",
  }
  for (const hostSystem of publication.publicationRecord.hostSystems) {
    result = runBuilder([
      "record-validation",
      "--state-root", stateRoot,
      "--host-system", hostSystem,
      "--runtime-backend", backends[hostSystem],
      "--status", "passed",
      "--required-capabilities", "interactive-console",
      "--evidence-links", `artifacts://${hostSystem}`,
      "firebreak/codex@1.2.3",
    ])
    assert.equal(result.status, 0)
  }

  result = runBuilder([
    "gate-release",
    "--state-root", stateRoot,
    "firebreak/codex@1.2.3",
  ])
  assert.equal(result.status, 0)

  const releaseRecord = JSON.parse(result.stdout)
  assert.equal(releaseRecord.status, "published")
  assert.equal(releaseRecord.launch.packageName, "firebreak-codex")
  assert.ok(releaseRecord.sourceSnapshotPath.endsWith(path.join("versions", "1.2.3", "source-snapshot")))

  result = runBuilder([
    "inspect",
    "--state-root", stateRoot,
    "firebreak/codex@1.2.3",
  ])
  assert.equal(result.status, 0)
  const builderState = JSON.parse(result.stdout)
  assert.equal(builderState.releaseRecord.status, "published")
  assert.ok(builderState.validationRecords["aarch64-darwin"])
  assert.ok(builderState.artifactRecords["x86_64-linux"])
  assert.equal(builderState.packageVersionRecord.launch.packageName, "firebreak-codex")
  assert.equal(fs.readFileSync(path.join(builderState.sourceSnapshotPath, "src", "tool.sh"), "utf8"), "echo ok\n")
})

test("rejects stable release when the declared matrix is incomplete", () => {
  const tmpRoot = makeTempRoot()
  const stateRoot = path.join(tmpRoot, "state")
  const packageRoot = createPackageRoot(tmpRoot)
  const authorKey = createSigningKeys(tmpRoot, "author")
  const firebreakKey = createSigningKeys(tmpRoot, "firebreak")
  const publication = publishPackage({ stateRoot, packageRoot, authorKey })

  let result = runBuilder([
    "record-build",
    "--state-root", stateRoot,
    "--system", "x86_64-linux",
    "--status", "passed",
    "--cache-publication-state", "published",
    "--output-digest", `sha256:${"a".repeat(64)}`,
    "--source-digest", publication.sourceRecord.sourceDigest,
    "--signing-key", firebreakKey.privateKeyPath,
    "--signing-key-id", "firebreak-key",
    "--cache-url", "https://cache.firebreak.dev",
    "firebreak/codex@1.2.3",
  ])
  assert.equal(result.status, 0)

  result = runBuilder([
    "record-validation",
    "--state-root", stateRoot,
    "--host-system", "x86_64-linux",
    "--runtime-backend", "cloud-hypervisor",
    "--status", "passed",
    "--required-capabilities", "interactive-console",
    "--evidence-links", "artifacts://x86_64-linux",
    "firebreak/codex@1.2.3",
  ])
  assert.equal(result.status, 0)

  result = runBuilder([
    "gate-release",
    "--state-root", stateRoot,
    "firebreak/codex@1.2.3",
  ])
  assert.equal(result.status, 0)

  const releaseRecord = JSON.parse(result.stdout)
  assert.equal(releaseRecord.status, "rejected")
  assert.deepEqual(
    releaseRecord.missingSystems.sort(),
    ["aarch64-darwin", "aarch64-linux"].sort()
  )
})

test("publishes preview releases even when the declared matrix is incomplete", () => {
  const tmpRoot = makeTempRoot()
  const stateRoot = path.join(tmpRoot, "state")
  const packageRoot = createPackageRoot(tmpRoot, {
    version: "1.3.0-beta.1",
    channel: "preview",
  })
  const authorKey = createSigningKeys(tmpRoot, "author")
  const firebreakKey = createSigningKeys(tmpRoot, "firebreak")
  const publication = publishPackage({ stateRoot, packageRoot, authorKey })

  let result = runBuilder([
    "record-build",
    "--state-root", stateRoot,
    "--system", "x86_64-linux",
    "--status", "passed",
    "--cache-publication-state", "published",
    "--output-digest", `sha256:${"a".repeat(64)}`,
    "--source-digest", publication.sourceRecord.sourceDigest,
    "--signing-key", firebreakKey.privateKeyPath,
    "--signing-key-id", "firebreak-key",
    "--cache-url", "https://cache.firebreak.dev",
    "firebreak/codex@1.3.0-beta.1",
  ])
  assert.equal(result.status, 0)

  result = runBuilder([
    "gate-release",
    "--state-root", stateRoot,
    "firebreak/codex@1.3.0-beta.1",
  ])
  assert.equal(result.status, 0)

  const releaseRecord = JSON.parse(result.stdout)
  assert.equal(releaseRecord.status, "published")
  assert.equal(releaseRecord.channel, "preview")
  assert.deepEqual(
    releaseRecord.missingSystems.sort(),
    ["aarch64-darwin", "aarch64-linux", "x86_64-linux"].sort()
  )
})

test("build-package records build outputs from nix", () => {
  const tmpRoot = makeTempRoot()
  const stateRoot = path.join(tmpRoot, "state")
  const packageRoot = createPackageRoot(tmpRoot)
  const authorKey = createSigningKeys(tmpRoot, "author")
  const firebreakKey = createSigningKeys(tmpRoot, "firebreak")
  const fakeNix = makeFakeNixDir(tmpRoot)
  publishPackage({ stateRoot, packageRoot, authorKey })

  const result = runBuilder([
    "build-package",
    "--state-root", stateRoot,
    "--system", "x86_64-linux",
    "--signing-key", firebreakKey.privateKeyPath,
    "--signing-key-id", "firebreak-key",
    "--cache-url", "https://cache.firebreak.dev",
    "firebreak/codex@1.2.3",
  ], {
    PATH: `${fakeNix.binDir}${path.delimiter}${process.env.PATH}`,
  })
  assert.equal(result.status, 0)

  const buildOutput = JSON.parse(result.stdout)
  assert.deepEqual(buildOutput.storePaths, ["/nix/store/fake-codex-out"])
  assert.deepEqual(
    buildOutput.buildRecord.outputDigests,
    [`sha256:${"ab".repeat(32)}`]
  )
  assert.deepEqual(
    buildOutput.artifactRecord.outputDigests,
    [`sha256:${"ab".repeat(32)}`]
  )
  assert.equal(buildOutput.buildRecord.cachePublicationState, "published")
  assert.match(fs.readFileSync(fakeNix.argsFile, "utf8"), /path-info/)
})
