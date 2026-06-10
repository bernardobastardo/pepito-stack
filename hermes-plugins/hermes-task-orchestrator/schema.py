"""Tool schema for the Hermes task orchestrator plugin."""

from __future__ import annotations

TASK_ORCHESTRATOR_SCHEMA = {
    "name": "task_orchestrator_run",
    "description": (
        "Create or resolve a Hermes Kanban task, prepare a Pi workspace seam, "
        "and launch a Pi executor seam with structured lifecycle output."
    ),
    "parameters": {
        "type": "object",
        "properties": {
            "source": {
                "type": "string",
                "description": "Task source adapter. MVP supports hermes-kanban.",
                "enum": ["hermes-kanban"],
                "default": "hermes-kanban",
            },
            "project_key": {
                "type": "string",
                "description": "Project key. For hermes-kanban this is the board key.",
            },
            "title": {
                "type": "string",
                "description": "Durable task title.",
            },
            "description": {
                "type": "string",
                "description": "Optional durable task description/body.",
            },
            "prompt": {
                "type": "string",
                "description": "Optional execution prompt for the workspace and executor.",
            },
            "workspace_provider": {
                "type": "string",
                "description": "Workspace provider adapter. MVP supports pi-workspaces.",
                "enum": ["pi-workspaces"],
                "default": "pi-workspaces",
            },
            "executor": {
                "type": "string",
                "description": "Executor adapter. MVP supports pi.",
                "enum": ["pi"],
                "default": "pi",
            },
            "repos": {
                "type": "array",
                "items": {"type": "string"},
                "description": "Optional repository paths or URLs for workspace preparation.",
                "default": [],
            },
            "project_roots": {
                "type": "array",
                "items": {"type": "string"},
                "description": "Optional project root hints for workspace preparation.",
                "default": [],
            },
            "base_branch": {
                "type": "string",
                "description": "Optional base branch hint for workspace preparation.",
            },
        },
        "required": ["title"],
        "additionalProperties": False,
    },
}
