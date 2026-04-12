# Registry Product

This directory contains the Firebreak registry product.

Current responsibilities:

- namespace ownership records
- public package publication intake
- source-closure capture and provenance records
- package and version inspection against a file-backed registry state root

Current CLI:

- `firebreak-registry init`
- `firebreak-registry create-namespace`
- `firebreak-registry publish`
- `firebreak-registry inspect`
- `firebreak-registry list`
- `firebreak-registry resolve`
- `firebreak-registry yank`

Minimal local flow:

1. `firebreak-registry init --state-root <state>`
2. `firebreak-registry create-namespace --state-root <state> --namespace firebreak --owner <owner> --public-key <pubkey>`
3. `firebreak-registry publish --state-root <state> --package-root <pkg> --author <owner> --signing-key <privkey> --signing-key-id <id>`
4. `firebreak-registry inspect --state-root <state> firebreak/codex@1.2.3`
5. `firebreak-registry resolve --state-root <state> firebreak/codex`

Keep runner behavior, trusted build orchestration, and cache publication outside this product.
