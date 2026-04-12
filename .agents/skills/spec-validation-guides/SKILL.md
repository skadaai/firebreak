---
name: spec-validation-guides
description: Use when creating, updating, or reviewing `acceptance/VALIDATION.md` inside any `specs/` folder, or before marking a spec complete, landed, or closed. This skill defines the repository convention for exact validation commands, expected results, manual checks, and evidence required to keep spec completion reviewable.
---

# Spec Validation Guides

Write `acceptance/VALIDATION.md` as the reviewable proof contract for a spec.

## Use This Skill When

- a spec is new and needs its validation contract created
- implementation changed the commands, packages, checks, workflows, or manual evidence that prove the spec
- a spec is being marked complete, landed, or closed
- a reviewer asks how the spec should be validated end to end

## Default Location

Prefer `acceptance/VALIDATION.md` under the owning spec directory.

Use this layout:

```text
products/<product>/specs/<number>-<slug>/
  SPEC.md
  PLAN.md
  STATUS.md
  acceptance/
    VALIDATION.md
    ...optional .feature files...
```

If the spec has no `acceptance/` directory yet, create it. Keep the validation guide next to the spec instead of burying it in generic docs.

## Required Content

Every validation guide should be concrete and runnable:

1. State what the guide validates and link the local `SPEC.md`.
2. Split the guide into `Automated Checks` and `Manual Checks` when both exist.
3. For each check, include:
   - purpose
   - exact command to run
   - required working directory or preconditions
   - expected success signals
4. Name the relevant packages, checks, workflows, or scripts exactly as they exist now.
5. Record any important evidence expectations, preserved artifacts, or debugging output reviewers should inspect on failure.
6. If a spec phase change depends on prior evidence, summarize the recorded outcome and date it.

## Writing Rules

- Prefer the smallest set of commands that proves the contract.
- Use repository-real package and check names; do not invent placeholders if the implementation already exists.
- Keep commands copy-pasteable.
- Spell out preconditions when state, credentials, KVM, or external repositories matter.
- If only manual validation is possible today, say so explicitly and list the exact manual steps.
- Update the guide in the same change whenever validation commands or expected outputs change.

## Closure Rule

Default rule: do not treat a spec as complete, landed, or closed without `acceptance/VALIDATION.md`.

If the repository genuinely cannot supply a meaningful validation guide yet, keep the spec open and record the validation gap in `PLAN.md` or `STATUS.md` instead of silently closing it.

## Workflow

1. Read `SPEC.md`, `PLAN.md`, `STATUS.md`, and any existing `acceptance/` files.
2. Inspect the current implementation and named test/check packages.
3. Reuse the repo's existing validation-guide shape instead of inventing a new format.
4. Write or update `acceptance/VALIDATION.md` with exact commands and expected outcomes.
5. Before closing the spec, verify the guide still matches the current package names, workflows, and validation surface.
