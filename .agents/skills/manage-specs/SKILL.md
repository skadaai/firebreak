---
name: manage-specs
description: Define and maintain repository specs as first-class artifacts. Use when needing to create, amend, review, or reorganize `SPEC.md`, `PLAN.md`, `STATUS.md`, `acceptance/*.feature`, or `acceptance/VALIDATION.md` files under `specs/`, product `specs/`, or `org-specs/`, and must follow the repository's spec-first lifecycle, EARS requirement style, Gherkin acceptance rules, numbering, sync rules, validation-guide rules, and spec-versus-plan-versus-status boundaries.
---

# Manage Specs

Treat specs as the durable contract for meaningful change.

Apply this skill whenever work changes the contract, scope, lifecycle, or acceptance shape of a tracked changeset.

## Core Model

- Begin substantial changes with a checked-in spec.
- Treat specs as first-class repository artifacts, not external documents.
- Write product-facing requirements in EARS where behavior matters.
- Add co-located Gherkin acceptance files for behavioral specs.
- Add or update co-located `acceptance/VALIDATION.md` guides before a spec is treated as complete, landed, or closed.
- Organize tracked changesets by scope, not by scattered concerns.
- Use specs to track morphology across change-under-definition, change-in-flight, change-landed, and change-still-evolving.
- Keep the spec path stable while a change moves from definition to implementation to lived reality.

Keep feature work trackable, maintainable, reviewable, and comparable against implemented behavior. Do not let the durable contract live only in chat, tickets, or ad hoc prose.

## Artifact Split

### `SPEC.md`

- Define the user and business problem.
- Define the intended behavior.
- Define scope and non-goals.
- Define requirements.
- Define acceptance criteria.
- Keep the contract as atemporal as practical.

Treat `SPEC.md` as the durable contract that says what must be true.

### `PLAN.md`

- Define implementation slices.
- Define sequencing.
- Define dependencies.
- Define validation work.
- Define current execution status and open questions.

Treat `PLAN.md` as the time-bound execution intent that says how the team intends to make the contract true.

### `STATUS.md`

- Record the current phase.
- Record what has landed.
- Record what remains open.
- Record which docs or code are authoritative right now.
- Record a dated history of meaningful turns in scope, implementation, or understanding.

Treat `STATUS.md` as the timeline for "now versus then". Do not use it as a tombstone that implies thought ends once something lands.

## Requirement Style

Write product-facing requirements in EARS forms when behavior matters.

Use constrained shapes such as:

- ubiquitous: `The system shall ...`
- event-driven: `When <event>, the system shall ...`
- state-driven: `While <state>, the system shall ...`
- optional feature: `Where <feature is enabled>, the system shall ...`
- unwanted behavior: `If <condition>, then the system shall ...`

Write requirements that are testable, unambiguous, easy to implement, and easy to verify.

## Location And Numbering

- Place tracked changesets under `./specs`.
- If a tracked change belongs to one product, place it in that product's `specs/` folder.
- If a tracked change belongs upstream of any single product, place it in `org-specs/`.
- Use zero-padded numeric prefixes for spec folders.
- Name folders like `001-environment-hardening` or `002-vm-bootstrap`.

Make progression visible at a glance and give each changeset a stable handle for discussion and retrieval.

## Lifecycle

### 1. Start With The Spec

- Do not begin substantial changes with code.
- Begin with a spec.
- If the change only refines an existing durable contract, amend that spec instead of creating a new one.

### 2. Add The Plan

- Add a colocated execution plan once the spec is good enough.

### 3. Keep Status Live

- Keep a small status file that captures current phase, landed shape, remaining work, authoritative sources, and a short dated history.

### 4. Keep A Stable Home While The Contract Evolves

- Keep the same spec path while the change moves from draft to implementation to lived reality.
- Keep the spec live after initial landing when the same contract is still evolving.
- Move a spec to `archived/` only when it is abandoned, invalidated, or superseded.

### 4a. Prefer Amending An Existing Spec When The Contract Is The Same

- Update the existing spec when the change refines, clarifies, or slightly extends the same durable contract.
- Create a new spec only when the work introduces a distinct durable contract, a distinct architectural decision, or a truly independent changeset.
- Do not create a new numbered spec just because the implementation slice is small or convenient to isolate.

### 4b. Require A Validation Guide Before Closure

- Before a spec is treated as complete, landed, or closed, create or update `acceptance/VALIDATION.md`.
- Use the `spec-validation-guides` skill to write that file in the repository's current format.
- If a meaningful validation guide cannot yet be written, keep the spec open and record the gap in `PLAN.md` or `STATUS.md`.

### 5. Treat Status As A Timeline

Keep `STATUS.md` able to answer:

- What phase is this changeset in right now?
- What shape has already landed?
- What remains open or has drifted?
- What changed in understanding over time?

## Sync Rules

- If implementation changes the meaning of a requirement, update the spec in the same change.
- If implementation changes how the spec is validated, update `acceptance/VALIDATION.md` in the same change.
- If scope changes materially, update the spec before or with the code.
- If the plan changes materially, update the plan in the same change.
- If the contract stays the same, prefer amending the existing spec over creating a sibling spec.
- If a spec is superseded, archive it explicitly rather than letting it silently rot.
- If a shipped system keeps evolving under the same contract, keep the spec live and continue updating its status and history.

## Timelessness Rules

- Describe the intended stable contract in `SPEC.md`, not the current migration story.
- Avoid phrases like "today we do X" or "currently the system..." unless that context is necessary to explain the problem.
- Put implementation chronology in `STATUS.md`.
- Put next-step sequencing in `PLAN.md`.
- Keep temporary rollout detail out of `SPEC.md` unless it changes the durable contract.

## Minimum `SPEC.md` Contract

Include:

- problem
- affected users, actors, or systems
- goals
- non-goals
- morphology and scope of the changeset
- EARS requirements where behavior matters
- acceptance criteria
- dependencies and risks
- links to relevant constitutional and product docs

Write the spec so a future maintainer can still use it after the implementation details have changed.

## Behavioral Acceptance Model

For user-visible or actor-driven behavior, do not stop at prose acceptance criteria. Add executable acceptance through co-located `.feature` files.

Use a layout like:

```text
products/<product-slug>/specs/<number>-<slug>/
  SPEC.md
  PLAN.md
  STATUS.md
  acceptance/
    001-happy-path.feature
    002-failure-modes.feature
```

Split responsibilities this way:

- `SPEC.md` explains the why, scope, contracts, and risks.
- `acceptance/*.feature` defines behavior scenarios in executable form.
- Step definitions stay in the product app's test harness, not in the spec folder.

### Use Gherkin When The Spec Covers

- user-visible behavior
- actor-driven flows
- operational workflows with clear actors and outcomes
- regressions that should become executable acceptance tests

### Do Not Force Gherkin When The Work Covers

- pure architecture refactors
- internal cleanup
- structural repo work
- implementation slices with no actor-facing behavior

In those cases, keep using EARS and structural acceptance criteria in `SPEC.md`.

### Behavioral Spec Rules

- Add an `acceptance/` folder with `.feature` files for behavioral specs.
- Add `acceptance/VALIDATION.md` before closing the spec, even when the work is structural and has no `.feature` files.
- Use stable scenario tags such as `@spec-004`.
- Write acceptance files before implementation begins.

## Minimum `PLAN.md` Contract

Include:

- implementation slices
- validation approach
- dependencies
- current status
- open questions

Describe the next intended shape of the work. Do not pretend the system will stop evolving forever after first landing.

## Minimum `STATUS.md` Contract

Include:

- current phase
- what has landed
- what remains open
- the current sources of truth
- a dated history of meaningful changes in scope, implementation, or understanding

## Quality Bar

Leave the repository in a state where a future agent can answer:

- why the spec exists
- what behavior or system change is required
- what is already implemented
- what still remains
- how the changeset evolved
- which code and docs must stay in sync
- which `.feature` files define accepted behavior

Preserve the distinction between:

- the timeless contract in `SPEC.md`
- the current execution intent in `PLAN.md`
- the historical and rollout context in `STATUS.md`
