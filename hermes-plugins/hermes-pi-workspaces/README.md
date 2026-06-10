# hermes-pi-workspaces

Hermes plugin that owns Pi/vstack task workspace creation and management natively in Hermes.

This version replaces the old assumption that a Pi-side `pi-workspace` CLI owns workspaces. Pi can still be launched as the agent runtime, but Hermes owns the control plane:

```text
Hermes plugin
  -> discover / select git repos
  -> create/reuse task branch + git worktree
  -> write workspace metadata and prompt artifacts
  -> optionally open tmux and launch `pi`
  -> expose state/send/steer/history/result/stop/clean tools
```

## Tools

Toolset: `pi_workspaces`

- `pi_workspace_create`
- `pi_workspace_create_for_kanban`
- `pi_workspace_list`
- `pi_workspace_state`
- `pi_workspace_send`
- `pi_workspace_steer`
- `pi_workspace_follow_up`
- `pi_workspace_history`
- `pi_workspace_result`
- `pi_workspace_stop`
- `pi_workspace_clean`

## Workspace ownership boundary

Owned by this Hermes plugin:

- project/repo discovery from `project_roots` and `pepito.toml`
- explicit repo path handling via `repos`
- workspace root resolution
- task id / branch naming, using Hermes Kanban ids unchanged (`t_eef5f6f7`, etc.)
- git branch creation/reuse
- git worktree creation/reuse
- `.pepito-workspace.yaml` metadata
- prompt artifacts under `.pepito/prompts/`
- tmux session creation/reuse/stop when requested
- optional `pi` launch inside the created workspace

Not owned by Pi anymore:

- creating/managing workspace directories
- creating branches/worktrees
- authoritative metadata for workspaces
- mapping Hermes Kanban task ids to workspace ids

Pi remains the runtime process that can be launched inside the Hermes-created workspace.

## Create examples

Explicit repo:

```json
{
  "task_id": "t_eef5f6f7",
  "repos": ["/home/bernat/personal/pepito-stack"],
  "workspace_root": "~/pepito/workspaces",
  "prompt": "Implementa la tarea...",
  "tmux": true,
  "launch_pi": true
}
```

Discovery by project key:

```json
{
  "task_id": "t_eef5f6f7",
  "project_key": "pepito",
  "project_roots": ["/home/bernat/personal"],
  "prompt": "Implementa la tarea..."
}
```

Hermes Kanban lane:

```text
Kanban task assigned to a Pi-backed Hermes profile
  -> profile calls pi_workspace_create_for_kanban(...)
  -> plugin uses HERMES_KANBAN_TASK as the workspace id
  -> plugin creates branch/worktree/metadata
  -> plugin optionally launches Pi in tmux
  -> profile polls state/result/history and completes or blocks the Kanban task
```

Do not change Hermes Kanban task ids; use the Hermes id as the workspace id.

## Metadata

Metadata is written as JSON-compatible YAML at:

```text
<workspace_root>/<task_id>/.pepito-workspace.yaml
```

Prompt artifacts are written at:

```text
<workspace_root>/<task_id>/.pepito/prompts/*.md
```

A Pi agent may write a result for `pi_workspace_result` at:

```text
<workspace_root>/<task_id>/.pepito/result.json
```

## Configuration

Accepted arguments override settings. The plugin also reads Pi/vstack-style settings from:

- `$PI_CODING_AGENT_DIR/settings.json` (default `~/.pi/agent/settings.json`)
- nearest project `.pi/settings.json`

Useful keys / env vars:

- `workspace_root` / `workspaceRoot`: default `~/pepito/workspaces`
- `project_roots` / `projectRoots`: roots for repo discovery
- `reuse` / `reuseExisting`: default `true`
- `tmux` / `tmuxEnabled`: default `true`
- `launch_pi` / `launchPi`: default `false` unless an initial prompt asks for a launch
- `pi_bin` / `PI_BIN`: default `pi`

## Install

For a durable local install, copy the plugin into the active Hermes profile and enable it:

```bash
src=/home/bernat/.hermes/kanban/workspaces/t_eef5f6f7/hermes-pi-workspaces
dst=~/.hermes/plugins/hermes-pi-workspaces
mkdir -p ~/.hermes/plugins
cp -a "$src" "$dst"
hermes plugins enable hermes-pi-workspaces
```

For development, a symlink also works, but do not symlink from an ephemeral Kanban scratch workspace if you plan to archive/GC the task:

```bash
mkdir -p ~/.hermes/plugins
ln -s /path/to/hermes-pi-workspaces ~/.hermes/plugins/hermes-pi-workspaces
hermes plugins enable hermes-pi-workspaces
```

Restart Hermes or start a fresh session after enabling so the `pi_workspaces` toolset is loaded. Verify with:

```bash
hermes plugins list --plain --no-bundled
hermes tools list | grep pi_workspaces
```

## Verification

```bash
python -m py_compile __init__.py schemas.py tools.py workspace_manager.py verify_plugin.py
python verify_plugin.py
python -m compileall -q .
```

`verify_plugin.py` simulates Hermes package loading, registers the tools against a fake context, creates a temporary git repo, creates Hermes-owned workspaces/worktrees, checks state/history, and tests the Kanban task-id path.

Additional manual validation evidence and the ownership-boundary checklist are in `docs/validation.md`.
