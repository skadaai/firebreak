# Registry Product

This product is being rebuilt as a Bun-first TypeScript service.

Current direction:

- Bun runtime only
- Elysia for the HTTP surface
- Effect for configuration validation and startup wiring
- Attic-backed distribution model
- SQLite-backed local metadata persistence under the registry state root
- fail-fast replacement of the earlier file-backed Node implementation

Current commands:

- `firebreak-registry doctor`
- `firebreak-registry prepare-publication <path> --version <version> --repository-url <https-url> --commit <commit> --system <system> --host-system <system>`
- `firebreak-registry submit-publication <prepared-publication.json> --author <author> --author-key-id <key-id> --author-signature <signature>`
- `firebreak-registry record-build <build-record.json>`
- `firebreak-registry record-validation <validation-record.json>`
- `firebreak-registry record-release <release-record.json>`
- `firebreak-registry record-namespace <namespace-record.json>`
- `firebreak-registry bundle-publication-source <prepared-publication.json> <output.tar.gz>`
- `firebreak-registry publish-local-release <prepared-publication.json> <build-result.json>`
- `firebreak-registry catalog-releases [scope/name|scope/name@version]`
- `firebreak-registry versions <scope/name>`
- `firebreak-registry inspect <scope/name|scope/name@version>`
- `firebreak-registry build-submission <submission-id>`
- `firebreak-registry serve`

Local development:

```sh
cd products/registry
bun install
bun test
bun run src/main.ts doctor
bun run src/main.ts prepare-publication ../../community/agent-orchestrator --version 0.1.0 --repository-url https://github.com/ComposioHQ/agent-orchestrator --commit abc123def456 --system x86_64-linux --host-system x86_64-linux
bun run src/main.ts serve
```

Current scope of the rebuilt slice:

- typed runtime configuration
- health and metadata routes
- strict package-root publication preparation
- SQLite-backed persistence for prepared publications, build records, validation records, and release records
- SQLite-backed persistence for build-submission records
- source-bundle publication as `source-bundle.tar.gz` per released version
- local release synthesis from prepared publication plus local builder output
- hosted build-submission creation, claiming, and completion
- release catalog, version listing, and inspect queries over the SQLite registry state
- hosted HTTP catalog, inspect, version, source-bundle, and publication endpoints
- hosted auth boundary with a narrow provider interface and a dev static-token adapter
- namespace ownership records with reserved namespace seeding and hosted publish authorization
- deterministic source-closure resolution and digest generation
- explicit CLI command parsing
- Bun-native tests

Release resolution model:

- published releases do not store machine-local `path:` launch refs
- the registry stores the declared source closure as a tarball
- catalog and inspect responses resolve that tarball into a flake ref at query time
- local CLI reads resolve to `tarball+file://...`
- hosted HTTP reads resolve to `tarball+https://...`

Hosted auth model:

- public reads stay anonymous by default
- hosted writes require configured registry auth
- supported hosted auth modes are `dev-static-token` and `zitadel`
- `FIREBREAK_REGISTRY_DEV_TOKENS_JSON` defines temporary bearer tokens and subject identity
- `FIREBREAK_ZITADEL_ISSUER`, `FIREBREAK_ZITADEL_PROJECT_ID`, `FIREBREAK_ZITADEL_INTROSPECTION_CLIENT_ID`, and `FIREBREAK_ZITADEL_INTROSPECTION_CLIENT_SECRET` enable Zitadel-backed bearer-token validation
- `FIREBREAK_ZITADEL_CLI_CLIENT_ID` lets the registry publish launcher login metadata through `GET /v1/meta`
- the Zitadel adapter introspects opaque bearer tokens and maps only subject id, resource-owner org id, and project roles into Firebreak subject state
- `FIREBREAK_REGISTRY_RESERVED_NAMESPACES_JSON` seeds reserved namespaces such as `community`
- `GET /v1/whoami` returns the authenticated subject plus publishable namespaces
- builder workers authenticate separately with a service-account subject carrying the `builder` role

Hosted release flow:

- client submits prepared publication metadata through `POST /v1/publications`
- client uploads the declared source closure and target system through `POST /v1/build-submissions`
- the registry persists a build submission instead of invoking the builder inline
- builder workers claim pending work through `POST /v1/build-submissions/claim-next`
- builder workers report success or failure through `POST /v1/build-submissions/:id/complete`
- end users read submission state through `GET /v1/build-submissions/:id`

Old registry publication and file-state plumbing were intentionally removed instead of being carried forward.

Manual hosted setup guidance lives in:

- [guides/hosted-devops-bootstrap.md](./guides/hosted-devops-bootstrap.md)
