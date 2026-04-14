---
status: active
last_updated: 2026-04-12
---

# 003 Registry Build And Multi-Arch Validation Status

## Current phase

Design definition.

## What is known now

- public package builds should be Firebreak-owned and Firebreak-signed
- guest artifacts, package-output builds, and host-runtime validation should remain distinct records
- stable releases should fail closed on incomplete declared support matrices
- Apple Silicon host validation should consume published Linux guest artifacts rather than depend on local Darwin Linux-guest construction
- Attic should be the chosen public binary-cache service
- backend-pluggable cache abstractions should be avoided in v1

## What remains open

- the exact record schemas for build, validation, and release states
- the first-wave public builder and validation matrix
- public-state handling for transient infrastructure failures versus deterministic package failures

## Sources of truth

- this spec for the public build and validation contract
- [../../products/runner/specs/021-public-cache-layer/SPEC.md](../../products/runner/specs/021-public-cache-layer/SPEC.md) for public cache expectations
- [../../products/runner/specs/022-artifact-first-multi-host-runtime/SPEC.md](../../products/runner/specs/022-artifact-first-multi-host-runtime/SPEC.md) for artifact-first multi-host runtime rules
- [../../products/runner/specs/023-composable-workload-manifests/SPEC.md](../../products/runner/specs/023-composable-workload-manifests/SPEC.md) for manifest-driven package composition

## History

- 2026-04-12: Created this cross-product spec to define trusted public building and multi-arch validation before registry and builder implementation begins.
