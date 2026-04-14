#!/usr/bin/env node

const fs = require("node:fs")
const os = require("node:os")
const path = require("node:path")
const { spawn, spawnSync } = require("node:child_process")

const GITHUB_FLAKE_REF = "github:skadaai/firebreak?dir=products/runner";
const PUBLIC_WORKLOAD_MANIFEST = ["share", "public-workloads.json"]
const RUNNER_ROOT_MARKERS = [
  ["flake.nix"],
  ["modules", "base", "host", "firebreak.sh"]
]
const MONOREPO_RUNNER_PATH = ["products", "runner"]
const MONOREPO_REGISTRY_BIN_PATH = ["products", "registry", "bin", "firebreak-registry.js"]
const MONOREPO_BUILDER_BIN_PATH = ["products", "builder", "bin", "firebreak-builder.js"]
const COMMUNITY_ROOT_PATH = ["community"]
const AUTH_STATE_FILE_NAME = "auth.json"
const LIBEXEC_FILES = [
  "firebreak.sh",
  "firebreak-init.sh",
  "firebreak-doctor.sh",
  "firebreak-project-config.sh",
  "firebreak-worker.sh"
]
const HELP_COMMANDS = new Set(["", "help", "-h", "--help"])
const LOCAL_ONLY_COMMANDS = new Set([
  "",
  "help",
  "-h",
  "--help",
  "init",
  "doctor",
  "vms",
  "worker",
  "search",
  "inspect",
  "versions",
  "whoami",
  "publish-status",
  "login",
  "logout",
])
const ORA_SPINNER_NAME = "dots"
const BUILD_SILENCE_WARNING_MS = 30000
const BUILD_HEARTBEAT_POLL_MS = 10000
const BUILD_SUBMISSION_POLL_MS = 1000
const LOCAL_PUBLISH_AUTHOR = process.env.FIREBREAK_PUBLISH_AUTHOR || "local-dev"
const LOCAL_PUBLISH_KEY_ID = "local-dev-unverified"
const LOCAL_PUBLISH_SIGNATURE = "local-dev-unverified"
const REGISTRY_PACKAGE_REF_PATTERN = /^(?<scope>[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)\/(?<name>[a-z0-9](?:[a-z0-9._-]*[a-z0-9])?)(?:@(?<version>[^+]+))?(?:\+sha256:(?<digest>[a-f0-9]{64}))?$/u

const args = process.argv.slice(2)
const topLevelCommand = args[0] || "";
const forcedLocalRoot = process.env.FIREBREAK_LAUNCHER_PACKAGE_ROOT || "";
const nixHelpersDisabled = process.env.FIREBREAK_LAUNCHER_DISABLE_NIX_HELPERS === "1"
const launcherPlatform = process.env.FIREBREAK_LAUNCHER_TEST_PLATFORM || process.platform
const launcherArch = process.env.FIREBREAK_LAUNCHER_TEST_ARCH || process.arch
const supportedLinuxArchitectures = new Map([
  ["x64", "x86_64-linux"],
  ["arm64", "aarch64-linux"]
])

const fail = (message) => {
  console.error(`firebreak launcher: ${message}`)
  process.exit(1)
}

const warn = (message) => {
  console.warn(`firebreak launcher: ${message}`)
}

const pathExists = (targetPath) => {
  try {
    fs.accessSync(targetPath)
    return true;
  } catch {
    return false;
  }
}

const looksLikeRunnerRoot = (candidateRoot) => (
  RUNNER_ROOT_MARKERS.every((segments) => pathExists(path.join(candidateRoot, ...segments)))
)

const resolveRunnerRootCandidate = (candidateRoot) => {
  if (looksLikeRunnerRoot(candidateRoot)) {
    return candidateRoot
  }

  const monorepoRunnerRoot = path.join(candidateRoot, ...MONOREPO_RUNNER_PATH)
  if (looksLikeRunnerRoot(monorepoRunnerRoot)) {
    return monorepoRunnerRoot
  }

  return null
}

const looksLikeLibexecDir = (candidateDir) => (
  LIBEXEC_FILES.every((fileName) => pathExists(path.join(candidateDir, fileName)))
)

const findLocalFirebreakRoot = (startDir) => {
  let currentDir = path.resolve(startDir)

  while (true) {
    const candidateRoot = resolveRunnerRootCandidate(currentDir)
    if (candidateRoot) {
      return candidateRoot
    }

    const parentDir = path.dirname(currentDir)
    if (parentDir === currentDir) {
      return null;
    }

    currentDir = parentDir;
  }
}

const resolveLocalRoot = () => {
  if (!forcedLocalRoot) {
    return findLocalFirebreakRoot(process.cwd())
  }

  const candidateRoot = resolveRunnerRootCandidate(path.resolve(forcedLocalRoot))
  if (!candidateRoot) {
    fail(`FIREBREAK_LAUNCHER_PACKAGE_ROOT does not point to a Firebreak runner checkout: ${forcedLocalRoot}`)
  }

  return candidateRoot
}

const resolveFlakeRef = (localRoot) => (
  localRoot ? `path:${localRoot}` : GITHUB_FLAKE_REF
)

const resolveMonorepoRoot = (localRoot) => {
  if (!localRoot) {
    fail("firebreak build currently requires a local Firebreak monorepo checkout")
  }

  return path.resolve(localRoot, "..", "..")
}

const resolveProductBin = (monorepoRoot, relativeSegments, label) => {
  const binPath = path.join(monorepoRoot, ...relativeSegments)
  if (!pathExists(binPath)) {
    fail(`unable to resolve ${label} at ${binPath}`)
  }

  return binPath
}

const maybeResolveFirebreakInputRef = (monorepoRoot, packageRoot) => {
  const communityRoot = path.join(monorepoRoot, ...COMMUNITY_ROOT_PATH)
  if (!packageRoot.startsWith(`${communityRoot}${path.sep}`)) {
    return ""
  }

  return `git+file://${monorepoRoot}?dir=products/runner`
}

const resolvePublicWorkloadManifest = (localRoot) => {
  if (localRoot) {
    const localManifest = path.join(localRoot, ...PUBLIC_WORKLOAD_MANIFEST)
    if (pathExists(localManifest)) {
      return localManifest
    }
  }

  const packagedManifest = path.resolve(__dirname, "..", ...PUBLIC_WORKLOAD_MANIFEST)
  if (pathExists(packagedManifest)) {
    return packagedManifest
  }

  fail("unable to resolve the Firebreak public workload manifest")
}

const writeNixPackageLauncher = (launcherPath, flakeRef, packageName) => {
  const quotedFlakeRef = flakeRef.replace(/'/g, `'\\''`)
  fs.writeFileSync(
    launcherPath,
    `#!/usr/bin/env bash
set -eu

flake_ref='${quotedFlakeRef}'
accept_flake_config=\${FIREBREAK_NIX_ACCEPT_FLAKE_CONFIG:-}
extra_experimental_features=\${FIREBREAK_NIX_EXTRA_EXPERIMENTAL_FEATURES:-}

if [ "$accept_flake_config" = "1" ] && [ -n "$extra_experimental_features" ]; then
  exec nix --accept-flake-config --extra-experimental-features "$extra_experimental_features" run "$flake_ref#${packageName}" -- "$@"
fi

if [ "$accept_flake_config" = "1" ]; then
  exec nix --accept-flake-config run "$flake_ref#${packageName}" -- "$@"
fi

if [ -n "$extra_experimental_features" ]; then
  exec nix --extra-experimental-features "$extra_experimental_features" run "$flake_ref#${packageName}" -- "$@"
fi

exec nix run "$flake_ref#${packageName}" -- "$@"
`,
    { mode: 0o555 }
  )
}

const createWorkloadRegistry = (entries) => {
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "firebreak-launcher-"))
  const sanitizeTsvField = (value) => String(value).replace(/[\t\r\n]+/g, " ")

  for (const workload of entries) {
    const launcherPath = path.join(tempRoot, encodeURIComponent(workload.name))
    writeNixPackageLauncher(launcherPath, workload.flakeRef, workload.packageName)
    workload.launcherPath = launcherPath
  }

  const registryPath = path.join(tempRoot, "workloads.tsv")
  fs.writeFileSync(
    registryPath,
    entries.map((workload) => (
      `${sanitizeTsvField(workload.name)}\t${sanitizeTsvField(workload.description)}\t${sanitizeTsvField(workload.launcherPath)}`
    )).join("\n") + "\n"
  )
  return { registryPath, tempRoot }
}

const createLocalWorkloadRegistry = (manifestPath, flakeRef) => {
  const workloads = JSON.parse(fs.readFileSync(manifestPath, "utf8"))

  return createWorkloadRegistry(workloads.map((workload) => ({
    name: workload.name,
    description: workload.description,
    flakeRef,
    packageName: workload.packageName,
  })))
}

const parsePackageReference = (reference) => {
  const match = REGISTRY_PACKAGE_REF_PATTERN.exec(reference)
  if (!match) {
    return null
  }

  return {
    package: `${match.groups.scope}/${match.groups.name}`,
    version: match.groups.version || null,
  }
}

const normalizeRegistryUrl = (rawUrl) => {
  if (!rawUrl) {
    return ""
  }

  try {
    return new URL(rawUrl).toString().replace(/\/$/u, "")
  } catch {
    fail(`invalid FIREBREAK_REGISTRY_URL: ${rawUrl}`)
  }
}

const resolveLauncherStateRoot = () => {
  if (process.env.FIREBREAK_LAUNCHER_STATE_ROOT) {
    return path.resolve(process.env.FIREBREAK_LAUNCHER_STATE_ROOT)
  }

  const xdgStateHome = process.env.XDG_STATE_HOME
  if (xdgStateHome) {
    return path.join(xdgStateHome, "firebreak")
  }

  return path.join(os.homedir(), ".local", "state", "firebreak")
}

const resolveAuthStatePath = () => path.join(resolveLauncherStateRoot(), AUTH_STATE_FILE_NAME)

const loadAuthState = () => {
  const authStatePath = resolveAuthStatePath()
  if (!pathExists(authStatePath)) {
    return {
      sessions: {},
    }
  }

  try {
    const parsed = JSON.parse(fs.readFileSync(authStatePath, "utf8"))
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      fail(`invalid Firebreak auth state file: ${authStatePath}`)
    }

    return {
      sessions: parsed.sessions && typeof parsed.sessions === "object" && !Array.isArray(parsed.sessions)
        ? parsed.sessions
        : {},
    }
  } catch (error) {
    fail(`unable to read Firebreak auth state: ${error.message}`)
  }
}

const writeAuthState = (state) => {
  const stateRoot = resolveLauncherStateRoot()
  fs.mkdirSync(stateRoot, { recursive: true, mode: 0o700 })
  fs.writeFileSync(resolveAuthStatePath(), `${JSON.stringify(state, null, 2)}\n`, { mode: 0o600 })
}

const readStoredRegistrySession = (registryUrl) => {
  const session = loadAuthState().sessions[registryUrl]
  if (!session || typeof session !== "object") {
    return null
  }

  return session
}

const storeRegistrySession = (registryUrl, session) => {
  const state = loadAuthState()
  state.sessions[registryUrl] = session
  writeAuthState(state)
}

const clearStoredRegistrySession = (registryUrl) => {
  const state = loadAuthState()
  if (!state.sessions[registryUrl]) {
    return false
  }

  delete state.sessions[registryUrl]
  writeAuthState(state)
  return true
}

const buildTokenEndpointFromIssuer = (issuer) => `${issuer.replace(/\/$/u, "")}/oauth/v2/token`

const refreshStoredRegistrySession = async (registryUrl, session) => {
  if (typeof session.refreshToken !== "string" || session.refreshToken.length === 0) {
    fail(`stored Firebreak session for ${registryUrl} has expired and cannot be refreshed; run \`firebreak login\` again`)
  }
  if (typeof session.issuer !== "string" || session.issuer.length === 0) {
    fail(`stored Firebreak session for ${registryUrl} is missing issuer metadata; run \`firebreak login\` again`)
  }
  if (typeof session.clientId !== "string" || session.clientId.length === 0) {
    fail(`stored Firebreak session for ${registryUrl} is missing client metadata; run \`firebreak login\` again`)
  }

  process.stderr.write(`firebreak auth: refreshing stored session for ${registryUrl}\n`)

  const response = await postFormJson({
    url: buildTokenEndpointFromIssuer(session.issuer),
    form: new URLSearchParams({
      grant_type: "refresh_token",
      refresh_token: session.refreshToken,
      client_id: session.clientId,
    }),
    failureMessage: "session refresh failed",
  })

  if (!response.ok) {
    clearStoredRegistrySession(registryUrl)
    fail(response.payload.error_description || response.payload.error || "session refresh failed")
  }

  const accessToken = requireNonEmptyString(response.payload.access_token, "refresh response is missing access_token")
  const tokenType = requireNonEmptyString(response.payload.token_type, "refresh response is missing token_type")
  const expiresIn = Number(response.payload.expires_in ?? 0)
  const refreshToken = requireNonEmptyString(response.payload.refresh_token, "refresh response is missing refresh_token")

  if (!Number.isFinite(expiresIn) || expiresIn <= 0) {
    fail("refresh response is missing a valid expires_in value")
  }

  const refreshedSession = {
    ...session,
    accessToken,
    refreshToken,
    tokenType,
    scope: typeof response.payload.scope === "string" ? response.payload.scope : session.scope,
    expiresAt: new Date(Date.now() + (expiresIn * 1000)).toISOString(),
  }
  storeRegistrySession(registryUrl, refreshedSession)
  return refreshedSession
}

const resolveHostedAuthToken = async ({ commandName, registryUrl, required = false }) => {
  const envToken = process.env.FIREBREAK_AUTH_TOKEN || ""
  if (envToken) {
    return envToken
  }

  if (!registryUrl) {
    if (required) {
      fail(`firebreak ${commandName} requires FIREBREAK_REGISTRY_URL`)
    }

    return ""
  }

  const session = readStoredRegistrySession(registryUrl)
  if (session && typeof session.accessToken === "string" && session.accessToken.length > 0) {
    if (typeof session.expiresAt === "string" && Date.parse(session.expiresAt) <= Date.now()) {
      return (await refreshStoredRegistrySession(registryUrl, session)).accessToken
    }

    return session.accessToken
  }

  if (required) {
    fail(`firebreak ${commandName} requires FIREBREAK_AUTH_TOKEN or \`firebreak login\` when using FIREBREAK_REGISTRY_URL`)
  }

  return ""
}

const buildRegistryRequestHeaders = async ({ commandName, registryUrl, requireAuth, contentType }) => {
  const headers = {}
  const token = await resolveHostedAuthToken({ commandName, registryUrl, required: requireAuth })
  if (token) {
    headers.authorization = `Bearer ${token}`
  }
  if (contentType) {
    headers["content-type"] = contentType
  }

  return headers
}

const resolveRegistryReadAccess = (commandName) => {
  const registryUrl = normalizeRegistryUrl(process.env.FIREBREAK_REGISTRY_URL || "")
  const registryStateRoot = process.env.FIREBREAK_REGISTRY_STATE_ROOT || ""

  if (registryUrl) {
    return {
      kind: "url",
      registryUrl,
    }
  }

  if (registryStateRoot) {
    return {
      kind: "state-root",
      registryStateRoot,
    }
  }

  fail(`firebreak ${commandName} requires FIREBREAK_REGISTRY_URL or FIREBREAK_REGISTRY_STATE_ROOT`)
}

const runRegistryCommand = ({ monorepoRoot, registryBin, registryStateRoot, commandArgs }) => {
  const result = spawnSync(process.execPath, [registryBin, ...commandArgs], {
    cwd: monorepoRoot,
    encoding: "utf8",
    env: {
      ...process.env,
      FIREBREAK_REGISTRY_STATE_ROOT: registryStateRoot,
    },
  })

  if (result.error) {
    fail(`unable to execute registry product: ${result.error.message}`)
  }

  if (result.status !== 0) {
    fail((result.stderr || result.stdout || "").trim() || "registry product command failed")
  }

  return JSON.parse(result.stdout)
}

const fetchRegistryJson = async ({ url, init, failureMessage }) => {
  let response

  try {
    response = await fetch(url, init)
  } catch (error) {
    fail(`${failureMessage}: ${error.message}`)
  }

  const bodyText = await response.text()
  if (!response.ok) {
    fail(bodyText.trim() || failureMessage)
  }

  try {
    return JSON.parse(bodyText)
  } catch (error) {
    fail(`${failureMessage}: ${error.message}`)
  }
}

const postRegistryJson = async ({ url, body, headers, failureMessage }) => (
  fetchRegistryJson({
    url,
    init: {
      method: "POST",
      headers: {
        ...(typeof body === "string" ? { "content-type": "application/json" } : {}),
        ...(headers || {}),
      },
      body,
    },
    failureMessage,
  })
)

const fetchRegistryMeta = async (registryUrl) => (
  fetchRegistryJson({
    url: new URL("/v1/meta", registryUrl),
    init: {},
    failureMessage: "registry metadata query failed",
  })
)

const postFormJson = async ({ url, form, failureMessage }) => {
  let response

  try {
    response = await fetch(url, {
      method: "POST",
      headers: {
        "content-type": "application/x-www-form-urlencoded",
      },
      body: form,
    })
  } catch (error) {
    fail(`${failureMessage}: ${error.message}`)
  }

  const bodyText = await response.text()
  let payload = {}
  if (bodyText) {
    try {
      payload = JSON.parse(bodyText)
    } catch (error) {
      fail(`${failureMessage}: ${error.message}`)
    }
  }

  return {
    ok: response.ok,
    status: response.status,
    payload,
  }
}

const runRegistryRead = async ({ localRoot, access, requestedReference, commandName, commandArgs }) => {
  if (access.kind === "state-root") {
    const monorepoRoot = resolveMonorepoRoot(localRoot)
    if (!pathExists(access.registryStateRoot)) {
      fail(`FIREBREAK_REGISTRY_STATE_ROOT does not exist: ${access.registryStateRoot}`)
    }

    const registryBin = resolveProductBin(monorepoRoot, MONOREPO_REGISTRY_BIN_PATH, "registry product")
    return runRegistryCommand({
      monorepoRoot,
      registryBin,
      registryStateRoot: access.registryStateRoot,
      commandArgs,
    })
  }

  if (commandName === "catalog-releases") {
    const endpoint = new URL("/v1/catalog/releases", access.registryUrl)
    if (requestedReference) {
      endpoint.searchParams.set("reference", requestedReference)
    }
    return fetchRegistryJson({
      url: endpoint,
      init: {
        headers: await buildRegistryRequestHeaders({
          commandName,
          registryUrl: access.registryUrl,
          requireAuth: false,
        }),
      },
      failureMessage: "registry catalog query failed",
    })
  }

  if (commandName === "versions") {
    const parsedReference = parsePackageReference(requestedReference)
    if (!parsedReference) {
      fail(`invalid Firebreak package reference: ${requestedReference}`)
    }

    return fetchRegistryJson({
      url: new URL(`/v1/packages/${encodeURIComponent(parsedReference.package.split("/")[0])}/${encodeURIComponent(parsedReference.package.split("/")[1])}/versions`, access.registryUrl),
      init: {
        headers: await buildRegistryRequestHeaders({
          commandName,
          registryUrl: access.registryUrl,
          requireAuth: false,
        }),
      },
      failureMessage: "registry versions query failed",
    })
  }

  if (commandName === "inspect") {
    const parsedReference = parsePackageReference(requestedReference)
    if (!parsedReference) {
      fail(`invalid Firebreak package reference: ${requestedReference}`)
    }

    const [scope, name] = parsedReference.package.split("/")
    const endpoint = new URL(`/v1/packages/${encodeURIComponent(scope)}/${encodeURIComponent(name)}`, access.registryUrl)
    if (parsedReference.version) {
      endpoint.searchParams.set("version", parsedReference.version)
    }

    return fetchRegistryJson({
      url: endpoint,
      init: {
        headers: await buildRegistryRequestHeaders({
          commandName,
          registryUrl: access.registryUrl,
          requireAuth: false,
        }),
      },
      failureMessage: "registry inspect query failed",
    })
  }

  if (commandName === "whoami") {
    return fetchRegistryJson({
      url: new URL("/v1/whoami", access.registryUrl),
      init: {
        headers: await buildRegistryRequestHeaders({
          commandName,
          registryUrl: access.registryUrl,
          requireAuth: true,
        }),
      },
      failureMessage: "registry whoami query failed",
    })
  }

  if (commandName === "build-submission") {
    return fetchRegistryJson({
      url: new URL(`/v1/build-submissions/${encodeURIComponent(requestedReference)}`, access.registryUrl),
      init: {
        headers: await buildRegistryRequestHeaders({
          commandName,
          registryUrl: access.registryUrl,
          requireAuth: true,
        }),
      },
      failureMessage: "registry build submission query failed",
    })
  }

  fail(`unsupported registry read command: ${commandName}`)
}

const createRegistryWorkloadRegistry = async (localRoot, access, requestedReference) => {
  const parsedRequestedReference = requestedReference ? parsePackageReference(requestedReference) : null
  const entries = await runRegistryRead({
    localRoot,
    access,
    requestedReference,
    commandName: "catalog-releases",
    commandArgs: [
      "catalog-releases",
      ...(parsedRequestedReference ? [requestedReference] : []),
    ],
  })

  if (parsedRequestedReference && entries.length === 0) {
    if (parsedRequestedReference.version) {
      fail(`Firebreak package version is not released: ${parsedRequestedReference.package}@${parsedRequestedReference.version}`)
    }

    fail(`Firebreak package has no published stable release: ${parsedRequestedReference.package}`)
  }

  if (entries.length === 0) {
    return null
  }

  return createWorkloadRegistry(entries.map((entry) => {
    if (parsedRequestedReference && entry.deprecation) {
      warn(
        entry.deprecation.replacementReference
          ? `${entry.package} is deprecated; prefer ${entry.deprecation.replacementReference}`
          : `${entry.package} is deprecated: ${entry.deprecation.reason}`
      )
    }

    return {
      name: parsedRequestedReference?.version ? `${entry.package}@${entry.version}` : entry.package,
      description: entry.description,
      flakeRef: entry.flakeRef,
      packageName: entry.packageName,
    }
  }))
}

const mergeWorkloadRegistries = (registryPaths) => {
  const effectiveRegistries = registryPaths.filter(Boolean)
  if (effectiveRegistries.length === 0) {
    return null
  }

  if (effectiveRegistries.length === 1) {
    return effectiveRegistries[0]
  }

  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "firebreak-workload-registry-"))
  const mergedRegistryPath = path.join(tempRoot, "workloads.tsv")
  const mergedContent = effectiveRegistries
    .map((registry) => fs.readFileSync(registry.registryPath, "utf8").trim())
    .filter(Boolean)
    .join("\n")
  fs.writeFileSync(mergedRegistryPath, `${mergedContent}\n`)
  return {
    registryPath: mergedRegistryPath,
    tempRoot,
  }
}

const resolveLibexecDir = (localRoot) => {
  if (localRoot) {
    const localLibexecDir = path.join(localRoot, "modules", "base", "host")
    if (looksLikeLibexecDir(localLibexecDir)) {
      return localLibexecDir;
    }
  }

  const packagedLibexecDir = path.resolve(__dirname, "..", "modules", "base", "host")
  if (looksLikeLibexecDir(packagedLibexecDir)) {
    return packagedLibexecDir;
  }

  fail("unable to resolve the Firebreak shell runtime")
}

const checkPlatform = () => {
  if (launcherPlatform === "linux" && supportedLinuxArchitectures.has(launcherArch)) {
    return;
  }

  if (launcherPlatform === "darwin" && launcherArch === "arm64") {
    console.warn('Support on macOS is EXPERIMENTAL! Please report issues at https://github.com/skadaai/firebreak/issues')
    return;
  }

  if (launcherPlatform === "darwin") {
    fail("Firebreak local support on macOS requires Apple Silicon (arm64). Intel Macs are not supported.")
  }

  fail(`Firebreak currently targets ${Array.from(supportedLinuxArchitectures.values()).join(", ")} and aarch64-darwin hosts.`)
}

const checkNix = () => {
  const result = spawnSync("nix", ["--version"], {
    encoding: "utf8"
  })

  if (result.error) {
    if (result.error.code === "ENOENT") {
      fail("Nix is not installed. Install Nix first, then run `npx firebreak` again.")
    }

    fail(`unable to execute nix: [${result.error.code || "unknown"}] ${result.error.message}`)
  }

  if (result.status !== 0) {
    fail(`Nix is installed but unavailable: ${(result.stderr || result.stdout || "").trim()}`)
  }
}

const resolveCurrentHostSystem = () => {
  if (launcherPlatform !== "linux") {
    fail("firebreak build currently supports Linux hosts only")
  }

  const system = supportedLinuxArchitectures.get(launcherArch)
  if (!system) {
    fail(`unsupported Linux architecture for firebreak build: ${launcherArch}`)
  }

  return system
}

const readFirebreakPackageManifest = (packageRoot) => {
  const manifestPath = path.join(packageRoot, "firebreak.package.json")
  if (!pathExists(manifestPath)) {
    fail(`missing firebreak.package.json in ${packageRoot}`)
  }

  return JSON.parse(fs.readFileSync(manifestPath, "utf8"))
}

const normalizeGitRemoteToHttps = (remoteUrl) => {
  if (remoteUrl.startsWith("https://")) {
    return remoteUrl.replace(/\.git$/u, "")
  }

  const sshMatch = /^git@github\.com:(?<owner>[^/]+)\/(?<repo>.+?)(?:\.git)?$/u.exec(remoteUrl)
  if (sshMatch) {
    return `https://github.com/${sshMatch.groups.owner}/${sshMatch.groups.repo}`
  }

  fail("repository URL could not be normalized to a public https:// URL; pass --repository-url explicitly")
}

const deriveGitValue = (packageRoot, args) => {
  const result = spawnSync("git", args, {
    cwd: packageRoot,
    encoding: "utf8",
  })

  if (result.error || result.status !== 0) {
    fail(`unable to derive Git metadata for ${packageRoot}; pass explicit build flags instead`)
  }

  return result.stdout.trim()
}

const deriveDefaultBuildVersion = (packageRoot) => {
  const manifest = readFirebreakPackageManifest(packageRoot)
  if (typeof manifest.version === "string" && manifest.version.length > 0) {
    return manifest.version
  }

  const shortCommit = deriveGitValue(packageRoot, ["rev-parse", "--short=12", "HEAD"])
  return `0.0.0-dev.${shortCommit}`
}

const formatBuildElapsed = (startMs) => `${((Date.now() - startMs) / 1000).toFixed(1)}s`

const runBuildStep = ({ prefix, label, command, commandArgs, cwd, env }) => {
  process.stderr.write(`${prefix}: ${label}...\n`)

  const startMs = Date.now()

  return new Promise((resolve, reject) => {
    const child = spawn(command, commandArgs, {
      cwd,
      env,
      stdio: ["ignore", "pipe", "pipe"],
    })

    let stdout = ""
    let stderr = ""
    let lastActivityMs = Date.now()
    const heartbeatTimer = setInterval(() => {
      if (Date.now() - lastActivityMs < BUILD_SILENCE_WARNING_MS) {
        return
      }

      lastActivityMs = Date.now()
      process.stderr.write(`${prefix}: still ${label} (${formatBuildElapsed(startMs)})\n`)
    }, BUILD_HEARTBEAT_POLL_MS)

    child.stdout.on("data", (chunk) => {
      stdout += chunk.toString()
      lastActivityMs = Date.now()
    })
    child.stderr.on("data", (chunk) => {
      const rendered = chunk.toString()
      stderr += rendered
      lastActivityMs = Date.now()
      process.stderr.write(rendered)
    })
    child.on("error", (error) => {
      clearInterval(heartbeatTimer)
      reject(error)
    })
    child.on("close", (status) => {
      clearInterval(heartbeatTimer)

      if (status !== 0) {
        reject(new Error(stderr.trim() || `${label} failed`))
        return
      }

      process.stderr.write(`${prefix}: completed ${label} in ${formatBuildElapsed(startMs)}\n`)
      resolve({
        stdout,
        stderr,
      })
    })
  })
}

const runAsyncStep = async ({ prefix, label, action }) => {
  process.stderr.write(`${prefix}: ${label}...\n`)
  const startMs = Date.now()

  try {
    const result = await action()
    process.stderr.write(`${prefix}: completed ${label} in ${formatBuildElapsed(startMs)}\n`)
    return result
  } catch (error) {
    throw new Error(error.message || `${label} failed`)
  }
}

const parsePackageActionCommand = (argv, actionName) => {
  const mutableArgs = [...argv]
  const packageRoot = mutableArgs.shift()

  if (!packageRoot) {
    fail(`firebreak ${actionName} requires a package root path`)
  }

  let version = ""
  let repositoryUrl = ""
  let commit = ""
  let targetSystem = ""
  let jsonOutput = false

  while (mutableArgs.length > 0) {
    const token = mutableArgs.shift()
    if (token === "--json") {
      jsonOutput = true
      continue
    }

    const value = mutableArgs.shift()
    if (!value || value.startsWith("--")) {
      fail(`${token} requires a value`)
    }

    switch (token) {
      case "--version":
        version = value
        break
      case "--repository-url":
        repositoryUrl = value
        break
      case "--commit":
        commit = value
        break
      case "--system":
        targetSystem = value
        break
      default:
        fail(`unsupported firebreak ${actionName} flag: ${token}`)
    }
  }

  const resolvedPackageRoot = path.resolve(packageRoot)
  return {
    packageRoot: resolvedPackageRoot,
    version: version || deriveDefaultBuildVersion(resolvedPackageRoot),
    repositoryUrl: repositoryUrl || normalizeGitRemoteToHttps(
      deriveGitValue(resolvedPackageRoot, ["config", "--get", "remote.origin.url"])
    ),
    commit: commit || deriveGitValue(resolvedPackageRoot, ["rev-parse", "HEAD"]),
    targetSystem: targetSystem || resolveCurrentHostSystem(),
    jsonOutput,
  }
}

const sleep = async (delayMs) => {
  await new Promise((resolve) => setTimeout(resolve, delayMs))
}

const requireNonEmptyString = (value, label) => {
  if (typeof value !== "string" || value.length === 0) {
    fail(label)
  }

  return value
}

const resolveRegistryLoginConfig = async (registryUrl) => {
  const meta = await fetchRegistryMeta(registryUrl)
  const login = meta.auth?.login || null

  if (meta.authMode !== "zitadel" || !login) {
    fail("firebreak login requires a registry that exposes Zitadel login metadata")
  }

  return {
    issuer: requireNonEmptyString(login.issuer, "registry login metadata is missing auth.login.issuer"),
    clientId: requireNonEmptyString(login.clientId, "registry login metadata is missing auth.login.clientId"),
    deviceAuthorizationEndpoint: requireNonEmptyString(
      login.deviceAuthorizationEndpoint,
      "registry login metadata is missing auth.login.deviceAuthorizationEndpoint",
    ),
    tokenEndpoint: requireNonEmptyString(login.tokenEndpoint, "registry login metadata is missing auth.login.tokenEndpoint"),
    scopes: Array.isArray(login.scopes) ? login.scopes.filter((entry) => typeof entry === "string" && entry.length > 0) : [],
  }
}

const performZitadelDeviceLogin = async (registryUrl) => {
  const loginConfig = await resolveRegistryLoginConfig(registryUrl)
  const deviceAuthorization = await runAsyncStep({
    prefix: "firebreak login",
    label: "starting device authorization",
    action: async () => {
      const response = await postFormJson({
        url: loginConfig.deviceAuthorizationEndpoint,
        form: new URLSearchParams({
          client_id: loginConfig.clientId,
          scope: loginConfig.scopes.join(" "),
        }),
        failureMessage: "device authorization request failed",
      })

      if (!response.ok) {
        fail(response.payload.error_description || response.payload.error || "device authorization request failed")
      }

      return response.payload
    },
  })

  const deviceCode = requireNonEmptyString(deviceAuthorization.device_code, "device authorization response is missing device_code")
  const userCode = requireNonEmptyString(deviceAuthorization.user_code, "device authorization response is missing user_code")
  const verificationUri = requireNonEmptyString(
    deviceAuthorization.verification_uri,
    "device authorization response is missing verification_uri",
  )
  const verificationUriComplete = typeof deviceAuthorization.verification_uri_complete === "string"
    ? deviceAuthorization.verification_uri_complete
    : ""
  const expiresInSeconds = Number(deviceAuthorization.expires_in ?? 0)
  let pollDelayMs = Math.max(10, Number(deviceAuthorization.interval ?? 5) * 1000)

  if (!Number.isFinite(expiresInSeconds) || expiresInSeconds <= 0) {
    fail("device authorization response is missing a valid expires_in value")
  }

  process.stderr.write(`firebreak login: open ${verificationUri}\n`)
  process.stderr.write(`firebreak login: enter code ${userCode}\n`)
  if (verificationUriComplete) {
    process.stderr.write(`firebreak login: direct link ${verificationUriComplete}\n`)
  }

  const deadlineMs = Date.now() + (expiresInSeconds * 1000)
  while (Date.now() < deadlineMs) {
    await sleep(pollDelayMs)

    const response = await postFormJson({
      url: loginConfig.tokenEndpoint,
      form: new URLSearchParams({
        grant_type: "urn:ietf:params:oauth:grant-type:device_code",
        device_code: deviceCode,
        client_id: loginConfig.clientId,
      }),
      failureMessage: "device token polling failed",
    })

    if (response.ok) {
      const accessToken = requireNonEmptyString(response.payload.access_token, "token response is missing access_token")
      const tokenType = requireNonEmptyString(response.payload.token_type, "token response is missing token_type")
      const expiresIn = Number(response.payload.expires_in ?? 0)
      if (!Number.isFinite(expiresIn) || expiresIn <= 0) {
        fail("token response is missing a valid expires_in value")
      }

      return {
        issuer: loginConfig.issuer,
        clientId: loginConfig.clientId,
        accessToken,
        refreshToken: typeof response.payload.refresh_token === "string" ? response.payload.refresh_token : "",
        tokenType,
        scope: typeof response.payload.scope === "string" ? response.payload.scope : loginConfig.scopes.join(" "),
        expiresAt: new Date(Date.now() + (expiresIn * 1000)).toISOString(),
      }
    }

    const errorCode = response.payload.error || "authorization_pending"
    if (errorCode === "authorization_pending") {
      continue
    }
    if (errorCode === "slow_down") {
      pollDelayMs *= 2
      continue
    }
    if (errorCode === "access_denied") {
      fail("device authorization was denied")
    }
    if (errorCode === "expired_token" || errorCode === "invalid_grant") {
      fail("device authorization expired; run `firebreak login` again")
    }

    fail(response.payload.error_description || errorCode)
  }

  fail("device authorization timed out; run `firebreak login` again")
}

const waitForBuildSubmission = async ({ localRoot, access, submissionId }) => {
  let lastStatus = ""

  while (true) {
    const submission = await runRegistryRead({
      localRoot,
      access,
      requestedReference: submissionId,
      commandName: "build-submission",
      commandArgs: ["build-submission", submissionId],
    })

    if (submission.status !== lastStatus) {
      lastStatus = submission.status
      process.stderr.write(`firebreak publish: submission ${submissionId} is ${submission.status}\n`)
    }

    if (submission.status === "published") {
      return submission
    }

    if (submission.status === "failed") {
      fail(`firebreak publish failed: ${submission.failureReason || "trusted builder failed"}`)
    }

    await sleep(BUILD_SUBMISSION_POLL_MS)
  }
}

const buildPublishedReleaseSummary = async ({ localRoot, access, submission }) => {
  const inspectPayload = await runRegistryRead({
    localRoot,
    access,
    requestedReference: `${submission.package}@${submission.version}`,
    commandName: "inspect",
    commandArgs: ["inspect", `${submission.package}@${submission.version}`],
  })
  const release = inspectPayload.releaseRecord || {}

  return {
    package: submission.package,
    version: submission.version,
    status: release.status || submission.status,
    targetSystem: submission.targetSystem,
    sourceBundleDigest: release.sourceBundleDigest || submission.sourceBundleDigest,
    missingSystems: Array.isArray(release.missingSystems) ? release.missingSystems : [],
    submissionId: submission.submissionId,
  }
}

const runPublicBuild = async () => {
  const localRoot = resolveLocalRoot()
  const monorepoRoot = resolveMonorepoRoot(localRoot)
  const registryBin = resolveProductBin(monorepoRoot, MONOREPO_REGISTRY_BIN_PATH, "registry product")
  const builderBin = resolveProductBin(monorepoRoot, MONOREPO_BUILDER_BIN_PATH, "builder product")
  const buildCommand = parsePackageActionCommand(args.slice(1), "build")
  const hostSystem = resolveCurrentHostSystem()
  const firebreakInputRef = maybeResolveFirebreakInputRef(monorepoRoot, buildCommand.packageRoot)
  const preparedRoot = fs.mkdtempSync(path.join(os.tmpdir(), "firebreak-build-"))
  const preparedPublicationPath = path.join(preparedRoot, "prepared-publication.json")

  const prepareResult = await runBuildStep({
    prefix: "firebreak build",
    label: "preparing publication",
    command: process.execPath,
    commandArgs: [
      registryBin,
      "prepare-publication",
      buildCommand.packageRoot,
      "--version",
      buildCommand.version,
      "--repository-url",
      buildCommand.repositoryUrl,
      "--commit",
      buildCommand.commit,
      "--system",
      buildCommand.targetSystem,
      "--host-system",
      hostSystem,
    ],
    cwd: monorepoRoot,
    env: process.env,
  }).catch((error) => {
    fail(error.message || "registry preparation failed")
  })

  fs.writeFileSync(preparedPublicationPath, prepareResult.stdout)

  const buildResult = await runBuildStep({
    prefix: "firebreak build",
    label: "building package with Nix",
    command: process.execPath,
    commandArgs: [
      builderBin,
      "build-local",
      preparedPublicationPath,
      "--target-system",
      buildCommand.targetSystem,
      ...(firebreakInputRef ? ["--firebreak-input-ref", firebreakInputRef] : []),
    ],
    cwd: monorepoRoot,
    env: process.env,
  }).catch((error) => {
    fail(error.message || "local build failed")
  })

  if (buildCommand.jsonOutput) {
    process.stdout.write(buildResult.stdout)
    return
  }

  process.stdout.write(buildResult.stdout)
}

const runPublicPublish = async () => {
  const localRoot = resolveLocalRoot()
  const monorepoRoot = resolveMonorepoRoot(localRoot)
  const registryBin = resolveProductBin(monorepoRoot, MONOREPO_REGISTRY_BIN_PATH, "registry product")
  const registryAccess = resolveRegistryReadAccess("publish")
  const publishCommand = parsePackageActionCommand(args.slice(1), "publish")
  const hostSystem = resolveCurrentHostSystem()
  const firebreakInputRef = maybeResolveFirebreakInputRef(monorepoRoot, publishCommand.packageRoot)
  const workingRoot = fs.mkdtempSync(path.join(os.tmpdir(), "firebreak-publish-"))
  const preparedPublicationPath = path.join(workingRoot, "prepared-publication.json")
  const sourceBundlePath = path.join(workingRoot, "source-bundle.tar.gz")

  const prepareResult = await runBuildStep({
    prefix: "firebreak publish",
    label: "preparing publication",
    command: process.execPath,
    commandArgs: [
      registryBin,
      "prepare-publication",
      publishCommand.packageRoot,
      "--version",
      publishCommand.version,
      "--repository-url",
      publishCommand.repositoryUrl,
      "--commit",
      publishCommand.commit,
      "--system",
      publishCommand.targetSystem,
      "--host-system",
      hostSystem,
    ],
    cwd: monorepoRoot,
    env: process.env,
  }).catch((error) => {
    fail(error.message || "registry preparation failed")
  })

  fs.writeFileSync(preparedPublicationPath, prepareResult.stdout)

  if (registryAccess.kind === "state-root") {
    await runBuildStep({
      prefix: "firebreak publish",
      label: "submitting publication",
      command: process.execPath,
      commandArgs: [
        registryBin,
        "submit-publication",
        preparedPublicationPath,
        "--author",
        LOCAL_PUBLISH_AUTHOR,
        "--author-key-id",
        LOCAL_PUBLISH_KEY_ID,
        "--author-signature",
        LOCAL_PUBLISH_SIGNATURE,
      ],
      cwd: monorepoRoot,
      env: {
        ...process.env,
        FIREBREAK_REGISTRY_STATE_ROOT: registryAccess.registryStateRoot,
      },
    }).catch((error) => {
      fail(error.message || "publication submission failed")
    })
  } else {
    const preparedPublication = JSON.parse(prepareResult.stdout)
    await runAsyncStep({
      prefix: "firebreak publish",
      label: "submitting publication",
      action: async () => postRegistryJson({
        url: new URL("/v1/publications", registryAccess.registryUrl),
        body: JSON.stringify({
          preparedPublication,
        }),
        headers: await buildRegistryRequestHeaders({
          commandName: "publish",
          registryUrl: registryAccess.registryUrl,
          requireAuth: true,
        }),
        failureMessage: "publication submission failed",
      }),
    }).catch((error) => {
      fail(error.message || "publication submission failed")
    })
  }

  let publishPayload

  if (registryAccess.kind === "state-root") {
    const builderBin = resolveProductBin(monorepoRoot, MONOREPO_BUILDER_BIN_PATH, "builder product")
    const buildResultPath = path.join(workingRoot, "build-result.json")
    const buildResult = await runBuildStep({
      prefix: "firebreak publish",
      label: "building package with Nix",
      command: process.execPath,
      commandArgs: [
        builderBin,
        "build-local",
        preparedPublicationPath,
        "--target-system",
        publishCommand.targetSystem,
        ...(firebreakInputRef ? ["--firebreak-input-ref", firebreakInputRef] : []),
      ],
      cwd: monorepoRoot,
      env: process.env,
    }).catch((error) => {
      fail(error.message || "local build failed")
    })

    fs.writeFileSync(buildResultPath, buildResult.stdout)

    const publishResult = await runBuildStep({
      prefix: "firebreak publish",
      label: "publishing local release",
      command: process.execPath,
      commandArgs: [
        registryBin,
        "publish-local-release",
        preparedPublicationPath,
        buildResultPath,
      ],
      cwd: monorepoRoot,
      env: {
        ...process.env,
        FIREBREAK_REGISTRY_STATE_ROOT: registryAccess.registryStateRoot,
      },
    }).catch((error) => {
      fail(error.message || "release publication failed")
    })

    publishPayload = JSON.parse(publishResult.stdout)
  } else {
    await runBuildStep({
      prefix: "firebreak publish",
      label: "packing publication source",
      command: process.execPath,
      commandArgs: [
        registryBin,
        "bundle-publication-source",
        preparedPublicationPath,
        sourceBundlePath,
      ],
      cwd: monorepoRoot,
      env: process.env,
    }).catch((error) => {
      fail(error.message || "source bundle creation failed")
    })

    const buildSubmission = await runAsyncStep({
      prefix: "firebreak publish",
      label: "submitting trusted build",
      action: async () => {
        const form = new FormData()
        form.set("preparedPublication", fs.readFileSync(preparedPublicationPath, "utf8"))
        form.set("targetSystem", publishCommand.targetSystem)
        form.set("sourceBundle", new Blob([fs.readFileSync(sourceBundlePath)]), "source-bundle.tar.gz")

        return postRegistryJson({
          url: new URL("/v1/build-submissions", registryAccess.registryUrl),
          body: form,
          headers: await buildRegistryRequestHeaders({
            commandName: "publish",
            registryUrl: registryAccess.registryUrl,
            requireAuth: true,
          }),
          failureMessage: "trusted build submission failed",
        })
      },
    }).catch((error) => {
      fail(error.message || "trusted build submission failed")
    })

    publishPayload = await runAsyncStep({
      prefix: "firebreak publish",
      label: "waiting for trusted builder",
      action: async () => {
        const submission = await waitForBuildSubmission({
          localRoot,
          access: registryAccess,
          submissionId: buildSubmission.submissionId,
        })
        return buildPublishedReleaseSummary({
          localRoot,
          access: registryAccess,
          submission,
        })
      },
    }).catch((error) => {
      fail(error.message || "trusted build wait failed")
    })
  }

  if (publishPayload.status !== "published") {
    const missingSystems = Array.isArray(publishPayload.missingSystems)
      ? publishPayload.missingSystems.join(", ")
      : "unknown"
    fail(`firebreak publish rejected the release; missing systems: ${missingSystems}`)
  }

  if (publishCommand.jsonOutput) {
    process.stdout.write(`${JSON.stringify(publishPayload, null, 2)}\n`)
    return
  }

  process.stdout.write(`${JSON.stringify(publishPayload, null, 2)}\n`)
}

const parseJsonOutputFlag = (argv, commandName) => {
  const mutableArgs = [...argv]
  const reference = mutableArgs.shift()
  if (!reference) {
    fail(`firebreak ${commandName} requires a package reference`)
  }

  let jsonOutput = false
  while (mutableArgs.length > 0) {
    const token = mutableArgs.shift()
    if (token === "--json") {
      jsonOutput = true
      continue
    }

    fail(`unsupported firebreak ${commandName} flag: ${token}`)
  }

  return {
    reference,
    jsonOutput,
  }
}

const parseStandaloneJsonFlag = (argv, commandName) => {
  let jsonOutput = false
  for (const token of argv) {
    if (token === "--json") {
      jsonOutput = true
      continue
    }

    fail(`unsupported firebreak ${commandName} flag: ${token}`)
  }

  return { jsonOutput }
}

const runRegistryReadCommand = async ({ commandName, requestedReference, commandArgs, jsonOutput, renderText }) => {
  const access = resolveRegistryReadAccess(commandName)
  const localRoot = resolveLocalRoot()
  const payload = await runRegistryRead({
    localRoot,
    access,
    requestedReference,
    commandName,
    commandArgs,
  })

  if (jsonOutput) {
    process.stdout.write(`${JSON.stringify(payload, null, 2)}\n`)
    return
  }

  process.stdout.write(renderText(payload))
}

const runVersionsCommand = async () => {
  const { reference, jsonOutput } = parseJsonOutputFlag(args.slice(1), "versions")
  await runRegistryReadCommand({
    commandName: "versions",
    requestedReference: reference,
    commandArgs: ["versions", reference],
    jsonOutput,
    renderText: (payload) => {
      const versions = Array.isArray(payload.versions) ? payload.versions : []
      if (versions.length === 0) {
        return `No published versions for ${reference}\n`
      }

      return `Published versions for ${reference}\n\n${versions.join("\n")}\n`
    },
  })
}

const runInspectCommand = async () => {
  const { reference, jsonOutput } = parseJsonOutputFlag(args.slice(1), "inspect")
  await runRegistryReadCommand({
    commandName: "inspect",
    requestedReference: reference,
    commandArgs: ["inspect", reference],
    jsonOutput,
    renderText: (payload) => {
      const release = payload.releaseRecord || {}
      const version = payload.version || "unknown"
      const description = payload.packageVersionRecord?.description || payload.releaseRecord?.launch?.description || ""
      const resolvedLaunch = payload.resolvedLaunch || {}
      const launchFlakeRef = resolvedLaunch.flakeRef || "unavailable"
      const launchPackageName = resolvedLaunch.packageName || release.launch?.packageName || "unavailable"
      return [
        `${payload.package}@${version}`,
        description ? `${description}` : "",
        `status: ${release.status || "unknown"}`,
        `channel: ${release.channel || "unknown"}`,
        `flake: ${launchFlakeRef}`,
        `package: ${launchPackageName}`,
      ].filter(Boolean).join("\n") + "\n"
    },
  })
}

const runWhoamiCommand = async () => {
  const { jsonOutput } = parseStandaloneJsonFlag(args.slice(1), "whoami")
  const access = resolveRegistryReadAccess("whoami")
  if (access.kind !== "url") {
    fail("firebreak whoami requires FIREBREAK_REGISTRY_URL")
  }

  const payload = await runRegistryRead({
    localRoot: resolveLocalRoot(),
    access,
    requestedReference: null,
    commandName: "whoami",
    commandArgs: [],
  })

  if (jsonOutput) {
    process.stdout.write(`${JSON.stringify(payload, null, 2)}\n`)
    return
  }

  process.stdout.write([
    `subject: ${payload.subject?.subjectId || "unknown"}`,
    `display: ${payload.subject?.displayName || "unknown"}`,
    `type: ${payload.subject?.subjectType || "unknown"}`,
    `organizations: ${(payload.subject?.organizationIds || []).join(", ") || "none"}`,
    `publish namespaces: ${(payload.publishNamespaces || []).join(", ") || "none"}`,
  ].join("\n") + "\n")
}

const runLoginCommand = async () => {
  const { jsonOutput } = parseStandaloneJsonFlag(args.slice(1), "login")
  const access = resolveRegistryReadAccess("login")
  if (access.kind !== "url") {
    fail("firebreak login requires FIREBREAK_REGISTRY_URL")
  }

  const session = await performZitadelDeviceLogin(access.registryUrl)
  const payload = await fetchRegistryJson({
    url: new URL("/v1/whoami", access.registryUrl),
    init: {
      headers: {
        authorization: `Bearer ${session.accessToken}`,
      },
    },
    failureMessage: "registry whoami query failed after login",
  })

  storeRegistrySession(access.registryUrl, session)

  const result = {
    stored: "session",
    registryUrl: access.registryUrl,
    expiresAt: session.expiresAt,
    subject: payload.subject,
    publishNamespaces: payload.publishNamespaces || [],
  }

  if (jsonOutput) {
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`)
    return
  }

  process.stdout.write([
    `logged into ${access.registryUrl}`,
    `subject: ${payload.subject?.subjectId || "unknown"}`,
    `display: ${payload.subject?.displayName || "unknown"}`,
    `publish namespaces: ${(payload.publishNamespaces || []).join(", ") || "none"}`,
    `expires at: ${session.expiresAt}`,
  ].join("\n") + "\n")
}

const runLogoutCommand = () => {
  const { jsonOutput } = parseStandaloneJsonFlag(args.slice(1), "logout")
  const access = resolveRegistryReadAccess("logout")
  if (access.kind !== "url") {
    fail("firebreak logout requires FIREBREAK_REGISTRY_URL")
  }

  const removed = clearStoredRegistrySession(access.registryUrl)
  const payload = {
    removed,
    registryUrl: access.registryUrl,
  }

  if (jsonOutput) {
    process.stdout.write(`${JSON.stringify(payload, null, 2)}\n`)
    return
  }

  process.stdout.write(`${removed ? "removed" : "no stored"} session for ${access.registryUrl}\n`)
}

const runPublishStatusCommand = async () => {
  const { reference, jsonOutput } = parseJsonOutputFlag(args.slice(1), "publish-status")
  await runRegistryReadCommand({
    commandName: "build-submission",
    requestedReference: reference,
    commandArgs: ["build-submission", reference],
    jsonOutput,
    renderText: (payload) => [
      `submission: ${payload.submissionId}`,
      `package: ${payload.package}@${payload.version}`,
      `target system: ${payload.targetSystem}`,
      `status: ${payload.status}`,
      `submitted by: ${payload.submittedBy}`,
      `claimed by: ${payload.claimedBy || "unclaimed"}`,
      `failure: ${payload.failureReason || "none"}`,
    ].join("\n") + "\n",
  })
}

const runCommandRequiresNix = () => {
  if (topLevelCommand !== "run") {
    return false;
  }

  const runArgs = args.slice(1)
  if (runArgs.length === 0 || HELP_COMMANDS.has(runArgs[0])) {
    return false;
  }

  for (const arg of runArgs.slice(1)) {
    if (arg === "--") {
      break;
    }

    if (HELP_COMMANDS.has(arg)) {
      return false;
    }
  }

  return true;
}

const commandRequiresNix = () => {
  if (LOCAL_ONLY_COMMANDS.has(topLevelCommand)) {
    return false
  }

  if (topLevelCommand === "run") {
    return runCommandRequiresNix()
  }

  return true
}

const needsNix = commandRequiresNix()
const commandUsesOra = () => runCommandRequiresNix()

const checkWorkspacePath = () => {
  if (/\s/.test(process.cwd())) {
    warn("the current working directory contains whitespace; local VM launch will fail until you move it.")
  }
}

const formatElapsed = (elapsedMs) => `${(elapsedMs / 1000).toFixed(1)}s`;

const interpolate = (start, end, progress) => start + (end - start) * progress
const easeOutCubic = (progress) => 1 - Math.pow(1 - progress, 3)
const easeInOutQuad = (progress) => (
  progress < 0.5
    ? 2 * progress * progress
    : 1 - Math.pow(-2 * progress + 2, 2) / 2
)

const estimateProgress = (elapsedMs) => {
  if (elapsedMs <= 5000) {
    return Math.round(interpolate(4, 18, easeOutCubic(elapsedMs / 5000)))
  }

  if (elapsedMs <= 15000) {
    return Math.round(interpolate(18, 42, easeOutCubic((elapsedMs - 5000) / 10000)))
  }

  if (elapsedMs <= 35000) {
    return Math.round(interpolate(42, 72, easeInOutQuad((elapsedMs - 15000) / 20000)))
  }

  if (elapsedMs <= 90000) {
    return Math.round(interpolate(72, 92, easeInOutQuad((elapsedMs - 35000) / 55000)))
  }

  const tailProgress = 92 + Math.log1p((elapsedMs - 90000) / 30000) * 2
  return Math.min(98, Math.round(tailProgress))
}

const createFallbackReporter = (flakeRef) => {
  if (!needsNix) {
    return null
  }

  const startMs = Date.now()
  const flakeSource = flakeRef.startsWith("path:") ? "local checkout" : "GitHub";

  if (!commandUsesOra()) {
    return {
      start() {
        process.stderr.write(`firebreak launcher: loading Firebreak via ${flakeSource}...\n`)
      },
      clear() {
      },
      stop(success) {
        process.stderr.write(
          `firebreak launcher: ${success ? "ready" : "stopped"} after ${formatElapsed(Date.now() - startMs)}.\n`
        )
      }
    }
  }

  let spinnerIndex = 0
  let progressTimer = null
  let reminderVisible = false
  let reminderTimer = null
  const spinnerFrames = ["|", "/", "-", "\\"]

  const spinnerText = () => {
    const elapsedMs = Date.now() - startMs
    const progress = estimateProgress(elapsedMs)
    const reminder = reminderVisible ? " • warming caches on first run" : ""
    return `firebreak launcher: ${spinnerFrames[spinnerIndex % spinnerFrames.length]} Preparing Firebreak VM via ${flakeSource} (${progress}% • ${formatElapsed(elapsedMs)}${reminder})`
  }

  return {
    start() {
      if (!process.stderr.isTTY) {
        process.stderr.write(`firebreak launcher: loading Firebreak via ${flakeSource}...\n`)
        return
      }

      process.stderr.write(`${spinnerText()}\r`)
      progressTimer = setInterval(() => {
        spinnerIndex += 1
        process.stderr.write(`${spinnerText()}\r`)
      }, 120)
      reminderTimer = setTimeout(() => {
        reminderVisible = true
      }, 4000)
    },
    clear() {
      if (progressTimer) {
        clearInterval(progressTimer)
        progressTimer = null
      }
      if (reminderTimer) {
        clearTimeout(reminderTimer)
        reminderTimer = null
      }

      if (process.stderr.isTTY) {
        process.stderr.write("\r")
      }
    },
    stop(success) {
      if (progressTimer) {
        clearInterval(progressTimer)
        progressTimer = null
      }
      if (reminderTimer) {
        clearTimeout(reminderTimer)
        reminderTimer = null
      }

      if (process.stderr.isTTY) {
        process.stderr.write("\n")
      }
      process.stderr.write(
        `firebreak launcher: ${success ? "ready" : "stopped"} after ${formatElapsed(Date.now() - startMs)}.\n`
      )
    }
  }
}

const createReporter = async (flakeRef) => {
  const fallbackReporter = createFallbackReporter(flakeRef)
  if (!commandUsesOra()) {
    return fallbackReporter
  }

  try {
    const oraModule = await import("ora")
    const ora = oraModule.default
    const startMs = Date.now()
    const flakeSource = flakeRef.startsWith("path:") ? "local checkout" : "GitHub"
    const spinner = ora({
      text: "",
      stream: process.stderr,
      discardStdin: false,
      spinner: ORA_SPINNER_NAME
    })
    let reminderVisible = false
    let progressTimer = null
    let reminderTimer = null

    const spinnerText = () => {
      const elapsedMs = Date.now() - startMs
      const progress = estimateProgress(elapsedMs)
      const reminder = reminderVisible ? " • warming caches on first run" : ""
      return `Preparing Firebreak VM via ${flakeSource} (${progress}% • ${formatElapsed(elapsedMs)}${reminder})`
    }

    return {
      start() {
        if (!process.stderr.isTTY) {
          fallbackReporter?.start()
          return
        }

        spinner.text = spinnerText()
        spinner.start()
        progressTimer = setInterval(() => {
          spinner.text = spinnerText()
        }, 120)
        reminderTimer = setTimeout(() => {
          reminderVisible = true
          spinner.text = spinnerText()
        }, 4000)
      },
      clear() {
        if (!process.stderr.isTTY) {
          fallbackReporter?.clear?.()
          return
        }

        if (progressTimer) {
          clearInterval(progressTimer)
          progressTimer = null
        }
        if (reminderTimer) {
          clearTimeout(reminderTimer)
          reminderTimer = null
        }

        if (spinner.isSpinning) {
          spinner.stop()
        }
      },
      stop(success) {
        if (!process.stderr.isTTY) {
          fallbackReporter?.stop(success)
          return
        }

        if (progressTimer) {
          clearInterval(progressTimer)
          progressTimer = null
        }
        if (reminderTimer) {
          clearTimeout(reminderTimer)
          reminderTimer = null
        }

        const elapsed = formatElapsed(Date.now() - startMs)
        if (success) {
          spinner.succeed(`Firebreak ready after ${elapsed}`)
        } else {
          spinner.fail(`Firebreak stopped after ${elapsed}`)
        }
      }
    }
  } catch {
    return fallbackReporter
  }
}

const runFirebreak = async () => {
  const localRoot = resolveLocalRoot()
  const flakeRef = needsNix ? resolveFlakeRef(localRoot) : ""
  const firebreakLibexecDir = resolveLibexecDir(localRoot)
  const requestedRunTarget = topLevelCommand === "run" ? (args[1] || "") : ""
  const workloadRegistryOverride = process.env.FIREBREAK_WORKLOAD_REGISTRY || ""
  const parsedRunTarget = parsePackageReference(requestedRunTarget)
  const registryAccess = parsedRunTarget && !workloadRegistryOverride
    ? resolveRegistryReadAccess("run")
    : null
  const localWorkloadRegistry = workloadRegistryOverride
    ? null
    : createLocalWorkloadRegistry(
        resolvePublicWorkloadManifest(localRoot),
        resolveFlakeRef(localRoot)
      )
  const registryWorkloadRegistry = registryAccess
    ? await createRegistryWorkloadRegistry(localRoot, registryAccess, requestedRunTarget)
    : null
  const mergedWorkloadRegistry = workloadRegistryOverride
    ? null
    : mergeWorkloadRegistries([localWorkloadRegistry, registryWorkloadRegistry])
  const effectiveWorkloadRegistry = workloadRegistryOverride || mergedWorkloadRegistry?.registryPath || ""
  const reporter = await createReporter(flakeRef)

  if (reporter) {
    reporter.start()
  }

  let result
  let reporterCleared = false
  try {
    result = await new Promise((resolve, reject) => {
      const child = spawn(
        "bash",
        [path.join(firebreakLibexecDir, "firebreak.sh"), ...args],
        {
          cwd: process.cwd(),
          env: {
            ...process.env,
            FIREBREAK_LIBEXEC_DIR: firebreakLibexecDir,
            FIREBREAK_FLAKE_REF: flakeRef,
            FIREBREAK_WORKLOAD_REGISTRY: effectiveWorkloadRegistry,
            FIREBREAK_NIX_ACCEPT_FLAKE_CONFIG: needsNix && !nixHelpersDisabled ? "1" : "",
            FIREBREAK_NIX_EXTRA_EXPERIMENTAL_FEATURES: needsNix && !nixHelpersDisabled ? "nix-command flakes" : ""
          },
          stdio: "inherit"
        }
      )

      child.on("error", reject)
      child.on("spawn", () => {
        reporter?.clear?.()
        reporterCleared = true
      })
      child.on("exit", (status, signal) => {
        resolve({ status, signal })
      })
    })
  } catch (error) {
    reporter?.stop(false)
    fail(`unable to launch Firebreak shell entrypoint: ${error.message}`)
  } finally {
    const tempRootsToRemove = new Set([
      localWorkloadRegistry?.tempRoot,
      registryWorkloadRegistry?.tempRoot,
      mergedWorkloadRegistry?.tempRoot,
    ].filter(Boolean))
    for (const tempRoot of tempRootsToRemove) {
      fs.rmSync(tempRoot, { recursive: true, force: true })
    }
  }

  if (reporter && !reporterCleared) {
    reporter.stop(result.status === 0)
  }

  if (result.status === null && result.signal) {
    process.kill(process.pid, result.signal)
    return
  }

  process.exit(result.status === null ? 1 : result.status)
}

checkPlatform()
if (needsNix) {
  checkNix()
}
checkWorkspacePath()
if (topLevelCommand === "build") {
  runPublicBuild().then(() => {
    process.exit(0)
  }).catch((error) => {
    fail(`unexpected build error: ${error.message}`)
  })
  return
}
if (topLevelCommand === "publish") {
  runPublicPublish().then(() => {
    process.exit(0)
  }).catch((error) => {
    fail(`unexpected publish error: ${error.message}`)
  })
  return
}
if (topLevelCommand === "versions") {
  runVersionsCommand().then(() => {
    process.exit(0)
  }).catch((error) => {
    fail(`unexpected versions error: ${error.message}`)
  })
  return
}
if (topLevelCommand === "inspect") {
  runInspectCommand().then(() => {
    process.exit(0)
  }).catch((error) => {
    fail(`unexpected inspect error: ${error.message}`)
  })
  return
}
if (topLevelCommand === "whoami") {
  runWhoamiCommand().then(() => {
    process.exit(0)
  }).catch((error) => {
    fail(`unexpected whoami error: ${error.message}`)
  })
  return
}
if (topLevelCommand === "login") {
  runLoginCommand().then(() => {
    process.exit(0)
  }).catch((error) => {
    fail(`unexpected login error: ${error.message}`)
  })
  return
}
if (topLevelCommand === "logout") {
  try {
    runLogoutCommand()
    process.exit(0)
  } catch (error) {
    fail(`unexpected logout error: ${error.message}`)
  }
  return
}
if (topLevelCommand === "publish-status") {
  runPublishStatusCommand().then(() => {
    process.exit(0)
  }).catch((error) => {
    fail(`unexpected publish-status error: ${error.message}`)
  })
  return
}
runFirebreak().catch((error) => {
  fail(`unexpected launcher error: ${error.message}`)
})
