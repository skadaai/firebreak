---
status: active
last_updated: 2026-04-12
---

# 005 Public CLI Experience Status

## Current phase

Design definition.

## What is known now

- Firebreak needs a small canonical public CLI.
- The normal user path should center on `login`, `publish`, `search`, `run`, and `inspect`.
- Registry and builder CLIs are useful plumbing, but they should not define the normal product workflow.
- Package roots should remain the main authoring concept.
- Attic and Nix cache mechanics should stay out of the normal user workflow.

## What remains open

- the first concrete implementation slice for `firebreak publish <path>`
- the first concrete implementation slice for `firebreak login`
- the precise shape of version-setting in the public publish flow

## Sources of truth

- this spec for the public CLI contract
- [../001-package-reference-and-resolution/SPEC.md](../001-package-reference-and-resolution/SPEC.md)
- [../002-publication-and-provenance/SPEC.md](../002-publication-and-provenance/SPEC.md)
- [../003-registry-build-and-multi-arch-validation/SPEC.md](../003-registry-build-and-multi-arch-validation/SPEC.md)
- [../004-monorepo-product-separation/SPEC.md](../004-monorepo-product-separation/SPEC.md)

## History

- 2026-04-12: Created this cross-product spec after concluding that the current registry and builder workflow was functional infrastructure but still operator-grade scaffolding from the user's perspective.
