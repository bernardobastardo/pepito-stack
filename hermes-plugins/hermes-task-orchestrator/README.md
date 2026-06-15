# Hermes Task Orchestrator Plugin

`hermes-task-orchestrator` is a bundled standalone plugin that registers the model-facing `task_orchestrator_run` tool. The MVP creates or resolves a durable Hermes Kanban task, calls the Hermes-owned Pi workspace provider, calls a Pi executor seam only after workspace preparation succeeds, and returns one structured response.

The plugin is opt-in. Enable the bundled plugin through `plugins.enabled` and expose the `task-orchestrator` toolset through normal Hermes tool configuration. The MVP does not change core default toolsets.

## Direct launch flow

1. Validate input.
2. Create or resolve a durable task through the selected task source.
3. Prepare a workspace through the selected workspace provider.
4. Stop and block the task if the workspace provider fails with a structured error.
5. Launch or attach the selected executor only after workspace preparation succeeds.
6. Preserve degraded/manual runtime status instead of returning unavailable stubs when Hermes can prepare a workspace.
7. Map executor status back to source lifecycle status and return the orchestration response.

Direct launch bypasses Kanban dispatcher spawning for this MVP.

## Tool input contract

```json
{
  "source": "hermes-kanban",
  "project_key": "string",
  "title": "string",
  "description": "string|null",
  "prompt": "string|null",
  "workspace_provider": "pi-workspaces",
  "executor": "pi",
  "repos": ["string"],
  "project_roots": ["string"],
  "base_branch": "string|null"
}
```

`title` is required. At least one of `description` or `prompt` is required. For `source="hermes-kanban"`, `project_key` is the Kanban board key.

## Orchestrator response contract

```json
{
  "ok": false,
  "status": "blocked",
  "task": {
    "source": "hermes-kanban",
    "id": "t_...",
    "project_key": "board-key",
    "title": "string",
    "status": "created/todo|running|blocked|needs-review|completed",
    "source_status": "ready|running|blocked|review|done"
  },
  "workspace": {
    "provider": "pi-workspaces",
    "workspace_id": null,
    "workspace_path": null,
    "branch": null,
    "prompt_artifact": null
  },
  "executor": {
    "name": "pi",
    "run_id": null,
    "status": "failed",
    "pid": null,
    "url": null
  },
  "error": {
    "code": "unavailable-provider",
    "message": "string",
    "adapter": "pi-workspaces",
    "integration_point": "string"
  }
}
```

On failure, `ok=false`, `status` reflects the normalized lifecycle state after failure, and `error` is structured. Validation failures return `task=null`, `workspace=null`, and `executor=null`.

## Task source contract

The MVP supports `hermes-kanban` only. The source adapter owns task visibility and durable lifecycle transitions only. It does not create git worktrees, prepare Pi workspaces, or launch executors.

Request:

```json
{
  "source": "hermes-kanban",
  "project_key": "board-key",
  "title": "string",
  "description": "string|null",
  "prompt": "string|null",
  "metadata": {
    "workspace_provider": "pi-workspaces",
    "executor": "pi"
  }
}
```

Response:

```json
{
  "source": "hermes-kanban",
  "task": {
    "id": "t_...",
    "project_key": "board-key",
    "title": "string",
    "body": "string|null",
    "status": "created/todo|running|blocked|needs-review|completed",
    "source_status": "triage|todo|scheduled|ready|running|blocked|review|done|archived",
    "workspace_path": "string|null",
    "branch_name": "string|null"
  },
  "created": true
}
```

Repeated identical requests use this idempotency key:

```text
task-orchestrator:v1:{source}:{project_key}:{sha256(title + description + prompt)}
```

## Workspace provider contract

The MVP supports the `pi-workspaces` seam only. The workspace provider owns workspace creation, lookup, and metadata only.

Request:

```json
{
  "project_key": "string",
  "title": "string",
  "prompt": "string",
  "repos": ["path-or-url"],
  "project_roots": ["absolute path"],
  "base_branch": "string|null",
  "metadata": {
    "source": "hermes-kanban",
    "task_id": "t_...",
    "board": "project_key"
  }
}
```

Response:

```json
{
  "ok": true,
  "workspace": {
    "provider": "pi-workspaces",
    "workspace_id": "string|null",
    "workspace_path": "string|null",
    "branch": "string|null",
    "prompt_artifact": "string|null"
  },
  "error": null
}
```

The provider calls `hermes-pi-workspaces` directly. It returns `ok=true` with workspace id/path/branch/prompt artifact when Hermes can create or reuse a workspace, and returns `workspace-prepare-failed` only for concrete preparation errors.

## Executor contract

The MVP supports the `pi` seam only. The executor owns running work inside a prepared workspace only.

Request:

```json
{
  "workspace_id": "string|null",
  "workspace_path": "string|null",
  "prompt_artifact": "string|null",
  "prompt": "string"
}
```

Response:

```json
{
  "ok": true,
  "executor": {
    "name": "pi",
    "run_id": "string|null",
    "status": "running|blocked|needs-review|completed|failed",
    "pid": 12345,
    "url": "string|null"
  },
  "error": null
}
```

The executor calls `hermes-pi-workspaces` runtime helpers to launch or attach tmux/Pi. When tmux/Pi cannot be verified, the executor preserves structured degraded/manual diagnostics and may return normalized `blocked` status without using the old unavailable-executor stub.

## Unavailable error contracts

`workspace-prepare-failed` means the task exists, but Hermes-owned workspace preparation failed. The orchestrator blocks the source task and does not call the executor.

`executor-launch-failed` means the task exists and workspace context exists, but Hermes runtime launch/attach raised a concrete error. If launch is merely degraded or manual-action-required, the executor returns structured diagnostics instead of the old unavailable-executor stub.

Errors include `code`, `message`, `adapter`, and `integration_point`.

## Lifecycle mapping

| Normalized status | Hermes Kanban status |
| --- | --- |
| `created/todo` | `todo`, `ready`, `scheduled`, or `triage` |
| `running` | `running` |
| `blocked` | `blocked` |
| `needs-review` | `review` |
| `completed` | `done` |

The default `needs-review` mapping uses the formal Kanban `review` status.

## Adapter boundaries and non-goals

Task-source adapters own task visibility and lifecycle transitions. Workspace providers own workspace metadata and preparation. Executors own running work in a prepared workspace. The orchestrator owns composition, status mapping, and structured error reporting.

The MVP does not implement Jira, custom task sources, OpenCode, Claude Code, Codex, generic CLI executors, Kanban dispatcher integration, or non-Pi runtimes. Workspace/worktree/tmux/bridge/dashboard internals remain owned by `hermes-pi-workspaces`; the orchestrator only calls provider/executor seams.
