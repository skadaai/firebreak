# Monorepo Architecture

Firebreak is now organized as a multi-product monorepo.

## Product Boundaries

- [`products/runner/`](../products/runner): Firebreak runner product
  - local and cloud runtime behavior
  - VM modules
  - runner-facing CLIs
  - runner-specific guides and specs
- [`products/launcher-npm/`](../products/launcher-npm): npm launcher product
  - thin Node entrypoint for `firebreak`
  - npm packaging metadata and publish flow
  - launcher-specific guides
- [`products/registry/`](../products/registry): reserved home for the package registry product
- [`products/builder/`](../products/builder): reserved home for the trusted builder product
- [`platform/contracts/`](../platform/contracts): reserved home for shared cross-product contracts such as package references, publication records, and build records
- [`org-specs/`](../org-specs): cross-product specs that define contracts shared across runner, launcher, registry, and builder

## Current Product Shape

The implemented products today are the runner and the npm launcher.

Start with:

- [`products/runner/README.md`](../products/runner/README.md)
- [`products/launcher-npm/README.md`](../products/launcher-npm/README.md)
- [`products/runner/engineering/ARCHITECTURE.md`](../products/runner/engineering/ARCHITECTURE.md)
- [`engineering/TERMINOLOGY.md`](./TERMINOLOGY.md)

## Separation Rules

- New runner implementation belongs under `products/runner/`.
- New npm launcher implementation belongs under `products/launcher-npm/`.
- New registry implementation belongs under `products/registry/`.
- New builder implementation belongs under `products/builder/`.
- Shared schemas and cross-product record models belong under `platform/contracts/`.
- Cross-product specs belong under `org-specs/`.

Do not treat launcher, registry, or builder work as incidental additions to the runner codebase.
