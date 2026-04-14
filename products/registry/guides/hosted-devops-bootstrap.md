# Hosted DevOps Bootstrap

This guide is the manual operator runbook for the first hosted Firebreak setup.

This document is intentionally strict.

Do not invent names.
Do not change environment labels.
Do not introduce extra services, extra environments, or extra integrations.

## Reference

Use these values exactly.

| Item | Value |
| --- | --- |
| Primary public domain | `firebreak.sh` |
| Primary region | `eu-central-1` |
| Region label | `Frankfurt` |
| Secondary region | none |
| Environment names | `development`, `staging`, `production` |
| Preview branch prefix | `preview-` |
| Firebreak control-plane DB project | `registry` |
| Attic internal DB project | `cache` |
| Registry database name | `registry` |
| Cache database name | `attic` |
| Registry runtime role | `registry_runtime` |
| Builder runtime role | `builder_runtime` |
| Registry migration role | `registry_migrate` |
| Cache runtime role | `attic_runtime` |
| Infisical organization | `firebreak` |
| Infisical project | `firebreak-platform` |
| Zitadel project | `firebreak` |
| Attic deployment shape | monolithic |
| Zitadel token validation mode | OIDC discovery + JWKS |
| Infisical machine auth | Universal Auth |
| R2 bucket public access | disabled |

### Public hostnames

| Surface | Hostname |
| --- | --- |
| Registry development | `registry.development.firebreak.sh` |
| Registry staging | `registry.staging.firebreak.sh` |
| Registry production | `registry.firebreak.sh` |
| Cache development | `cache.development.firebreak.sh` |
| Cache staging | `cache.staging.firebreak.sh` |
| Cache production | `cache.firebreak.sh` |

### Neon Projects

| Project | Branches | Database | Roles |
| --- | --- | --- | --- |
| `registry` | `development`, `staging`, `production` | `registry` | `registry_runtime`, `builder_runtime`, `registry_migrate` |
| `cache` | `development`, `staging`, `production` | `attic` | `attic_runtime` |

Preview branches:

- create preview branches only in `registry`
- preview branch format: `preview-<pr-number>`
- do not create preview branches in `cache`

### Cloudflare R2 buckets

| Environment | Bucket |
| --- | --- |
| development | `firebreak-cache-development` |
| staging | `firebreak-cache-staging` |
| production | `firebreak-cache-production` |

### Attic caches

| Environment | Cache | Public |
| --- | --- | --- |
| development | `firebreak-development` | no |
| staging | `firebreak-staging` | no |
| production | `firebreak` | yes |

### Infisical folders

Create exactly these top-level folders:

- `/shared`
- `/registry`
- `/builder`
- `/attic`
- `/signing`

## Rules

- `registry` and `builder` share the `registry` Neon project.
- `Attic` uses the separate `cache` Neon project.
- `Attic` does not share Firebreak migrations.
- `R2` stays private. Public downloads go through `Attic`, not direct bucket exposure.
- `Zitadel` is for Firebreak user login only.
- `Infisical` does not need Zitadel SSO in the first hosted iteration.
- Do not create a Zitadel introspection client for v1.
- Do not create extra environments beyond `development`, `staging`, and `production`.

## Step 1: Create the vendor accounts and enable billing

URLs:

- Zitadel Cloud: https://zitadel.com/docs/guides/manage/cloud/start
- Infisical: https://app.infisical.com
- Neon: https://console.neon.tech
- Cloudflare: https://developers.cloudflare.com/fundamentals/account/create-account/

Actions:

1. Create or claim organization-owned accounts for `Zitadel Cloud`, `Infisical`, `Neon`, and `Cloudflare`.
2. Enable paid billing on all four services.
3. Add at least two platform admins to each service.
4. Enable MFA for all privileged users.
5. Record the billing owner and break-glass owner.

Hand back:

- confirmation that all four accounts exist
- admin list for each service
- billing owner for each service

## Step 2: Create the `registry` Neon project

URLs:

- Neon console: https://console.neon.tech
- Neon branching: https://neon.com/branching/hierarchies
- Neon connections: https://neon.com/docs/get-started/connect-neon

Create this project exactly:

- project name: `registry`
- region: `eu-central-1`

Inside `registry`, do this:

1. Create branch `development`.
2. Create branch `staging`.
3. Create branch `production`.
4. In each of those three branches, create database `registry`.
5. Create roles:
   - `registry_runtime`
   - `builder_runtime`
   - `registry_migrate`
6. Generate direct connection strings for all three branches.
7. Generate pooled connection strings for all three branches.

Do not do this:

- do not create preview branches from `staging`
- do not create preview branches from `production`
- do not share one credential between `registry_runtime` and `builder_runtime`
- do not put Attic metadata in this project

Hand back:

- Neon project ID for `registry`
- connection strings for `development`, `staging`, `production`
- confirmation that branch names are exactly `development`, `staging`, `production`

## Step 3: Create the `cache` Neon project

URLs:

- Neon console: https://console.neon.tech
- Neon branching: https://neon.com/branching/hierarchies
- Attic deployment reference: https://docs.attic.rs/admin-guide/deployment/nixos.html

Create this project exactly:

- project name: `cache`
- region: `eu-central-1`

Inside `cache`, do this:

1. Create branch `development`.
2. Create branch `staging`.
3. Create branch `production`.
4. In each of those three branches, create database `attic`.
5. Create role `attic_runtime`.
6. Generate direct connection strings for all three branches.
7. Generate pooled connection strings for all three branches.

Do not do this:

- do not create preview branches in `cache`
- do not share credentials with the `registry` project
- do not merge Firebreak control-plane data into `cache`

Hand back:

- Neon project ID for `cache`
- connection strings for `development`, `staging`, `production`
- confirmation that branch names are exactly `development`, `staging`, `production`

## Step 4: Create the Zitadel setup

URLs:

- Zitadel Cloud setup: https://zitadel.com/docs/guides/manage/cloud/start
- Zitadel quickstart: https://zitadel.com/docs/guides/start/quickstart
- Device authorization flow: https://zitadel.com/docs/guides/integrate/login/oidc/device-authorization
- OIDC endpoints: https://zitadel.com/docs/apis/openidoauth/endpoints
- JWKS: https://zitadel.com/docs/guides/integrate/login/oidc/webkeys

Create this setup exactly:

1. Create the Firebreak organization in Zitadel.
2. Create project `firebreak`.
3. Create one native application for the Firebreak CLI.
4. Enable the device authorization flow for that application.
5. Configure the application to issue JWT access tokens if that option is available.
6. Record:
   - instance URL
   - issuer URL
   - OIDC discovery URL
   - JWKS URL
   - CLI client ID
   - device authorization endpoint
   - token endpoint

Do not do this:

- do not create a separate registry introspection client
- do not reuse Zitadel for Attic auth
- do not configure Infisical SSO here

Hand back:

- all URLs and IDs listed above
- confirmation that Firebreak v1 will validate JWTs through discovery + JWKS

## Step 5: Create the Infisical setup

URLs:

- Infisical app: https://app.infisical.com
- Organization structure: https://infisical.com/docs/documentation/guides/organization-structure
- Platform hierarchy: https://infisical.com/docs/documentation/getting-started/concepts/platform-hierarchy
- Folders: https://infisical.com/docs/documentation/platform/folder
- Machine identities: https://infisical.com/docs/documentation/platform/identities/machine-identities
- Universal Auth: https://infisical.com/docs/documentation/platform/identities/universal-auth
- Audit logs: https://infisical.com/docs/documentation/platform/audit-logs
- Secret versioning: https://infisical.com/docs/documentation/platform/secret-versioning

Create this setup exactly:

1. Create organization `firebreak`.
2. Create project `firebreak-platform`.
3. Create environments:
   - `development`
   - `staging`
   - `production`
4. Create top-level folders:
   - `/shared`
   - `/registry`
   - `/builder`
   - `/attic`
   - `/signing`
5. Create machine identities:
   - `registry-runtime`
   - `builder-runtime`
   - `deploy-automation`
   - `ci`
6. Use `Universal Auth` for all four identities.
7. Confirm audit logs are enabled.
8. Confirm secret version history is available.

Do not do this:

- do not create extra environments
- do not create extra top-level folders
- do not enable Zitadel SSO
- do not share one machine identity across all services

Hand back:

- Infisical organization and project identifiers
- machine identity names
- machine identity credentials or access method
- confirmation that audit logs and secret versioning are enabled

## Step 6: Create the Cloudflare R2 buckets

URLs:

- Create buckets: https://developers.cloudflare.com/r2/buckets/create-buckets/
- API tokens: https://developers.cloudflare.com/r2/api/tokens/
- Account-owned tokens: https://developers.cloudflare.com/fundamentals/api/get-started/account-owned-tokens/

Create exactly these private buckets:

- `firebreak-cache-development`
- `firebreak-cache-staging`
- `firebreak-cache-production`

Then do this:

1. Record the Cloudflare account ID.
2. Create durable R2 credentials with the minimum required read/write scope.
3. Scope those credentials to the three buckets above.
4. Record access key ID and secret access key.

Do not do this:

- do not expose any R2 bucket publicly
- do not use a personal user token if an account-owned token is available

Hand back:

- Cloudflare account ID
- bucket names
- R2 endpoint
- R2 access key ID
- R2 secret access key

## Step 7: Deploy Attic

URLs:

- Attic introduction: https://docs.attic.rs/introduction.html
- Attic deployment: https://docs.attic.rs/admin-guide/deployment/nixos.html
- Attic tutorial: https://docs.attic.rs/tutorial.html
- Attic CLI: https://docs.attic.rs/reference/attic-cli.html
- Attic admin CLI: https://docs.attic.rs/reference/atticadm-cli.html

Deploy Attic like this:

1. Use one monolithic Attic deployment.
2. Set the production endpoint to `https://cache.firebreak.sh`.
3. Configure Attic to use the `cache` Neon project for metadata.
4. Configure Attic to use the private R2 buckets for object storage.
5. Generate the Attic signing secret.
6. Store the Attic signing secret in Infisical.
7. Create Attic caches:
   - `firebreak-development`
   - `firebreak-staging`
   - `firebreak`
8. Mark only `firebreak` as public.
9. Create tokens:
   - builder push token for `firebreak-development`
   - builder push token for `firebreak-staging`
   - release token for `firebreak`
   - admin token

Do not do this:

- do not split Attic into multiple services in v1
- do not make `firebreak-development` public
- do not make `firebreak-staging` public
- do not give builder tokens destructive permissions unless strictly necessary

Hand back:

- Attic endpoint URL
- Attic cache names
- cache public keys
- builder token references
- release token reference
- admin token reference

## Step 8: Populate Infisical secrets

URLs:

- Secrets overview: https://infisical.com/docs/documentation/platform/secrets-mgmt/overview
- Folders: https://infisical.com/docs/documentation/platform/folder
- Secrets delivery: https://infisical.com/docs/documentation/platform/secrets-mgmt/concepts/secrets-delivery

Create exactly these secret entries:

### `/registry`

- `FIREBREAK_DATABASE_URL_DEVELOPMENT`
- `FIREBREAK_DATABASE_URL_STAGING`
- `FIREBREAK_DATABASE_URL_PRODUCTION`

### `/builder`

- `FIREBREAK_DATABASE_URL_DEVELOPMENT`
- `FIREBREAK_DATABASE_URL_STAGING`
- `FIREBREAK_DATABASE_URL_PRODUCTION`
- `FIREBREAK_ATTIC_ENDPOINT_DEVELOPMENT`
- `FIREBREAK_ATTIC_ENDPOINT_STAGING`
- `FIREBREAK_ATTIC_ENDPOINT_PRODUCTION`
- `FIREBREAK_ATTIC_TOKEN_DEVELOPMENT`
- `FIREBREAK_ATTIC_TOKEN_STAGING`
- `FIREBREAK_ATTIC_TOKEN_PRODUCTION`

Values for Attic endpoints:

- `https://cache.development.firebreak.sh`
- `https://cache.staging.firebreak.sh`
- `https://cache.firebreak.sh`

### `/shared`

- `FIREBREAK_ZITADEL_ISSUER`
- `FIREBREAK_ZITADEL_OIDC_DISCOVERY_URL`
- `FIREBREAK_ZITADEL_JWKS_URL`
- `FIREBREAK_ZITADEL_CLIENT_ID`

### `/attic`

- `ATTIC_SERVER_DATABASE_URL_DEVELOPMENT`
- `ATTIC_SERVER_DATABASE_URL_STAGING`
- `ATTIC_SERVER_DATABASE_URL_PRODUCTION`
- `AWS_ACCESS_KEY_ID`
- `AWS_SECRET_ACCESS_KEY`
- `ATTIC_SERVER_TOKEN_RS256_SECRET_BASE64`

Do not do this:

- do not rename these secret keys
- do not store multiline key material in an unsafe format if file delivery is safer
- do not introduce an Infisical SDK dependency into Firebreak product code

Hand back:

- confirmation that all listed secrets exist
- the exact folder and key names used

## Step 9: Configure DNS and TLS

URLs:

- DNS records: https://developers.cloudflare.com/dns/manage-dns-records/how-to/create-dns-records/
- Edge certificates: https://developers.cloudflare.com/ssl/edge-certificates/additional-options/

Create exactly these public DNS records:

- `registry.development.firebreak.sh`
- `registry.staging.firebreak.sh`
- `registry.firebreak.sh`
- `cache.development.firebreak.sh`
- `cache.staging.firebreak.sh`
- `cache.firebreak.sh`

Then do this:

1. Enable TLS for all six public hostnames.
2. Do not create separate internal builder DNS names in the first hosted iteration unless engineering explicitly asks for them later.

Hand back:

- confirmation that all six DNS records exist
- confirmation that TLS is active for all six hostnames

## Step 10: Hand back the bootstrap outputs

Return one clean bootstrap record to engineering containing:

### Identity

- Zitadel instance URL
- issuer URL
- OIDC discovery URL
- JWKS URL
- Firebreak CLI client ID
- device authorization endpoint
- token endpoint

### Databases

- Neon project ID for `registry`
- Neon project ID for `cache`
- connection strings for all `registry` branches
- connection strings for all `cache` branches

### Secrets

- Infisical organization ID or name
- Infisical project ID or name
- machine identity names
- machine identity access method

### Cache and storage

- Cloudflare account ID
- R2 bucket names
- Attic endpoint URL
- Attic cache names
- Attic public keys
- Attic token references

### DNS

- confirmation that all six public hostnames exist
- confirmation that TLS is active

## Final checklist

- vendor accounts created
- billing enabled
- admins assigned
- MFA enabled
- Neon `registry` project created
- Neon `cache` project created
- Zitadel organization and project created
- Firebreak CLI application created in Zitadel
- JWT validation mode locked to discovery + JWKS
- Infisical organization, project, environments, folders, and machine identities created
- R2 buckets created and kept private
- Attic deployed monolithically
- Attic connected to Neon and R2
- Attic caches created
- only `firebreak` marked public
- all required secrets stored in Infisical
- DNS records created
- TLS enabled
- bootstrap record handed back to engineering

## Future automation rule

If we automate this later, the automation must call real vendor APIs and create real resources.

It must not generate prose, templates, or fake helper output.

## Related documents

- [../../../engineering/ARCHITECTURE.md](../../../engineering/ARCHITECTURE.md)
- [../../../engineering/OPS_ARCHITECTURE.md](../../../engineering/OPS_ARCHITECTURE.md)
- [../../../engineering/SECRETS.md](../../../engineering/SECRETS.md)
- [../README.md](../README.md)
- [../../builder/README.md](../../builder/README.md)
