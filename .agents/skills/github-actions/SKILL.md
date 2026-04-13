---
name: github-actions
description: >
  Trigger, monitor, and debug GitHub Actions workflows using the gh CLI and
  GitHub REST API. Use this skill whenever you need to dispatch a workflow run,
  stream live logs, inspect job/step-level failures, compare failing vs passing
  runs, manage artifacts, or systematically diagnose CI failures.
  Do NOT use this skill for PR reviews, issue management, repo creation, or any
  gh surface unrelated to Actions.
---

# GitHub Actions — Trigger, Monitor & Debug

This skill covers the full lifecycle of a GitHub Actions workflow run as seen
from the agent's terminal: dispatch → watch → inspect → fix → re-run.
Nothing here touches the broader `gh` surface (PRs, issues, repos) — keep
this skill focused on **Actions only**.

---

## Prerequisites

```bash
# Verify gh is installed and authenticated
gh auth status

# Re-authenticate if needed
gh auth login

# Ensure the token has Actions scope
gh auth refresh -h github.com -s repo,workflow

# Check rate limit budget before heavy API use
gh api rate_limit | jq '.resources.core'
```

**Environment variables that influence behavior:**

| Variable | Purpose |
|---|---|
| `GH_TOKEN` | Auth token (overrides `gh auth`) |
| `GH_REPO` | Default repo — `OWNER/REPO` format, avoids repeating `-R` |
| `GH_PAGER` | Pager for long output (`cat` to disable paging) |

Set `GH_REPO` once at the start of a session and omit `-R` from every command:

```bash
export GH_REPO=owner/repo
```

---

## 1  Discovering Workflows

Before triggering or inspecting runs, know what workflows exist and which ones
support manual dispatch.

```bash
# List all workflow files
gh workflow list

# Show a specific workflow, including its on: triggers
gh workflow view ci.yml

# List only workflows that support workflow_dispatch
gh workflow list --json name,path,state \
  | jq '.[] | select(.state == "active")'

# Open the workflow file in the browser
gh workflow view ci.yml --web
```

A workflow must have `on: workflow_dispatch` in its YAML to be triggered
manually. A workflow file that exists **only on a feature branch** cannot be
dispatched until that file lands on the repository's default branch — GitHub
must know about the workflow definition before it can be targeted by
`workflow_dispatch`.

---

## 2  Triggering Workflow Runs

### Basic dispatch

```bash
# Trigger on the default branch
gh workflow run ci.yml

# Target a specific branch or tag
gh workflow run ci.yml --ref feature/my-branch

# Pass workflow_dispatch inputs via flags
gh workflow run deploy.yml \
  --ref main \
  --field environment=staging \
  --field dry_run=true

# Pass inputs as JSON via stdin
echo '{"environment":"production","version":"1.2.3"}' \
  | gh workflow run deploy.yml --ref main --json
```

### Capture the run ID immediately

`gh workflow run` dispatches the event but does not return a run ID directly.
To get the ID of the run you just created, poll for it right after dispatch:

```bash
gh workflow run ci.yml --ref main

# Wait a moment, then grab the most recent queued/in-progress run
sleep 3
RUN_ID=$(gh run list --workflow=ci.yml --limit 1 \
  --json databaseId -q '.[0].databaseId')
echo "Dispatched run: $RUN_ID"
```

### Matrix triggering patterns

If the workflow accepts an input that controls the matrix, pass it via
`--field`. Otherwise trigger the workflow and filter runs by the commit SHA
you care about:

```bash
CURRENT_SHA=$(git rev-parse HEAD)
gh workflow run ci.yml --ref "$(git branch --show-current)"
sleep 3
gh run list --commit "$CURRENT_SHA" --limit 5
```

---

## 3  Monitoring Runs

### List and filter

```bash
# All recent runs (default limit is 20)
gh run list

# Runs for a specific workflow
gh run list --workflow=ci.yml --limit 10

# Filter by status
gh run list --status=in_progress
gh run list --status=queued
gh run list --status=waiting        # waiting for manual approval

# Filter by conclusion (only applies to completed runs)
gh run list --status=completed --json conclusion,databaseId,name \
  | jq '.[] | select(.conclusion == "failure")'

# Filter by branch and event
gh run list --branch=main --event=push --limit 5

# Filter by commit SHA
gh run list --commit=abc1234 --limit 10

# Machine-readable output for scripting
gh run list --workflow=ci.yml --limit 20 \
  --json databaseId,status,conclusion,name,createdAt,headBranch,headSha
```

### Status and conclusion values

| `--status` | Meaning |
|---|---|
| `queued` | Waiting for a runner |
| `in_progress` | Currently executing |
| `completed` | Finished — check `conclusion` |
| `waiting` | Paused for a deployment protection rule / manual approval |
| `requested` | Dispatched, not yet queued |

| Conclusion | Meaning |
|---|---|
| `success` | All jobs passed |
| `failure` | At least one job failed |
| `cancelled` | Run was cancelled |
| `timed_out` | Exceeded the job `timeout-minutes` |
| `skipped` | Job skipped via `if:` condition |
| `neutral` | Non-blocking outcome |
| `action_required` | Requires action (e.g. environment approval) |

### Watch a run in real time

```bash
# Stream job/step progress to the terminal
gh run watch $RUN_ID

# Exit with non-zero code if the run fails — useful in scripts
gh run watch $RUN_ID --exit-status

# Watch the most recent run of a specific workflow
gh run watch \
  $(gh run list --workflow=ci.yml --limit 1 --json databaseId -q '.[0].databaseId')
```

`gh run watch` polls and reprints the status table. When the run is active and
logs are not yet available, the terminal may go quiet — this is normal. Check
`summary.txt` or re-issue `gh run view` if you need current state without
blocking.

### View run summary and job list

```bash
# Human-readable summary
gh run view $RUN_ID

# Include step details
gh run view $RUN_ID --verbose

# JSON for scripting
gh run view $RUN_ID --json status,conclusion,jobs,startedAt,updatedAt,url

# Open in browser
gh run view $RUN_ID --web
```

---

## 4  Inspecting Failures

Start narrow (failed logs) then widen (API for step-level data) as needed.

### Step 1 — Failed logs first

```bash
# Show only logs from failing steps — the fastest first look
gh run view $RUN_ID --log-failed

# Full log (verbose, may be large)
gh run view $RUN_ID --log

# View a single specific job
JOB_ID=$(gh run view $RUN_ID --json jobs \
  | jq -r '.jobs[] | select(.conclusion == "failure") | .databaseId' | head -1)
gh run view $RUN_ID --job $JOB_ID --log
```

### Step 2 — Step-level detail via the API

`gh run view` combines all jobs; when you need per-step precision, go to the
API directly:

```bash
# All jobs for a run with their step conclusions
gh api repos/:owner/:repo/actions/runs/$RUN_ID/jobs \
  | jq '.jobs[] | {job: .name, conclusion: .conclusion,
      failed_steps: [.steps[] | select(.conclusion == "failure") | .name]}'

# Steps of a single job in execution order
gh api repos/:owner/:repo/actions/runs/$RUN_ID/jobs \
  | jq '.jobs[] | select(.name == "test") | .steps[]
        | {number, name, status, conclusion}'

# Timing per step
gh api repos/:owner/:repo/actions/runs/$RUN_ID/jobs \
  | jq '.jobs[].steps[]
        | {name, duration_s: (
             if .completed_at and .started_at
             then ((.completed_at | fromdateiso8601) - (.started_at | fromdateiso8601))
             else null end)}'
```

### Step 3 — Live log stream via API (when `--log` blocks or is unavailable)

This is the preferred approach when a run is still in progress and
`gh run view --log` refuses to print logs before completion:

```bash
# Get the job ID for the in-progress job
gh api repos/:owner/:repo/actions/runs/$RUN_ID/jobs \
  | jq '.jobs[] | select(.status == "in_progress") | {id, name}'

# Stream logs for that specific job (returns plain text)
gh api repos/:owner/:repo/actions/jobs/$JOB_ID/logs

# To follow continuously, poll in a loop
while true; do
  gh api repos/:owner/:repo/actions/jobs/$JOB_ID/logs 2>/dev/null | tail -20
  sleep 5
done
```

### Step 4 — Extract signal from noisy logs

```bash
# Grep for common error patterns
gh run view $RUN_ID --log-failed \
  | grep -iE "error|fail|exception|fatal|panic" | head -40

# Get context around an error
gh run view $RUN_ID --log-failed | grep -A 10 "Error:"

# Extract test-runner output (Go/pytest/Jest patterns)
gh run view $RUN_ID --log | grep -E "FAIL|PASS|✓|✗|--- FAIL|FAILED"

# Save logs locally for deeper analysis
gh run view $RUN_ID --log-failed > /tmp/failed-$RUN_ID.log
gh run view $RUN_ID --log > /tmp/full-$RUN_ID.log
```

### Step 5 — Download artifacts

Artifacts (test reports, binaries, coverage files) are attached to a run and
give richer signal than raw logs:

```bash
# List artifacts for a run
gh api repos/:owner/:repo/actions/runs/$RUN_ID/artifacts \
  | jq '.artifacts[] | {name, size_in_bytes, expired}'

# Download all artifacts for a run
gh run download $RUN_ID

# Download a specific named artifact
gh run download $RUN_ID --name test-results --dir ./artifacts

# Download to a temp directory
gh run download $RUN_ID --dir /tmp/run-$RUN_ID-artifacts
```

---

## 5  Comparing Failing vs Passing Runs

The most productive debugging technique: diff what changed between a green run
and a red one.

```bash
# Get the IDs of the last success and last failure for the same workflow
SUCCESS=$(gh run list --workflow=ci.yml --status=completed \
  --json conclusion,databaseId \
  | jq -r '[.[] | select(.conclusion == "success")] | .[0].databaseId')

FAILURE=$(gh run list --workflow=ci.yml --status=completed \
  --json conclusion,databaseId \
  | jq -r '[.[] | select(.conclusion == "failure")] | .[0].databaseId')

echo "Last success: $SUCCESS  |  Last failure: $FAILURE"

# Compare the commits they ran on
gh run view $SUCCESS --json headSha,headBranch,createdAt
gh run view $FAILURE --json headSha,headBranch,createdAt

# Diff the commits to see what changed between them
S_SHA=$(gh run view $SUCCESS --json headSha -q '.headSha')
F_SHA=$(gh run view $FAILURE --json headSha -q '.headSha')
git log --oneline $S_SHA..$F_SHA

# Compare job conclusions side by side
echo "=== SUCCESS jobs ===" && \
  gh api repos/:owner/:repo/actions/runs/$SUCCESS/jobs \
  | jq '[.jobs[] | {name, conclusion}]'

echo "=== FAILURE jobs ===" && \
  gh api repos/:owner/:repo/actions/runs/$FAILURE/jobs \
  | jq '[.jobs[] | {name, conclusion}]'
```

---

## 6  Retriggering and Rerunning

```bash
# Rerun the entire workflow (fresh run)
gh run rerun $RUN_ID

# Rerun only the failed jobs (cheaper — skips already-passing jobs)
gh run rerun $RUN_ID --failed

# Rerun with debug logging enabled (sets ACTIONS_RUNNER_DEBUG=true
# and ACTIONS_STEP_DEBUG=true for this attempt only)
gh run rerun $RUN_ID --debug

# Rerun a specific previous attempt number
gh run rerun $RUN_ID --attempt 2

# Cancel a stuck or unwanted run
gh run cancel $RUN_ID

# Cancel all in-progress runs for a workflow (bulk)
gh run list --workflow=ci.yml --status=in_progress \
  --json databaseId -q '.[].databaseId' \
  | xargs -I{} gh run cancel {}
```

**When to use `--failed` vs a fresh dispatch:**
- `--failed` reuses the same commit and ref — good for transient infra flakiness.
- Fresh `gh workflow run` is better when you've pushed a fix and want to test the
  new code rather than retry the old commit.
- `--debug` is the fastest way to get verbose runner diagnostics without editing
  the workflow YAML.

---

## 7  Diagnosing Common Failure Patterns

### Authentication / permission errors

```bash
gh run view $RUN_ID --log-failed \
  | grep -iE "permission|unauthorized|403|401|Resource not accessible"
```

**Fix:** Check `permissions:` in the workflow file. The default `GITHUB_TOKEN`
may need explicit `contents: read`, `packages: write`, etc. Verify secrets are
set in repo/org settings and not expired.

### Timeout

```bash
gh run view $RUN_ID --log-failed \
  | grep -iE "exceeded|timeout|timed out|maximum execution time"

# See which job hit the limit
gh api repos/:owner/:repo/actions/runs/$RUN_ID/jobs \
  | jq '.jobs[] | select(.conclusion == "timed_out") | {name, started_at, completed_at}'
```

**Fix:** Increase `timeout-minutes` on the offending job. Consider splitting
large jobs into parallel matrix jobs. Cache dependencies to reduce setup time.

### Flaky / intermittent failures

```bash
# Calculate failure rate over last 50 runs
gh run list --workflow=ci.yml --limit 50 --json conclusion \
  | jq '[.[] | .conclusion] | group_by(.)
        | map({conclusion: .[0], count: length,
               percent: (length / 50 * 100 | round)})'

# Find which commits consistently fail (vs which are random)
gh run list --workflow=ci.yml --limit 20 \
  --json conclusion,headSha,createdAt \
  | jq 'group_by(.headSha)
        | map({sha: .[0].headSha,
               runs: length,
               failures: [.[] | select(.conclusion=="failure")] | length})'
```

**Fix:** `gh run rerun $RUN_ID` once to confirm flakiness. Add retry logic to
the test step. Mock unreliable external services in CI.

### Dependency / cache issues

```bash
gh run view $RUN_ID --log \
  | grep -iE "npm install|pip install|cargo build|go mod" -A 15 \
  | grep -iE "error|conflict|not found|version"
```

**Fix:** Pin dependency versions. Invalidate the cache key (append `-v2` to
the cache key in the YAML). Check upstream registry status.

### Environment / runner differences

```bash
# Check what runner the job used
gh api repos/:owner/:repo/actions/runs/$RUN_ID/jobs \
  | jq '.jobs[] | {name, runner_name: .runner_name,
                   runner_group: .runner_group_name,
                   os: .runner_os}'

# Compare runner labels between success and failure
gh run view $SUCCESS --json jobs | jq '.jobs[].runner_name'
gh run view $FAILURE --json jobs | jq '.jobs[].runner_name'
```

**Fix:** If the failure only appears on a specific runner, check runner-specific
tool versions (`runner.tool_cache`, pre-installed software). Use
`actions/setup-*` steps to pin the exact versions rather than relying on
what's pre-installed.

### Resource exhaustion

```bash
gh run view $RUN_ID --log \
  | grep -iE "out of memory|no space left|disk space|killed|OOM"
```

**Fix:** Clean workspace before heavy build steps (`rm -rf node_modules`).
Use `actions/cache` to keep artifacts out of the working directory. Consider
a larger runner (`runs-on: ubuntu-latest-16-core`).

---

## 8  Advanced Analysis Patterns

### Failure summary across recent runs

```bash
gh run list --workflow=ci.yml --limit 30 \
  --json conclusion,createdAt,headBranch,databaseId \
  | jq 'group_by(.headBranch)
        | map({
            branch: .[0].headBranch,
            total: length,
            failures: [.[] | select(.conclusion == "failure")] | length,
            success_rate: (([.[] | select(.conclusion == "success")] | length) / length * 100 | round)
          })'
```

### Duration trends (detect regressions in build time)

```bash
gh run list --workflow=ci.yml --limit 20 \
  --json databaseId,createdAt,updatedAt \
  | jq '.[] | {
      id: .databaseId,
      created: .createdAt,
      duration_min: (
        ((.updatedAt | fromdateiso8601) - (.createdAt | fromdateiso8601)) / 60
        | round
      )
    }'
```

### Find stuck / zombie runs

```bash
# Runs in progress for more than 2 hours
gh run list --status=in_progress --json databaseId,createdAt,name \
  | jq --arg threshold "$(date -u -d '2 hours ago' +%Y-%m-%dT%H:%M:%SZ 2>/dev/null \
       || date -u -v-2H +%Y-%m-%dT%H:%M:%SZ)" \
    '.[] | select(.createdAt < $threshold) | {id: .databaseId, name, createdAt}'
```

### Identify which step is the slowest

```bash
gh api repos/:owner/:repo/actions/runs/$RUN_ID/jobs \
  | jq '[.jobs[].steps[]
         | select(.started_at != null and .completed_at != null)
         | {
             name,
             duration_s: (
               (.completed_at | fromdateiso8601) - (.started_at | fromdateiso8601)
             )
           }]
        | sort_by(-.duration_s) | .[0:10]'
```

---

## 9  Workflow File Inspection

Before debugging a run, knowing the workflow definition often explains
unexpected behavior.

```bash
# Print the workflow YAML from the repo (no checkout needed)
gh api repos/:owner/:repo/contents/.github/workflows/ci.yml \
  | jq -r '.content' | base64 -d

# List all workflow files
gh api repos/:owner/:repo/contents/.github/workflows \
  | jq '.[].name'

# View the exact workflow YAML used for a specific run
# (the run stores the resolved workflow at trigger time)
gh api repos/:owner/:repo/actions/runs/$RUN_ID \
  | jq '{workflow_id, path: .path, event, head_sha: .head_sha}'
```

---

## 10  Rate Limit Awareness

Heavy `gh api` polling can exhaust the REST API's 5 000 req/hr budget.

```bash
# Check remaining quota before a batch of calls
gh api rate_limit | jq '.resources | {core, actions}'

# If low, fall back to a single log download and grep locally
gh run download $RUN_ID --dir /tmp/run-artifacts
grep -r "Error" /tmp/run-artifacts/

# Reduce polling frequency in watch loops
# Never poll faster than every 5 seconds
```

---

## 11  Systematic Debugging Playbook

When a CI failure lands in your lap, follow this sequence to avoid wasted
API calls and log noise:

```
1. gh run list --workflow=<file> --status=failure --limit 3
      → Confirm it's actually failing and on which branches

2. gh run view $RUN_ID --verbose
      → Find the failing job name

3. gh run view $RUN_ID --log-failed
      → Read the actual error message

4. gh api repos/:owner/:repo/actions/runs/$RUN_ID/jobs | jq ...
      → Confirm which step inside the job failed

5. (If needed) gh run download $RUN_ID --name <artifact>
      → Inspect JUnit/coverage/build output

6. Compare with last green run (section 5 above)
      → Identify what commit or input changed

7. gh run rerun $RUN_ID --failed [--debug]
      → Confirm fix or gather more verbose output

8. gh run watch $NEW_RUN_ID --exit-status
      → Block until the rerun completes, exit with its status
```

---

## 12  Quick Reference Card

### Trigger

| Goal | Command |
|---|---|
| Dispatch on default branch | `gh workflow run ci.yml` |
| Dispatch on a branch | `gh workflow run ci.yml --ref my-branch` |
| Dispatch with inputs | `gh workflow run ci.yml -f key=val` |
| List available workflows | `gh workflow list` |

### Monitor

| Goal | Command |
|---|---|
| List recent runs | `gh run list --limit 10` |
| Filter failing runs | `gh run list --status=failure` |
| Watch live progress | `gh run watch $RUN_ID` |
| Watch and fail script | `gh run watch $RUN_ID --exit-status` |
| View run summary | `gh run view $RUN_ID --verbose` |

### Inspect failures

| Goal | Command |
|---|---|
| Show only failed step logs | `gh run view $RUN_ID --log-failed` |
| Show full log | `gh run view $RUN_ID --log` |
| Job + step JSON detail | `gh api repos/:owner/:repo/actions/runs/$RUN_ID/jobs` |
| Live logs for in-progress job | `gh api repos/:owner/:repo/actions/jobs/$JOB_ID/logs` |
| Download artifacts | `gh run download $RUN_ID --name <artifact>` |

### Remediate

| Goal | Command |
|---|---|
| Rerun everything | `gh run rerun $RUN_ID` |
| Rerun failed jobs only | `gh run rerun $RUN_ID --failed` |
| Rerun with debug logging | `gh run rerun $RUN_ID --debug` |
| Cancel a run | `gh run cancel $RUN_ID` |

---

## Resources

- gh CLI manual: https://cli.github.com/manual/gh_run
- GitHub Actions REST API: https://docs.github.com/en/rest/actions
- Workflow run logs API: https://docs.github.com/en/rest/actions/workflow-runs
- Troubleshooting guide: https://docs.github.com/en/actions/monitoring-and-troubleshooting-workflows
