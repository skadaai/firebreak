# Registry Product

This product is being rebuilt as a Bun-first TypeScript service.

Current direction:

- Bun runtime only
- Elysia for the HTTP surface
- Effect for configuration validation and startup wiring
- Attic-backed distribution model
- fail-fast replacement of the earlier file-backed Node implementation

Current commands:

- `firebreak-registry doctor`
- `firebreak-registry prepare-publication <path> --version <version> --repository-url <https-url> --commit <commit> --system <system> --host-system <system>`
- `firebreak-registry serve`

Local development:

```sh
cd products/registry
bun install
bun test
bun run src/main.ts doctor
bun run src/main.ts prepare-publication ../../external/agent-orchestrator --version 0.1.0 --repository-url https://github.com/ComposioHQ/agent-orchestrator --commit abc123def456 --system x86_64-linux --host-system x86_64-linux
bun run src/main.ts serve
```

Current scope of the rebuilt slice:

- typed runtime configuration
- health and metadata routes
- strict package-root publication preparation
- deterministic source-closure resolution and digest generation
- explicit CLI command parsing
- Bun-native tests

Old registry publication and file-state plumbing were intentionally removed instead of being carried forward.

Manual hosted setup guidance lives in:

- [guides/hosted-devops-bootstrap.md](./guides/hosted-devops-bootstrap.md)
