---
status: draft
last_updated: 2026-04-12
---

# 003 Registry Build And Multi-Arch Validation

## Problem

Firebreak needs a trusted public build and validation pipeline for published packages.

That pipeline must scale across:

- multiple host systems
- canonical Linux guest artifacts
- additive package overlays
- public cache publication

It must do so without turning package publication into package-private VM-image publication.

The existing repository already points toward:

- Firebreak-owned guest artifacts
- multi-host artifact consumption
- CI-driven public cache population

But it does not yet define the cross-product build and validation contract for public registry packages.

## Goals

- define how Firebreak-owned builders turn public package publications into trusted build records
- keep guest-artifact ownership separate from package ownership
- publish signed per-system outputs to an Attic-backed public binary cache
- record build and validation status per target system
- fail closed for stable releases when the declared support matrix is incomplete
- keep prerelease incompleteness explicit rather than silent

## Non-goals

- allowing package authors to publish bespoke guest images as the normal package model
- trusting end-user-built public binaries as canonical public artifacts
- treating host-runtime compatibility and guest-artifact production as the same record
- adding a backend-pluggable public-cache abstraction for v1
- replacing the package publication contract from the publication spec

## Direction

Firebreak should treat the public build path as a Firebreak-owned responsibility.

The builder and registry should:

1. accept a published package version and authoritative source closure
2. resolve the package's workload manifest and additive overlays
3. select the relevant Firebreak-owned guest artifact families
4. build the declared systems on trusted builders
5. run the required validation for each declared supported host system
6. publish signed cache artifacts and immutable build records

## Public cache direction

Firebreak should choose one public binary-cache path and make it explicit.

- Attic is the public binary-cache service
- object storage such as R2 backs Attic blob storage
- Firebreak-owned builders push build outputs into Attic-managed publication flow
- Attic serves Firebreak-signed NARs and related cache metadata to public clients

Firebreak should not introduce a generic public-cache provider layer in v1.
The chosen path is Attic-backed distribution.

## Product model

Firebreak should keep the following records distinct:

### Guest artifact record

This is the Firebreak-owned runtime substrate record.

It should remain package-independent.

### Package build record

This is the per-system package-output record.

It should include:

- package version
- source digest
- target system
- output identities
- cache publication state

### Host validation record

This is the end-to-end host-runtime validation record.

It should include:

- host system
- runtime/backend class
- required capabilities
- validation result
- evidence links

### Release record

This is the public release-state record.

It should summarize whether the declared support matrix is fully satisfied for:

- stable publication
- prerelease publication

### Public cache publication record

This is the Firebreak-owned cache-distribution record.

It should include:

- target system
- Attic cache identity
- published store paths or output identities
- Firebreak signing state
- publication timestamp

## Multi-arch contract

Firebreak should track guest-artifact production, package-output production, and host-runtime validation separately.

That distinction matters because:

- Linux guest artifacts are built on Linux builders
- package outputs may be system-specific
- `aarch64-darwin` host-runtime validation should consume published `aarch64-linux` guest artifacts rather than require local Darwin Linux-guest construction

## Stable and prerelease policy

Stable releases should fail closed.

If a version declares support for a system and that system does not build or validate successfully, then the version shall not become generally available as a stable release.

Prerelease channels may expose incomplete matrices, but the missing systems and failure reasons shall be explicit in the public record.

## Requirements

- Firebreak shall treat public package builds as a Firebreak-owned trusted builder responsibility.
- Firebreak shall keep guest-artifact ownership separate from package-output ownership.
- Firebreak shall keep host-runtime validation records separate from guest-artifact and package-build records.
- Firebreak shall publish signed per-system outputs to Attic only after trusted building.
- Firebreak shall record build state and validation state per declared target system.
- Firebreak shall preserve the distinction between guest-architecture artifact production and host-system runtime validation.
- Firebreak shall treat Linux as the canonical build platform for Linux guest artifacts.
- Firebreak shall allow `aarch64-darwin` host-runtime validation to consume published `aarch64-linux` guest artifacts instead of requiring local Darwin Linux-guest construction for the default path.
- Firebreak shall not accept author-built public binaries as canonical public artifacts for the public registry.
- Firebreak shall treat Attic as the public binary-cache service for v1 rather than as one interchangeable backend among many.
- Firebreak shall keep Attic-specific integration behind narrow Firebreak-owned modules, but it shall not introduce a generic cache-provider abstraction for v1.
- If a stable package version does not satisfy its declared support matrix, then the system shall not publish it as a stable release.
- Where a prerelease channel is used, the system shall make incomplete system coverage explicit in the public record.
- Firebreak shall make per-system build failures and validation failures inspectable enough for diagnostics and release policy decisions.

## Acceptance criteria

- a stable public package version is published only after its declared support matrix builds and validates successfully
- public package build records expose per-system output identities and validation state
- Apple Silicon host-runtime validation can consume published `aarch64-linux` guest artifacts as part of the intended default path
- guest artifacts remain Firebreak-owned and package-independent
- public cache artifacts are Firebreak-signed Attic-served binaries rather than author-signed binaries

## Dependencies and risks

### Dependencies

- [../002-publication-and-provenance/SPEC.md](../002-publication-and-provenance/SPEC.md)
- [../../products/runner/specs/021-public-cache-layer/SPEC.md](../../products/runner/specs/021-public-cache-layer/SPEC.md)
- [../../products/runner/specs/022-artifact-first-multi-host-runtime/SPEC.md](../../products/runner/specs/022-artifact-first-multi-host-runtime/SPEC.md)
- [../../products/runner/specs/023-composable-workload-manifests/SPEC.md](../../products/runner/specs/023-composable-workload-manifests/SPEC.md)

### Risks

- if build, artifact, and validation identities collapse into one record, multi-host reasoning will become much harder
- if stable releases allow silent partial matrices, users will not be able to trust the published support claims
- if public cache signing does not remain Firebreak-owned, the public trust boundary will become much weaker than intended
- if Firebreak adds a premature pluggable-cache abstraction, the control plane will gain complexity without improving the initial product contract
