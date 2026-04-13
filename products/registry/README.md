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
- source-bundle publication as `source-bundle.tar.gz` per released version
- local release synthesis from prepared publication plus local builder output
- hosted trusted-build publication from prepared metadata plus source bundle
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
- current dev adapter uses `FIREBREAK_REGISTRY_AUTH_MODE=dev-static-token`
- `FIREBREAK_REGISTRY_DEV_TOKENS_JSON` defines temporary bearer tokens and subject identity
- `FIREBREAK_REGISTRY_RESERVED_NAMESPACES_JSON` seeds reserved namespaces such as `community`
- `FIREBREAK_REGISTRY_BUILDER_COMMAND_JSON` can override the trusted builder command in hosted environments and tests
- `FIREBREAK_REGISTRY_COMMUNITY_FIREBREAK_INPUT_REF` can override the temporary Firebreak input used for `community/*` packages
- `GET /v1/whoami` returns the authenticated subject plus publishable namespaces

Hosted release flow:

- client submits prepared publication metadata through `POST /v1/publications`
- client uploads the declared source closure and target system through `POST /v1/releases/trusted-build`
- the registry invokes the trusted builder itself
- end users no longer upload client-built release artifacts on the hosted path

Old registry publication and file-state plumbing were intentionally removed instead of being carried forward.

Manual hosted setup guidance lives in:

- [guides/hosted-devops-bootstrap.md](./guides/hosted-devops-bootstrap.md)
