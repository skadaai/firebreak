---
status: draft
last_updated: 2026-04-12
---

# 004 Monorepo Product Separation Plan

## Current status

This changeset is at the design-definition stage.

The desired repository direction is now clear:

- keep one monorepo
- separate runner, registry, and builder as explicit product boundaries
- place shared schemas and records in a dedicated contracts layer

## Implementation slices

### Slice 1: freeze the product boundaries

- define the intended homes for runner, registry, builder, and shared contracts
- document those boundaries in repository architecture guidance
- align spec placement with the new product model

### Slice 2: place new work correctly

- require new registry code to land under its own product boundary
- require new builder code to land under its own product boundary
- require new shared contract code to land outside product-specific trees

### Slice 3: migrate ambiguous existing code selectively

- identify files that would become ambiguous once registry and builder work starts
- move only the pieces that would otherwise cause immediate architectural confusion
- avoid speculative churn outside the shared-contract boundary work

### Slice 4: align tooling and review expectations

- make repository docs describe the intended product boundaries
- make future specs and implementation reviews use those boundaries consistently

## Validation approach

- repository-tree checks that new registry and builder implementation have dedicated homes
- architecture-doc updates that describe the separated monorepo shape
- review checks that shared schemas are not duplicated across products

## Open questions

- the exact path names to use for shared contracts and any shared libraries adjacent to them
- whether some existing runner-facing helper code should move immediately or only after the first registry and builder implementations land
