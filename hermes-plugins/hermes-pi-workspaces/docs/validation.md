# Validation notes

Validated from Hermes Kanban task `t_cc3f2ebf` on 2026-06-09.

## Environment checks

```bash
/home/bernat/.local/bin/hermes plugins list --plain --no-bundled
# enabled      user     0.2.0    hermes-pi-workspaces

/home/bernat/.local/bin/hermes tools list | grep pi_workspaces
# ✓ enabled  pi_workspaces  🔌 Pi Workspaces
```

## Automated smoke test

```bash
cd /home/bernat/.hermes/plugins/hermes-pi-workspaces
/home/bernat/.hermes/hermes-agent/venv/bin/python -m py_compile __init__.py schemas.py tools.py workspace_manager.py verify_plugin.py
/home/bernat/.hermes/hermes-agent/venv/bin/python verify_plugin.py
```

Result:

```json
{
  "registered_tools": [
    "pi_workspace_create",
    "pi_workspace_create_for_kanban",
    "pi_workspace_list",
    "pi_workspace_state",
    "pi_workspace_send",
    "pi_workspace_steer",
    "pi_workspace_follow_up",
    "pi_workspace_history",
    "pi_workspace_result",
    "pi_workspace_stop",
    "pi_workspace_clean"
  ],
  "native_workspace_smoke_test": "ok"
}
```

`verify_plugin.py` loads the plugin with a fake Hermes context, verifies all tools register in the `pi_workspaces` toolset, creates a temporary git repo, creates Hermes-owned branches/worktrees, checks state/history, verifies legacy YAML metadata compatibility, and exercises the Kanban task-id path.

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
- `.pepito/prompts/*.md` prompt artifacts
- optional tmux session only when `tmux=true` or `launch_pi=true`

No Pi-side `pi-workspace` CLI is involved in workspace creation. Pi remains only the optional runtime that may be launched inside the Hermes-created worktree.

## Fixes applied during validation

- Validation found one minor behavior mismatch: passing a prompt with `tmux=false` and `launch_pi=false` still opened a tmux shell because prompt presence alone triggered `launch_tmux()`.
  Fixed in `workspace_manager.py`: prompt artifacts are always written, but tmux/Pi launch now only happens when `tmux` or `launch_pi` is requested. `verify_plugin.py` now asserts that the no-tmux path keeps `tmux.enabled == false`.
- Root task validation found legacy Pi-side `.pepito-workspace.yaml` files under `/home/bernat/pepito/workspaces` were real YAML, while the Hermes plugin only parsed JSON-formatted metadata. `workspace_manager.py` now reads both JSON and YAML metadata and normalizes YAML timestamps before JSON tool responses; `verify_plugin.py` covers this compatibility path.
