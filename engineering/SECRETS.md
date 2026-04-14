# Secrets Policy

Firebreak should treat secrets management as first-class infrastructure from the start.

The chosen secrets backend is `Infisical`.

This document defines the application contract, not the vendor SDK contract.

## Core rule

Firebreak product code should consume secrets only through:

- environment variables
- mounted files
- deploy-time injection

Firebreak product code should not depend on an Infisical SDK at runtime.

That keeps the service contract stable while still committing operationally to Infisical.

## Operating model

The default operating model is:

- one Firebreak organization in Infisical
- one Firebreak platform project
- three long-lived environments: `dev`, `staging`, `prod`
- preview environments reuse `dev` by default

Inside the project, keep secrets grouped into stable folders:

- `/shared`
- `/registry`
- `/builder`
- `/attic`
- `/signing`

This is the simplest model that still scales.

Do not create per-PR Infisical projects or per-PR secret backends by default.

## Chosen backend

The secrets-management backend is:

- `Infisical`

Use it for:

- environment-scoped application secrets
- CI and deployment machine identities
- builder machine credentials
- Attic administrative and service credentials
- signing-key material until a stronger KMS/HSM requirement exists

## Secret categories

### Application secrets

These are runtime credentials used by Firebreak services.

Examples:

- `FIREBREAK_DATABASE_URL`
- `FIREBREAK_ZITADEL_CLIENT_ID`
- `FIREBREAK_ZITADEL_CLIENT_SECRET`
- `FIREBREAK_BUILDER_ATTIC_SERVER_URL`
- `FIREBREAK_BUILDER_ATTIC_CACHE`
- `FIREBREAK_BUILDER_ATTIC_TOKEN`
- `FIREBREAK_R2_ACCESS_KEY_ID`
- `FIREBREAK_R2_SECRET_ACCESS_KEY`

### Machine secrets

These are used by non-human actors.

Examples:

- CI credentials
- deployment credentials
- builder machine identities
- registry-to-builder service credentials

Use machine identities where possible instead of long-lived shared tokens.

Human operators should not share machine credentials.

Prefer one machine identity per deployed service or CI surface.

### Signing material

This includes:

- Firebreak signing private keys
- future release-signing or artifact-signing keys

Treat signing keys as platform secrets, not as routine developer secrets.

## Environment separation

Keep separate Infisical environments for:

- `dev`
- `staging`
- `prod`

Preview environments should reuse the development secrets backend unless there is a concrete reason to isolate further.

## Injection model

The recommended model is:

1. secrets are stored in Infisical
2. deployment or runtime infrastructure fetches them
3. Firebreak services receive them as env vars or mounted files

This means:

- Infisical is an infrastructure commitment
- env/file injection is the application contract

Use environment variables by default.

Use mounted files for:

- PEM-encoded signing keys
- other multiline secrets that become harder to handle safely as env vars
- future certificate bundles if needed

## What must not happen

- no secrets committed to the repository
- no long-lived production secrets in local `.env` files
- no Infisical SDK dependency in core product code
- no custom secret-distribution layer inside Firebreak
- no secret values logged to stdout or stderr

## Developer workflow

### Local offline mode

Local offline development should prefer:

- disposable local `.env` values for non-sensitive local-only work
- no dependency on hosted secrets for routine package preparation and local build work

Hosted workflows should fail fast if required secrets are missing.

### Shared integration mode

Shared hosted workflows should use:

- Infisical-backed injected secrets
- machine identities for CI and deployed services

## Rotation policy

At minimum, the operations plan should support:

- changing a secret without code changes
- rolling service restarts after secret changes
- revoking compromised machine credentials
- rotating signing material with an explicit runbook

## Audit and access

Infisical should be used with:

- environment separation
- role-based access control
- machine identities
- audit visibility
- versioned secret changes

Audit logs and secret version history are required operational features, not optional nice-to-haves.

Do not grant broad production secret access to every developer by default.

## Related documents

- [OPS_ARCHITECTURE.md](./OPS_ARCHITECTURE.md)
- [ARCHITECTURE.md](./ARCHITECTURE.md)
- [../org-specs/006-operations-and-service-topology/SPEC.md](../org-specs/006-operations-and-service-topology/SPEC.md)
