---
status: active
last_updated: 2026-04-12
---

# 004 Monorepo Product Separation Status

## Current phase

Design definition.

## What is known now

- Firebreak should remain a monorepo.
- Registry and builder concerns should not be added as incidental runner subfeatures.
- Shared package, publication, and build contracts need a home outside product-specific implementation trees.
- `org-specs/` is the right place for cross-product contracts.
- Attic should be treated as infrastructure backing registry and builder work, not as a new first-class product boundary.

## What remains open

- the first set of existing files that should move once registry and builder implementation begins
- how much architecture documentation should be updated before the first code moves

## Sources of truth

- this spec for the monorepo separation contract
- [../001-package-reference-and-resolution/SPEC.md](../001-package-reference-and-resolution/SPEC.md)
- [../002-publication-and-provenance/SPEC.md](../002-publication-and-provenance/SPEC.md)
- [../003-registry-build-and-multi-arch-validation/SPEC.md](../003-registry-build-and-multi-arch-validation/SPEC.md)

## History

- 2026-04-12: Created this cross-product spec to define monorepo product boundaries before registry and builder implementation starts landing in the repository.
