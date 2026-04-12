import {
  parsePackageReference,
  signRecord,
  validatePublicArtifactRecord,
} from "../../../platform/contracts/index.js"
import {
  recordGuestArtifact,
  recordHostValidation,
  recordPackageBuild,
  readBuilderState,
  writeReleaseRecord,
} from "./build-store.js"
import {
  evaluateReleaseGate,
} from "./release-gating.js"
import {
  buildNixPackage,
} from "./nix-build.js"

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

const parseExactPackageVersion = (value) => {
  const parsedReference = parsePackageReference(value)
  if (!parsedReference.version) {
    throw new Error("command requires an exact scope/name@version package reference")
  }

  return parsedReference
}

const parseListFlag = (value) => (
  value ? value.split(",").filter(Boolean) : []
)

const commands = {
  "record-guest-artifact": async ({ flags }) => {
    if (!flags["state-root"] || !flags["guest-architecture"] || !flags["boot-base"] || !flags["runtime-version"] || !flags["contract-version"] || !flags["artifact-digest"]) {
      throw new Error("record-guest-artifact requires --state-root, --guest-architecture, --boot-base, --runtime-version, --contract-version, and --artifact-digest")
    }

    const record = recordGuestArtifact({
      stateRoot: flags["state-root"],
      record: {
        runtimeVersion: flags["runtime-version"],
        guestArchitecture: flags["guest-architecture"],
        bootBase: flags["boot-base"],
        contractVersion: flags["contract-version"],
        artifactDigest: flags["artifact-digest"],
      },
    })

    process.stdout.write(`${JSON.stringify(record, null, 2)}\n`)
  },

  "record-build": async ({ flags, positionals }) => {
    if (!flags["state-root"] || !flags.system || !flags.status || !flags["cache-publication-state"] || !flags["output-digest"] || !flags["signing-key"] || !flags["signing-key-id"] || positionals.length !== 1) {
      throw new Error("record-build requires --state-root, --system, --status, --cache-publication-state, --output-digest, --signing-key, --signing-key-id, and one exact package reference")
    }

    const parsedReference = parseExactPackageVersion(positionals[0])
    const artifactPayload = {
      package: parsedReference.package,
      version: parsedReference.version,
      system: flags.system,
      sourceDigest: flags["source-digest"],
      outputDigests: [flags["output-digest"]],
      validationStatus: flags["validation-status"] || (flags.status === "passed" ? "passed" : "failed"),
      cacheUrl: flags["cache-url"] || null,
    }

    const artifactRecord = validatePublicArtifactRecord({
      ...artifactPayload,
      firebreakSignature: {
        keyId: flags["signing-key-id"],
        signature: signRecord({
          value: artifactPayload,
          privateKeyPath: flags["signing-key"],
        }),
      },
    })

    const records = recordPackageBuild({
      stateRoot: flags["state-root"],
      buildRecord: {
        package: parsedReference.package,
        version: parsedReference.version,
        sourceDigest: flags["source-digest"],
        targetSystem: flags.system,
        status: flags.status,
        outputDigests: [flags["output-digest"]],
        cachePublicationState: flags["cache-publication-state"],
        failureReason: flags["failure-reason"] || null,
      },
      artifactRecord,
    })

    process.stdout.write(`${JSON.stringify(records, null, 2)}\n`)
  },

  "build-package": async ({ flags, positionals }) => {
    if (!flags["state-root"] || !flags.system || !flags["signing-key"] || !flags["signing-key-id"] || positionals.length !== 1) {
      throw new Error("build-package requires --state-root, --system, --signing-key, --signing-key-id, and one exact package reference")
    }

    const parsedReference = parseExactPackageVersion(positionals[0])
    const builderState = await readBuilderState({
      stateRoot: flags["state-root"],
      packageName: parsedReference.package,
      version: parsedReference.version,
    })

    if (!builderState.publicationRecord.systems.includes(flags.system)) {
      throw new Error(`published package version does not declare build support for ${flags.system}`)
    }

    if (builderState.packageVersionRecord.launch.type !== "nix-package") {
      throw new Error(`unsupported launch type for automated build: ${builderState.packageVersionRecord.launch.type}`)
    }

    const buildResult = buildNixPackage({
      flakeRef: builderState.packageVersionRecord.launch.flakeRef,
      packageName: builderState.packageVersionRecord.launch.packageName,
    })

    const cachePublicationState = flags["cache-url"] ? "published" : "skipped"
    const artifactPayload = {
      package: parsedReference.package,
      version: parsedReference.version,
      system: flags.system,
      sourceDigest: builderState.sourceRecord.sourceDigest,
      outputDigests: buildResult.outputDigests,
      validationStatus: "passed",
      cacheUrl: flags["cache-url"] || null,
    }

    const artifactRecord = validatePublicArtifactRecord({
      ...artifactPayload,
      firebreakSignature: {
        keyId: flags["signing-key-id"],
        signature: signRecord({
          value: artifactPayload,
          privateKeyPath: flags["signing-key"],
        }),
      },
    })

    const records = recordPackageBuild({
      stateRoot: flags["state-root"],
      buildRecord: {
        package: parsedReference.package,
        version: parsedReference.version,
        sourceDigest: builderState.sourceRecord.sourceDigest,
        targetSystem: flags.system,
        status: "passed",
        outputDigests: buildResult.outputDigests,
        cachePublicationState,
        failureReason: null,
      },
      artifactRecord,
    })

    process.stdout.write(`${JSON.stringify({
      ...records,
      storePaths: buildResult.storePaths,
    }, null, 2)}\n`)
  },

  "record-validation": async ({ flags, positionals }) => {
    if (!flags["state-root"] || !flags["host-system"] || !flags["runtime-backend"] || !flags.status || positionals.length !== 1) {
      throw new Error("record-validation requires --state-root, --host-system, --runtime-backend, --status, and one exact package reference")
    }

    const parsedReference = parseExactPackageVersion(positionals[0])
    const record = recordHostValidation({
      stateRoot: flags["state-root"],
      record: {
        package: parsedReference.package,
        version: parsedReference.version,
        hostSystem: flags["host-system"],
        runtimeBackend: flags["runtime-backend"],
        requiredCapabilities: parseListFlag(flags["required-capabilities"]),
        status: flags.status,
        evidenceLinks: parseListFlag(flags["evidence-links"]),
        failureReason: flags["failure-reason"] || null,
      },
    })

    process.stdout.write(`${JSON.stringify(record, null, 2)}\n`)
  },

  "gate-release": async ({ flags, positionals }) => {
    if (!flags["state-root"] || positionals.length !== 1) {
      throw new Error("gate-release requires --state-root and one exact package reference")
    }

    const parsedReference = parseExactPackageVersion(positionals[0])
    const builderState = await readBuilderState({
      stateRoot: flags["state-root"],
      packageName: parsedReference.package,
      version: parsedReference.version,
    })

    const releaseRecord = evaluateReleaseGate({
      packageName: parsedReference.package,
      version: parsedReference.version,
      packageVersionRecord: builderState.packageVersionRecord,
      sourceRecord: builderState.sourceRecord,
      sourceSnapshotPath: builderState.sourceSnapshotPath,
      publicationRecord: builderState.publicationRecord,
      buildRecords: builderState.buildRecords,
      validationRecords: builderState.validationRecords,
    })

    const writtenRecord = writeReleaseRecord({
      stateRoot: flags["state-root"],
      record: releaseRecord,
    })

    process.stdout.write(`${JSON.stringify(writtenRecord, null, 2)}\n`)
  },

  inspect: async ({ flags, positionals }) => {
    if (!flags["state-root"] || positionals.length !== 1) {
      throw new Error("inspect requires --state-root and one exact package reference")
    }

    const parsedReference = parseExactPackageVersion(positionals[0])
    const state = await readBuilderState({
      stateRoot: flags["state-root"],
      packageName: parsedReference.package,
      version: parsedReference.version,
    })

    process.stdout.write(`${JSON.stringify(state, null, 2)}\n`)
  },
}

export const main = async (argv) => {
  const { positionals, flags } = parseArgs(argv)
  const command = positionals.shift()

  if (!command || !commands[command]) {
    throw new Error("expected one of: record-guest-artifact, record-build, build-package, record-validation, gate-release, inspect")
  }

  await commands[command]({
    flags,
    positionals,
  })
}
