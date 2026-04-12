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
const registryRoot = path.resolve(testDirectory, "..")
const registryBin = path.join(registryRoot, "bin", "firebreak-registry.js")

const makeTempRoot = () => fs.mkdtempSync(path.join(os.tmpdir(), "firebreak-registry-test-"))

const runRegistry = ({
  args,
  cwd = registryRoot,
}) => spawnSync(process.execPath, [registryBin, ...args], {
  cwd,
  encoding: "utf8",
})

const createSigningKeys = (tmpRoot) => {
  fs.mkdirSync(tmpRoot, { recursive: true })
  const keyPair = crypto.generateKeyPairSync("rsa", {
    modulusLength: 2048,
  })

  const privateKeyPath = path.join(tmpRoot, "author-private.pem")
  const publicKeyPath = path.join(tmpRoot, "author-public.pem")
  fs.writeFileSync(privateKeyPath, keyPair.privateKey.export({ format: "pem", type: "pkcs1" }))
  fs.writeFileSync(publicKeyPath, keyPair.publicKey.export({ format: "pem", type: "pkcs1" }))

  return {
    privateKeyPath,
    publicKeyPath,
  }
}

const createPackageRoot = (tmpRoot, manifestOverrides = {}) => {
  const packageRoot = path.join(tmpRoot, "package")
  fs.mkdirSync(path.join(packageRoot, "src"), { recursive: true })
  fs.writeFileSync(path.join(packageRoot, "firebreak.nix"), "{ }\n")
  fs.writeFileSync(path.join(packageRoot, "README.md"), "# Example\n")
  fs.writeFileSync(path.join(packageRoot, "src", "tool.sh"), "echo ok\n")
  fs.mkdirSync(path.join(packageRoot, ".git"))

  const manifest = {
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
      include: [
        "firebreak.nix",
        "firebreak.publish.json",
        "README.md",
        "src",
      ],
    },
    ...manifestOverrides,
  }

  fs.writeFileSync(path.join(packageRoot, "firebreak.publish.json"), `${JSON.stringify(manifest, null, 2)}\n`)
  return packageRoot
}

test("publishes a package with explicit namespace ownership and inspectable provenance", () => {
  const tmpRoot = makeTempRoot()
  const stateRoot = path.join(tmpRoot, "state")
  const packageRoot = createPackageRoot(tmpRoot)
  const signingKeys = createSigningKeys(tmpRoot)

  let result = runRegistry({
    args: ["init", "--state-root", stateRoot],
  })
  assert.equal(result.status, 0)

  result = runRegistry({
    args: [
      "create-namespace",
      "--state-root", stateRoot,
      "--namespace", "firebreak",
      "--owner", "maintainer@example.com",
      "--public-key", signingKeys.publicKeyPath,
    ],
  })
  assert.equal(result.status, 0)

  result = runRegistry({
    args: [
      "publish",
      "--state-root", stateRoot,
      "--package-root", packageRoot,
      "--author", "maintainer@example.com",
      "--signing-key", signingKeys.privateKeyPath,
      "--signing-key-id", "author-key",
    ],
  })

  assert.equal(result.status, 0)
  const publicationOutput = JSON.parse(result.stdout)
  assert.equal(publicationOutput.packageVersionRecord.package, "firebreak/codex")
  assert.match(publicationOutput.sourceRecord.sourceDigest, /^sha256:[a-f0-9]{64}$/)
  assert.equal(publicationOutput.packageVersionRecord.launch.packageName, "firebreak-codex")
  assert.deepEqual(publicationOutput.sourceFiles, [
    "README.md",
    "firebreak.nix",
    "firebreak.publish.json",
    "src/tool.sh",
  ])

  result = runRegistry({
    args: ["inspect", "--state-root", stateRoot, "firebreak/codex@1.2.3"],
  })
  assert.equal(result.status, 0)

  const inspectedPublication = JSON.parse(result.stdout)
  assert.equal(inspectedPublication.publicationRecord.author, "maintainer@example.com")
  assert.equal(inspectedPublication.releaseRecord, null)
  assert.ok(fs.existsSync(inspectedPublication.sourceSnapshotPath))
  assert.equal(
    fs.readFileSync(path.join(inspectedPublication.sourceSnapshotPath, "src", "tool.sh"), "utf8"),
    "echo ok\n"
  )
  assert.deepEqual(
    inspectedPublication.publicationRecord.hostSystems,
    ["x86_64-linux", "aarch64-linux", "aarch64-darwin"]
  )

  result = runRegistry({
    args: ["list", "--state-root", stateRoot],
  })
  assert.equal(result.status, 0)
  const packages = JSON.parse(result.stdout)
  assert.equal(packages.length, 1)
  assert.deepEqual(packages[0].versions, ["1.2.3"])
  assert.equal(packages[0].latestStableVersion, null)
})

test("resolves the latest published stable release when the version is omitted", () => {
  const tmpRoot = makeTempRoot()
  const stateRoot = path.join(tmpRoot, "state")
  const signingKeys = createSigningKeys(tmpRoot)

  let result = runRegistry({
    args: ["init", "--state-root", stateRoot],
  })
  assert.equal(result.status, 0)

  result = runRegistry({
    args: [
      "create-namespace",
      "--state-root", stateRoot,
      "--namespace", "firebreak",
      "--owner", "maintainer@example.com",
      "--public-key", signingKeys.publicKeyPath,
    ],
  })
  assert.equal(result.status, 0)

  const stablePackageRoot = createPackageRoot(path.join(tmpRoot, "stable"), {
    version: "1.2.3",
    channel: "stable",
  })
  result = runRegistry({
    args: [
      "publish",
      "--state-root", stateRoot,
      "--package-root", stablePackageRoot,
      "--author", "maintainer@example.com",
      "--signing-key", signingKeys.privateKeyPath,
      "--signing-key-id", "author-key",
    ],
  })
  assert.equal(result.status, 0)

  const previewPackageRoot = createPackageRoot(path.join(tmpRoot, "preview"), {
    version: "1.3.0-beta.1",
    channel: "preview",
  })
  result = runRegistry({
    args: [
      "publish",
      "--state-root", stateRoot,
      "--package-root", previewPackageRoot,
      "--author", "maintainer@example.com",
      "--signing-key", signingKeys.privateKeyPath,
      "--signing-key-id", "author-key",
    ],
  })
  assert.equal(result.status, 0)

  const versionRoot = path.join(stateRoot, "packages", "firebreak", "codex", "versions")
  fs.mkdirSync(path.join(versionRoot, "1.2.3"), { recursive: true })
  fs.writeFileSync(path.join(versionRoot, "1.2.3", "release.json"), `${JSON.stringify({
    package: "firebreak/codex",
    version: "1.2.3",
    channel: "stable",
    status: "published",
    sourceDigest: `sha256:${"a".repeat(64)}`,
    missingSystems: [],
    failureReasons: [],
    launch: {
      type: "nix-package",
      description: "Codex local Firebreak VM",
      flakeRef: "github:skadaai/firebreak?dir=products/runner",
      packageName: "firebreak-codex",
    },
    sourceSnapshotPath: path.join(versionRoot, "1.2.3", "source-snapshot"),
  }, null, 2)}\n`)
  fs.mkdirSync(path.join(versionRoot, "1.3.0-beta.1"), { recursive: true })
  fs.writeFileSync(path.join(versionRoot, "1.3.0-beta.1", "release.json"), `${JSON.stringify({
    package: "firebreak/codex",
    version: "1.3.0-beta.1",
    channel: "preview",
    status: "published",
    sourceDigest: `sha256:${"b".repeat(64)}`,
    missingSystems: [],
    failureReasons: [],
    launch: {
      type: "nix-package",
      description: "Codex local Firebreak VM",
      flakeRef: "github:skadaai/firebreak?dir=products/runner",
      packageName: "firebreak-codex",
    },
    sourceSnapshotPath: path.join(versionRoot, "1.3.0-beta.1", "source-snapshot"),
  }, null, 2)}\n`)

  result = runRegistry({
    args: ["resolve", "--state-root", stateRoot, "firebreak/codex"],
  })
  assert.equal(result.status, 0)

  const resolvedRelease = JSON.parse(result.stdout)
  assert.equal(resolvedRelease.packageVersionRecord.version, "1.2.3")
  assert.equal(resolvedRelease.releaseRecord.channel, "stable")

  result = runRegistry({
    args: ["resolve", "--state-root", stateRoot, "firebreak/codex@1.3.0-beta.1"],
  })
  assert.equal(result.status, 0)
  assert.equal(JSON.parse(result.stdout).releaseRecord.version, "1.3.0-beta.1")

  result = runRegistry({
    args: ["yank", "--state-root", stateRoot, "--reason", "security issue", "firebreak/codex@1.2.3"],
  })
  assert.equal(result.status, 0)
  assert.equal(JSON.parse(result.stdout).reason, "security issue")

  result = runRegistry({
    args: ["resolve", "--state-root", stateRoot, "firebreak/codex"],
  })
  assert.notEqual(result.status, 0)
  assert.match(result.stderr, /no published stable release/)

  result = runRegistry({
    args: ["resolve", "--state-root", stateRoot, "firebreak/codex@1.2.3"],
  })
  assert.equal(result.status, 0)
  assert.equal(JSON.parse(result.stdout).releaseRecord.version, "1.2.3")

  result = runRegistry({
    args: ["list", "--state-root", stateRoot],
  })
  assert.equal(result.status, 0)
  const packages = JSON.parse(result.stdout)
  assert.deepEqual(packages[0].yankedVersions, ["1.2.3"])
})

test("rejects publication when the author does not control the namespace", () => {
  const tmpRoot = makeTempRoot()
  const stateRoot = path.join(tmpRoot, "state")
  const packageRoot = createPackageRoot(tmpRoot)
  const signingKeys = createSigningKeys(tmpRoot)

  let result = runRegistry({
    args: ["init", "--state-root", stateRoot],
  })
  assert.equal(result.status, 0)

  result = runRegistry({
    args: [
      "create-namespace",
      "--state-root", stateRoot,
      "--namespace", "firebreak",
      "--owner", "owner@example.com",
      "--public-key", signingKeys.publicKeyPath,
    ],
  })
  assert.equal(result.status, 0)

  result = runRegistry({
    args: [
      "publish",
      "--state-root", stateRoot,
      "--package-root", packageRoot,
      "--author", "other@example.com",
      "--signing-key", signingKeys.privateKeyPath,
      "--signing-key-id", "author-key",
    ],
  })

  assert.notEqual(result.status, 0)
  assert.match(result.stderr, /does not control namespace firebreak/)
})

test("rejects publication when the package recipe is missing from the source closure", () => {
  const tmpRoot = makeTempRoot()
  const stateRoot = path.join(tmpRoot, "state")
  const packageRoot = createPackageRoot(tmpRoot, {
    source: {
      include: [
        "firebreak.publish.json",
        "README.md",
        "src",
      ],
    },
  })
  const signingKeys = createSigningKeys(tmpRoot)

  let result = runRegistry({
    args: ["init", "--state-root", stateRoot],
  })
  assert.equal(result.status, 0)

  result = runRegistry({
    args: [
      "create-namespace",
      "--state-root", stateRoot,
      "--namespace", "firebreak",
      "--owner", "maintainer@example.com",
      "--public-key", signingKeys.publicKeyPath,
    ],
  })
  assert.equal(result.status, 0)

  result = runRegistry({
    args: [
      "publish",
      "--state-root", stateRoot,
      "--package-root", packageRoot,
      "--author", "maintainer@example.com",
      "--signing-key", signingKeys.privateKeyPath,
      "--signing-key-id", "author-key",
    ],
  })

  assert.notEqual(result.status, 0)
  assert.match(result.stderr, /requires firebreak\.nix to be included/)
})

test("rejects publication when the signing key does not match the namespace public key", () => {
  const tmpRoot = makeTempRoot()
  const stateRoot = path.join(tmpRoot, "state")
  const packageRoot = createPackageRoot(tmpRoot)
  const namespaceKeys = createSigningKeys(tmpRoot)
  const wrongSigningKeys = createSigningKeys(path.join(tmpRoot, "wrong"))

  let result = runRegistry({
    args: ["init", "--state-root", stateRoot],
  })
  assert.equal(result.status, 0)

  result = runRegistry({
    args: [
      "create-namespace",
      "--state-root", stateRoot,
      "--namespace", "firebreak",
      "--owner", "maintainer@example.com",
      "--public-key", namespaceKeys.publicKeyPath,
    ],
  })
  assert.equal(result.status, 0)

  result = runRegistry({
    args: [
      "publish",
      "--state-root", stateRoot,
      "--package-root", packageRoot,
      "--author", "maintainer@example.com",
      "--signing-key", wrongSigningKeys.privateKeyPath,
      "--signing-key-id", "wrong-key",
    ],
  })

  assert.notEqual(result.status, 0)
  assert.match(result.stderr, /author signature does not match namespace key/)
})

test("accepts package roots nested under a git-backed ancestor", () => {
  const tmpRoot = makeTempRoot()
  const repoRoot = path.join(tmpRoot, "repo")
  const packageRoot = createPackageRoot(path.join(repoRoot, "nested"))
  const stateRoot = path.join(tmpRoot, "state")
  const signingKeys = createSigningKeys(tmpRoot)

  fs.rmSync(path.join(packageRoot, ".git"), { recursive: true, force: true })
  fs.mkdirSync(path.join(repoRoot, ".git"), { recursive: true })

  let result = runRegistry({
    args: ["init", "--state-root", stateRoot],
  })
  assert.equal(result.status, 0)

  result = runRegistry({
    args: [
      "create-namespace",
      "--state-root", stateRoot,
      "--namespace", "firebreak",
      "--owner", "maintainer@example.com",
      "--public-key", signingKeys.publicKeyPath,
    ],
  })
  assert.equal(result.status, 0)

  result = runRegistry({
    args: [
      "publish",
      "--state-root", stateRoot,
      "--package-root", packageRoot,
      "--author", "maintainer@example.com",
      "--signing-key", signingKeys.privateKeyPath,
      "--signing-key-id", "author-key",
    ],
  })
  assert.equal(result.status, 0)
})
