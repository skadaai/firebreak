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
- `npx firebreak publish-status <submission-id>`
- `npx firebreak login`
- `npx firebreak logout`
- `npx firebreak whoami`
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
- performs the same local build path as `firebreak build` only when publishing to a local `FIREBREAK_REGISTRY_STATE_ROOT`
- packs the declared source closure into a registry source bundle
- creates a hosted build submission when publishing through `FIREBREAK_REGISTRY_URL`
- waits on persisted hosted build-submission state instead of holding one inline build request open
- publishes a release when the declared system matrix is satisfied
- requires hosted auth for writes through `FIREBREAK_REGISTRY_URL`
- currently supports Linux hosts only and only for the current host system

Current registry-backed read behavior:

- `firebreak versions <scope/name>` reads published versions from `FIREBREAK_REGISTRY_URL` or `FIREBREAK_REGISTRY_STATE_ROOT`
- `firebreak inspect <scope/name|scope/name@version>` inspects persisted package, publication, and release metadata
- `firebreak publish-status <submission-id>` reads persisted build-submission state from `FIREBREAK_REGISTRY_URL` or `FIREBREAK_REGISTRY_STATE_ROOT`
- `firebreak whoami` reads the authenticated hosted registry identity and publishable namespaces from `FIREBREAK_REGISTRY_URL`
- `firebreak run scope/name` resolves released packages from registry catalog queries instead of scraping the old file layout
- published package runs resolve to registry-backed flake tarballs rather than local source snapshots

If `FIREBREAK_REGISTRY_URL` points at a running registry service, the launcher consumes published package metadata and source bundles over HTTP.

Hosted auth behavior:

- `firebreak login` reads Zitadel login metadata from `GET /v1/meta`, runs the device-authorization flow, and stores the resulting session under `FIREBREAK_LAUNCHER_STATE_ROOT` or the default XDG state root
- `firebreak logout` removes the stored session for the current `FIREBREAK_REGISTRY_URL`
- `firebreak whoami`, hosted `firebreak publish`, and `firebreak publish-status` reuse the stored session automatically
- expired stored access tokens are refreshed automatically with the stored refresh token before hosted auth commands fail
- `FIREBREAK_AUTH_TOKEN` still overrides stored session state when it is set explicitly

If `FIREBREAK_REGISTRY_STATE_ROOT` points at a registry state root with released packages, the launcher can also resolve those packages directly for local development without needing a separate service process.
