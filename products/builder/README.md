# Builder Product

This directory contains the Firebreak builder product.

Current responsibilities:

- guest artifact records for published package versions
- per-version build and validation records
- stable release gating against the declared support matrix
- builder-facing inspection of recorded build state

Current CLI:

- `firebreak-builder record-guest-artifact`
- `firebreak-builder record-build`
- `firebreak-builder build-package`
- `firebreak-builder record-validation`
- `firebreak-builder gate-release`
- `firebreak-builder inspect`

Minimal local flow after publication:

1. `firebreak-builder build-package --state-root <state> --system x86_64-linux --signing-key <privkey> --signing-key-id <id> firebreak/codex@1.2.3`
2. `firebreak-builder record-validation --state-root <state> --host-system x86_64-linux --runtime-backend cloud-hypervisor --status passed firebreak/codex@1.2.3`
3. `firebreak-builder gate-release --state-root <state> firebreak/codex@1.2.3`
4. `firebreak-builder inspect --state-root <state> firebreak/codex@1.2.3`

Keep package publication intake, namespace governance, and runner launch behavior outside this product.
