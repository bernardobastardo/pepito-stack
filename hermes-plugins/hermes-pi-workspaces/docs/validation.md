# Validation notes

Updated for Hermes-owned workspace control/dashboard migration on 2026-06-10.

Validated from Hermes Kanban task `t_cc3f2ebf` on 2026-06-09.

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
(cd hermes-plugins/hermes-pi-workspaces && python verify_plugin.py)
node scripts/verify-vstack-migration.mjs
```

Result:

```json
{
  "registered_tools": [
    "pi_workspace_config_get",
    "pi_workspace_config_set",
    "pi_workspace_config_validate",
    "pi_workspace_create",
    "pi_workspace_create_for_kanban",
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

`verify_plugin.py` loads the plugin with a fake Hermes context, verifies all tools register in the `pi_workspaces` toolset and `plugin.yaml`, verifies dashboard plugin assets (`dashboard/manifest.json`, `dashboard/dist/index.js`, `dashboard/plugin_api.py`) plus manifest/plugin name/version parity, runs Node VM smoke tests to prove the bundle registers and renders `hermes-pi-workspaces` controls from fixture capability maps, asserts dashboard plugin API route paths, creates a temporary git repo, creates Hermes-owned branches/worktrees, checks config get/validate/set persistence and source diagnostics, rejects unknown and reserved config fields inside explicit config payloads, verifies explicit validate/save scope requirements, verifies project-scoped list/action cwd propagation, verifies idempotent replay and durable history artifacts, exercises bridge/manual fallback outcomes, confirms unsupported abort remains unavailable, rebuilds dashboard projections/actions, verifies legacy YAML metadata compatibility, exercises the Kanban task-id path, and skips task-orchestrator adapter checks when that optional package is absent.

## Manual Hermes tool validation

A temporary git repo was created under:

```text
/home/bernat/.hermes/kanban/workspaces/t_cc3f2ebf/validation/demo-project/repo
```

The repo contains `pepito.toml` with `project.key = "validation"` and `workspace.default_branch = "main"`.

The live Hermes plugin tools were then exercised:

1. `pi_workspace_create_for_kanban(repos=[...], workspace_root=..., tmux=false, launch_pi=false)`
2. `pi_workspace_state(task_id="t_cc3f2ebf", workspace_root=...)`
3. `pi_workspace_list(workspace_root=...)`
4. `pi_workspace_follow_up(task_id="t_cc3f2ebf", prompt=...)`
5. `pi_workspace_history(task_id="t_cc3f2ebf")`

Observed state for the Kanban path:

```text
taskRef: t_cc3f2ebf
workspaceRoot: /home/bernat/.hermes/kanban/workspaces/t_cc3f2ebf/validation/workspaces
taskWorkspacePath: /home/bernat/.hermes/kanban/workspaces/t_cc3f2ebf/validation/workspaces/t_cc3f2ebf
metadata: .pepito-workspace.yaml kind=pepito-workspace
branch: t_cc3f2ebf
worktree: .../validation/workspaces/t_cc3f2ebf/repo
worktreeExists: true
tmux.enabled: false
follow-up prompt: .pepito/prompts/<timestamp>-follow-up.md
```

Git independently confirmed that the Hermes task id was used directly as the branch/worktree id:

```text
worktree .../validation/demo-project/repo
branch refs/heads/main

worktree .../validation/workspaces/t_cc3f2ebf/repo
branch refs/heads/t_cc3f2ebf
```

## Ownership boundary verified

The plugin creates and manages:

- workspace directory under the configured `workspace_root`
- git branch named with the Hermes task id
- git worktree under `<workspace_root>/<task_id>/<repo_id>`
- `.pepito-workspace.yaml` metadata
- inline prompt records in metadata/history, with `.pepito/prompts/*.md` artifacts only for explicit debug/audit callers
- default tmux session and Pi command launch unless `tmux=false`/`tmuxEnabled=false` and `launch_pi=false`/`launchPiDefault=false` opt out
- runtime snapshots from tmux/bridge/result evidence
- pi-bridge-first control outcomes using the PATH-resolved control client or known local install locations unless advanced `bridge.bin` overrides it
- explicit degraded/manual fallback outcomes
- dashboard plugin manifest/API/bundle registration and route list
- dashboard plugin Node VM registration and render smoke for available, unavailable, degraded, and prompt actions
- read-only dashboard projections, capability-map-rendered action availability, and dashboard `maxItems`/`showInactive` settings
- explicit config validate/save scope requirements, reserved-key rejection, project-scoped action cwd propagation, and unexpected error correlation logging

No Pi-side `pi-workspace` CLI is involved in workspace creation. Pi remains only the optional runtime that may be launched inside the Hermes-created worktree. The legacy Pi workspace extension is no longer present in this catalog.

## Dashboard plugin diagnostics

Read-only dashboard diagnostics used during review-fix validation:

```bash
hermes dashboard --status
# Confirms whether a dashboard process is running.

curl -s http://127.0.0.1:9119/api/dashboard/plugins
# Public plugin list. If `hermes-pi-workspaces` is absent after adding `dashboard/manifest.json`, restart `hermes dashboard` or call authenticated `/api/dashboard/plugins/rescan` from an active dashboard session.
```

The rescan endpoint requires dashboard session auth and returned HTTP 401 when called without the session token. This is expected for an unauthenticated shell probe.

## Fixes applied during validation

- Validation found one minor behavior mismatch: passing a prompt with `tmux=false` and `launch_pi=false` still opened a tmux shell because prompt presence alone triggered `launch_tmux()`.
  Fixed in `workspace_manager.py`: inline prompt records are written without default prompt artifacts, and tmux/Pi launch only happens when defaults or explicit flags request it. `verify_plugin.py` asserts that explicit no-tmux/no-launch opt-out keeps `tmux.enabled == false` while omitted flags launch Pi and bridge-send the prompt by default.
- Root task validation found legacy Pi-side `.pepito-workspace.yaml` files under `/home/bernat/pepito/workspaces` were real YAML, while the Hermes plugin only parsed JSON-formatted metadata. `workspace_manager.py` now reads both JSON and YAML metadata and normalizes YAML timestamps before JSON tool responses; `verify_plugin.py` covers this compatibility path.
