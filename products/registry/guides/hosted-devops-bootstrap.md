# Hosted DevOps Bootstrap

This guide is the initial manual runbook for bringing up the external services that Firebreak's hosted registry and builder will depend on.

It is written for DevOps operators, not package authors.

This guide covers the manual work that cannot be done from inside this repository:

- creating external accounts
- enabling billing
- creating organizations, projects, tenants, and environments
- provisioning tokens, keys, and machine identities
- creating storage buckets and databases
- configuring DNS and TLS
- deciding what should and should not be linked across services

It does not assume that any external service already knows what Firebreak is.

Firebreak-specific choices in this guide are design decisions for our own stack.

## Current hosted architecture

The intended hosted control plane is:

- `products/registry`: public Firebreak API
- `products/builder`: trusted internal builder API and worker plane
- `Zitadel`: human identity and OIDC token issuer
- `Infisical`: secret storage and secret delivery control plane
- `Neon/Postgres`: Firebreak metadata database
- `Attic`: public binary cache
- `Cloudflare R2`: Attic blob storage

## What must be linked and what must stay independent

Required links:

- `registry -> Zitadel`
  The registry must validate Zitadel-issued user tokens through OIDC discovery and JWKS.
- `registry -> Neon`
  The registry stores package, publication, release, and namespace metadata in Postgres.
- `registry -> Infisical`
  The registry receives its runtime secrets through Infisical-backed delivery.
- `builder -> Neon`
  The builder stores build and validation metadata in Postgres.
- `builder -> Infisical`
  The builder receives its runtime secrets through Infisical-backed delivery.
- `builder -> Attic`
  The builder pushes trusted build outputs into Attic.
- `Attic -> R2`
  Attic stores NAR blobs in R2.
- `Attic -> PostgreSQL`
  Attic requires a relational metadata database. PostgreSQL is the intended production backend.

Optional later links:

- `Infisical <- Zitadel`
  Human SSO into Infisical can be added later through OIDC. It is not required for initial bootstrap.

Do not create these links:

- `Zitadel <-> Neon`
  Neon is just the database endpoint for Firebreak. No direct identity-provider coupling is required.
- `Zitadel <-> R2`
  No direct relationship is needed.
- `Zitadel <-> Attic`
  Attic does not need Zitadel for its public read path or builder push tokens.
- `Infisical <-> Neon`
  Secrets should be delivered to services, not synchronized directly into the database.

## Recommended environment model

Start with these hosted environments:

- `dev`
- `staging`
- `prod`

Preview environments should reuse:

- shared `dev` Zitadel
- shared `dev` Infisical
- shared `dev` Attic
- branched `dev` Neon for Firebreak app metadata only

Do not create per-PR auth stacks or per-PR secret backends.

## Recommended ownership model

Before clicking through vendor consoles, decide who owns each external account.

Use company-owned email identities and shared ownership from day one.

Do not create critical hosted services under a single engineer's personal account.

At minimum, set up:

- one billing owner
- two platform admins
- one break-glass owner recorded in internal ops documentation

## Step 0: Decide names, regions, and hostnames

DevOps should choose and record:

- primary deployment region
- secondary region strategy, if any
- public hostname for the registry API
- public hostname for Attic
- environment naming convention
- naming convention for secrets, databases, buckets, and caches

Recommended names:

- registry API:
  - `registry.dev.firebreak.dev`
  - `registry.staging.firebreak.dev`
  - `registry.firebreak.dev`
- Attic:
  - `cache.dev.firebreak.dev`
  - `cache.staging.firebreak.dev`
  - `cache.firebreak.dev`

Expected outputs for engineering:

- canonical hostnames per environment
- deployment region decision
- naming convention document or equivalent shared note

## Step 1: Create the vendor accounts and enable billing

Create or confirm organization-owned access for:

- `Zitadel Cloud`
- `Infisical`
- `Neon`
- `Cloudflare`
- the deployment platform that will run `registry`, `builder`, and `Attic`

Manual actions DevOps must take:

1. Create or claim the vendor organization/account.
2. Enable the paid plan or billing path required for production-like use.
3. Add at least two platform admins.
4. Record who owns billing and recovery access.
5. Enable MFA for all privileged users.

Expected outputs for engineering:

- confirmation that each vendor account exists
- admin contact list
- billing ownership confirmation

## Step 2: Create the Neon projects

Firebreak has two different Postgres needs:

- Firebreak control-plane metadata
- Attic metadata

To keep the lifecycle clear, the recommended model is:

- one Neon project for Firebreak app metadata
- one separate PostgreSQL deployment for Attic metadata

For simplicity, that second deployment may also be Neon, but it should not share the same schema lifecycle or preview-branch strategy as the Firebreak app metadata database.

### 2.1 Firebreak app metadata project

URLs:

- https://console.neon.tech
- https://neon.com/branching/hierarchies
- https://neon.com/docs/get-started/connect-neon

Create a Neon project for the registry and builder metadata.

Inside that project:

1. Create the default `dev` root branch.
2. Confirm the project can create child branches for preview environments.
3. Create the databases required for Firebreak app metadata.
4. Create separate roles for:
   - registry runtime
   - builder runtime
   - migrations
5. Generate connection strings for:
   - direct connections
   - pooled connections, if your runtime platform benefits from them

Firebreak-specific recommendation:

- keep one logical app database per environment
- keep separate roles even if the first iteration grants broad permissions

Expected outputs for engineering:

- Neon project ID for Firebreak app metadata
- default branch name
- database name per environment
- runtime role names
- migration role name
- direct connection string per environment
- pooled connection string per environment

### 2.2 Attic metadata database

URL: https://docs.attic.rs/admin-guide/deployment/nixos.html

Attic needs its own relational metadata database.

Manual actions DevOps must take:

1. Provision PostgreSQL for Attic metadata.
2. Create the Attic database.
3. Create a dedicated Attic runtime role.
4. Generate the connection string.

Firebreak-specific recommendation:

- keep the Attic database separate from the Firebreak app metadata database
- do not include Attic in the preview-branch strategy

Expected outputs for engineering:

- Attic database URL per environment
- Attic database role name
- confirmation of the managed Postgres provider used

## Step 3: Create the Zitadel instance and OIDC configuration

Zitadel is the identity provider for human login into Firebreak.

The initial hosted bootstrap needs Zitadel for:

- user authentication
- OIDC discovery
- JWKS-based token validation
- a CLI login application

### 3.1 Create the Zitadel instance and organization

URL: https://zitadel.com/docs/guides/start/quickstart

Manual actions DevOps must take:

1. Create the Zitadel Cloud instance.
2. Create the Firebreak organization.
3. Create a project for Firebreak.
4. Record the issuer and discovery URLs.

Expected outputs for engineering:

- Zitadel instance URL
- organization ID
- project ID
- issuer URL
- OIDC discovery URL
- JWKS URL

### 3.2 Create the Firebreak CLI application

URL: https://zitadel.com/docs/guides/integrate/login/oidc/device-authorization

The public CLI should use a native-device login flow.

Manual actions DevOps must take:

1. Create a new application in the Firebreak project.
2. Choose the native application type.
3. Enable the device authorization flow for CLI login.
4. Record the client ID and device/token endpoints.

Expected outputs for engineering:

- CLI client ID
- device authorization endpoint
- token endpoint

### 3.3 Decide whether a backend service account is needed now

URL: https://zitadel.com/docs/guides/integrate/zitadel-apis/access-zitadel-apis

Today, the minimum hosted need is token validation.

That means Firebreak can start without a Zitadel backend service account if the registry only validates user JWTs through OIDC discovery and JWKS.

Optional but recommended now:

1. Create one service account reserved for future backend admin use.
2. Prefer JWT profile or an equivalent machine-auth path over a manually shared long-lived human token.

Expected outputs if created now:

- service account ID
- auth method chosen
- machine credential material or key reference

## Step 4: Create the Infisical organization, project, and environments

Infisical is the secrets backend for Firebreak.

Do not integrate Infisical with Zitadel during the initial bootstrap unless there is a separate immediate requirement for human SSO into Infisical itself.

That integration is optional later.

### 4.1 Create the organization and project

URLs:

- https://infisical.com/docs/documentation/guides/organization-structure
- https://infisical.com/docs/documentation/getting-started/concepts/platform-hierarchy

Manual actions DevOps must take:

1. Create the Firebreak organization in Infisical.
2. Create one Firebreak platform project.
3. Create these environments:
   - `dev`
   - `staging`
   - `prod`

Expected outputs for engineering:

- Infisical organization ID or canonical name
- platform project ID or canonical name
- environment names

### 4.2 Create the folder layout

URL: https://infisical.com/docs/documentation/platform/folder

Inside the platform project, create these top-level folders:

- `/shared`
- `/registry`
- `/builder`
- `/attic`
- `/signing`

This is a Firebreak design decision, not an Infisical requirement.

Expected outputs for engineering:

- confirmation that the folder layout exists

### 4.3 Create machine identities

URLs:

- https://infisical.com/docs/documentation/platform/identities/machine-identities
- https://infisical.com/docs/documentation/platform/identities/universal-auth

Manual actions DevOps must take:

1. Create machine identities for:
   - registry runtime
   - builder runtime
   - deployment automation
   - CI, if CI will read hosted secrets directly
2. Assign each identity only the project/environment access it actually needs.
3. Choose the auth method for each identity.

Firebreak-specific recommendation:

- prefer one identity per runtime surface
- do not share one universal token across all services

Expected outputs for engineering:

- machine identity names
- auth method chosen for each
- credential material or access method for each
- per-environment access policy summary

### 4.4 Confirm audit and versioning

URLs:

- https://infisical.com/docs/documentation/platform/audit-logs
- https://infisical.com/docs/documentation/platform/secret-versioning

Manual actions DevOps must take:

1. Confirm audit visibility is enabled.
2. Confirm secret version history is available.
3. Confirm privileged access is limited to the correct operators.

Expected outputs for engineering:

- confirmation that audit logs exist
- confirmation that secret version history exists

## Step 5: Create the Cloudflare R2 bucket

R2 will hold the Attic object data.

### 5.1 Create the bucket

URL: https://developers.cloudflare.com/r2/buckets/create-buckets/

Manual actions DevOps must take:

1. Enable R2 in the Cloudflare account.
2. Create one bucket per environment or an equivalent clearly separated bucket strategy.
3. Record the account ID and endpoint.

Firebreak-specific recommendation:

- use separate buckets per environment
- keep buckets private

Expected outputs for engineering:

- Cloudflare account ID
- R2 bucket name per environment
- S3-compatible endpoint URL per environment

### 5.2 Create scoped access credentials

URL: https://developers.cloudflare.com/r2/api/tokens/

Manual actions DevOps must take:

1. Create R2 API credentials with the minimum object read/write scope Attic needs.
2. Scope those credentials to the intended bucket(s).
3. Record the access key ID and secret access key at creation time.

Expected outputs for engineering:

- R2 access key ID per environment
- R2 secret access key per environment
- bucket scoping summary

## Step 6: Deploy and configure Attic

Attic is the public binary cache.

This guide assumes:

- public anonymous reads for released artifacts
- scoped authenticated pushes from trusted builders

### 6.1 Choose the Attic deployment shape

URLs:

- https://docs.attic.rs/introduction.html
- https://docs.attic.rs/admin-guide/deployment/nixos.html

Start with one of:

- monolithic Attic deployment
- split deployment with separate API server and garbage collector

Firebreak-specific recommendation:

- start monolithic unless scale or isolation forces a split

Expected outputs for engineering:

- deployment shape chosen
- runtime platform chosen

### 6.2 Configure Attic storage and database

URL: https://docs.attic.rs/admin-guide/deployment/nixos.html

Manual actions DevOps must take:

1. Configure Attic to use:
   - PostgreSQL for metadata
   - R2 for object storage
2. Set the canonical endpoint URL.
3. Configure allowed hostnames.

Expected outputs for engineering:

- Attic endpoint URL
- Attic database URL reference
- storage endpoint and bucket reference
- allowed hostnames

### 6.3 Create the Attic signing secret

URL: https://docs.attic.rs/admin-guide/deployment/nixos.html

Attic signs JWT tokens for its own access-control model and serves signed cache metadata.

Manual actions DevOps must take:

1. Generate the Attic signing secret material.
2. Store it in Infisical under the `/attic` or `/signing` path.
3. Ensure the Attic runtime can receive it as a mounted file or environment variable.

Expected outputs for engineering:

- confirmation that signing material exists
- secret reference path in Infisical

### 6.4 Create the initial caches

URLs:

- https://docs.attic.rs/tutorial.html
- https://docs.attic.rs/reference/attic-cli.html

Manual actions DevOps must take:

1. Create separate caches for at least:
   - development or staging builds
   - public releases
2. Mark the public release cache as public.
3. Keep non-release caches private.

Firebreak-specific recommendation:

- keep one public cache per environment at first
- do not expose staging or dev caches publicly unless there is a concrete reason

Expected outputs for engineering:

- cache names per environment
- which cache is public
- cache public keys

### 6.5 Create the initial Attic tokens

URLs:

- https://docs.attic.rs/tutorial.html
- https://docs.attic.rs/reference/atticadm-cli.html

Manual actions DevOps must take:

1. Create one scoped push token for the builder to publish into non-public or release caches as appropriate.
2. Create one admin token for platform administration.
3. Avoid giving the builder broad destructive permissions if push-only or limited configuration is enough.

Expected outputs for engineering:

- builder push token reference
- Attic admin token reference
- permission summary per token

## Step 7: Populate Infisical with the initial runtime secrets

URLs:

- https://infisical.com/docs/documentation/platform/secrets-mgmt/overview
- https://infisical.com/docs/documentation/platform/folder
- https://infisical.com/docs/documentation/platform/secrets-mgmt/concepts/secrets-delivery

After the external services exist, DevOps must place the initial runtime secrets into Infisical.

At minimum, this includes:

- Neon app database URLs
- Attic database URL
- Zitadel client ID for CLI login
- any Zitadel backend machine credentials, if created
- R2 access key ID
- R2 secret access key
- Attic administrative token
- Attic builder push token
- Attic signing secret material

Firebreak-specific rule:

- services must consume these as env vars or mounted files
- Firebreak product code should not call an Infisical SDK directly

Expected outputs for engineering:

- confirmation that the secret inventory is present in Infisical
- the path or naming convention where each secret lives

## Step 8: DNS and TLS

Manual actions DevOps must take:

1. Create the DNS records for:
   - registry
   - Attic
2. Ensure TLS is active for both public hostnames.
3. Decide whether internal builder traffic needs separate internal DNS names.

Expected outputs for engineering:

- public URLs
- internal URLs, if any
- TLS confirmation

## Step 9: Hand back the bootstrap outputs to engineering

Engineering needs a clean handoff, not scattered screenshots and console notes.

DevOps should return one shared bootstrap record containing:

### Identity

- Zitadel instance URL
- issuer URL
- OIDC discovery URL
- JWKS URL
- Firebreak CLI client ID
- device authorization endpoint
- token endpoint
- optional backend service account details, if created

### Secrets

- Infisical organization/project/environment names
- machine identity names
- secret folder layout
- secret naming/path convention

### Databases

- Neon app metadata project ID
- app database names
- role names
- direct connection strings
- pooled connection strings
- Attic database provider and connection string reference

### Cache and storage

- Attic endpoint URL
- Attic cache names
- which cache is public
- Attic cache public keys
- R2 account ID
- R2 bucket names
- R2 endpoint URLs

### Platform

- canonical public hostnames
- deployment region
- runtime platform chosen for registry, builder, and Attic

## Initial bootstrap checklist

Use this as the final “done or not done” list.

- vendor accounts created
- billing enabled
- admins assigned
- MFA enforced
- Neon app metadata project created
- Attic metadata database created
- Zitadel instance and project created
- Firebreak CLI application created in Zitadel
- Infisical organization/project/environments created
- Infisical machine identities created
- Cloudflare R2 bucket(s) created
- Attic deployed
- Attic connected to PostgreSQL and R2
- Attic caches created
- Attic public release cache marked public
- Attic builder push token created
- runtime secrets stored in Infisical
- DNS records created
- TLS active
- bootstrap record handed back to engineering

## What this guide intentionally does not decide yet

These remain open and should be handled separately from the first bootstrap:

- the final deployment platform for `registry` and `builder`
- the final queueing system for builder jobs
- whether Infisical human SSO should later be linked to Zitadel
- whether Attic should later move from monolithic to split deployment
- the exact preview-environment automation

## Related documents

- [../../../engineering/ARCHITECTURE.md](../../../engineering/ARCHITECTURE.md)
- [../../../engineering/OPS_ARCHITECTURE.md](../../../engineering/OPS_ARCHITECTURE.md)
- [../../../engineering/SECRETS.md](../../../engineering/SECRETS.md)
- [../README.md](../README.md)
- [../../builder/README.md](../../builder/README.md)
