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
- [`products/registry/`](../products/registry): Firebreak registry product
  - namespace ownership records
  - public package publication intake
  - hosted auth boundary and namespace publication authorization
  - persisted hosted build-submission records and status
  - source-closure capture and provenance records
  - source-bundle publication for released package versions
  - registry state inspection and listing
  - hosted HTTP catalog, inspect, and source-bundle serving
- [`products/builder/`](../products/builder): Firebreak trusted builder product
  - guest artifact records
  - per-version build and validation records
  - build-submission worker execution against the registry API
  - stable release gating for declared support matrices
- [`platform/contracts/`](../platform/contracts): shared cross-product contract library
  - package reference grammar and parsing
  - publication, build, and release record validation
  - shared registry state-path helpers and signature verification
- [`org-specs/`](../org-specs): cross-product specs that define contracts shared across runner, launcher, registry, and builder

Infrastructure services used by those products are intentionally not promoted to first-class Firebreak products.

## Current Product Shape

The implemented products today are:

- the runner
- the npm launcher
- the registry
- the builder
- the shared contracts library

Start with:

- [`products/runner/README.md`](../products/runner/README.md)
- [`products/launcher-npm/README.md`](../products/launcher-npm/README.md)
- [`products/registry/README.md`](../products/registry/README.md)
- [`products/builder/README.md`](../products/builder/README.md)
- [`platform/contracts/README.md`](../platform/contracts/README.md)
- [`engineering/CLI.md`](./CLI.md)
- [`engineering/OPS_ARCHITECTURE.md`](./OPS_ARCHITECTURE.md)
- [`engineering/SECRETS.md`](./SECRETS.md)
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

## Infrastructure Commitments

Firebreak has now chosen a concrete registry and builder stack for the first public ecosystem iteration.

- `Attic` is the public binary-cache service.
- `R2` is the blob-store backing for Attic.
- `Neon/Postgres` is the metadata store for package, publication, build, validation, and release records.
- `Infisical` is the secrets-management backend.
- `Elysia + Effect` is the intended TypeScript control-plane stack for the registry and builder services.

These are implementation commitments, not user-facing products.

- Attic is infrastructure, not a separate Firebreak product boundary.
- Firebreak should not add a generic cache-provider abstraction for v1.
- Registry and builder code should integrate Attic through narrow Attic-specific modules instead of spreading cache details across unrelated code.
- Public users should interact with package and release concepts, not with Attic or raw NAR mechanics.

## Public UX Rule

The public `firebreak` CLI is a cross-product contract.

- `products/launcher-npm/`, `products/runner/`, `products/registry/`, and `products/builder/` all serve that public UX.
- user-facing workflow design should be defined first at the cross-product level
- lower-level registry and builder CLIs should be treated as plumbing unless a broader product decision explicitly promotes them

See [engineering/CLI.md](./CLI.md) and [org-specs/005-public-cli-experience/SPEC.md](../org-specs/005-public-cli-experience/SPEC.md).

## Ops Rule

Hosted Firebreak infrastructure should follow the managed-services-first model documented in [engineering/OPS_ARCHITECTURE.md](./OPS_ARCHITECTURE.md).

- registry and builder should stay stateless where practical
- Neon/Postgres, Zitadel, Attic, and R2 are infrastructure dependencies rather than Firebreak products
- local offline development should remain distinct from hosted integration workflows
