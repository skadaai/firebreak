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
const LIBEXEC_FILES = [
  "firebreak.sh",
  "firebreak-init.sh",
  "firebreak-doctor.sh",
  "firebreak-project-config.sh"
]
const HELP_COMMANDS = new Set(["", "help", "-h", "--help"])
const LOCAL_ONLY_COMMANDS = new Set(["", "help", "-h", "--help", "init", "doctor", "vms", "search"])
const ORA_SPINNER_NAME = "dots"
const BUILD_SILENCE_WARNING_MS = 30000
const BUILD_HEARTBEAT_POLL_MS = 10000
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

  for (const workload of entries) {
    const launcherPath = path.join(tempRoot, encodeURIComponent(workload.name))
    writeNixPackageLauncher(launcherPath, workload.flakeRef, workload.packageName)
    workload.launcherPath = launcherPath
  }

  const registryPath = path.join(tempRoot, "workloads.tsv")
  fs.writeFileSync(
    registryPath,
    entries.map((workload) => (
      `${workload.name}\t${workload.description}\t${workload.launcherPath}`
    )).join("\n") + "\n"
  )
  return registryPath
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

const semverPattern = /^(?<major>0|[1-9]\d*)\.(?<minor>0|[1-9]\d*)\.(?<patch>0|[1-9]\d*)(?:-(?<prerelease>[0-9A-Za-z.-]+))?$/u

const parseSemver = (value) => {
  const match = semverPattern.exec(value)
  if (!match) {
    fail(`registry version is not supported for ordered resolution: ${value}`)
  }

  return {
    major: Number(match.groups.major),
    minor: Number(match.groups.minor),
    patch: Number(match.groups.patch),
    prerelease: match.groups.prerelease || null,
  }
}

const compareSemverIdentifiers = (left, right) => {
  const leftNumeric = /^\d+$/u.test(left)
  const rightNumeric = /^\d+$/u.test(right)

  if (leftNumeric && rightNumeric) {
    return Number(left) - Number(right)
  }

  if (leftNumeric) {
    return -1
  }

  if (rightNumeric) {
    return 1
  }

  return left.localeCompare(right)
}

const compareSemver = (leftValue, rightValue) => {
  const left = parseSemver(leftValue)
  const right = parseSemver(rightValue)

  for (const field of ["major", "minor", "patch"]) {
    const delta = left[field] - right[field]
    if (delta !== 0) {
      return delta
    }
  }

  if (left.prerelease === right.prerelease) {
    return 0
  }

  if (left.prerelease === null) {
    return 1
  }

  if (right.prerelease === null) {
    return -1
  }

  const leftParts = left.prerelease.split(".")
  const rightParts = right.prerelease.split(".")
  const length = Math.max(leftParts.length, rightParts.length)
  for (let index = 0; index < length; index += 1) {
    const leftPart = leftParts[index]
    const rightPart = rightParts[index]
    if (leftPart === undefined) {
      return -1
    }
    if (rightPart === undefined) {
      return 1
    }

    const delta = compareSemverIdentifiers(leftPart, rightPart)
    if (delta !== 0) {
      return delta
    }
  }

  return 0
}

const readJsonFile = (targetPath) => JSON.parse(fs.readFileSync(targetPath, "utf8"))

const getRegistryPackageRoot = (stateRoot, packageName) => {
  const segments = packageName.split("/")
  return path.join(stateRoot, "packages", ...segments)
}

const resolveRegistryRelease = (stateRoot, reference) => {
  const parsedReference = parsePackageReference(reference)
  if (!parsedReference) {
    return null
  }

  const packageRoot = getRegistryPackageRoot(stateRoot, parsedReference.package)
  const packageMetadataPath = path.join(packageRoot, "package.json")
  if (!pathExists(packageMetadataPath)) {
    fail(`unknown published Firebreak package: ${parsedReference.package}`)
  }

  const packageMetadata = readJsonFile(packageMetadataPath)
  const candidateVersions = parsedReference.version
    ? [parsedReference.version]
    : [...packageMetadata.versions].sort(compareSemver).reverse()

  for (const version of candidateVersions) {
    const releasePath = path.join(packageRoot, "versions", version, "release.json")
    if (!pathExists(releasePath)) {
      if (parsedReference.version) {
        fail(`Firebreak package version is not released: ${parsedReference.package}@${version}`)
      }
      continue
    }

    const releaseRecord = readJsonFile(releasePath)
    if (releaseRecord.status !== "published") {
      if (parsedReference.version) {
        fail(`Firebreak package version is not released: ${parsedReference.package}@${version}`)
      }
      continue
    }

    if (!parsedReference.version && releaseRecord.channel !== "stable") {
      continue
    }

    if (!parsedReference.version && pathExists(path.join(packageRoot, "versions", version, "yank.json"))) {
      continue
    }

    return {
      name: parsedReference.version ? `${parsedReference.package}@${version}` : parsedReference.package,
      description: releaseRecord.launch.description,
      flakeRef: releaseRecord.launch.flakeRef,
      packageName: releaseRecord.launch.packageName,
    }
  }

  if (parsedReference.version) {
    fail(`Firebreak package version is not released: ${parsedReference.package}@${parsedReference.version}`)
  }

  fail(`Firebreak package has no published stable release: ${parsedReference.package}`)
}

const listRegistryReleases = (stateRoot) => {
  const packagesRoot = path.join(stateRoot, "packages")
  if (!pathExists(packagesRoot)) {
    return []
  }

  const entries = []
  for (const scope of fs.readdirSync(packagesRoot).sort()) {
    const scopeRoot = path.join(packagesRoot, scope)
    for (const name of fs.readdirSync(scopeRoot).sort()) {
      const packageRoot = getRegistryPackageRoot(stateRoot, `${scope}/${name}`)
      const packageMetadata = readJsonFile(path.join(packageRoot, "package.json"))
      const candidateVersions = [...packageMetadata.versions].sort(compareSemver).reverse()

      for (const version of candidateVersions) {
        const releasePath = path.join(packageRoot, "versions", version, "release.json")
        if (!pathExists(releasePath)) {
          continue
        }

        const releaseRecord = readJsonFile(releasePath)
        if (releaseRecord.status !== "published" || releaseRecord.channel !== "stable") {
          continue
        }

        if (pathExists(path.join(packageRoot, "versions", version, "yank.json"))) {
          continue
        }

        entries.push({
          name: `${scope}/${name}`,
          description: releaseRecord.launch.description,
          flakeRef: releaseRecord.launch.flakeRef,
          packageName: releaseRecord.launch.packageName,
        })
        break
      }
    }
  }

  return entries
}

const createRegistryWorkloadRegistry = (stateRoot, requestedReference) => {
  if (!pathExists(stateRoot)) {
    fail(`FIREBREAK_REGISTRY_STATE_ROOT does not exist: ${stateRoot}`)
  }

  const parsedRequestedReference = requestedReference ? parsePackageReference(requestedReference) : null
  const entries = parsedRequestedReference
    ? [resolveRegistryRelease(stateRoot, requestedReference)]
    : listRegistryReleases(stateRoot)

  if (entries.length === 0) {
    return ""
  }

  return createWorkloadRegistry(entries)
}

const mergeWorkloadRegistries = (registryPaths) => {
  const effectiveRegistries = registryPaths.filter(Boolean)
  if (effectiveRegistries.length === 0) {
    return ""
  }

  if (effectiveRegistries.length === 1) {
    return effectiveRegistries[0]
  }

  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "firebreak-workload-registry-"))
  const mergedRegistryPath = path.join(tempRoot, "workloads.tsv")
  const mergedContent = effectiveRegistries
    .map((registryPath) => fs.readFileSync(registryPath, "utf8").trim())
    .filter(Boolean)
    .join("\n")
  fs.writeFileSync(mergedRegistryPath, `${mergedContent}\n`)
  return mergedRegistryPath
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
  const builderBin = resolveProductBin(monorepoRoot, MONOREPO_BUILDER_BIN_PATH, "builder product")
  const publishCommand = parsePackageActionCommand(args.slice(1), "publish")
  const hostSystem = resolveCurrentHostSystem()
  const firebreakInputRef = maybeResolveFirebreakInputRef(monorepoRoot, publishCommand.packageRoot)
  const workingRoot = fs.mkdtempSync(path.join(os.tmpdir(), "firebreak-publish-"))
  const preparedPublicationPath = path.join(workingRoot, "prepared-publication.json")
  const buildResultPath = path.join(workingRoot, "build-result.json")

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
    env: process.env,
  }).catch((error) => {
    fail(error.message || "publication submission failed")
  })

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
    env: process.env,
  }).catch((error) => {
    fail(error.message || "release publication failed")
  })

  const publishPayload = JSON.parse(publishResult.stdout)
  if (publishPayload.status !== "published") {
    const missingSystems = Array.isArray(publishPayload.missingSystems)
      ? publishPayload.missingSystems.join(", ")
      : "unknown"
    fail(`firebreak publish rejected the release; missing systems: ${missingSystems}`)
  }

  if (publishCommand.jsonOutput) {
    process.stdout.write(publishResult.stdout)
    return
  }

  process.stdout.write(publishResult.stdout)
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
  const registryStateRoot = process.env.FIREBREAK_REGISTRY_STATE_ROOT || ""
  if (parsePackageReference(requestedRunTarget) && !registryStateRoot && !process.env.FIREBREAK_WORKLOAD_REGISTRY) {
    fail("registry-backed package references require FIREBREAK_REGISTRY_STATE_ROOT or FIREBREAK_WORKLOAD_REGISTRY")
  }

  const localWorkloadRegistry = localRoot ? createLocalWorkloadRegistry(resolvePublicWorkloadManifest(localRoot), resolveFlakeRef(localRoot)) : ""
  const registryWorkloadRegistry = registryStateRoot
    ? createRegistryWorkloadRegistry(registryStateRoot, requestedRunTarget)
    : ""
  const effectiveWorkloadRegistry = process.env.FIREBREAK_WORKLOAD_REGISTRY
    || mergeWorkloadRegistries([localWorkloadRegistry, registryWorkloadRegistry])
  const reporter = await createReporter(flakeRef)

  if (reporter) {
    reporter.start()
  }

  let result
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
      child.on("exit", (status, signal) => {
        resolve({ status, signal })
      })
    })
  } catch (error) {
    reporter?.stop(false)
    fail(`unable to launch Firebreak shell entrypoint: ${error.message}`)
  }

  if (reporter) {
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
runFirebreak().catch((error) => {
  fail(`unexpected launcher error: ${error.message}`)
})
