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

Keep runner behavior, trusted build orchestration, and cache publication outside this product.
