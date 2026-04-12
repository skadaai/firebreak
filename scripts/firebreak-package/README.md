# Firebreak Package Workflow Scripts

These scripts provide a reusable local workflow for package publication trials.

They are package-root-centric:

- `external/agent-orchestrator`
- `external/vibe-kanban`

Each package root owns its own:

- `firebreak.nix`
- `firebreak.package.json`
- generated `firebreak.publish.json`

Available scripts:

- `init-keys.sh`: create reusable author and Firebreak signing keypairs
- `init-state.sh`: initialize a file-backed registry state root and namespace
- `write-publish-manifest.sh`: generate `firebreak.publish.json` from package metadata and current Git provenance
- `publish.sh`: publish one package version into the registry state root
- `release.sh`: build, validate, and gate a release for the current host system
- `trial-flow.sh`: compose the full local trial flow from the smaller scripts
