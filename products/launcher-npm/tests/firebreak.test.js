const test = require("node:test")
const assert = require("node:assert/strict")
const fs = require("node:fs")
const os = require("node:os")
const path = require("node:path")
const { spawnSync } = require("node:child_process")
const crypto = require("node:crypto")

const launcherRoot = path.resolve(__dirname, "..")
const runnerRoot = path.resolve(launcherRoot, "..", "runner")
const monorepoRoot = path.resolve(launcherRoot, "..", "..")
const launcherBin = path.join(launcherRoot, "bin", "firebreak.js")
const registryBin = path.join(monorepoRoot, "products", "registry", "bin", "firebreak-registry.js")
const builderBin = path.join(monorepoRoot, "products", "builder", "bin", "firebreak-builder.js")

const makeTempRoot = () => fs.mkdtempSync(path.join(os.tmpdir(), "firebreak-launcher-test-"))

const runLauncher = ({
  args,
  env = {},
  cwd = launcherRoot,
  pathEntries = [],
}) => {
  const effectivePath = pathEntries.length > 0
    ? pathEntries.join(path.delimiter)
    : process.env.PATH

  return spawnSync(process.execPath, [launcherBin, ...args], {
    cwd,
    encoding: "utf8",
    env: {
      ...process.env,
      FIREBREAK_LAUNCHER_PACKAGE_ROOT: runnerRoot,
      PATH: effectivePath,
      ...env,
    },
  })
}

const runRegistry = (args) => spawnSync(process.execPath, [registryBin, ...args], {
  cwd: monorepoRoot,
  encoding: "utf8",
})

const runBuilder = (args) => spawnSync(process.execPath, [builderBin, ...args], {
  cwd: monorepoRoot,
  encoding: "utf8",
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

const createPublishedPackageRoot = (tmpRoot) => {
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
  }, null, 2)}\n`)
  return packageRoot
}

const publishReleasedPackage = (tmpRoot) => {
  const stateRoot = path.join(tmpRoot, "state")
  const packageRoot = createPublishedPackageRoot(tmpRoot)
  const authorKey = createSigningKeys(tmpRoot, "author")
  const firebreakKey = createSigningKeys(tmpRoot, "firebreak")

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
  const publication = JSON.parse(result.stdout)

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

  return {
    stateRoot,
  }
}

const makeFakeNixDir = (tmpRoot) => {
  const binDir = path.join(tmpRoot, "bin")
  const argsFile = path.join(tmpRoot, "nix.args")
  const cwdFile = path.join(tmpRoot, "nix.cwd")

  fs.mkdirSync(binDir, { recursive: true })
  fs.writeFileSync(
    path.join(binDir, "nix"),
    `#!/usr/bin/env sh
set -eu
if [ "\${1:-}" = "--version" ]; then
  printf '%s\\n' 'nix smoke shim'
  exit 0
fi
printf '%s\\n' "$PWD" >"${cwdFile}"
printf '%s\\n' "$@" >"${argsFile}"
exit 0
`,
    { mode: 0o755 }
  )

  return { binDir, argsFile, cwdFile }
}

test("rejects unsupported Linux architectures clearly", () => {
  const tmpRoot = makeTempRoot()
  const result = runLauncher({
    args: ["help"],
    env: {
      FIREBREAK_LAUNCHER_TEST_PLATFORM: "linux",
      FIREBREAK_LAUNCHER_TEST_ARCH: "ia32",
    },
    pathEntries: [tmpRoot],
  })

  assert.notEqual(result.status, 0)
  assert.match(result.stderr, /aarch64-darwin hosts/)
})

test("rejects Intel macOS clearly", () => {
  const tmpRoot = makeTempRoot()
  const result = runLauncher({
    args: ["doctor"],
    env: {
      FIREBREAK_LAUNCHER_TEST_PLATFORM: "darwin",
      FIREBREAK_LAUNCHER_TEST_ARCH: "x64",
    },
    pathEntries: [tmpRoot],
  })

  assert.notEqual(result.status, 0)
  assert.match(result.stderr, /Apple Silicon/)
})

test("lists VMs on Apple Silicon macOS without invoking nix", () => {
  const tmpRoot = makeTempRoot()
  const fakeNix = makeFakeNixDir(tmpRoot)
  const result = runLauncher({
    args: ["vms"],
    env: {
      FIREBREAK_LAUNCHER_TEST_PLATFORM: "darwin",
      FIREBREAK_LAUNCHER_TEST_ARCH: "arm64",
    },
    pathEntries: [fakeNix.binDir, process.env.PATH],
  })

  assert.equal(result.status, 0)
  assert.match(result.stdout, /codex/)
  assert.equal(fs.existsSync(fakeNix.argsFile), false)
  assert.equal(fs.existsSync(fakeNix.cwdFile), false)
})

test("fails clearly when Nix is missing for workload runs", () => {
  const tmpRoot = makeTempRoot()
  const result = runLauncher({
    args: ["run", "codex"],
    pathEntries: [tmpRoot],
  })

  assert.notEqual(result.status, 0)
  assert.match(result.stderr, /Nix is not installed/)
})

test("runs doctor through the packaged shell runtime without invoking nix", () => {
  const tmpRoot = makeTempRoot()
  const fakeNix = makeFakeNixDir(tmpRoot)
  const result = runLauncher({
    args: ["doctor", "--json"],
    cwd: tmpRoot,
    pathEntries: [fakeNix.binDir, process.env.PATH],
  })

  assert.equal(result.status, 0)
  assert.match(result.stdout, /"project_root":/)
  assert.equal(fs.existsSync(fakeNix.argsFile), false)
  assert.equal(fs.existsSync(fakeNix.cwdFile), false)
})

test("lists published registry packages when FIREBREAK_REGISTRY_STATE_ROOT is set", () => {
  const tmpRoot = makeTempRoot()
  const fakeNix = makeFakeNixDir(tmpRoot)
  const publishedPackage = publishReleasedPackage(path.join(tmpRoot, "published"))
  const result = runLauncher({
    args: ["vms"],
    env: {
      FIREBREAK_REGISTRY_STATE_ROOT: publishedPackage.stateRoot,
    },
    pathEntries: [fakeNix.binDir, process.env.PATH],
  })

  assert.equal(result.status, 0)
  assert.match(result.stdout, /firebreak\/codex/)
  assert.equal(fs.existsSync(fakeNix.argsFile), false)
})

test("searches registry-backed workloads without invoking nix", () => {
  const tmpRoot = makeTempRoot()
  const fakeNix = makeFakeNixDir(tmpRoot)
  const publishedPackage = publishReleasedPackage(path.join(tmpRoot, "published"))
  const result = runLauncher({
    args: ["search", "codex"],
    env: {
      FIREBREAK_REGISTRY_STATE_ROOT: publishedPackage.stateRoot,
    },
    pathEntries: [fakeNix.binDir, process.env.PATH],
  })

  assert.equal(result.status, 0)
  assert.match(result.stdout, /firebreak\/codex/)
  assert.equal(fs.existsSync(fakeNix.argsFile), false)
})

test("runs a published registry package through its released launch target", () => {
  const tmpRoot = makeTempRoot()
  const fakeNix = makeFakeNixDir(tmpRoot)
  const publishedPackage = publishReleasedPackage(path.join(tmpRoot, "published"))
  const result = runLauncher({
    args: ["run", "firebreak/codex"],
    env: {
      FIREBREAK_REGISTRY_STATE_ROOT: publishedPackage.stateRoot,
    },
    pathEntries: [fakeNix.binDir, process.env.PATH],
  })

  assert.equal(result.status, 0)
  assert.equal(fs.readFileSync(fakeNix.cwdFile, "utf8").trim(), launcherRoot)
  assert.match(fs.readFileSync(fakeNix.argsFile, "utf8"), /github:skadaai\/firebreak\?dir=products\/runner#firebreak-codex/)
})

test("does not expose yanked stable releases through registry-backed VM discovery", () => {
  const tmpRoot = makeTempRoot()
  const fakeNix = makeFakeNixDir(tmpRoot)
  const publishedPackage = publishReleasedPackage(path.join(tmpRoot, "published"))

  let result = runRegistry([
    "yank",
    "--state-root", publishedPackage.stateRoot,
    "--reason", "security issue",
    "firebreak/codex@1.2.3",
  ])
  assert.equal(result.status, 0)

  result = runLauncher({
    args: ["vms"],
    env: {
      FIREBREAK_REGISTRY_STATE_ROOT: publishedPackage.stateRoot,
    },
    pathEntries: [fakeNix.binDir, process.env.PATH],
  })

  assert.equal(result.status, 0)
  assert.doesNotMatch(result.stdout, /firebreak\/codex/)
})
