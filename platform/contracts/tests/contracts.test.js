import assert from "node:assert/strict"
import test from "node:test"

import {
  classifyReference,
  formatPackageReference,
  getGuestArtifactPath,
  getPackageRoot,
  parsePackageReference,
  validateBuildSubmissionRecord,
  validateGuestArtifactRecord,
  validateHostValidationRecord,
  validatePackageBuildRecord,
  validatePackageVersionRecord,
  validatePublicationRecord,
  validatePublicArtifactRecord,
  validateReleaseRecord,
  validateSourceRecord,
  validateYankRecord,
} from "../index.js"

const digestA = `sha256:${"a".repeat(64)}`
const digestB = `sha256:${"b".repeat(64)}`

test("classifies canonical package references", () => {
  assert.deepEqual(parsePackageReference("firebreak/codex@1.2.3+sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"), {
    kind: "package",
    reference: "firebreak/codex@1.2.3+sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
    scope: "firebreak",
    name: "codex",
    package: "firebreak/codex",
    version: "1.2.3",
    digest: digestA,
  })
})

test("classifies explicit local paths and explicit VCS refs before package refs", () => {
  assert.equal(classifyReference("./examples/reviewer").kind, "path")
  assert.equal(classifyReference("github:firebreak-labs/example").kind, "source")
})

test("rejects bare names", () => {
  assert.throws(
    () => classifyReference("codex"),
    /explicit local path, an explicit VCS source, or a canonical scope\/name package reference/
  )
})

test("formats canonical package references", () => {
  assert.equal(
    formatPackageReference({
      packageName: "firebreak/codex",
      version: "1.2.3",
      digest: digestA,
    }),
    "firebreak/codex@1.2.3+sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
  )
})

test("validates publication records", () => {
  const packageVersionRecord = validatePackageVersionRecord({
    package: "firebreak/codex",
    version: "1.2.3",
    description: "Codex package",
    license: "MIT",
    homepage: "https://example.com/codex",
    repositoryUrl: "https://github.com/firebreak/codex",
    launch: {
      type: "nix-package",
      description: "Codex local Firebreak VM",
      flakeRef: "github:skadaai/firebreak?dir=products/runner",
      packageName: "firebreak-codex",
    },
  })

  assert.equal(packageVersionRecord.package, "firebreak/codex")
  assert.equal(packageVersionRecord.version, "1.2.3")
  assert.equal(packageVersionRecord.launch.packageName, "firebreak-codex")

  const sourceRecord = validateSourceRecord({
    package: "firebreak/codex",
    version: "1.2.3",
    repositoryUrl: "https://github.com/firebreak/codex",
    commit: "abc123",
    packageRoot: "packages/codex",
    sourceDigest: digestA,
    manifestPath: "packages/codex/firebreak.publish.json",
    manifestDigest: digestB,
  })

  assert.equal(sourceRecord.sourceDigest, digestA)

  const publicationRecord = validatePublicationRecord({
    package: "firebreak/codex",
    version: "1.2.3",
    author: "maintainer@example.com",
    submittedAt: "2026-04-12T00:00:00Z",
    channel: "stable",
    sourceDigest: digestA,
    manifestDigest: digestB,
    systems: ["x86_64-linux", "aarch64-linux"],
    hostSystems: ["x86_64-linux", "aarch64-linux", "aarch64-darwin"],
    requiredCapabilities: ["interactive-console"],
    authorSignature: {
      keyId: "author-key",
      signature: "signed-publication",
    },
  })

  assert.deepEqual(publicationRecord.systems, ["x86_64-linux", "aarch64-linux"])
  assert.deepEqual(publicationRecord.hostSystems, ["x86_64-linux", "aarch64-linux", "aarch64-darwin"])
})

test("validates build and release records", () => {
  const guestArtifactRecord = validateGuestArtifactRecord({
    runtimeVersion: "2026.04",
    guestArchitecture: "aarch64-linux",
    bootBase: "interactive",
    contractVersion: "1",
    artifactDigest: digestA,
  })

  assert.equal(guestArtifactRecord.bootBase, "interactive")

  const packageBuildRecord = validatePackageBuildRecord({
    package: "firebreak/codex",
    version: "1.2.3",
    sourceDigest: digestA,
    targetSystem: "aarch64-linux",
    status: "passed",
    outputDigests: [digestB],
    cachePublicationState: "published",
  })

  assert.equal(packageBuildRecord.status, "passed")

  const hostValidationRecord = validateHostValidationRecord({
    package: "firebreak/codex",
    version: "1.2.3",
    hostSystem: "aarch64-darwin",
    runtimeBackend: "vfkit",
    requiredCapabilities: ["interactive-console"],
    status: "passed",
    evidenceLinks: ["artifacts://run-123"],
  })

  assert.equal(hostValidationRecord.hostSystem, "aarch64-darwin")

  const publicArtifactRecord = validatePublicArtifactRecord({
    package: "firebreak/codex",
    version: "1.2.3",
    system: "aarch64-linux",
    sourceDigest: digestA,
    outputDigests: [digestB],
    validationStatus: "passed",
    firebreakSignature: {
      keyId: "firebreak-key",
      signature: "signed-output",
    },
    cacheUrl: "https://cache.firebreak.dev",
  })

  assert.equal(publicArtifactRecord.validationStatus, "passed")

  const releaseRecord = validateReleaseRecord({
    package: "firebreak/codex",
    version: "1.2.3",
    channel: "stable",
    status: "published",
    sourceDigest: digestA,
    sourceBundleDigest: digestB,
    missingSystems: [],
    failureReasons: [],
    launch: {
      type: "nix-package",
      description: "Codex local Firebreak VM",
      packageName: "firebreak-codex",
    },
    deprecation: {
      replacementReference: "openai/codex",
      reason: "official maintainer package is now available",
      effectiveAt: "2026-04-13T12:00:00Z",
    },
  })

  assert.equal(releaseRecord.status, "published")
  assert.equal(releaseRecord.launch.packageName, "firebreak-codex")
  assert.equal(releaseRecord.sourceBundleDigest, digestB)
  assert.equal(releaseRecord.deprecation.replacementReference, "openai/codex")
})

test("validates build submission records", () => {
  const buildSubmissionRecord = validateBuildSubmissionRecord({
    submissionId: "submission-123",
    package: "community/codex",
    version: "1.2.3",
    sourceDigest: digestA,
    sourceBundleDigest: digestB,
    targetSystem: "x86_64-linux",
    status: "running",
    submittedBy: "subject/firebreak-maintainer",
    claimedBy: "subject/firebreak-builder",
    createdAt: "2026-04-13T12:00:00Z",
    updatedAt: "2026-04-13T12:01:00Z",
    failureReason: null,
  })

  assert.equal(buildSubmissionRecord.status, "running")
  assert.equal(buildSubmissionRecord.claimedBy, "subject/firebreak-builder")
})

test("fails clearly on invalid semver versions and inconsistent build submission states", () => {
  assert.throws(
    () => validatePackageVersionRecord({
      package: "firebreak/codex",
      version: "latest",
      description: "Codex package",
      license: "MIT",
      homepage: "https://example.com/codex",
      repositoryUrl: "https://github.com/firebreak/codex",
      launch: {
        type: "nix-package",
        description: "Codex local Firebreak VM",
        flakeRef: "github:skadaai/firebreak?dir=products/runner",
        packageName: "firebreak-codex",
      },
    }),
    /packageVersionRecord.version must use semver/
  )

  assert.throws(
    () => validateBuildSubmissionRecord({
      submissionId: "submission-123",
      package: "community/codex",
      version: "1.2.3",
      sourceDigest: digestA,
      sourceBundleDigest: digestB,
      targetSystem: "x86_64-linux",
      status: "submitted",
      submittedBy: "subject/firebreak-maintainer",
      claimedBy: "subject/firebreak-builder",
      createdAt: "2026-04-13T12:00:00Z",
      updatedAt: "2026-04-13T12:01:00Z",
      failureReason: null,
    }),
    /claimedBy must be absent while status is submitted/
  )
})

test("rejects empty digests that would otherwise be coerced to null", () => {
  assert.throws(
    () => validateReleaseRecord({
      package: "firebreak/codex",
      version: "1.2.3",
      channel: "stable",
      status: "published",
      sourceDigest: "",
      sourceBundleDigest: digestB,
      missingSystems: [],
      failureReasons: [],
      launch: {
        type: "nix-package",
        description: "Codex local Firebreak VM",
        packageName: "firebreak-codex",
      },
    }),
    /releaseRecord.sourceDigest must be a non-empty string/
  )
})

test("rejects unsafe registry state paths and normalizes guest artifact filenames", () => {
  assert.throws(
    () => getPackageRoot("/tmp/firebreak-state", "community"),
    /scope\/name separator/
  )

  assert.throws(
    () => getPackageRoot("/tmp/firebreak-state", "community/../escape"),
    /scope\/name separator/
  )

  assert.match(
    getGuestArtifactPath({
      stateRoot: "/tmp/firebreak-state",
      guestArchitecture: "aarch64-linux",
      bootBase: "interactive",
      artifactDigest: "sha256:abcd:efgh",
    }),
    /sha256-abcd-efgh\.json$/
  )
})

test("fails clearly on invalid digests", () => {
  assert.throws(
    () => validateSourceRecord({
      package: "firebreak/codex",
      version: "1.2.3",
      repositoryUrl: "https://github.com/firebreak/codex",
      commit: "abc123",
      packageRoot: "packages/codex",
      sourceDigest: "sha256:bad",
      manifestPath: "packages/codex/firebreak.publish.json",
      manifestDigest: digestB,
    }),
    /sourceRecord.sourceDigest must use sha256/
  )
})

test("validates yank records", () => {
  const yankRecord = validateYankRecord({
    package: "firebreak/codex",
    version: "1.2.3",
    reason: "security issue",
    yankedAt: "2026-04-12T12:00:00Z",
  })

  assert.equal(yankRecord.reason, "security issue")
})
