---
status: draft
last_updated: 2026-04-13
---

# 001 Package Reference And Resolution

## Problem

Firebreak is moving from a small in-tree workload catalog toward a package ecosystem.

That requires one public reference grammar that is:

- simple enough for end users to remember
- explicit enough to avoid ambiguity and dependency confusion
- compatible with Firebreak's package, workload, and artifact model
- usable across the runner, registry, builder, and future lockfile surfaces

The current repository mostly resolves in-tree workload names and Nix installables.
That is not a sufficient public contract for a registry-backed ecosystem.

## Goals

- define one canonical public package reference grammar for Firebreak
- make `scope/name` the canonical registry package identity
- keep VCS and local-path sources available through the same CLI surface
- forbid bare names and ambiguous resolution
- keep the public grammar compatible with immutable version and digest locking
- preserve Firebreak's distinction between package identity and workload identity

## Non-goals

- supporting flat global package names
- supporting ambiguous shorthand that guesses between registry, VCS, and path sources
- exposing Nix indirect registry references as part of the public Firebreak grammar
- making package identity equal guest-artifact identity
- defining the full manifest schema in this changeset

## Direction

Firebreak should define one public package-reference contract that every product surface shares.

The package reference is the user-facing entry point.
It resolves to package metadata, source identity, workload identity, capability requirements, and build records.

The public source categories should be:

- registry package references
- explicit VCS references
- explicit local paths

Bare names should be forbidden.

## Product model

Firebreak should distinguish the following identities:

### Package identity

The package identity is the public registry identity.

Examples:

- `community/codex`
- `acme/internal-reviewer`

### Source identity

The source identity is the immutable source record for a package version.

It should include at minimum:

- repository URL
- commit
- package root
- source digest

### Workload identity

The workload identity is the runtime launch identity resolved from the package.

It should remain separate from the package reference because one package version may later expose multiple named workloads or modes.

### Build identity

The build identity is the per-system published output record.

It should include:

- package version
- source digest
- target system
- output digests
- validation status

## Reference grammar

The canonical registry grammar should be:

- `scope/name`
- `scope/name@version`
- `scope/name@version+digest` if a future textual combined form is adopted

The exact digest spelling may evolve, but the contract shall preserve a way to lock to an immutable digest in addition to the human version.

The canonical source categories should be:

- registry: `scope/name[@version]`
- VCS: explicit schemes such as `github:owner/repo`, `git+https://...`, or `git+ssh://...`
- local path: `./...`, `../...`, `/...`, or `path:...`

## Resolution rules

The public resolution order should be:

1. explicit local paths
2. explicit VCS sources
3. canonical Firebreak registry package references
4. otherwise fail

The system shall not guess from unsupported or ambiguous text.

## Namespace model

Firebreak should use mandatory namespaces.

- `community/*` is reserved for Firebreak-maintained shared package recipes for external projects
- package ownership shall be tied to a verified namespace owner
- bare aliases should not be publishable identities
- explicit source references such as `github:owner/repo` shall remain preferred when an upstream repository already ships a valid Firebreak package root
- a deprecated community package may point to a preferred replacement package or explicit source reference, but the system shall not silently rewrite explicit user input

Discovery surfaces may present curated suggestions, but those suggestions shall not become alternate canonical identities.

## Version model

Human-facing resolution should use semver or equivalent ordered version selectors.

Immutable resolution should include the source digest and the resolved build record.

Semver is the human version.
The source digest is the immutable truth.

## Locking model

When a user resolves a floating selector, the system should record:

- canonical package identity
- resolved version
- source digest
- selected workload identity
- target-system build identity

## Requirements

- Firebreak shall define `scope/name` as the canonical public registry package identity.
- Firebreak shall forbid bare public package names.
- Firebreak shall support explicit local-path and explicit VCS source references through the same public CLI surface as registry package references.
- When a reference is syntactically an explicit local path, the system shall resolve it as a local path and shall not reinterpret it as a registry package.
- When a reference is syntactically an explicit VCS source, the system shall resolve it as a VCS source and shall not reinterpret it as a registry package.
- When a reference matches the canonical `scope/name` package grammar, the system shall resolve it as a Firebreak registry package reference.
- If a reference is ambiguous, unsupported, or malformed, then the system shall fail with a diagnosable error instead of guessing.
- Firebreak shall keep package identity separate from workload identity.
- Firebreak shall keep package identity separate from build identity.
- Firebreak shall preserve a way to resolve by ordered human version and to lock by immutable digest.
- Firebreak shall reserve `community/*` for Firebreak-maintained shared packages.
- Firebreak shall tie namespace publication rights to verified ownership.
- Firebreak shall prefer explicit local-path and explicit VCS source references over registry package references.
- When a community package is deprecated in favor of an upstream publisher or explicit source reference, the system shall keep explicit references exact and expose the replacement as metadata rather than silently rewriting the requested reference.

## Acceptance criteria

- `firebreak run community/codex` resolves as a registry package reference.
- `firebreak run github:firebreak-labs/example` resolves as an explicit VCS source.
- `firebreak run ./examples/reviewer` resolves as an explicit local path.
- `firebreak run codex` fails clearly because bare names are forbidden.
- lock records can capture an exact resolved version, source digest, and per-system build identity.

## Dependencies and risks

### Dependencies

- [../../products/runner/specs/022-artifact-first-multi-host-runtime/SPEC.md](../../products/runner/specs/022-artifact-first-multi-host-runtime/SPEC.md)
- [../../products/runner/specs/023-composable-workload-manifests/SPEC.md](../../products/runner/specs/023-composable-workload-manifests/SPEC.md)
- [../../engineering/TERMINOLOGY.md](../../engineering/TERMINOLOGY.md)

### Risks

- if Firebreak allows flat names, the ecosystem will inherit avoidable namespace and trust problems
- if Firebreak exposes too many source shorthands, the public grammar will become harder to reason about than the package ecosystem it is meant to simplify
- if package identity and workload identity blur together, later manifest evolution will become harder without breaking the public contract
