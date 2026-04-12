---
status: draft
last_updated: 2026-04-12
---

# 002 Publication And Provenance Plan

## Current status

This changeset is at the design-definition stage.

The main publication direction is now stable:

- public packages should publish declarations and normalized source inputs
- public packages should require visible repository provenance
- Firebreak should sign the public built outputs rather than trusting arbitrary author-built binaries

## Implementation slices

### Slice 1: define publication records

- define package version, source, publication, and public artifact records
- define the minimum required public metadata and provenance fields
- define immutable version and yank semantics

### Slice 2: define the source-closure contract

- define the package root and `dir=` contract for monorepos
- define how publishable source closures are normalized and digested
- define the interactive and non-interactive preview behavior for included files

### Slice 3: define author trust boundaries

- define how authors sign manifests and source-upload records
- define the fields covered by those signatures
- define rejection behavior for incomplete or unverifiable provenance

### Slice 4: align public docs and diagnostics

- document what public package publication means
- make provenance inspectable through registry and CLI surfaces
- teach users how to verify source and artifact trust separately

## Validation approach

- publication acceptance for visible recipe, repo URL, commit, and source digest
- failure-mode acceptance for missing provenance fields
- immutability and yank-state record checks

## Open questions

- the exact manifest field that declares the publishable source-closure rules
- whether preview channels should relax some publication visibility rules or only build-matrix gates
