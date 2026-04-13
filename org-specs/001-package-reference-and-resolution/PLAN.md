---
status: draft
last_updated: 2026-04-12
---

# 001 Package Reference And Resolution Plan

## Current status

This changeset is at the design-definition stage.

The desired package-reference direction is now clear:

- canonical package references should use `scope/name`
- bare names should be forbidden
- explicit VCS and explicit local-path references should remain available

## Implementation slices

### Slice 1: define the public grammar

- freeze the allowed reference categories
- define the parse order and failure behavior
- define reserved and verified namespace rules

### Slice 2: align runner-facing CLI resolution

- teach Firebreak CLI surfaces to use the canonical parser
- remove or reject legacy bare-name assumptions where they conflict with the new contract
- add diagnostics for malformed or ambiguous refs

### Slice 3: align registry and lockfile records

- define the canonical package-id field shape
- define how version, digest, workload identity, and build identity are recorded
- ensure the same grammar is reused across runner, registry, and publish flows

### Slice 4: discovery and migration UX

- define suggestion behavior for forbidden bare names
- document the reserved `community/*` namespace and the transition path toward maintainer-owned namespaces
- ensure docs teach canonical references, not temporary shortcuts

## Validation approach

- CLI acceptance for registry, VCS, and local-path references
- failure-mode acceptance for bare names and malformed refs
- lock-record checks that preserve version, digest, and build identity fields

## Open questions

- the final textual digest spelling to pair with human versions
- whether package-level channels such as `latest`, `beta`, and `preview` need first-wave grammar support or can remain registry metadata
