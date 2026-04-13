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
- local release synthesis from prepared publication plus local builder output
- release catalog, version listing, and inspect queries over the SQLite registry state
- deterministic source-closure resolution and digest generation
- explicit CLI command parsing
- Bun-native tests

Old registry publication and file-state plumbing were intentionally removed instead of being carried forward.

Manual hosted setup guidance lives in:

- [guides/hosted-devops-bootstrap.md](./guides/hosted-devops-bootstrap.md)
