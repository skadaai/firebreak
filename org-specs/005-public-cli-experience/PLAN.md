---
status: draft
last_updated: 2026-04-12
---

# 005 Public CLI Experience Plan

## Current status

The public user workflow is now clear conceptually, but the implementation still exposes too much registry and builder plumbing.

This spec freezes the intended UX before more internal machinery accumulates.

## Implementation slices

### Slice 1: freeze the public command set

- define the canonical public commands
- define the main user nouns: path, package, release
- define which lower-level commands are plumbing rather than porcelain

### Slice 2: align engineering docs

- document the public CLI as the product surface
- document registry and builder CLIs as operator-grade plumbing
- document package-root metadata expectations clearly

### Slice 3: collapse publish workflow

- make `firebreak publish <path>` wrap the existing publication, build, validation, and release flow
- hide routine key-management and state-root ceremony from the default path

### Slice 4: align inspect and discovery UX

- make `search`, `inspect`, and `versions` reflect the public package model consistently
- make error messages use user-facing language rather than internal record names

## Validation approach

- spec review against the current public CLI shape
- engineering-doc updates that explain the intended command set and user journey
- future implementation review checks against this command contract

## Open questions

- whether `firebreak pull` has enough user value to join the first public command set
- whether version should be supplied by `--version` on `publish` or by a required package-metadata field first
- how much of the login flow should be local-trial-friendly before hosted registry auth exists
