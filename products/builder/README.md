# Builder Product

This product is being rebuilt as a Bun-first TypeScript control plane.

Current direction:

- Bun runtime only
- Effect for input validation and command wiring
- Attic as the only supported public cache target
- explicit build planning before remote execution work is reintroduced
- fail-fast replacement of the earlier file-backed Node implementation

Current commands:

- `firebreak-builder doctor`
- `firebreak-builder build-local <prepared-publication.json> --target-system <system> [--firebreak-input-ref <ref>]`
- `firebreak-builder build-source-bundle <prepared-publication.json> <source-bundle.tar.gz> --target-system <system> [--firebreak-input-ref <ref>]`
- `firebreak-builder work --registry-url <url> [--once] [--poll-interval-ms <ms>]`
- `firebreak-builder plan-build <scope/name@version> --target-system <system> --host-system <system>`

Local development:

```sh
cd products/builder
bun install
bun test
bun run src/main.ts doctor
bun run src/main.ts build-local ./prepared-publication.json --target-system x86_64-linux
bun run src/main.ts build-source-bundle ./prepared-publication.json ./source-bundle.tar.gz --target-system x86_64-linux
bun run src/main.ts work --registry-url http://127.0.0.1:3100 --once
bun run src/main.ts plan-build firebreak/example@0.1.0 --target-system x86_64-linux --host-system aarch64-darwin
```

Current scope of the rebuilt slice:

- typed command parsing
- exact release-reference validation
- explicit Attic-backed build-plan generation
- prepared-publication decoding shared with the registry slice
- local Nix build execution with explicit `json-format 3` path-info parsing
- optional Attic publication after successful builds with isolated ephemeral `attic login`
- trusted source-bundle builds for hosted registry publication
- registry-backed worker mode for claiming and completing persisted build submissions
- local builds are fail-fast and current-host-only; cross-system local builds are rejected
- Bun-native tests

Worker controls:

- `FIREBREAK_BUILDER_REGISTRY_TOKEN`
- optional `FIREBREAK_BUILDER_COMMUNITY_FIREBREAK_INPUT_REF`

The worker polls the registry for pending submissions, downloads the stored source bundle, performs the trusted build locally, optionally pushes build outputs to Attic, and reports success or failure back to the registry.

Attic publication controls:

- `FIREBREAK_BUILDER_ATTIC_SERVER_URL`
- `FIREBREAK_BUILDER_ATTIC_CACHE`
- `FIREBREAK_BUILDER_ATTIC_TOKEN`
- optional `FIREBREAK_BUILDER_ATTIC_SERVER_NAME`

If those variables are unset, the builder records cache publication as `skipped`. If they are set, the builder logs into Attic with an isolated temporary client config, pushes the build outputs, and records cache publication as `published`.

Old record-writing and file-state plumbing were intentionally removed instead of being carried forward.

Manual hosted setup guidance shared with the registry product lives in:

- [../registry/guides/hosted-devops-bootstrap.md](../registry/guides/hosted-devops-bootstrap.md)
