# Dev Flow Command Examples

Use these as shape references, not rigid templates.

## Reuse The Current Workspace

If the active workspace already belongs to the same spec line, keep working in it and avoid creating another checkout.

```sh
bash ./.agents/skills/dev-flow-workspace/scripts/dev-flow-workspace.sh show --workspace-id spec-007-cli
```

## Start A Workspace For A Different Spec

```sh
bash ./.agents/skills/dev-flow-workspace/scripts/dev-flow-workspace.sh create \
  --workspace-id spec-007-cli \
  --branch agent/spec-007-cli \
  --owner autonomous-operator
```

## Inspect A Workspace

```sh
bash ./.agents/skills/dev-flow-workspace/scripts/dev-flow-workspace.sh show --workspace-id spec-007-cli
```

## Run Validation

```sh
bash ./.agents/skills/dev-flow-validation/scripts/dev-flow-validate.sh run test-smoke-codex-version
```

## Run A Bounded Loop

```sh
bash ./.agents/skills/dev-flow-change-loop/scripts/dev-flow-loop.sh run \
  --workspace-id spec-007-cli \
  --attempt-id rename-skill-surface \
  --spec specs/007-cli-and-naming-contract/SPEC.md \
  --plan "Rename internal skill surface to dev-flow" \
  --validation-suite test-smoke-codex-version \
  --write-path .agents/skills
```
