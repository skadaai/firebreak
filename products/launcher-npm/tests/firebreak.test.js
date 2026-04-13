const test = require("node:test")
const assert = require("node:assert/strict")
const fs = require("node:fs")
const os = require("node:os")
const path = require("node:path")
const net = require("node:net")
const { once } = require("node:events")
const { spawn, spawnSync } = require("node:child_process")

const launcherRoot = path.resolve(__dirname, "..")
const runnerRoot = path.resolve(launcherRoot, "..", "runner")
const registryRoot = path.resolve(launcherRoot, "..", "registry")
const builderRoot = path.resolve(launcherRoot, "..", "builder")
const launcherBin = path.join(launcherRoot, "bin", "firebreak.js")
const registryMain = path.join(registryRoot, "src", "main.ts")
const builderMain = path.join(builderRoot, "src", "main.ts")
const REGISTRY_AUTH_TOKEN = "firebreak-dev-token"
const BUILDER_AUTH_TOKEN = "firebreak-builder-token"

const makeTempRoot = () => fs.mkdtempSync(path.join(os.tmpdir(), "firebreak-launcher-test-"))
const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")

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

const createBuildablePackageRoot = (tmpRoot) => {
  const packageRoot = path.join(tmpRoot, "package")
  fs.mkdirSync(path.join(packageRoot, "tests"), { recursive: true })
  fs.writeFileSync(path.join(packageRoot, "firebreak.nix"), "{ }\n")
  fs.writeFileSync(path.join(packageRoot, "flake.nix"), "{ }\n")
  fs.writeFileSync(path.join(packageRoot, "tests", "smoke.nix"), "{ }\n")
  fs.writeFileSync(path.join(packageRoot, "firebreak.package.json"), `${JSON.stringify({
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
  }, null, 2)}\n`)
  return packageRoot
}

const initializeGitRepository = (packageRoot) => {
  const gitEnv = {
    ...process.env,
    GIT_AUTHOR_NAME: "Firebreak Test",
    GIT_AUTHOR_EMAIL: "firebreak@example.com",
    GIT_COMMITTER_NAME: "Firebreak Test",
    GIT_COMMITTER_EMAIL: "firebreak@example.com",
  }

  let result = spawnSync("git", ["init"], {
    cwd: packageRoot,
    encoding: "utf8",
    env: gitEnv,
  })
  assert.equal(result.status, 0)

  result = spawnSync("git", ["remote", "add", "origin", "https://github.com/firebreak/example.git"], {
    cwd: packageRoot,
    encoding: "utf8",
    env: gitEnv,
  })
  assert.equal(result.status, 0)

  result = spawnSync("git", ["add", "."], {
    cwd: packageRoot,
    encoding: "utf8",
    env: gitEnv,
  })
  assert.equal(result.status, 0)

  result = spawnSync("git", ["commit", "-m", "initial"], {
    cwd: packageRoot,
    encoding: "utf8",
    env: gitEnv,
  })
  assert.equal(result.status, 0)
}

const makeFakeDoctorNixDir = (tmpRoot) => {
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

const makeFakeBuildNixDir = (tmpRoot) => {
  const binDir = path.join(tmpRoot, "bin")
  const logPath = path.join(tmpRoot, "nix-build.log")

  fs.mkdirSync(binDir, { recursive: true })
  fs.writeFileSync(
    path.join(binDir, "nix"),
    `#!/usr/bin/env sh
set -eu
printf '%s\\n' "$*" >>"${logPath}"
if [ "\${1:-}" = "--version" ]; then
  printf '%s\\n' 'nix smoke shim'
  exit 0
fi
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
if [ "$1" = "run" ]; then
  exit 0
fi
printf '%s\\n' "unexpected nix invocation: $*" >&2
exit 1
`,
    { mode: 0o755 }
  )

  return { binDir, logPath }
}

const allocatePort = async () => {
  const server = net.createServer()
  server.listen(0, "127.0.0.1")
  await once(server, "listening")
  const address = server.address()
  server.close()
  await once(server, "close")
  if (!address || typeof address === "string") {
    throw new Error("unable to allocate a test port")
  }

  return address.port
}

const startRegistryServer = async ({ stateRoot, port, pathEntries = [] }) => {
  const effectivePath = pathEntries.length > 0
    ? pathEntries.join(path.delimiter)
    : process.env.PATH

  const child = spawn("bun", ["run", registryMain, "serve"], {
    cwd: registryRoot,
    env: {
      ...process.env,
      PATH: effectivePath,
      FIREBREAK_REGISTRY_STATE_ROOT: stateRoot,
      FIREBREAK_REGISTRY_HOST: "127.0.0.1",
      FIREBREAK_REGISTRY_PORT: String(port),
      FIREBREAK_REGISTRY_AUTH_MODE: "dev-static-token",
      FIREBREAK_REGISTRY_DEV_TOKENS_JSON: JSON.stringify([
        {
          token: REGISTRY_AUTH_TOKEN,
          subject: {
            subjectId: "subject/firebreak-maintainer",
            displayName: "Firebreak Maintainer",
            subjectType: "human",
            organizationIds: ["org/firebreak"],
            roles: ["maintainer"],
          },
        },
        {
          token: BUILDER_AUTH_TOKEN,
          subject: {
            subjectId: "subject/firebreak-builder",
            displayName: "Firebreak Builder",
            subjectType: "service-account",
            organizationIds: ["org/firebreak"],
            roles: ["builder"],
          },
        },
      ]),
      FIREBREAK_REGISTRY_RESERVED_NAMESPACES_JSON: JSON.stringify([{
        namespace: "firebreak",
        owner: {
          kind: "organization",
          externalId: "org/firebreak",
        },
        reserved: true,
      }]),
    },
    stdio: ["ignore", "pipe", "pipe"],
  })

  let stdout = ""
  let stderr = ""

  const ready = new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      reject(new Error(`registry did not start in time\nstdout:\n${stdout}\nstderr:\n${stderr}`))
    }, 10000)

    const onChunk = (chunk) => {
      stdout += chunk.toString()
      if (stdout.includes("firebreak-registry listening on http://")) {
        clearTimeout(timeout)
        resolve()
      }
    }

    child.stdout.on("data", onChunk)
    child.stderr.on("data", (chunk) => {
      stderr += chunk.toString()
    })
    child.on("exit", (code) => {
      clearTimeout(timeout)
      reject(new Error(`registry exited early with code ${code}\nstdout:\n${stdout}\nstderr:\n${stderr}`))
    })
  })

  await ready

  return {
    stop: async () => {
      child.kill("SIGTERM")
      await once(child, "exit")
    },
  }
}

const startBuilderWorker = async ({ registryUrl, pathEntries = [] }) => {
  const effectivePath = pathEntries.length > 0
    ? pathEntries.join(path.delimiter)
    : process.env.PATH

  const child = spawn("bun", ["run", builderMain, "work", "--registry-url", registryUrl, "--poll-interval-ms", "50"], {
    cwd: builderRoot,
    env: {
      ...process.env,
      PATH: effectivePath,
      FIREBREAK_BUILDER_REGISTRY_TOKEN: BUILDER_AUTH_TOKEN,
    },
    stdio: ["ignore", "pipe", "pipe"],
  })

  let stderr = ""
  child.stderr.on("data", (chunk) => {
    stderr += chunk.toString()
  })

  const exited = new Promise((_, reject) => {
    child.on("exit", (code) => {
      reject(new Error(`builder exited early with code ${code}\nstderr:\n${stderr}`))
    })
  })

  await Promise.race([
    new Promise((resolve) => setTimeout(resolve, 200)),
    exited,
  ])

  return {
    stop: async () => {
      child.kill("SIGTERM")
      await once(child, "exit")
    },
  }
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
  const fakeNix = makeFakeDoctorNixDir(tmpRoot)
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
  const fakeNix = makeFakeDoctorNixDir(tmpRoot)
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

test("builds a package root through the rebuilt registry and builder products", () => {
  const tmpRoot = makeTempRoot()
  const packageRoot = createBuildablePackageRoot(tmpRoot)
  const fakeNix = makeFakeBuildNixDir(tmpRoot)

  const result = runLauncher({
    args: [
      "build",
      packageRoot,
      "--version",
      "0.1.0",
      "--repository-url",
      "https://github.com/firebreak/example",
      "--commit",
      "abc123def456",
      "--system",
      "x86_64-linux",
    ],
    pathEntries: [fakeNix.binDir, process.env.PATH],
  })

  assert.equal(result.status, 0)
  assert.match(result.stderr, /firebreak build: preparing publication/)
  assert.match(result.stderr, /firebreak build: building package with Nix/)
  assert.match(result.stderr, /firebreak-builder: nix: building \/nix\/store\/example\.drv/)
  assert.match(result.stderr, /firebreak-builder: nix: build progress done=0 expected=1 running=1 failed=0/)
  assert.match(result.stderr, /firebreak build: completed building package with Nix/)
  assert.deepEqual(JSON.parse(result.stdout), {
    package: "firebreak/example",
    version: "0.1.0",
    targetSystem: "x86_64-linux",
    outputPaths: ["/nix/store/firebreak-example"],
    outputDigests: [`sha256:${"abab".repeat(16)}`],
    sourceDigest: JSON.parse(result.stdout).sourceDigest,
    cache: "attic",
    cachePublicationState: "skipped",
  })
})

test("build derives repository provenance and a dev version from git when explicit flags are omitted", () => {
  const tmpRoot = makeTempRoot()
  const packageRoot = createBuildablePackageRoot(tmpRoot)
  const fakeNix = makeFakeBuildNixDir(tmpRoot)

  initializeGitRepository(packageRoot)

  const result = runLauncher({
    args: [
      "build",
      packageRoot,
      "--system",
      "x86_64-linux",
    ],
    pathEntries: [fakeNix.binDir, process.env.PATH],
  })

  assert.equal(result.status, 0)
  assert.match(result.stderr, /firebreak build: preparing publication/)
  assert.match(result.stderr, /firebreak build: building package with Nix/)
  assert.match(result.stderr, /firebreak-builder: nix: building \/nix\/store\/example\.drv/)
  const output = JSON.parse(result.stdout)
  assert.equal(output.package, "firebreak/example")
  assert.match(output.version, /^0\.0\.0-dev\.[a-f0-9]{12}$/)
})

test("publishes a package root through the rebuilt registry and builder products", () => {
  const tmpRoot = makeTempRoot()
  const packageRoot = createBuildablePackageRoot(tmpRoot)
  const fakeNix = makeFakeBuildNixDir(tmpRoot)
  const stateRoot = path.join(tmpRoot, "registry-state")

  const result = runLauncher({
    args: [
      "publish",
      packageRoot,
      "--version",
      "0.1.0",
      "--repository-url",
      "https://github.com/firebreak/example",
      "--commit",
      "abc123def456",
      "--system",
      "x86_64-linux",
    ],
    env: {
      FIREBREAK_REGISTRY_STATE_ROOT: stateRoot,
    },
    pathEntries: [fakeNix.binDir, process.env.PATH],
  })

  assert.equal(result.status, 0)
  assert.match(result.stderr, /firebreak publish: preparing publication/)
  assert.match(result.stderr, /firebreak publish: submitting publication/)
  assert.match(result.stderr, /firebreak publish: building package with Nix/)
  assert.match(result.stderr, /firebreak publish: publishing local release/)
  const output = JSON.parse(result.stdout)
  assert.equal(output.package, "firebreak/example")
  assert.equal(output.version, "0.1.0")
  assert.equal(output.status, "published")
  assert.equal(output.targetSystem, "x86_64-linux")
  assert.deepEqual(output.missingSystems, [])
  assert.match(output.sourceBundleDigest, /^sha256:[a-f0-9]{64}$/)
})

test("reads versions and inspect data from the registry-backed launcher commands and resolves run through the published release", () => {
  const tmpRoot = makeTempRoot()
  const packageRoot = createBuildablePackageRoot(tmpRoot)
  const fakeNix = makeFakeBuildNixDir(tmpRoot)
  const stateRoot = path.join(tmpRoot, "registry-state")

  const publishResult = runLauncher({
    args: [
      "publish",
      packageRoot,
      "--version",
      "0.1.0",
      "--repository-url",
      "https://github.com/firebreak/example",
      "--commit",
      "abc123def456",
      "--system",
      "x86_64-linux",
    ],
    env: {
      FIREBREAK_REGISTRY_STATE_ROOT: stateRoot,
    },
    pathEntries: [fakeNix.binDir, process.env.PATH],
  })

  assert.equal(publishResult.status, 0)

  const versionsResult = runLauncher({
    args: ["versions", "firebreak/example"],
    env: {
      FIREBREAK_REGISTRY_STATE_ROOT: stateRoot,
    },
    pathEntries: [fakeNix.binDir, process.env.PATH],
  })

  assert.equal(versionsResult.status, 0)
  assert.match(versionsResult.stdout, /Published versions for firebreak\/example/)
  assert.match(versionsResult.stdout, /0\.1\.0/)

  const inspectResult = runLauncher({
    args: ["inspect", "firebreak/example"],
    env: {
      FIREBREAK_REGISTRY_STATE_ROOT: stateRoot,
    },
    pathEntries: [fakeNix.binDir, process.env.PATH],
  })

  assert.equal(inspectResult.status, 0)
  assert.match(inspectResult.stdout, /firebreak\/example@0\.1\.0/)
  assert.match(inspectResult.stdout, /status: published/)

  const runResult = runLauncher({
    args: ["run", "firebreak/example"],
    env: {
      FIREBREAK_REGISTRY_STATE_ROOT: stateRoot,
    },
    pathEntries: [fakeNix.binDir, process.env.PATH],
  })

  assert.equal(runResult.status, 0)
  const nixLog = fs.readFileSync(fakeNix.logPath, "utf8")
  assert.match(nixLog, /run tarball\+file:.*source-bundle\.tar\.gz#firebreak-example/)
})

test("publishes and resolves packages through FIREBREAK_REGISTRY_URL", async () => {
  const tmpRoot = makeTempRoot()
  const packageRoot = createBuildablePackageRoot(tmpRoot)
  const fakeNix = makeFakeBuildNixDir(tmpRoot)
  const stateRoot = path.join(tmpRoot, "registry-state")
  const port = await allocatePort()
  const registry = await startRegistryServer({
    stateRoot,
    port,
    pathEntries: [fakeNix.binDir, process.env.PATH],
  })
  const registryUrl = `http://127.0.0.1:${port}`
  const builder = await startBuilderWorker({
    registryUrl,
    pathEntries: [fakeNix.binDir, process.env.PATH],
  })

  try {
    const publishResult = runLauncher({
      args: [
        "publish",
        packageRoot,
        "--version",
        "0.1.0",
        "--repository-url",
        "https://github.com/firebreak/example",
        "--commit",
        "abc123def456",
        "--system",
        "x86_64-linux",
      ],
      env: {
        FIREBREAK_REGISTRY_URL: registryUrl,
        FIREBREAK_AUTH_TOKEN: REGISTRY_AUTH_TOKEN,
      },
      pathEntries: [fakeNix.binDir, process.env.PATH],
    })

    assert.equal(publishResult.status, 0)
    assert.match(publishResult.stderr, /packing publication source/)
    assert.match(publishResult.stderr, /submitting trusted build/)
    assert.match(publishResult.stderr, /waiting for trusted builder/)
    assert.match(publishResult.stderr, /submission .* is submitted/)
    assert.match(publishResult.stderr, /submission .* is running|submission .* is published/)
    assert.doesNotMatch(publishResult.stderr, /building package with Nix/)
    const publishedPayload = JSON.parse(publishResult.stdout)
    assert.equal(publishedPayload.status, "published")
    assert.match(publishedPayload.submissionId, /.+/)

    const versionsResult = runLauncher({
      args: ["versions", "firebreak/example"],
      env: {
        FIREBREAK_REGISTRY_URL: registryUrl,
      },
      pathEntries: [fakeNix.binDir, process.env.PATH],
    })

    assert.equal(versionsResult.status, 0)
    assert.match(versionsResult.stdout, /0\.1\.0/)

    const inspectResult = runLauncher({
      args: ["inspect", "firebreak/example"],
      env: {
        FIREBREAK_REGISTRY_URL: registryUrl,
      },
      pathEntries: [fakeNix.binDir, process.env.PATH],
    })

    assert.equal(inspectResult.status, 0)
    assert.match(inspectResult.stdout, new RegExp(`flake: tarball\\+${escapeRegex(registryUrl)}`))

    const runResult = runLauncher({
      args: ["run", "firebreak/example"],
      env: {
        FIREBREAK_REGISTRY_URL: registryUrl,
      },
      pathEntries: [fakeNix.binDir, process.env.PATH],
    })

    assert.equal(runResult.status, 0)
    const nixLog = fs.readFileSync(fakeNix.logPath, "utf8")
    assert.match(nixLog, new RegExp(`run tarball\\+${escapeRegex(registryUrl)}.*/source-bundle\\.tar\\.gz#firebreak-example`))

    const whoamiResult = runLauncher({
      args: ["whoami"],
      env: {
        FIREBREAK_REGISTRY_URL: registryUrl,
        FIREBREAK_AUTH_TOKEN: REGISTRY_AUTH_TOKEN,
      },
      pathEntries: [fakeNix.binDir, process.env.PATH],
    })

    assert.equal(whoamiResult.status, 0)
    assert.match(whoamiResult.stdout, /subject: subject\/firebreak-maintainer/)
    assert.match(whoamiResult.stdout, /publish namespaces: firebreak/)

    const publishStatusResult = runLauncher({
      args: ["publish-status", publishedPayload.submissionId],
      env: {
        FIREBREAK_REGISTRY_URL: registryUrl,
        FIREBREAK_AUTH_TOKEN: REGISTRY_AUTH_TOKEN,
      },
      pathEntries: [fakeNix.binDir, process.env.PATH],
    })

    assert.equal(publishStatusResult.status, 0)
    assert.match(publishStatusResult.stdout, /status: published/)
  } finally {
    await builder.stop()
    await registry.stop()
  }
})
