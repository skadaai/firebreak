# Upstream Repositories

Use this file as the default map for `mcp__deepwiki__ask_question` when behavior is unclear.

## Core Runtime

| Technology | Upstream repo | Use for |
| --- | --- | --- |
| microvm.nix | `astro/microvm.nix` | runner behavior, MicroVM options, hypervisor integration; this is the repo indexed by the current DeepWiki CLI |
| Nix | `NixOS/nix` | flake semantics, store-path behavior, NAR/substituter semantics, CLI behavior |
| Nixpkgs / NixOS modules | `NixOS/nixpkgs` | package names, module options, service behavior |
| QEMU | `qemu/qemu` | hypervisor flags, device behavior, virtiofs/QMP details |
| systemd | `systemd/systemd` | unit ordering, service semantics, shutdown behavior |
| Cloud Hypervisor | `cloud-hypervisor/cloud-hypervisor` | local Linux backend capabilities, vsock, net device model |
| gvisor-tap-vsock | `containers/gvisor-tap-vsock` | candidate userspace VM networking facade for rootless local networking |
| RootlessKit | `rootless-containers/rootlesskit` | rootless container networking orchestration; contrast with VM networking needs |
| slirp4netns | `rootless-containers/slirp4netns` | rootless container user-mode networking; contrast with VM networking needs |

## Agent CLIs

| Technology | Upstream repo | Use for |
| --- | --- | --- |
| Codex CLI | `openai/codex` | install/runtime model, config behavior, CLI flags |
| Claude Code | `anthropics/claude-code` | install/runtime model, config behavior, CLI flags |

## Package / Execution Layer

| Technology | Upstream repo | Use for |
| --- | --- | --- |
| Bun | `oven-sh/bun` | `bunx`, cache/temp behavior, package execution, silent flags |

## Registry And Builder Stack

| Technology | Upstream repo | Use for |
| --- | --- | --- |
| Attic | `zhaofengli/attic` | Nix binary cache behavior, managed signing model, cache administration, storage backends |
| Infisical | `Infisical/infisical` | project/environment structure, machine identities, secret delivery, RBAC, audit logs, versioning, self-hosting and cloud behavior |
| PostgreSQL | `postgres/postgres` | SQL semantics, indexing behavior, transactional constraints, operational limits |
| Neon | `neondatabase/neon` | serverless Postgres architecture, branching behavior, operational model |
| Elysia | `elysiajs/elysia` | HTTP server behavior, middleware/plugins, typed request handling, Bun integration |
| Effect | `Effect-TS/effect` | effect runtime patterns, error typing, resource scopes, structured concurrency |
| Cloudflare Docs | `cloudflare/cloudflare-docs` | R2 behavior, object storage semantics, S3 compatibility details, platform limits |

## Usage Notes

- Prefer `ask_question` before guessing when repo behavior is unclear.
- Query the most specific upstream first.
- If the question spans layers, ask the most specific product or infrastructure repo first, then the lower-level runtime/tooling repo.
- For Firebreak registry and builder work, prefer asking Infisical, Attic, Elysia, Effect, Neon, or PostgreSQL before guessing platform behavior from memory.
- Fall back to web search only when the upstream repo is missing the needed answer or the question is not repo-centric.
