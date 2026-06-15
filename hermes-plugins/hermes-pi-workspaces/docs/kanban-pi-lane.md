# Hermes Kanban lane backed by Pi runtime

This answers: “can Kanban tasks assigned to a certain agent run through the Pi workspace system?”

Yes. Hermes remains the Kanban dispatcher/source of truth, and this plugin now also owns workspace creation/management. Pi is only the runtime launched inside the workspace.

## Recommended MVP

Create a Hermes profile, for example `pi-worker`, with this plugin enabled. Assign Kanban tasks to that profile.

At runtime:

1. Hermes dispatcher claims the task and starts `hermes -p pi-worker chat -q "work kanban task <id>"`.
2. The profile reads the task with `kanban_show()`.
3. The profile calls `pi_workspace_create_for_kanban(...)`.
4. The plugin uses the same Hermes task id as the workspace/branch id.
5. The plugin creates/reuses git branches and worktrees, writes metadata, and optionally opens tmux + launches `pi` in the task worktree.
6. The Hermes profile polls/steers via `pi_workspace_state`, `pi_workspace_history`, `pi_workspace_result`, etc.
7. The Hermes profile calls `kanban_complete()` or `kanban_block()` so the board stays correct.

## Task ids

Use the Hermes Kanban id directly. Example:

```text
Hermes task id:    t_eef5f6f7
Workspace id/path: t_eef5f6f7
Git branch:        t_eef5f6f7
```

Do not try to change Hermes task ids. They are primary keys in Hermes Kanban and are referenced by dependencies, comments, runs, logs, and workspace paths.

## Boundary

Hermes owns:

- Kanban task dependencies, assignees, retries, comments and review/block state
- workspace id mapping
- repo discovery/selection
- branch/worktree creation/reuse
- workspace metadata
- inline prompt records and bridge-first prompt delivery
- optional tmux launch/stop

Pi owns:

- the actual coding-agent runtime once launched inside the workspace
- session behavior and any result artifact it writes back

## Does the plugin talk to tmux?

Yes, when requested. The plugin may create/reuse a tmux session because workspace/runtime launch is now a Hermes-plugin responsibility. This is not hidden behind a Pi workspace CLI anymore.

The launched Pi session must load `pi-session-bridge` for live prompt delivery. Hermes uses the PATH-resolved `pi-bridge` control client after the session is registered; tmux remains the local UI/fallback.

## Example worker behavior

A `pi-worker` profile skill can be as simple as:

```text
1. kanban_show()
2. choose required repo paths from the task body/project mapping
3. pi_workspace_create_for_kanban(repos=[...], prompt=<task title/body>)
4. poll pi_workspace_result(task_id=$HERMES_KANBAN_TASK)
5. kanban_complete(...) when result is done, or kanban_block(...) if Pi needs input/fails
```

The plugin provides the workspace/tool boundary. The profile/skill defines policy for repository selection and for when the Hermes task should be marked done.
