# Ops Architecture

This document translates Firebreak's product and infrastructure direction into a DevOps planning model.

It is intentionally opinionated.

The goal is to keep the operational system simple enough to ship while still being durable enough to scale.

## Core model

Firebreak should operate with two classes of components:

- Firebreak-owned stateless services
- infrastructure dependencies

The intended split is:

- `products/registry`: stateless public API
- `products/builder`: stateless internal API and/or worker control plane
- `Neon/Postgres`: metadata backend
- `Zitadel`: identity backend
- `Infisical`: secrets backend
- `Attic`: binary-cache service
- `R2`: Attic blob storage

This split is the main simplicity rule.

Do not grow a large set of Firebreak-owned stateful services if managed infrastructure already fits the need.

## Service boundaries

### Registry

The registry owns:

- package metadata
- publication records
- release metadata
- inspection and discovery APIs
- auth enforcement on user-facing mutate operations

The registry should be:

- stateless
- horizontally scalable
- deployed behind TLS
- the only public-facing Firebreak control-plane API in the first hosted iteration

### Builder

The builder owns:

- trusted build job orchestration
- validation execution
- Attic publication triggering
- build and validation record writes

The builder should be:

- stateless at the service layer
- isolated from public ingress
- driven by explicit job inputs
- allowed to use machine credentials for privileged work

### Infrastructure dependencies

These are not Firebreak products:

- Neon
- Zitadel
- Infisical
- Attic
- R2

They should be integrated through narrow product-owned modules rather than spread throughout the codebase.

## Environment model

Firebreak should support five environment modes.

### Local offline

Purpose:
- fast inner-loop development

Should support:
- package-root validation
- local source-closure preparation
- local build work

Should not require:
- Zitadel
- Neon
- Attic

If a workflow needs hosted services, it should fail fast instead of pretending to work locally.

### Shared integration

Purpose:
- first real end-to-end hosted environment for developers

Recommended shape:
- one shared dev registry deployment
- one shared dev builder deployment
- one shared Neon dev project or branch root
- one shared dev Zitadel project or tenant
- one shared dev Infisical project
- one shared dev Attic deployment and dev cache namespace

This is where:
- `firebreak login`
- `firebreak publish`
- hosted search / inspect / versions
- hosted release flows

should first come together.

### Preview

Purpose:
- PR review and change validation

Recommended shape:
- ephemeral stateless registry deployment
- optional ephemeral builder deployment or shared builder path
- Neon branch per PR
- shared dev Zitadel
- shared dev Infisical
- shared dev Attic unless isolation pressure proves otherwise

Do not create per-PR auth stacks by default.

That is cost and complexity with very little early value.

### Staging

Purpose:
- pre-production rollout validation

Recommended shape:
- mirrors production topology
- separate secrets
- separate metadata
- separate cache namespace or staging cache deployment

This is where rollout, migration, and recovery procedures should be validated before production.

### Production

Purpose:
- public ecosystem operation

Recommended shape:
- multiple registry replicas
- separate builder worker deployment
- production Neon environment
- production Zitadel project or tenant
- production Attic backed by production R2 bucket(s)

## Managed-services-first rule

The simplest scalable path is:

- managed metadata
- managed identity
- managed secrets
- self-hosted or tightly owned cache
- stateless Firebreak services

Concretely:

- use Neon for metadata
- use Zitadel Cloud first unless a hard requirement forces self-hosting
- use Infisical for secrets from the beginning
- use Attic backed by R2 for cache distribution

This keeps the Firebreak-owned state small:

- SQL schema
- service code
- cache configuration
- secrets and signing material

## Data and state

### Metadata

Store in Neon/Postgres:

- users and namespace ownership mappings
- package records
- prepared publications
- releases
- build records
- validation records
- search-facing metadata

Application code should target plain Postgres semantics so the system remains operationally clear even if Neon is the chosen runtime.

### Identity

Zitadel should own:

- user identity
- login flow
- OIDC token issuance
- organization and claim surfaces used by the registry

Firebreak should own:

- namespace ownership policy
- authorization mapping into package operations
- machine identities for builder and other privileged service-to-service actions

### Secrets

Infisical should own:

- environment-scoped secret storage
- project and environment boundaries for hosted Firebreak secrets
- machine identities for CI and deployed services
- secret version history
- secret access policy and audit surfaces

Firebreak should own:

- secret names and service-level contract
- the default project and folder layout used by Firebreak services
- which services require which secrets
- how rotated secrets are consumed at runtime

The default operating model should be:

- one Firebreak platform project
- `dev`, `staging`, and `prod` environments
- preview work reusing `dev` by default
- stable folders such as `/shared`, `/registry`, `/builder`, `/attic`, and `/signing`

### Binary artifacts

Attic and R2 should own:

- published NAR storage
- cache lookup surfaces
- cache-serving signatures

Firebreak should own:

- what gets published
- when it becomes public
- which release metadata points at which outputs

## Networking

DevOps should plan for:

- public TLS ingress for registry
- internal-only builder ingress or no ingress at all if job-driven
- outbound egress from registry to Zitadel, Neon, and Infisical
- outbound egress from builder to Neon, Infisical, Attic, R2, Git remotes, and Nix caches

Keep the builder off the public path unless a narrow endpoint genuinely requires exposure.

## Secrets and signing

Secrets must be managed outside the repository.

The chosen secrets backend is `Infisical`.

The hosted system will need:

- Neon credentials
- Zitadel client credentials
- builder machine credentials
- Attic admin and service credentials
- Firebreak signing material

Signing keys should be treated as platform secrets, not as developer-local routine assets.

Firebreak services should still consume secrets through env vars or mounted files, not by linking directly to an Infisical SDK.

Use env vars by default.

Use mounted files for multiline key material such as PEM-encoded signing keys.

## Migrations and rollout

The minimum rollout contract should include:

- versioned SQL migrations
- migration execution during deployment
- rollback or forward-fix policy
- compatibility expectations between service versions and schema versions

Keep migrations boring.

The schema is part of the product contract, not an afterthought.

## Observability

Hosted environments should provide:

- centralized logs
- request metrics
- build-job metrics
- deployment health checks
- traces or equivalent cross-service request correlation

At minimum, DevOps should be able to answer:

- is the registry up
- are builds flowing
- are auth failures increasing
- are migrations stuck
- is Attic serving artifacts correctly

## Backup and recovery

Plan explicitly for:

- Neon backup and restore
- Attic metadata backup
- R2 object durability expectations
- signing-key recovery or rotation

Recovery planning matters more than backup wording.

If a component cannot be restored predictably, it is not actually operationally ready.

## Preview strategy

The recommended preview strategy is:

- stateless app deploy per PR
- Neon branch per PR
- shared dev Zitadel
- shared dev Infisical
- shared dev Attic unless strong isolation is needed

That is the simplest model that still supports meaningful preview validation.

Avoid per-PR full copies of:

- auth providers
- cache infrastructure
- large stateful stores

## What to hand to DevOps

These are the minimum infrastructure requirements to plan around:

- registry public ingress with TLS
- builder private execution path
- Neon environments and branch strategy
- Zitadel projects or tenants for dev and prod
- Infisical projects and environment layout for dev, staging, and prod
- Attic deployments and cache-namespace strategy
- R2 buckets and access policy
- secret storage and rotation
- migration execution path
- logging, metrics, traces
- backup and recovery ownership

## KISS rules

- one metadata backend
- one identity backend
- one secrets backend
- one cache backend
- one preview metadata strategy
- one local offline mode

Avoid:

- provider abstraction layers
- self-hosting everything on day 1
- per-PR full infrastructure duplication
- hidden hosted dependencies in the default local dev loop

## Related documents

- [ARCHITECTURE.md](./ARCHITECTURE.md)
- [SECRETS.md](./SECRETS.md)
- [CLI.md](./CLI.md)
- [../org-specs/006-operations-and-service-topology/SPEC.md](../org-specs/006-operations-and-service-topology/SPEC.md)
