---
status: draft
last_updated: 2026-04-12
---

# 004 Monorepo Product Separation

## Problem

Firebreak has so far evolved as one repository with one dominant product surface:

- the runner and its local and cloud runtime behavior

That shape has been workable while most work stayed inside the runner, but it will become a liability once Firebreak adds:

- a public package registry
- trusted public builders
- shared package, publication, and build contracts

If those new systems are added as undifferentiated siblings inside the current runner-oriented repository shape, the monorepo will accumulate the wrong kind of coupling:

- runner implementation details leaking into registry contracts
- builder policy leaking into runner code paths
- cross-product schemas being redefined in product-specific modules
- architecture and ownership becoming harder to reason about

Firebreak should remain a monorepo, but it should stop behaving like one product with incidental extras.

## Goals

- keep Firebreak as one monorepo
- separate runner, registry, and builder concerns explicitly inside that monorepo
- define where shared contracts live versus where product-specific implementation lives
- prevent registry and builder code from becoming accidental extensions of the runner codebase
- keep cross-product specs, schemas, and policy distinct from product implementation
- make future ownership and review boundaries clearer

## Non-goals

- splitting Firebreak into multiple repositories
- defining the full implementation details of registry or builder services in this changeset
- redesigning the existing runner architecture in full
- forcing one repository layout for every internal helper before the shared contracts are settled

## Direction

Firebreak should adopt an explicit monorepo product model.

The repository should distinguish:

- product-specific implementation
- shared cross-product contracts
- cross-product specs

Those concerns should have stable homes.

## Product model

Firebreak should define at least the following product boundaries.

### Runner product

The runner product owns:

- local and cloud runtime behavior
- host adapters
- guest runtime modules
- interactive and command launch surfaces
- runner-specific diagnostics

### Registry product

The registry product owns:

- namespace ownership
- package and version records
- publication state
- search and discovery metadata
- package provenance surfaces
- Attic-facing cache publication coordination at the metadata and release layer

### Builder product

The builder product owns:

- trusted build orchestration
- public cache publication
- validation execution
- release gating
- build and validation records
- Attic upload preparation and publication triggering

### Shared contracts layer

The shared contracts layer owns:

- package reference grammar
- workload manifest schema
- publication record schema
- build and validation record schema
- signing and lockfile models

These contracts are not runner-only, registry-only, or builder-only.

## Repository shape

The repository should evolve toward a shape like:

- `products/runner/`
- `products/registry/`
- `products/builder/`
- `platform/contracts/`
- `org-specs/`

This spec does not require every current file to move immediately.

It does require that new registry and builder implementation stop landing as if it were runner implementation.

Attic is infrastructure in this model, not a standalone Firebreak product boundary.

## Ownership rules

The monorepo separation should follow these rules:

- shared schemas and cross-product libraries belong in the shared contracts layer
- runner implementation belongs under the runner product boundary
- registry implementation belongs under the registry product boundary
- builder implementation belongs under the builder product boundary
- cross-product specs belong under `org-specs/`

If a change affects multiple products, it should depend on shared contracts rather than duplicating product-local definitions.
If a change integrates Attic, it should land under the registry or builder product boundary according to responsibility rather than creating a fake generic cache product.

## Migration model

The repository may migrate incrementally.

That migration should prefer:

1. freezing the shared contracts first
2. placing new registry and builder work under their intended product boundaries
3. moving runner code only where the boundary becomes ambiguous or actively harmful

The migration should not preserve ambiguity by creating parallel long-lived homes for the same responsibility.

## Requirements

- Firebreak shall remain a monorepo.
- Firebreak shall define runner, registry, and builder as separate product boundaries within that monorepo.
- Firebreak shall define a shared contracts layer for schemas and cross-product package, publication, and build models.
- Firebreak shall keep cross-product specs under `org-specs/`.
- Firebreak shall keep new registry implementation out of the runner product boundary.
- Firebreak shall keep new builder implementation out of the runner product boundary.
- Firebreak shall keep shared cross-product schemas and records out of product-specific implementation trees.
- When a responsibility is shared by runner, registry, and builder, the system shall place that responsibility in the shared contracts layer instead of duplicating it across products.
- Firebreak shall permit incremental migration toward the separated monorepo shape.
- Firebreak shall not treat registry and builder code as incidental additions to the runner codebase.
- Firebreak shall treat Attic as supporting infrastructure for the registry and builder path rather than as a separate first-class Firebreak product.

## Acceptance criteria

- new cross-product contracts for package references, publication, and build records have a shared home outside runner-specific implementation
- new registry code can be added without requiring it to live inside the runner implementation tree
- new builder code can be added without requiring it to live inside the runner implementation tree
- cross-product specs remain clearly separated from product-specific specs
- the intended repository boundaries are documented clearly enough to guide future implementation placement and review

## Dependencies and risks

### Dependencies

- [../001-package-reference-and-resolution/SPEC.md](../001-package-reference-and-resolution/SPEC.md)
- [../002-publication-and-provenance/SPEC.md](../002-publication-and-provenance/SPEC.md)
- [../003-registry-build-and-multi-arch-validation/SPEC.md](../003-registry-build-and-multi-arch-validation/SPEC.md)
- [../../engineering/ARCHITECTURE.md](../../engineering/ARCHITECTURE.md)

### Risks

- if repository boundaries remain implicit, registry and builder implementation will likely inherit runner-specific assumptions that are not durable product contracts
- if shared schemas are duplicated across products, the monorepo will become harder to evolve safely
- if migration is too aggressive before shared contracts are stable, churn may obscure the real architectural separation work
