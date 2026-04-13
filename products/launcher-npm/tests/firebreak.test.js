const test = require("node:test")
const assert = require("node:assert/strict")
const fs = require("node:fs")
const http = require("node:http")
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

const runLauncherAsync = ({
  args,
  env = {},
  cwd = launcherRoot,
  pathEntries = [],
}) => {
  const effectivePath = pathEntries.length > 0
    ? pathEntries.join(path.delimiter)
    : process.env.PATH

  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [launcherBin, ...args], {
      cwd,
      env: {
        ...process.env,
        FIREBREAK_LAUNCHER_PACKAGE_ROOT: runnerRoot,
        PATH: effectivePath,
        ...env,
      },
      stdio: ["ignore", "pipe", "pipe"],
    })

    let stdout = ""
    let stderr = ""

    child.stdout.on("data", (chunk) => {
      stdout += chunk.toString()
    })
    child.stderr.on("data", (chunk) => {
      stderr += chunk.toString()
    })
    child.on("error", reject)
    child.on("close", (status, signal) => {
      resolve({
        status,
        signal,
        stdout,
        stderr,
      })
    })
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

const makeFakeNixDir = (tmpRoot) => makeFakeDoctorNixDir(tmpRoot)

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

const startMockLoginServer = async ({ port }) => {
  let tokenPolls = 0
  let lastAuthorization = ""
  let lastDeviceAuthorizationBody = ""
  let lastTokenBody = ""
  const server = http.createServer(async (request, response) => {
    const requestUrl = new URL(request.url, `http://127.0.0.1:${port}`)
    const body = await new Promise((resolve) => {
      let data = ""
      request.on("data", (chunk) => {
        data += chunk.toString()
      })
      request.on("end", () => resolve(data))
    })

    if (request.method === "GET" && requestUrl.pathname === "/v1/meta") {
      response.writeHead(200, { "content-type": "application/json" })
      response.end(JSON.stringify({
        service: "registry",
        runtime: "bun",
        framework: "elysia",
        cacheBackend: "attic",
        metadataBackend: "sqlite",
        host: "127.0.0.1",
        port,
        authMode: "zitadel",
        auth: {
          mode: "zitadel",
          login: {
            provider: "zitadel",
            issuer: `http://127.0.0.1:${port}`,
            clientId: "firebreak-cli",
            deviceAuthorizationEndpoint: `http://127.0.0.1:${port}/oauth/v2/device_authorization`,
            tokenEndpoint: `http://127.0.0.1:${port}/oauth/v2/token`,
            scopes: [
              "openid",
              "profile",
              "email",
              "urn:zitadel:iam:org:project:id:firebreak-project:aud",
              "urn:zitadel:iam:org:project:id:firebreak-project:roles",
            ],
          },
        },
      }))
      return
    }

    if (request.method === "POST" && requestUrl.pathname === "/oauth/v2/device_authorization") {
      lastDeviceAuthorizationBody = body
      response.writeHead(200, { "content-type": "application/json" })
      response.end(JSON.stringify({
        device_code: "device-code-123",
        user_code: "GQWC-FWFK",
        verification_uri: `http://127.0.0.1:${port}/device`,
        verification_uri_complete: `http://127.0.0.1:${port}/device?user_code=GQWC-FWFK`,
        expires_in: 60,
        interval: 0,
      }))
      return
    }

    if (request.method === "POST" && requestUrl.pathname === "/oauth/v2/token") {
      tokenPolls += 1
      lastTokenBody = body
      if (tokenPolls === 1) {
        response.writeHead(400, { "content-type": "application/json" })
        response.end(JSON.stringify({
          error: "authorization_pending",
        }))
        return
      }

      response.writeHead(200, { "content-type": "application/json" })
      response.end(JSON.stringify({
        access_token: "stored-access-token",
        token_type: "Bearer",
        expires_in: 3600,
        refresh_token: "stored-refresh-token",
        scope: "openid profile email",
        id_token: "unused-id-token",
      }))
      return
    }

    if (request.method === "GET" && requestUrl.pathname === "/v1/whoami") {
      lastAuthorization = request.headers.authorization || ""
      if (lastAuthorization !== "Bearer stored-access-token") {
        response.writeHead(401, { "content-type": "text/plain" })
        response.end("registry authentication required")
        return
      }

      response.writeHead(200, { "content-type": "application/json" })
      response.end(JSON.stringify({
        subject: {
          subjectId: "278686723194769026",
          displayName: "alice",
          subjectType: "human",
          organizationIds: ["org/firebreak"],
          roles: ["maintainer"],
        },
        publishNamespaces: ["community"],
      }))
      return
    }

    response.writeHead(404, { "content-type": "text/plain" })
    response.end("not found")
  })

  await new Promise((resolve, reject) => {
    server.listen(port, "127.0.0.1", (error) => {
      if (error) {
        reject(error)
        return
      }

      resolve()
    })
  })

  return {
    stop: async () => {
      server.closeAllConnections()
      await new Promise((resolve, reject) => {
        server.close((error) => {
          if (error) {
            reject(error)
            return
          }

          resolve()
        })
      })
    },
    getState: () => ({
      tokenPolls,
      lastAuthorization,
      lastDeviceAuthorizationBody,
      lastTokenBody,
    }),
  }
}

const startMockRefreshServer = async ({ port }) => {
  let lastAuthorization = ""
  let lastRefreshBody = ""
  const server = http.createServer(async (request, response) => {
    const requestUrl = new URL(request.url, `http://127.0.0.1:${port}`)
    const body = await new Promise((resolve) => {
      let data = ""
      request.on("data", (chunk) => {
        data += chunk.toString()
      })
      request.on("end", () => resolve(data))
    })

    if (request.method === "POST" && requestUrl.pathname === "/oauth/v2/token") {
      lastRefreshBody = body
      response.writeHead(200, { "content-type": "application/json" })
      response.end(JSON.stringify({
        access_token: "refreshed-access-token",
        token_type: "Bearer",
        expires_in: 3600,
        refresh_token: "refresh-token-2",
        scope: "openid profile email",
      }))
      return
    }

    if (request.method === "GET" && requestUrl.pathname === "/v1/whoami") {
      lastAuthorization = request.headers.authorization || ""
      if (lastAuthorization !== "Bearer refreshed-access-token") {
        response.writeHead(401, { "content-type": "text/plain" })
        response.end("registry authentication required")
        return
      }

      response.writeHead(200, { "content-type": "application/json" })
      response.end(JSON.stringify({
        subject: {
          subjectId: "278686723194769026",
          displayName: "alice",
          subjectType: "human",
          organizationIds: ["org/firebreak"],
          roles: ["maintainer"],
        },
        publishNamespaces: ["community"],
      }))
      return
    }

    response.writeHead(404, { "content-type": "text/plain" })
    response.end("not found")
  })

  await new Promise((resolve, reject) => {
    server.listen(port, "127.0.0.1", (error) => {
      if (error) {
        reject(error)
        return
      }

      resolve()
    })
  })

  return {
    stop: async () => {
      server.closeAllConnections()
      await new Promise((resolve, reject) => {
        server.close((error) => {
          if (error) {
            reject(error)
            return
          }

          resolve()
        })
      })
    },
    getState: () => ({
      lastAuthorization,
      lastRefreshBody,
    }),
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
    assert.match(publishResult.stderr, /submission .* is (submitted|running)/)
    assert.match(publishResult.stderr, /submission .* is (running|published)/)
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

test("logs into a Zitadel-backed registry, reuses the stored session, and logs out", async () => {
  const tmpRoot = makeTempRoot()
  const port = await allocatePort()
  const registryUrl = `http://127.0.0.1:${port}`
  const server = await startMockLoginServer({ port })

  try {
    const loginResult = await runLauncherAsync({
      args: ["login"],
      env: {
        FIREBREAK_REGISTRY_URL: registryUrl,
        FIREBREAK_LAUNCHER_STATE_ROOT: tmpRoot,
      },
    })

    assert.equal(loginResult.status, 0)
    assert.match(loginResult.stderr, /starting device authorization/)
    assert.match(loginResult.stderr, new RegExp(`open ${escapeRegex(`${registryUrl}/device`)}`))
    assert.match(loginResult.stderr, /enter code GQWC-FWFK/)
    assert.match(loginResult.stdout, /logged into/)
    assert.match(loginResult.stdout, /subject: 278686723194769026/)
    const storedAuthState = JSON.parse(fs.readFileSync(path.join(tmpRoot, "auth.json"), "utf8"))
    assert.equal(storedAuthState.sessions[registryUrl].accessToken, "stored-access-token")
    assert.equal(storedAuthState.sessions[registryUrl].refreshToken, "stored-refresh-token")

    const whoamiResult = await runLauncherAsync({
      args: ["whoami"],
      env: {
        FIREBREAK_REGISTRY_URL: registryUrl,
        FIREBREAK_LAUNCHER_STATE_ROOT: tmpRoot,
      },
    })

    assert.equal(whoamiResult.status, 0)
    assert.match(whoamiResult.stdout, /subject: 278686723194769026/)
    assert.match(whoamiResult.stdout, /publish namespaces: community/)

    const logoutResult = await runLauncherAsync({
      args: ["logout"],
      env: {
        FIREBREAK_REGISTRY_URL: registryUrl,
        FIREBREAK_LAUNCHER_STATE_ROOT: tmpRoot,
      },
    })

    assert.equal(logoutResult.status, 0)
    assert.match(logoutResult.stdout, new RegExp(`removed session for ${escapeRegex(registryUrl)}`))
    const clearedAuthState = JSON.parse(fs.readFileSync(path.join(tmpRoot, "auth.json"), "utf8"))
    assert.equal(clearedAuthState.sessions[registryUrl], undefined)

    const serverState = server.getState()
    assert.equal(serverState.tokenPolls, 2)
    assert.match(serverState.lastDeviceAuthorizationBody, /client_id=firebreak-cli/)
    assert.match(serverState.lastDeviceAuthorizationBody, /urn%3Azitadel%3Aiam%3Aorg%3Aproject%3Aid%3Afirebreak-project%3Aroles/)
    assert.match(serverState.lastTokenBody, /device_code=device-code-123/)
    assert.equal(serverState.lastAuthorization, "Bearer stored-access-token")
  } finally {
    await server.stop()
  }
})

test("refreshes expired stored sessions automatically for hosted auth commands", async () => {
  const tmpRoot = makeTempRoot()
  const port = await allocatePort()
  const registryUrl = `http://127.0.0.1:${port}`
  const server = await startMockRefreshServer({ port })
  fs.writeFileSync(path.join(tmpRoot, "auth.json"), `${JSON.stringify({
    sessions: {
      [registryUrl]: {
        issuer: registryUrl,
        clientId: "firebreak-cli",
        accessToken: "expired-access-token",
        refreshToken: "refresh-token-1",
        tokenType: "Bearer",
        scope: "openid profile email",
        expiresAt: "2000-01-01T00:00:00.000Z",
      },
    },
  }, null, 2)}\n`)

  try {
    const whoamiResult = await runLauncherAsync({
      args: ["whoami"],
      env: {
        FIREBREAK_REGISTRY_URL: registryUrl,
        FIREBREAK_LAUNCHER_STATE_ROOT: tmpRoot,
      },
    })

    assert.equal(whoamiResult.status, 0)
    assert.match(whoamiResult.stderr, /refreshing stored session/)
    assert.match(whoamiResult.stdout, /subject: 278686723194769026/)
    const refreshedAuthState = JSON.parse(fs.readFileSync(path.join(tmpRoot, "auth.json"), "utf8"))
    assert.equal(refreshedAuthState.sessions[registryUrl].accessToken, "refreshed-access-token")
    assert.equal(refreshedAuthState.sessions[registryUrl].refreshToken, "refresh-token-2")
    assert.match(refreshedAuthState.sessions[registryUrl].expiresAt, /^\d{4}-\d{2}-\d{2}T/)

    const serverState = server.getState()
    assert.equal(serverState.lastAuthorization, "Bearer refreshed-access-token")
    assert.match(serverState.lastRefreshBody, /grant_type=refresh_token/)
    assert.match(serverState.lastRefreshBody, /refresh_token=refresh-token-1/)
    assert.match(serverState.lastRefreshBody, /client_id=firebreak-cli/)
  } finally {
    await server.stop()
  }
})
