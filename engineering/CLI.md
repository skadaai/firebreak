# Public CLI

Firebreak's public CLI is the product surface.

The runner, launcher, registry, and builder exist to support that surface.

If a routine user workflow requires understanding builder records, release-record files, namespace keys, or state-root plumbing, the UX is still too low-level.

## Public mental model

The public CLI should teach only three core nouns:

- `path`: a local package root such as `./community/agent-orchestrator`
- `package`: a published canonical identity such as `community/agent-orchestrator`
- `release`: an exact published version such as `community/agent-orchestrator@0.1.0`

Everything else is implementation detail unless the user explicitly asks for debugging or operator behavior.

## Canonical public commands

The intended public command set is:

- `firebreak login`
- `firebreak logout`
- `firebreak build <path>`
- `firebreak publish <path>`
- `firebreak publish-status <submission-id>`
- `firebreak search <term>`
- `firebreak run <package>`
- `firebreak inspect <package>`
- `firebreak versions <package>`

These commands are the expected human-facing porcelain.

## Intended user journeys

### Publisher

```sh
firebreak login
firebreak publish ./community/agent-orchestrator
```

Current implemented author-debugging slice:

```sh
firebreak build ./community/agent-orchestrator --version 0.1.0
```

For Git-backed local package roots, `firebreak build <path>` can now derive repository URL, commit, and a local development version automatically when those flags are omitted. `firebreak publish <path>` now has two concrete execution paths: local state-root publishing still performs the build locally for development, while hosted publishing submits metadata plus a source bundle, creates a persisted build submission, and waits on registry-tracked submission state while a separate builder worker performs the trusted build. `firebreak publish-status <submission-id>`, `firebreak versions`, `firebreak inspect`, and `firebreak run scope/name` resolve against persisted registry state.

`firebreak login` is now part of that hosted path as well. The launcher reads Zitadel login metadata from the registry, runs device authorization, stores the resulting session under launcher state, refreshes expired access tokens automatically, and reuses that session for `whoami`, hosted `publish`, and `publish-status` unless `FIREBREAK_AUTH_TOKEN` is set explicitly.

### Consumer

```sh
firebreak search orchestrator
firebreak run community/agent-orchestrator
```

### Exact release

```sh
firebreak versions community/agent-orchestrator
firebreak run community/agent-orchestrator@0.1.0
```

### Inspection

```sh
firebreak inspect community/agent-orchestrator
firebreak inspect community/agent-orchestrator@0.1.0
```

## UX rules

- Keep the public command set intentionally small.
- Treat `firebreak publish <path>` as the main author workflow.
- Treat `firebreak search <term>` and `firebreak run <package>` as the main consumer workflow.
- Keep routine key management out of the normal user path.
- Keep error messages short, actionable, and phrased in user-facing concepts.
- Keep package-root metadata user-authored and generated publish-manifest details implementation-owned by default.

## Plumbing versus porcelain

The following product CLIs are useful, but they are plumbing:

- `firebreak-registry`
- `firebreak-builder`

They are appropriate for:

- operator workflows
- local debugging
- bringing up infrastructure before the public UX is collapsed

They are not the intended normal user journey.

The same rule applies to the chosen binary-cache substrate.

- Attic is part of the distribution path, not part of the normal human-facing command set.
- users should not need to reason about NARs, narinfo, cache names, or Attic endpoints to publish or run a package
- if those concepts leak into the default workflow, the public CLI is still exposing implementation detail instead of product UX

## Package-root metadata

The package root should own:

- `firebreak.nix`
- `firebreak.package.json`

The public author workflow should not require users to hand-author generated publish-manifest details as a routine step.

## Architecture implication

The public CLI is a cross-product contract.

- the launcher owns the human-facing entrypoint behavior
- the runner owns runtime launch behavior
- the registry owns publication, discovery, and package metadata surfaces
- the builder owns trusted build, validation, and release work
- Attic-backed binary distribution remains an internal supporting layer behind those products

Each product should be judged by how well it serves the public CLI rather than by how visible its internals are.
