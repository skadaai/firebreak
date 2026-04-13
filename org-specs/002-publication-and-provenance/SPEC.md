---
status: draft
last_updated: 2026-04-13
---

# 002 Publication And Provenance

## Problem

Firebreak needs a public publication contract that package authors can use without weakening traceability, reproducibility, or trust.

That contract must answer:

- what a package author uploads
- how source inputs are made reproducible for remote builders
- how users can inspect the recipe and source behind a published version
- where author trust ends and Firebreak trust begins

The current repository does not yet define a public publish workflow because Firebreak has so far operated as one in-tree product with in-repo workloads.

## Goals

- define the public `firebreak publish` contract
- make public publication source-first rather than binary-first
- require visible recipe, repository, commit, and source digest for public packages
- make the uploaded build input deterministic and inspectable
- separate author signatures from Firebreak-signed public build outputs
- make Attic-served NAR distribution a downstream Firebreak concern rather than an author concern
- keep immutable versions and explicit yank semantics

## Non-goals

- accepting opaque binary-only public package uploads
- allowing public packages with hidden or unverifiable recipes
- making working-tree state the authoritative public build input
- replacing Firebreak-owned guest artifacts with package-private images
- asking package authors to upload canonical public build outputs directly
- defining the full builder pipeline in this changeset

## Direction

Firebreak should treat public publication as publishing:

- package metadata
- workload manifest and related declarations
- a normalized source closure
- provenance records
- author signatures over those records

The public build input is the normalized source closure plus the package declarations.
The working tree is not authoritative once publication is created.
Attic-distributed NARs are a downstream result of trusted Firebreak building, not part of the author upload contract.

## Product model

Firebreak should distinguish the following public publication records:

### Package version record

This is the human-facing publication record.

It should include at minimum:

- package ID
- version
- description
- license
- homepage
- repository URL

### Source record

This is the immutable source-provenance record.

It should include at minimum:

- repository URL
- commit
- package root
- normalized source digest
- manifest digest

### Publication record

This is the signed intent to build and publish the package version.

It should include:

- author identity
- submission timestamp
- declared support matrix
- required capabilities
- author signatures
- upstream-attempt metadata for packages admitted into the reserved `community/*` namespace

### Public artifact record

This belongs to Firebreak after trusted building and validation.

It should include:

- target system
- output identities
- validation results
- Firebreak signatures

## Public source-closure contract

Firebreak should define a publishable source-closure contract that is explicit and inspectable.

For public packages:

- the package shall point to a visible public Git repository
- the publication shall pin an exact commit
- the publication shall include a normalized source closure derived from the package root and manifest-declared source rules

Firebreak may use repository metadata as a convenience while preparing that closure, but the published source closure and digest, not incidental local VCS state, shall be authoritative.

For the reserved `community/*` namespace:

- Firebreak should prefer upstream-first publication
- a community package should exist only after attempting to add the Firebreak package root to the upstream repository
- the registry should preserve the upstream PR or issue URL as publication metadata when a community package is maintained as a downstream fallback

The publish command should present the included files and the resulting source digest before final submission.

## Non-Git publication policy

Non-Git local packages may remain valid for local development and local path execution.

Public registry publication should require a visible Git repository and exact commit.

## Signature model

Firebreak should use two trust layers:

1. author trust
   - authors sign manifests and source-upload records

2. Firebreak public trust
   - Firebreak signs the built outputs and related public artifact records

Public users should not need to trust arbitrary package-author-built binaries.

## Binary distribution model

Public binary distribution should remain Firebreak-owned.

- authors publish metadata, declarations, source closure, and signatures
- trusted Firebreak builders produce the canonical public build outputs
- Firebreak distributes those outputs as Firebreak-signed NARs through Attic

The public package contract should not require authors to understand or upload NARs directly.

## Immutability and yanking

Published versions should be immutable.

Yanking should:

- remove a version from default discovery and default resolution
- preserve the historical record and immutable content
- not mutate the source, manifest, or build records in place

Release metadata should also support deprecation without mutating immutable package-version content.
Deprecation should be able to point users at a preferred replacement package or explicit source reference.

## Requirements

- Firebreak shall define `firebreak publish` as a source-first public publication workflow.
- Firebreak shall require every public package version to expose its package recipe, repository URL, exact commit, and source digest.
- Firebreak shall treat the normalized source closure plus package declarations as the authoritative public build input.
- Firebreak shall keep working-tree state and local machine state out of the authoritative public package identity.
- When an author prepares a public publication, the system shall show the resolved source closure and resulting source digest before final submission.
- Firebreak shall require public package publication to point to a visible Git repository and exact commit.
- Firebreak shall allow non-Git local packages for local development, but it shall not accept them as public registry publications.
- Firebreak shall separate author signatures from Firebreak signatures on public built artifacts.
- Firebreak shall treat Attic-served NAR distribution as a downstream Firebreak responsibility rather than an author upload step.
- Firebreak shall keep published versions immutable.
- Firebreak shall support yanking a version without mutating its published content.
- Firebreak shall support release deprecation metadata with replacement references, reasons, and effective timestamps.
- For `community/*` packages, Firebreak shall preserve upstream-attempt metadata so the downstream fallback remains auditable.
- If a public package is missing visible recipe, repository, commit, or source digest, then the system shall reject publication.

## Acceptance criteria

- a public package version can be traced from package ID and version to repository URL, commit, manifest digest, and source digest
- the publish workflow presents the source closure and digest before submission
- public package publication fails when the source provenance is incomplete or unverifiable
- public artifact trust terminates at Firebreak-signed built outputs rather than arbitrary author-built binaries
- public authors are not required to upload canonical public binaries or NAR artifacts directly
- yanked versions remain immutable historical records
- deprecated community versions can point users to an official upstream package or explicit source reference without changing the original requested identity

## Dependencies and risks

### Dependencies

- [../001-package-reference-and-resolution/SPEC.md](../001-package-reference-and-resolution/SPEC.md)
- [../../products/runner/specs/021-public-cache-layer/SPEC.md](../../products/runner/specs/021-public-cache-layer/SPEC.md)
- [../../products/runner/specs/023-composable-workload-manifests/SPEC.md](../../products/runner/specs/023-composable-workload-manifests/SPEC.md)

### Risks

- if the source-closure contract is vague, remote builders will produce surprising failures or unreproducible results
- if Firebreak trusts author-built public binaries directly, the public trust model will become much weaker than the declared source-first contract
- if repository provenance is optional, public packages will become harder to audit and verify over time
