import fs from "node:fs"
import path from "node:path"

import {
  signRecord,
  verifyRecordSignature,
  parsePackageReference,
  validatePackageVersionRecord,
  validatePublicationRecord,
  validateSourceRecord,
} from "../../../platform/contracts/index.js"
import {
  createNamespace,
  createRegistryState,
  listPackages,
  readNamespace,
  readPackageVersion,
  resolvePackageRelease,
  upsertPackageVersion,
  yankPackageVersion,
} from "./registry-store.js"
import {
  hashFile,
  buildSourceClosure,
  copySourceClosure,
} from "./source-closure.js"

const parseArgs = (args) => {
  const positionals = []
  const flags = {}

  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index]
    if (!arg.startsWith("--")) {
      positionals.push(arg)
      continue
    }

    const key = arg.slice(2)
    const value = args[index + 1]
    if (!value || value.startsWith("--")) {
      flags[key] = "1"
      continue
    }

    flags[key] = value
    index += 1
  }

  return {
    positionals,
    flags,
  }
}

const loadPublishManifest = (packageRoot) => {
  const publishManifestPath = path.join(packageRoot, "firebreak.publish.json")
  if (!fs.existsSync(publishManifestPath)) {
    throw new Error(`missing publish manifest: ${publishManifestPath}`)
  }

  return {
    path: publishManifestPath,
    value: JSON.parse(fs.readFileSync(publishManifestPath, "utf8")),
  }
}

const ensurePublicGitProvenance = ({
  packageRoot,
  repositoryUrl,
  commit,
}) => {
  if (!repositoryUrl.startsWith("https://")) {
    throw new Error("public package publication requires a visible https repository URL")
  }

  if (!/^[0-9a-f]{6,40}$/u.test(commit)) {
    throw new Error("public package publication requires an exact git commit hash")
  }

  let currentRoot = packageRoot
  while (true) {
    if (fs.existsSync(path.join(currentRoot, ".git"))) {
      return
    }

    const parentRoot = path.dirname(currentRoot)
    if (parentRoot === currentRoot) {
      break
    }
    currentRoot = parentRoot
  }

  throw new Error("public package publication requires a git-backed package root")
}

const commands = {
  init: async ({ flags }) => {
    if (!flags["state-root"]) {
      throw new Error("init requires --state-root")
    }

    createRegistryState(flags["state-root"])
    process.stdout.write(`${JSON.stringify({ stateRoot: flags["state-root"] }, null, 2)}\n`)
  },

  "create-namespace": async ({ flags }) => {
    if (!flags["state-root"] || !flags.namespace || !flags.owner || !flags["public-key"]) {
      throw new Error("create-namespace requires --state-root, --namespace, --owner, and --public-key")
    }

    createRegistryState(flags["state-root"])
    const record = createNamespace({
      stateRoot: flags["state-root"],
      namespace: flags.namespace,
      owner: flags.owner,
      publicKey: fs.readFileSync(flags["public-key"], "utf8"),
    })
    process.stdout.write(`${JSON.stringify(record, null, 2)}\n`)
  },

  publish: async ({ flags }) => {
    if (!flags["state-root"] || !flags["package-root"] || !flags.author || !flags["signing-key"] || !flags["signing-key-id"]) {
      throw new Error("publish requires --state-root, --package-root, --author, --signing-key, and --signing-key-id")
    }

    createRegistryState(flags["state-root"])

    const packageRoot = path.resolve(flags["package-root"])
    const publishManifest = loadPublishManifest(packageRoot)
    const recipePath = path.join(packageRoot, "firebreak.nix")
    if (!fs.existsSync(recipePath)) {
      throw new Error(`missing package recipe: ${recipePath}`)
    }

    const parsedPackage = parsePackageReference(publishManifest.value.package)
    const namespaceRecord = readNamespace({
      stateRoot: flags["state-root"],
      namespace: parsedPackage.scope,
    })

    if (namespaceRecord.owner !== flags.author) {
      throw new Error(`author ${flags.author} does not control namespace ${parsedPackage.scope}`)
    }

    ensurePublicGitProvenance({
      packageRoot,
      repositoryUrl: publishManifest.value.repositoryUrl,
      commit: publishManifest.value.commit,
    })

    const sourceClosure = buildSourceClosure({
      packageRoot,
      includeEntries: publishManifest.value.source?.include,
    })
    const manifestDigest = hashFile(publishManifest.path)

    const packageVersionRecord = validatePackageVersionRecord({
      package: publishManifest.value.package,
      version: publishManifest.value.version,
      description: publishManifest.value.description,
      license: publishManifest.value.license,
      homepage: publishManifest.value.homepage,
      repositoryUrl: publishManifest.value.repositoryUrl,
      launch: publishManifest.value.launch,
    })

    const sourceRecord = validateSourceRecord({
      package: publishManifest.value.package,
      version: publishManifest.value.version,
      repositoryUrl: publishManifest.value.repositoryUrl,
      commit: publishManifest.value.commit,
      packageRoot: publishManifest.value.packageRoot || ".",
      sourceDigest: sourceClosure.sourceDigest,
      manifestPath: "firebreak.publish.json",
      manifestDigest,
    })

    const publicationPayload = {
      package: publishManifest.value.package,
      version: publishManifest.value.version,
      author: flags.author,
      submittedAt: new Date().toISOString(),
      channel: publishManifest.value.channel,
      sourceDigest: sourceClosure.sourceDigest,
      manifestDigest,
      systems: publishManifest.value.systems,
      hostSystems: publishManifest.value.hostSystems || publishManifest.value.systems,
      requiredCapabilities: publishManifest.value.requiredCapabilities || [],
    }

    const signature = signRecord({
      value: publicationPayload,
      privateKeyPath: flags["signing-key"],
    })

    const publicationRecord = validatePublicationRecord({
      ...publicationPayload,
      authorSignature: {
        keyId: flags["signing-key-id"],
        signature,
      },
    })

    if (!verifyRecordSignature({
      value: publicationPayload,
      publicKey: namespaceRecord.publicKey,
      signature: publicationRecord.authorSignature.signature,
    })) {
      throw new Error(`author signature does not match namespace key for ${parsedPackage.scope}`)
    }

    upsertPackageVersion({
      stateRoot: flags["state-root"],
      packageVersionRecord,
      sourceRecord,
      publicationRecord,
      sourceFiles: sourceClosure.files,
      persistSourceSnapshot: (destinationRoot) => {
        copySourceClosure({
          packageRoot,
          files: sourceClosure.files,
          destinationRoot,
        })
      },
    })

    process.stdout.write(`${JSON.stringify({
      packageVersionRecord,
      sourceRecord,
      publicationRecord,
      sourceFiles: sourceClosure.files,
    }, null, 2)}\n`)
  },

  inspect: async ({ flags, positionals }) => {
    if (!flags["state-root"] || positionals.length !== 1) {
      throw new Error("inspect requires --state-root and a single scope/name@version reference")
    }

    const parsedPackage = parsePackageReference(positionals[0])
    if (!parsedPackage.version) {
      throw new Error("inspect requires an exact package version reference")
    }

    const record = readPackageVersion({
      stateRoot: flags["state-root"],
      packageName: parsedPackage.package,
      version: parsedPackage.version,
    })

    process.stdout.write(`${JSON.stringify(record, null, 2)}\n`)
  },

  list: async ({ flags }) => {
    if (!flags["state-root"]) {
      throw new Error("list requires --state-root")
    }

    process.stdout.write(`${JSON.stringify(listPackages({ stateRoot: flags["state-root"] }), null, 2)}\n`)
  },

  resolve: async ({ flags, positionals }) => {
    if (!flags["state-root"] || positionals.length !== 1) {
      throw new Error("resolve requires --state-root and a single scope/name or scope/name@version reference")
    }

    const resolvedRecord = resolvePackageRelease({
      stateRoot: flags["state-root"],
      reference: positionals[0],
    })

    process.stdout.write(`${JSON.stringify(resolvedRecord, null, 2)}\n`)
  },

  yank: async ({ flags, positionals }) => {
    if (!flags["state-root"] || !flags.reason || positionals.length !== 1) {
      throw new Error("yank requires --state-root, --reason, and a single scope/name@version reference")
    }

    const parsedPackage = parsePackageReference(positionals[0])
    if (!parsedPackage.version) {
      throw new Error("yank requires an exact package version reference")
    }

    const record = yankPackageVersion({
      stateRoot: flags["state-root"],
      packageName: parsedPackage.package,
      version: parsedPackage.version,
      reason: flags.reason,
    })

    process.stdout.write(`${JSON.stringify(record, null, 2)}\n`)
  },
}

export const main = async (argv) => {
  const { positionals, flags } = parseArgs(argv)
  const command = positionals.shift()

  if (!command || !commands[command]) {
    throw new Error("expected one of: init, create-namespace, publish, inspect, list, resolve, yank")
  }
  await commands[command]({
    flags,
    positionals,
  })
}
