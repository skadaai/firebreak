const test = require("node:test")
const assert = require("node:assert/strict")
const fs = require("node:fs")
const os = require("node:os")
const path = require("node:path")
const { spawnSync } = require("node:child_process")

const launcherRoot = path.resolve(__dirname, "..")
const runnerRoot = path.resolve(launcherRoot, "..", "runner")
const launcherBin = path.join(launcherRoot, "bin", "firebreak.js")

const makeTempRoot = () => fs.mkdtempSync(path.join(os.tmpdir(), "firebreak-launcher-test-"))

const runLauncher = ({
  args,
  env = {},
  cwd = launcherRoot,
  pathEntries = [],
  useLocalRoot = true,
}) => {
  const effectivePath = pathEntries.length > 0
    ? pathEntries.join(path.delimiter)
    : process.env.PATH

  const launcherEnv = {
    ...process.env,
    PATH: effectivePath,
    ...env,
  }

  if (useLocalRoot) {
    launcherEnv.FIREBREAK_LAUNCHER_PACKAGE_ROOT = runnerRoot
  }

  return spawnSync(process.execPath, [launcherBin, ...args], {
    cwd,
    encoding: "utf8",
    env: launcherEnv,
  })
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

test("lists packaged workloads outside a local checkout", () => {
  const tmpRoot = makeTempRoot()
  const fakeNix = makeFakeNixDir(tmpRoot)
  const externalCwd = path.join(tmpRoot, "outside-checkout")
  fs.mkdirSync(externalCwd, { recursive: true })
  const result = runLauncher({
    args: ["vms"],
    cwd: externalCwd,
    pathEntries: [fakeNix.binDir, process.env.PATH],
    useLocalRoot: false,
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

test("runs worker help through the packaged shell runtime without invoking nix", () => {
  const tmpRoot = makeTempRoot()
  const fakeNix = makeFakeNixDir(tmpRoot)
  const result = runLauncher({
    args: ["worker", "help"],
    cwd: tmpRoot,
    pathEntries: [fakeNix.binDir, process.env.PATH],
  })

  assert.equal(result.status, 0)
  assert.match(result.stderr, /firebreak worker run/)
  assert.equal(fs.existsSync(fakeNix.argsFile), false)
  assert.equal(fs.existsSync(fakeNix.cwdFile), false)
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
