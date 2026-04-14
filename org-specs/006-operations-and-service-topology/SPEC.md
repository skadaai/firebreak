---
status: draft
last_updated: 2026-04-13
---

# 006 Operations And Service Topology

## Problem

Firebreak now has a clearer product direction for:

- registry control-plane services
- trusted builder services
- Attic-backed artifact distribution
- Neon-backed metadata
- Zitadel-backed identity
- Infisical-backed secrets management

Those choices are good, but they also create a real operational system.

Without an explicit operations contract, Firebreak risks drifting into the wrong shape:

- too many stateful services owned directly by the application team
- no clear separation between stateless products and infrastructure dependencies
- preview environments that are too expensive or too complex
- local development paths that pretend to be production while actually being brittle
- self-hosting every dependency too early

Firebreak needs one simple, scalable operations model.

## Goals

- define the intended production topology for registry, builder, Attic, Neon, Zitadel, and Infisical
- keep the number of Firebreak-owned stateful services intentionally small
- define local, shared-integration, preview, staging, and production environment modes
- keep the application control plane stateless where practical
- define secrets, backup, observability, and deployment requirements clearly enough for DevOps planning
- keep the initial ops path simple while leaving room for scale

## Non-goals

- specifying Kubernetes manifests, Terraform modules, or vendor-specific IaC in this spec
- defining every future SRE runbook in this changeset
- making database, auth, or cache backends interchangeable in v1
- supporting per-PR full-stack auth deployments
- requiring local developers to run the full hosted-service stack for routine inner-loop work

## Direction

Firebreak should treat its operational system as two classes of components:

1. Firebreak-owned stateless services
   - registry API
   - builder API / worker control plane

2. infrastructure dependencies
   - Neon/Postgres for metadata
   - Zitadel for identity
   - Infisical for secrets management
   - Attic + R2 for binary cache distribution

The application team should own the stateless services and their schemas, not a growing pile of self-hosted stateful infrastructure.

## Production topology

The intended production topology should be:

- `registry` as a stateless HTTP API service behind TLS
- `builder` as a stateless API and/or worker deployment behind internal networking
- `Neon/Postgres` as the authoritative metadata store
- `Zitadel` as the authentication and identity provider
- `Infisical` as the secrets-management service
- `Attic` as the public binary-cache service
- `R2` as Attic blob storage

Attic is infrastructure in this model, not a Firebreak product boundary.

## Environment model

Firebreak should define the following environment modes.

### Local offline mode

This is the default inner-loop development mode.

It should:

- require no remote auth
- require no remote metadata database
- require no remote cache service
- support local package preparation and local build work
- fail fast if a hosted workflow is attempted

### Shared integration mode

This is the first hosted end-to-end test environment for developers.

It should:

- use a shared dev Zitadel project or tenant
- use a shared dev Infisical project
- use a shared Neon development project or branch
- use a shared development Attic cache
- support login, publish, inspect, search, and release-path integration work

### Preview mode

This is the pull-request or short-lived review environment.

It should:

- create short-lived stateless service deployments
- use Neon branches or equivalent ephemeral metadata environments
- reuse shared development auth rather than creating per-PR auth stacks
- reuse shared development secrets management rather than creating per-PR secret backends
- avoid creating per-PR full cache infrastructure unless a concrete requirement forces it

### Staging mode

This is the pre-production hosted environment.

It should:

- mirror the production service topology
- use isolated secrets and isolated metadata
- exercise real deployment and migration flows

### Production mode

This is the public hosted environment.

It should:

- run multiple stateless registry replicas
- run builder workers separately from public ingress
- use managed metadata and identity services
- expose only the intended public registry surface

## Backend commitments

Firebreak should keep its backend commitments explicit.

### Metadata

- Neon/Postgres is the metadata backend
- Firebreak code should target plain Postgres semantics
- preview and staging environments should reuse the same schema contract

### Identity

- Zitadel is the identity backend
- the public CLI should acquire user tokens from Zitadel
- registry services should validate Zitadel-issued tokens
- builder services should use machine credentials rather than end-user credentials for privileged work

### Secrets

- Infisical is the secrets-management backend
- Firebreak services should consume secrets through environment variables or mounted files only
- Firebreak product code should not link itself to an Infisical SDK as a hard runtime dependency
- machine identities should be used for service and CI access to secrets
- audit logs and secret version history are required hosted capabilities
- the default hosted layout should use one Firebreak platform project with `dev`, `staging`, and `prod` environments
- preview environments should reuse the `dev` secrets environment by default rather than creating per-PR secret backends

### Binary cache

- Attic is the only intended public binary-cache service for v1
- R2 backs Attic blob storage
- cache namespaces or equivalent isolation should separate dev, staging, and production

## DevOps requirements

The operations plan shall provide:

- TLS-terminated ingress for the public registry API
- internal networking or restricted ingress for builder services
- outbound connectivity from registry to Zitadel and Neon
- outbound connectivity from registry and builder to Infisical
- outbound connectivity from builder to Neon, Attic, R2, Git remotes, and Nix substituters
- secrets management for database credentials, auth client credentials, machine credentials, and signing keys
- schema migration automation for metadata changes
- centralized logging, metrics, and traces
- backup and restore plans for metadata, cache metadata, and signing material
- deployment automation for stateless services
- environment isolation for dev, preview, staging, and production

## Simplicity rules

Firebreak should keep the operational system small on purpose.

- Do not add a generic auth-provider abstraction for v1.
- Do not add a generic database-provider abstraction for v1.
- Do not add a generic secrets-provider abstraction for v1.
- Do not add a generic cache-provider abstraction for v1.
- Do not create per-PR full auth stacks.
- Do not require full hosted-service bring-up for routine local development.
- Do not let the launcher talk directly to Neon, Zitadel, or Attic.

## Requirements

- Firebreak shall operate its application control plane primarily as stateless services.
- Firebreak shall treat Neon/Postgres as the authoritative metadata backend.
- Firebreak shall treat Zitadel as the identity backend.
- Firebreak shall treat Infisical as the secrets-management backend.
- Firebreak shall treat Attic backed by R2 as the public binary-cache path for v1.
- Firebreak shall separate local offline development from hosted integration workflows.
- Firebreak shall support a shared integration environment for full end-to-end hosted workflows.
- Firebreak shall support preview environments using ephemeral or branched metadata rather than full per-PR infrastructure duplication.
- Firebreak shall keep builder services off the normal public ingress path.
- Firebreak shall keep secrets, signing material, and machine credentials outside the application repository.
- Firebreak shall keep Firebreak product code decoupled from direct vendor-specific secret SDK usage by consuming secrets through environment variables or mounted files.
- Firebreak shall use machine identities rather than end-user tokens for service and CI access to Infisical.
- Firebreak shall require audit visibility and versioned secret changes in the hosted secrets system.
- Firebreak shall default to one Firebreak platform project with `dev`, `staging`, and `prod` Infisical environments unless a stricter isolation requirement is introduced.
- Firebreak shall automate metadata schema migrations as part of service rollout.
- Firebreak shall provide observability and backup requirements for hosted environments.
- Firebreak shall not require self-hosting every dependency in order to launch the first public ecosystem iteration.

## Acceptance criteria

- DevOps can identify which components are Firebreak-owned services and which are infrastructure dependencies
- a developer can understand the intended local, integration, preview, staging, and production environment modes
- the registry and builder services can be deployed without also deploying a growing set of app-owned stateful infrastructure
- preview environments have a clear metadata strategy and do not require per-PR auth stacks
- the operational model stays simple enough to support the first public ecosystem iteration without blocking future scale

## Dependencies and risks

### Dependencies

- [../002-publication-and-provenance/SPEC.md](../002-publication-and-provenance/SPEC.md)
- [../003-registry-build-and-multi-arch-validation/SPEC.md](../003-registry-build-and-multi-arch-validation/SPEC.md)
- [../004-monorepo-product-separation/SPEC.md](../004-monorepo-product-separation/SPEC.md)
- [../005-public-cli-experience/SPEC.md](../005-public-cli-experience/SPEC.md)
- [../../engineering/ARCHITECTURE.md](../../engineering/ARCHITECTURE.md)

### Risks

- if Firebreak self-hosts too many dependencies too early, operational complexity will outpace product maturity
- if preview environments duplicate the full production stack, delivery speed and cost will degrade quickly
- if local development depends on hosted infrastructure by default, the inner loop will become fragile
- if secrets and signing material are not modeled early, the hosted system will grow unsafe faster than it grows useful
