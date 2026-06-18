# Validation notes

Updated after removing task-board-specific coupling from Hermes Pi Workspaces.

## Environment checks

```bash
/home/bernat/.local/bin/hermes plugins list --plain --no-bundled
# enabled      user     0.2.0    hermes-pi-workspaces

/home/bernat/.local/bin/hermes tools list | grep pi_workspaces
# ✓ enabled  pi_workspaces  🔌 Pi Workspaces
```

## Automated smoke test

Run from the repository root:

```bash
python -m compileall -q hermes-plugins/hermes-pi-workspaces
python hermes-plugins/hermes-pi-workspaces/verify_plugin.py
node scripts/verify-vstack-migration.mjs
```

Successful `verify_plugin.py` validation is indicated by a zero exit code and the final JSON result. Dashboard API error-probe tracebacks and `*_pi_bridge_prompt: ok` marker lines may appear before the final JSON as intentional smoke-test coverage.

Expected final JSON from `verify_plugin.py`:

```json
{
  "registered_tools": [
    "pi_workspace_config_get",
    "pi_workspace_config_set",
    "pi_workspace_config_validate",
    "pi_workspace_create",
    "pi_workspace_list",
    "pi_workspace_state",
    "pi_workspace_send",
    "pi_workspace_steer",
    "pi_workspace_follow_up",
    "pi_workspace_abort",
    "pi_workspace_history",
    "pi_workspace_result",
    "pi_workspace_stop",
    "pi_workspace_clean",
    "pi_workspace_dashboard_list",
    "pi_workspace_dashboard_detail",
    "pi_workspace_dashboard_refresh",
    "pi_workspace_dashboard_capabilities",
    "pi_workspace_dashboard_action"
  ],
  "native_workspace_verification": "ok"
}
```

`verify_plugin.py` loads the plugin with a fake Hermes context, verifies all tools register in the `pi_workspaces` toolset and `plugin.yaml`, verifies dashboard plugin assets (`dashboard/manifest.json`, `dashboard/dist/index.js`, `dashboard/plugin_api.py`) plus manifest/plugin name/version parity, runs Node VM smoke tests to prove the bundle registers and renders `hermes-pi-workspaces` controls from fixture capability maps, asserts dashboard plugin API route paths, creates a temporary git repo, creates Hermes-owned branches/worktrees, checks config get/validate/set persistence and source diagnostics, rejects unknown and reserved config fields inside explicit config payloads, verifies explicit validate/save scope requirements, verifies project-scoped list/action cwd propagation, verifies idempotent replay and durable history artifacts, exercises bridge/manual fallback outcomes, confirms unsupported abort remains unavailable, rebuilds dashboard projections/actions, verifies legacy YAML metadata compatibility, and skips task-orchestrator adapter checks when that optional package is absent.

## Manual Hermes tool validation

Use the generic workspace creation tool for live validation:

1. `pi_workspace_create(taskRef="t_example001", repos=[...], workspaceRoot=..., tmuxEnabled=false, launchPiDefault=false)`
2. `pi_workspace_state(taskRef="t_example001", workspaceRoot=...)`
3. `pi_workspace_list(workspaceRoot=...)`
4. `pi_workspace_follow_up(taskRef="t_example001", prompt=...)`
5. `pi_workspace_history(taskRef="t_example001", workspaceRoot=...)`

Expected state for the generic path:

```text
taskRef: t_example001
metadata: .pepito-workspace.yaml kind=pepito-workspace
branch: t_example001
worktree: <workspaceRoot>/t_example001/<repo_id>
worktreeExists: true
tmux.enabled: false when tmuxEnabled=false and launchPiDefault=false
```

## Ownership boundary verified

The plugin creates and manages:

- workspace directory under the configured `workspaceRoot`
- git branch named with the caller-provided `taskRef`/`task_id`
- git worktree under `<workspaceRoot>/<taskRef>/<repo_id>`
- `.pepito-workspace.yaml` metadata
- inline prompt records in metadata/history, with `.pepito/prompts/*.md` artifacts only for explicit debug/audit callers
- visible runtime launch selection and Pi command launch unless `tmux=false`/`tmuxEnabled=false` and `launch_pi=false`/`launchPiDefault=false` opt out
- runtime snapshots from tmux metadata/liveness/cwd evidence plus bridge/result evidence
- pi-bridge-first control outcomes using the standard runtime `pi-bridge` tool with manual/degraded fallback when unavailable
- explicit degraded/manual fallback outcomes
- dashboard plugin manifest/API/bundle registration and route list
- dashboard plugin Node VM registration and render smoke for available, unavailable, degraded, and prompt actions
- read-only dashboard projections, capability-map-rendered action availability, and dashboard `maxItems`/`showInactive` settings
- explicit config validate/save scope requirements, reserved-key rejection, project-scoped action cwd propagation, and unexpected error correlation logging

No Pi-side `pi-workspace` CLI is involved in workspace creation. Pi remains only the optional runtime that may be launched inside the Hermes-created worktree. The legacy Pi workspace extension is no longer present in this catalog.

## Dashboard plugin diagnostics

Read-only dashboard diagnostics used during validation:

```bash
hermes dashboard --status
# Confirms whether a dashboard process is running.

curl -s http://127.0.0.1:9119/api/dashboard/plugins
# Public plugin list. If `hermes-pi-workspaces` is absent after adding `dashboard/manifest.json`, restart `hermes dashboard` or call authenticated `/api/dashboard/plugins/rescan` from an active dashboard session.
```

The rescan endpoint requires dashboard session auth and returns HTTP 401 when called without the session token. This is expected for an unauthenticated shell probe.
