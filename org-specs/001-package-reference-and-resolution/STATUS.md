---
status: active
last_updated: 2026-04-12
---

# 001 Package Reference And Resolution Status

## Current phase

Design definition.

## What is known now

- Firebreak needs a cross-product package-reference grammar rather than more in-tree workload naming.
- Mandatory namespaces are preferred over flat names.
- Bare names should be forbidden.
- Explicit path and explicit VCS sources should stay available, but without guessing or ambiguous fallback behavior.

## What remains open

- final digest spelling in the user-facing grammar
- lockfile field details and compatibility with future multi-workload packages
- the exact migration path for any existing runner-facing surfaces that assume bare workload names

## Sources of truth

- this spec for the public reference contract
- [../../engineering/TERMINOLOGY.md](../../engineering/TERMINOLOGY.md) for package versus workload vocabulary
- later registry and publication specs for provenance and build-state details

## History

- 2026-04-12: Created this cross-product spec to define the public package grammar before registry and builder implementation begins.
