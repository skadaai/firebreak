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
- `firebreak-builder plan-build <scope/name@version> --target-system <system> --host-system <system>`

Local development:

```sh
cd products/builder
bun install
bun test
bun run src/main.ts doctor
bun run src/main.ts build-local ./prepared-publication.json --target-system x86_64-linux
bun run src/main.ts plan-build firebreak/example@0.1.0 --target-system x86_64-linux --host-system aarch64-darwin
```

Current scope of the rebuilt slice:

- typed command parsing
- exact release-reference validation
- explicit Attic-backed build-plan generation
- prepared-publication decoding shared with the registry slice
- local Nix build execution with explicit `json-format 3` path-info parsing
- local builds are fail-fast and current-host-only; cross-system local builds are rejected
- Bun-native tests

Old record-writing and file-state plumbing were intentionally removed instead of being carried forward.

Manual hosted setup guidance shared with the registry product lives in:

- [../registry/guides/hosted-devops-bootstrap.md](../registry/guides/hosted-devops-bootstrap.md)
