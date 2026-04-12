# Firebreak Monorepo

This repository is a multi-product Firebreak monorepo.

Current product boundaries:

- `products/runner/`: the Firebreak runner, local and cloud runtime surfaces, VM modules, and runner-specific guides and specs
- `products/launcher-npm/`: thin npm-distributed launcher for `firebreak`
- `products/registry/`: reserved home for the package registry product
- `products/builder/`: reserved home for the trusted builder product
- `platform/contracts/`: reserved home for shared package, publication, and build contracts
- `org-specs/`: cross-product specs shared across runner, launcher, registry, and builder

## Current Product

The implemented products today are the runner and the npm launcher.

Start with:

- [products/runner/README.md](./products/runner/README.md)
- [products/launcher-npm/README.md](./products/launcher-npm/README.md)
- [products/runner/engineering/ARCHITECTURE.md](./products/runner/engineering/ARCHITECTURE.md)
- [engineering/TERMINOLOGY.md](./engineering/TERMINOLOGY.md)

From the repository root, run runner packages with installables under `./products/runner#...`.

Examples:

```sh
nix --accept-flake-config --extra-experimental-features 'nix-command flakes' run ./products/runner#firebreak-codex
nix --accept-flake-config --extra-experimental-features 'nix-command flakes' run ./products/runner#firebreak
nix --accept-flake-config --extra-experimental-features 'nix-command flakes' flake check ./products/runner
```

## Repository Docs

- [engineering/ARCHITECTURE.md](./engineering/ARCHITECTURE.md): monorepo structure and product boundaries
- [AGENTS.md](./AGENTS.md): repository guidelines and contributor instructions
- [org-specs/](./org-specs): cross-product specs
