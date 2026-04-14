---
status: draft
last_updated: 2026-04-13
---

# 005 Public CLI Experience

## Problem

Firebreak now has the beginnings of a registry, a trusted builder, a launcher, and a runner.

Those systems are necessary, but they are not the product from a user's perspective.

If Firebreak exposes registry records, builder state, signing keys, state-root wiring, and release gating as the normal user workflow, the system will remain operator-grade scaffolding rather than a usable package ecosystem.

The public CLI must become the primary contract.

## Goals

- define the canonical human-facing Firebreak CLI
- make the default user workflow package-oriented rather than plumbing-oriented
- keep the public command set small and memorable
- separate user-facing commands from internal operator commands
- make publishing feel like one coherent workflow rather than many low-level steps
- keep the public UX compatible with Firebreak's source-first trust model

## Non-goals

- specifying every internal implementation detail of registry or builder products
- exposing builder records, source closures, or signature mechanics as normal user concepts
- replacing the package-reference, publication, or multi-arch contracts from earlier cross-product specs
- committing to every future advanced command in this changeset

## Direction

Firebreak should define one small public CLI surface and make the lower-level registry and builder products serve that surface.

The public UX should optimize for:

- understanding package identity quickly
- publishing a package from a local path
- discovering published packages
- running a published package
- inspecting trust and release state

The public UX should not require users to manually orchestrate internal products for routine tasks.
It should also hide Attic, NAR, and public-cache mechanics from the normal workflow.

## Public mental model

The public CLI should expose three core nouns:

### Path

A local package source root such as:

- `./community/agent-orchestrator`

### Package

A published canonical identity such as:

- `community/agent-orchestrator`

### Release

An exact published version such as:

- `community/agent-orchestrator@0.1.0`

The public UX should not require routine users to think in terms of:

- source-closure records
- builder state
- release-record files
- namespace-key management
- guest-artifact records

## Canonical public commands

The canonical user-facing command set should be:

- `firebreak login`
- `firebreak logout`
- `firebreak build <path>`
- `firebreak publish <path>`
- `firebreak search <term>`
- `firebreak run <package>`
- `firebreak inspect <package>`
- `firebreak versions <package>`

This set is intentionally small.

## Default user flows

### Publisher flow

The intended publisher flow should be:

1. `firebreak login`
2. `firebreak publish ./path`

The publish command should internally handle:

- package validation
- source capture
- provenance creation
- trusted build submission
- required validation
- release gating
- Attic-backed public artifact publication

### Consumer flow

The intended consumer flow should be:

1. `firebreak search <term>`
2. `firebreak run scope/name`

### Exact-release flow

The intended exact-release flow should be:

1. `firebreak versions scope/name`
2. `firebreak run scope/name@version`

### Inspection flow

The intended inspection flow should be:

1. `firebreak inspect scope/name`
2. `firebreak inspect scope/name@version`

## User-facing command semantics

### `firebreak login`

This command should authenticate the current user for publication and private registry operations.

The default path should not require manual PEM key management.

### `firebreak build <path>`

This command should validate and build a package locally without publishing it.

It should be the default debugging command for package authors.

### `firebreak publish <path>`

This command should be the main publication workflow.

It should feel transactional from the user's perspective.

It should not require routine users to manually invoke registry and builder subproducts.

### `firebreak search <term>`

This command should search released public packages and workloads.

### `firebreak run <package>`

This command should resolve the latest stable release by default and run an exact release when the user provides one.

### `firebreak inspect <package>`

This command should expose package metadata, provenance, release state, supported systems, and trust-relevant summaries.

### `firebreak versions <package>`

This command should list known versions in a simple, scriptable form.

## Public defaults

The package root should own:

- `firebreak.nix`
- `firebreak.package.json`

`firebreak.package.json` should be the public author-facing metadata file for publication intent.

Generated publish-manifest details should remain an implementation detail unless a debugging mode asks for them explicitly.

## Public flags

The first public CLI should stay intentionally small.

The expected early flags are:

- `firebreak build <path> --system <system> --json`
- `firebreak publish <path> --version <version> --channel <stable|preview> --wait --json`
- `firebreak run <package> --shell --worker-mode ...`
- `firebreak inspect <package> --json`

Advanced builder and registry controls should remain internal unless they prove to have broad user value.

## Error model

Public errors should be:

- short
- specific
- single-cause
- actionable

Examples:

- `missing firebreak.package.json in ./community/agent-orchestrator`
- `package community/agent-orchestrator is not released`
- `publish requires login; run firebreak login`
- `unsupported host: x86_64-darwin`

Public errors should avoid forcing users to understand internal record names or implementation layers.
They should also avoid requiring users to understand Attic or Nix cache internals during normal workflows.

## Product boundary implications

The public CLI is a cross-product contract.

That means:

- the launcher implements the public entrypoint behavior
- the runner implements run-oriented runtime behavior
- the registry supports publication, search, and inspection
- the builder supports trusted build and validation work
- operator-grade registry and builder CLIs remain valid, but they are not the normal user path

## Requirements

- Firebreak shall define one canonical public CLI surface above the runner, launcher, registry, and builder products.
- Firebreak shall keep the public command set intentionally small.
- Firebreak shall treat `login`, `build`, `publish`, `search`, `run`, `inspect`, and `versions` as the core public commands.
- Firebreak shall optimize the normal publisher workflow around `firebreak publish <path>`.
- Firebreak shall optimize the normal consumer workflow around `firebreak search <term>` and `firebreak run <package>`.
- Firebreak shall keep package authors focused on package roots, package IDs, and release versions rather than internal registry and builder records.
- Firebreak shall keep routine key-management and internal signing mechanics out of the default user workflow.
- Firebreak shall keep operator-grade registry and builder commands separate from the normal user path.
- Firebreak shall keep Attic, NAR, and public-cache plumbing out of the normal user path.
- Firebreak shall make public errors concise, actionable, and expressed in user-facing concepts.
- Firebreak shall keep package-root metadata user-authored and generated publish-manifest details implementation-owned by default.
- When a requested package release is deprecated, the public CLI shall preserve the explicit requested reference and present the preferred replacement as a warning rather than silently rewriting it.

## Acceptance criteria

- a new publisher can understand the intended happy path as `firebreak login` then `firebreak publish ./path`
- a new consumer can understand the intended happy path as `firebreak search <term>` then `firebreak run scope/name`
- the public documentation describes package paths, package IDs, and releases as the main user concepts
- operator-grade registry and builder commands are documented as plumbing rather than as the normal user workflow
- future implementation work can be judged against this UX contract instead of expanding low-level command ceremony

## Dependencies and risks

### Dependencies

- [../001-package-reference-and-resolution/SPEC.md](../001-package-reference-and-resolution/SPEC.md)
- [../002-publication-and-provenance/SPEC.md](../002-publication-and-provenance/SPEC.md)
- [../003-registry-build-and-multi-arch-validation/SPEC.md](../003-registry-build-and-multi-arch-validation/SPEC.md)
- [../004-monorepo-product-separation/SPEC.md](../004-monorepo-product-separation/SPEC.md)
- [../../engineering/ARCHITECTURE.md](../../engineering/ARCHITECTURE.md)
- [../../engineering/TERMINOLOGY.md](../../engineering/TERMINOLOGY.md)

### Risks

- if the public CLI is not frozen early, implementation plumbing will keep leaking into the user workflow
- if `publish` does not collapse lower-level steps, Firebreak will remain harder to adopt than necessary
- if operator commands are treated as normal user commands, the ecosystem UX will remain confusing even when the core capabilities are correct
