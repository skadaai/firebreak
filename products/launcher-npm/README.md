# Firebreak NPM Launcher

This product contains the thin npm-distributed launcher for `firebreak`.

It deliberately stays small:

- `bin/` contains the Node entrypoint
- `modules/base/host` and `share/public-workloads.json` are symlinked to the runner product in source
- npm publishing resolves those symlinks into real files in a temporary staging directory before upload

This product is not the Firebreak runtime. The runtime lives in `products/runner`.
