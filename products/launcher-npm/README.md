# Firebreak NPM Launcher

This product contains the thin npm-distributed launcher for `firebreak`.

It deliberately stays small:

- `bin/` contains the Node entrypoint
- `modules/base/host` and `share/public-workloads.json` are symlinked to the runner product in source
- npm publishing resolves those symlinks into real files in a temporary staging directory before upload

This product is not the Firebreak runtime. The runtime lives in `products/runner`.

Current user-facing behavior:

- `npx firebreak vms`
- `npx firebreak search <term>`
- `npx firebreak run <workload>`
- `npx firebreak run scope/name`

If `FIREBREAK_REGISTRY_STATE_ROOT` points at a file-backed registry state root with released packages, the launcher merges those released package refs into the public workload catalog without requiring a separate runtime path.
