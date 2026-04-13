---
status: active
last_updated: 2026-04-13
---

# 006 Operations And Service Topology Status

## Current phase

Design definition.

## What is known now

- Firebreak should keep registry and builder services stateless where practical.
- Neon/Postgres is the metadata direction.
- Zitadel is the identity direction.
- Infisical is the secrets-management direction.
- Attic backed by R2 is the binary-cache direction.
- local offline development should remain distinct from hosted integration workflows.
- preview environments should avoid per-PR full infrastructure duplication.

## What remains open

- the exact deployment platform and IaC choice for hosted services
- the exact queue and worker-execution topology for builder jobs
- the exact staging isolation model for Attic and R2

## Sources of truth

- this spec for the operational environment and service-topology contract
- [../003-registry-build-and-multi-arch-validation/SPEC.md](../003-registry-build-and-multi-arch-validation/SPEC.md) for builder and cache responsibilities
- [../005-public-cli-experience/SPEC.md](../005-public-cli-experience/SPEC.md) for which hosted flows matter to end users
- [../../engineering/OPS_ARCHITECTURE.md](../../engineering/OPS_ARCHITECTURE.md) for the human-facing deployment guide

## History

- 2026-04-12: Created this cross-product spec to define the intended DevOps model before hosted registry and builder infrastructure grows ad hoc.
- 2026-04-13: Locked the secrets-management direction to Infisical and documented the env/file delivery contract plus machine-identity expectations.
