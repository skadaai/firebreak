---
status: active
last_updated: 2026-04-12
---

# 002 Publication And Provenance Status

## Current phase

Design definition.

## What is known now

- public package publication should be source-first
- public packages should require visible repository provenance
- public users should trust Firebreak-signed built outputs rather than arbitrary author-built binaries
- public package authors should not upload canonical public binaries directly
- Firebreak should distribute trusted public outputs through Attic after trusted building
- immutable versions and explicit yank behavior are preferred

## What remains open

- the exact source-closure declaration field shape
- the exact author-signature payload shape
- the final publish-state machine details and CLI wording

## Sources of truth

- this spec for the publication and provenance contract
- [../001-package-reference-and-resolution/SPEC.md](../001-package-reference-and-resolution/SPEC.md) for package identity and reference grammar
- later builder and registry specs for per-system build-state records

## History

- 2026-04-12: Created this cross-product spec to define public package publication before registry and builder implementation begins.
