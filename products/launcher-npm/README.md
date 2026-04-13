# Firebreak NPM Launcher

This product contains the thin npm-distributed launcher for `firebreak`.

It deliberately stays small:

- `bin/` contains the Node entrypoint
- `modules/base/host` and `share/public-workloads.json` are symlinked to the runner product in source
- npm publishing resolves those symlinks into real files in a temporary staging directory before upload

This product is not the Firebreak runtime. The runtime lives in `products/runner`.

Current user-facing behavior:

- `npx firebreak build <path> [--version <version>] [--repository-url <https-url>] [--commit <commit>] [--system <system>]`
- `npx firebreak publish <path> [--version <version>] [--repository-url <https-url>] [--commit <commit>] [--system <system>]`
- `npx firebreak vms`
- `npx firebreak search <term>`
- `npx firebreak inspect <scope/name|scope/name@version>`
- `npx firebreak versions <scope/name>`
- `npx firebreak run <workload>`
- `npx firebreak run scope/name`

Current `build` behavior:

- prepares publication metadata through `products/registry`
- builds the declared package through `products/builder`
- derives Git repository URL and commit automatically when explicit flags are omitted
- derives a local development version automatically for Git-backed package roots when `--version` is omitted
- currently supports Linux hosts only and only for the current host system
- emits JSON build output

Current `publish` behavior:

- submits publication metadata either to `FIREBREAK_REGISTRY_URL` or to the local `FIREBREAK_REGISTRY_STATE_ROOT`
- performs the same local build path as `firebreak build`
- packs the declared source closure into a registry source bundle
- publishes a release when the declared system matrix is satisfied
- currently supports Linux hosts only and only for the current host system

Current registry-backed read behavior:

- `firebreak versions <scope/name>` reads published versions from `FIREBREAK_REGISTRY_URL` or `FIREBREAK_REGISTRY_STATE_ROOT`
- `firebreak inspect <scope/name|scope/name@version>` inspects persisted package, publication, and release metadata
- `firebreak run scope/name` resolves released packages from registry catalog queries instead of scraping the old file layout
- published package runs resolve to registry-backed flake tarballs rather than local source snapshots

If `FIREBREAK_REGISTRY_URL` points at a running registry service, the launcher consumes published package metadata and source bundles over HTTP.

If `FIREBREAK_REGISTRY_STATE_ROOT` points at a registry state root with released packages, the launcher can also resolve those packages directly for local development without needing a separate service process.
