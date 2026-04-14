import { afterEach, describe, expect, test } from "bun:test"
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"

import { preparePublication } from "../src/publication-preparation"
import {
  openRegistryStateStore,
  resolveRegistryDatabasePath,
  submitPreparedPublication,
} from "../src/state-store"

const createdStores: Array<ReturnType<typeof openRegistryStateStore>> = []

afterEach(() => {
  while (createdStores.length > 0) {
    createdStores.pop()!.close()
  }
})

const makePackageRoot = () => {
  const packageRoot = mkdtempSync(path.join(tmpdir(), "firebreak-registry-state-package-"))
  mkdirSync(path.join(packageRoot, "tests"), { recursive: true })
  writeFileSync(path.join(packageRoot, "firebreak.nix"), "{ }\n")
  writeFileSync(path.join(packageRoot, "flake.nix"), "{ }\n")
  writeFileSync(path.join(packageRoot, "tests", "smoke.nix"), "{ }\n")
  writeFileSync(
    path.join(packageRoot, "firebreak.package.json"),
    `${JSON.stringify({
      package: "community/example",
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
    }, null, 2)}\n`,
  )

  return packageRoot
}

const makeStore = () => {
  const stateRoot = mkdtempSync(path.join(tmpdir(), "firebreak-registry-state-root-"))
  const store = openRegistryStateStore(stateRoot)
  createdStores.push(store)
  return { stateRoot, store }
}

describe("openRegistryStateStore", () => {
  test("persists namespace ownership records and protects reserved namespaces", () => {
    const { store } = makeStore()

    const namespaceRecord = store.upsertNamespaceRecord({
      namespace: "openai",
      owner: {
        kind: "subject",
        externalId: "subject/openai-maintainer",
      },
      reserved: false,
    })

    expect(store.getNamespaceRecord("openai")).toEqual(namespaceRecord)
    expect(store.listNamespaceRecords()).toEqual([namespaceRecord])
  })

  test("persists prepared publications and lists package versions", () => {
    const packageRoot = makePackageRoot()
    const preparedPublication = preparePublication({
      packageRoot,
      version: "0.1.0",
      repositoryUrl: "https://github.com/firebreak/example",
      commit: "abc123def456",
      systems: ["x86_64-linux"],
      hostSystems: ["x86_64-linux", "aarch64-darwin"],
    })
    const { stateRoot, store } = makeStore()

    expect(resolveRegistryDatabasePath(stateRoot)).toEndWith("registry.sqlite")

    const submittedPublication = submitPreparedPublication(
      preparedPublication,
      "community-maintainers",
      "community-key",
      "signed-publication",
      "2026-04-13T00:00:00Z",
    )

    store.persistPreparedPublication(submittedPublication)

    expect(store.getPackageVersion("community/example", "0.1.0")).toEqual(
      submittedPublication.packageVersionRecord,
    )
    expect(store.getSourceRecord("community/example", "0.1.0")).toEqual(
      submittedPublication.sourceRecord,
    )
    expect(store.getPublicationRecord("community/example", "0.1.0")).toEqual(
      submittedPublication.publicationRecord,
    )
    expect(store.listPackageVersions("community/example")).toEqual(["0.1.0"])
  })

  test("persists build, validation, and release records", () => {
    const { store } = makeStore()

    const buildRecord = store.upsertBuildRecord({
      package: "community/example",
      version: "0.1.0",
      sourceDigest: `sha256:${"a".repeat(64)}`,
      targetSystem: "x86_64-linux",
      status: "passed",
      outputDigests: [`sha256:${"b".repeat(64)}`],
      cachePublicationState: "pending",
    })
    const validationRecord = store.upsertValidationRecord({
      package: "community/example",
      version: "0.1.0",
      hostSystem: "x86_64-linux",
      runtimeBackend: "local",
      requiredCapabilities: ["interactive-console"],
      status: "passed",
      evidenceLinks: ["artifacts://validation-1"],
    })
    const releaseRecord = store.upsertReleaseRecord({
      package: "community/example",
      version: "0.1.0",
      channel: "stable",
      status: "published",
      sourceDigest: `sha256:${"a".repeat(64)}`,
      sourceBundleDigest: `sha256:${"b".repeat(64)}`,
      missingSystems: [],
      failureReasons: [],
      launch: {
        type: "nix-package",
        description: "Example Firebreak VM",
        packageName: "firebreak-example",
      },
    })

    expect(store.getBuildRecord("community/example", "0.1.0", "x86_64-linux")).toEqual(buildRecord)
    expect(store.getValidationRecord("community/example", "0.1.0", "x86_64-linux")).toEqual(validationRecord)
    expect(store.getReleaseRecord("community/example", "0.1.0")).toEqual(releaseRecord)
  })

  test("persists and advances build submissions", () => {
    const packageRoot = makePackageRoot()
    const preparedPublication = preparePublication({
      packageRoot,
      version: "0.1.0",
      repositoryUrl: "https://github.com/firebreak/example",
      commit: "abc123def456",
      systems: ["x86_64-linux"],
      hostSystems: ["x86_64-linux"],
    })
    const { stateRoot, store } = makeStore()
    const sourceBundlePath = path.join(stateRoot, "submission-source-bundle.tar.gz")
    writeFileSync(sourceBundlePath, "bundle")

    const submitted = store.enqueueBuildSubmission({
      submissionId: "submission-1",
      preparedPublication,
      targetSystem: "x86_64-linux",
      submittedBy: "subject/firebreak-maintainer",
      sourceBundleDigest: `sha256:${"c".repeat(64)}`,
      sourceBundlePath,
      createdAt: "2026-04-13T02:00:00Z",
    })

    expect(store.getBuildSubmission("submission-1")).toEqual(submitted)

    const claimed = store.claimNextBuildSubmission("subject/firebreak-builder", "2026-04-13T02:01:00Z")
    expect(claimed).toEqual({
      submission: expect.objectContaining({
        submissionId: "submission-1",
        status: "running",
        claimedBy: "subject/firebreak-builder",
      }),
      preparedPublication,
      sourceBundlePath,
    })

    expect(store.markBuildSubmissionPublished("submission-1", "2026-04-13T02:02:00Z")).toEqual(expect.objectContaining({
      submissionId: "submission-1",
      status: "published",
      claimedBy: "subject/firebreak-builder",
    }))

    expect(() => store.markBuildSubmissionFailed("submission-1", "too late", "2026-04-13T02:03:00Z"))
      .toThrow("cannot transition build submission from published to failed")
  })

  test("lists catalog releases and inspects package metadata from persisted releases", () => {
    const packageRoot = makePackageRoot()
    const { store } = makeStore()

    const preparedPublicationV1 = preparePublication({
      packageRoot,
      version: "0.1.0",
      repositoryUrl: "https://github.com/firebreak/example",
      commit: "abc123def456",
      systems: ["x86_64-linux"],
      hostSystems: ["x86_64-linux"],
    })
    const preparedPublicationV2 = preparePublication({
      packageRoot,
      version: "0.2.0",
      repositoryUrl: "https://github.com/firebreak/example",
      commit: "def456abc123",
      systems: ["x86_64-linux"],
      hostSystems: ["x86_64-linux"],
    })

    store.persistPreparedPublication(submitPreparedPublication(
      preparedPublicationV1,
      "community-maintainers",
      "community-key",
      "signed-v1",
      "2026-04-13T00:00:00Z",
    ))
    store.persistPreparedPublication(submitPreparedPublication(
      preparedPublicationV2,
      "community-maintainers",
      "community-key",
      "signed-v2",
      "2026-04-13T01:00:00Z",
    ))

    store.upsertReleaseRecord({
      package: "community/example",
      version: "0.1.0",
      channel: "stable",
      status: "published",
      sourceDigest: preparedPublicationV1.sourceRecord.sourceDigest,
      sourceBundleDigest: `sha256:${"1".repeat(64)}`,
      missingSystems: [],
      failureReasons: [],
      launch: {
        type: "nix-package",
        description: "Example Firebreak VM",
        packageName: "firebreak-example",
      },
    })
    store.upsertReleaseRecord({
      package: "community/example",
      version: "0.2.0",
      channel: "stable",
      status: "published",
      sourceDigest: preparedPublicationV2.sourceRecord.sourceDigest,
      sourceBundleDigest: `sha256:${"2".repeat(64)}`,
      missingSystems: [],
      failureReasons: [],
      launch: {
        type: "nix-package",
        description: "Example Firebreak VM",
        packageName: "firebreak-example",
      },
      deprecation: {
        replacementReference: "example/example",
        reason: "official maintainer package is now available",
        effectiveAt: "2026-04-13T12:00:00Z",
      },
    })

    expect(store.listPackageVersions("community/example")).toEqual(["0.2.0", "0.1.0"])
    expect(store.listCatalogReleases()).toEqual([{
      package: "community/example",
      version: "0.2.0",
      description: "Example Firebreak VM",
      flakeRef: expect.stringContaining("source-bundle.tar.gz"),
      packageName: "firebreak-example",
      sourceBundlePath: expect.stringContaining("source-bundle.tar.gz"),
      sourceBundleDigest: `sha256:${"2".repeat(64)}`,
      deprecation: {
        replacementReference: "example/example",
        reason: "official maintainer package is now available",
        effectiveAt: "2026-04-13T12:00:00Z",
      },
    }])
    expect(store.listCatalogReleases("community/example@0.1.0")).toEqual([{
      package: "community/example",
      version: "0.1.0",
      description: "Example Firebreak VM",
      flakeRef: expect.stringContaining("source-bundle.tar.gz"),
      packageName: "firebreak-example",
      sourceBundlePath: expect.stringContaining("source-bundle.tar.gz"),
      sourceBundleDigest: `sha256:${"1".repeat(64)}`,
      deprecation: null,
    }])
    expect(store.inspectPackage("community/example")).toMatchObject({
      package: "community/example",
      version: "0.2.0",
      versions: ["0.2.0", "0.1.0"],
      packageVersionRecord: {
        version: "0.2.0",
      },
      releaseRecord: {
        version: "0.2.0",
        status: "published",
        deprecation: {
          replacementReference: "example/example",
        },
      },
      resolvedLaunch: {
        flakeRef: expect.stringContaining("source-bundle.tar.gz"),
        sourceBundlePath: expect.stringContaining("source-bundle.tar.gz"),
      },
    })
  })
})
