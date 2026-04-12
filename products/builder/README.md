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

Keep package publication intake, namespace governance, and runner launch behavior outside this product.
