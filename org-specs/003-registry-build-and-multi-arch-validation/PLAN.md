---
status: draft
last_updated: 2026-04-12
---

# 003 Registry Build And Multi-Arch Validation Plan

## Current status

This changeset is at the design-definition stage.

The main direction is now clear:

- public builds should be Firebreak-owned
- guest artifacts, package builds, and host validation should be tracked separately
- stable publication should fail closed on incomplete declared support matrices

## Implementation slices

### Slice 1: define registry and builder records

- define guest artifact, package build, host validation, and release records
- define the minimum fields needed for diagnostics and release policy
- define the stable and prerelease release-state model

### Slice 2: define build and validation responsibilities

- define what the builder must resolve from the package publication
- define which validations are required from runtime class, capabilities, and host support claims
- keep trusted-build ownership and public-signing ownership explicit

### Slice 3: align multi-arch policy

- align registry build states with the existing artifact-first multi-host runtime direction
- define how Linux guest-artifact production and Darwin host-runtime consumption interact
- define per-system build and validation evidence requirements

### Slice 4: align cache publication and diagnostics

- define when cache publication occurs relative to validation
- define how cache artifact identities are exposed publicly
- define how failures are surfaced to package authors and users

## Validation approach

- release-gating checks for declared support matrices
- record-level validation that guest artifact, package build, and host validation states remain distinct
- public cache publication checks for Firebreak-signed artifacts only

## Open questions

- the exact first-wave public builder matrix
- the minimum validation evidence required for prerelease channels
- whether build retries and transient infrastructure failures need explicit public-state categories in the first-wave model
