"""Tool schemas for the native hermes-pi-workspaces plugin."""

TASK_ID = {
    "type": "string",
    "description": "Workspace task id. For Hermes Kanban lanes this is the Hermes task id, e.g. t_eef5f6f7.",
}

PROMPT = {
    "type": "string",
    "description": "Instruction or prompt to write/send to the workspace session.",
}

REPOS = {
    "type": "array",
    "items": {"type": "string"},
    "description": "Explicit git repository paths. If omitted, the plugin discovers repos from project_roots/projectRoots and project_key.",
}

COMMON_CREATE_PROPS = {
    "task_id": TASK_ID,
    "project_key": {"type": "string", "description": "Project key from pepito.toml [project].key; optional when repos are explicit."},
    "repos": REPOS,
    "project_roots": {"type": "array", "items": {"type": "string"}, "description": "Root directories to scan for pepito.toml git repos."},
    "workspace_root": {"type": "string", "description": "Where Hermes stores task workspaces. Default: ~/pepito/workspaces or settings.json."},
    "prompt": {"type": "string", "description": "Initial prompt text for the workspace. Mutually exclusive with prompt_file."},
    "prompt_file": {"type": "string", "description": "Path to an initial prompt file. Mutually exclusive with prompt."},
    "cwd": {"type": "string", "description": "Caller cwd/launch context, defaulting to HERMES_KANBAN_WORKSPACE in Kanban workers."},
    "requested_by": {"type": "string", "description": "External caller identity, e.g. hermes, hermes-kanban, jira."},
    "request_id": {"type": "string", "description": "Idempotency/correlation id for the external request."},
    "base_branch": {"type": "string", "description": "Explicit git base branch/ref. Otherwise uses pepito.toml workspace.default_branch or main."},
    "urgent": {"type": "boolean", "description": "Use urgent branch policy when configured."},
    "reuse": {"type": "boolean", "description": "Reuse an existing compatible workspace/branch/worktree. Default true."},
    "dry_run": {"type": "boolean", "description": "Plan without creating branches/worktrees."},
    "tmux": {"type": "boolean", "description": "Open or reuse a tmux session for the workspace."},
    "launch_pi": {"type": "boolean", "description": "Launch `pi` inside tmux. If false, open a shell in the workspace."},
    "pi_bin": {"type": "string", "description": "Pi executable name/path. Default PI_BIN or pi."},
    "timeout": {"type": "integer", "description": "Command timeout in seconds."},
}

PI_WORKSPACE_CREATE = {
    "name": "pi_workspace_create",
    "description": (
        "Create/manage a workspace natively from Hermes: discover or use explicit git repos, "
        "create/reuse task branches and worktrees, write .pepito-workspace metadata, "
        "and optionally open tmux/Pi. This replaces the old Pi-side pi-workspace CLI owner."
    ),
    "parameters": {"type": "object", "properties": COMMON_CREATE_PROPS},
}

PI_WORKSPACE_CREATE_FOR_KANBAN = {
    "name": "pi_workspace_create_for_kanban",
    "description": (
        "Create/manage a native Hermes workspace for the current Hermes Kanban task. "
        "Defaults task_id to HERMES_KANBAN_TASK, cwd to HERMES_KANBAN_WORKSPACE, "
        "requested_by to hermes-kanban, and request_id to HERMES_KANBAN_RUN_ID."
    ),
    "parameters": {"type": "object", "properties": COMMON_CREATE_PROPS},
}

PI_WORKSPACE_LIST = {
    "name": "pi_workspace_list",
    "description": "List Hermes-owned Pi/vstack workspaces from workspace_root metadata.",
    "parameters": {
        "type": "object",
        "properties": {
            "workspace_root": COMMON_CREATE_PROPS["workspace_root"],
            "project_key": COMMON_CREATE_PROPS["project_key"],
            "status": {"type": "string", "description": "Optional metadata status filter."},
        },
    },
}

PI_WORKSPACE_STATE = {
    "name": "pi_workspace_state",
    "description": "Return metadata, worktree existence, and tmux liveness for a Hermes-owned workspace.",
    "parameters": {
        "type": "object",
        "properties": {"task_id": TASK_ID, "workspace_root": COMMON_CREATE_PROPS["workspace_root"]},
        "required": ["task_id"],
    },
}

PI_WORKSPACE_SEND = {
    "name": "pi_workspace_send",
    "description": "Write/send a prompt artifact to an existing workspace tmux/Pi session.",
    "parameters": {
        "type": "object",
        "properties": {
            "task_id": TASK_ID,
            "workspace_root": COMMON_CREATE_PROPS["workspace_root"],
            "prompt": PROMPT,
            "allow_tmux_fallback": {"type": "boolean", "description": "Allow explicit tmux/manual fallback when no bridge target is live."},
        },
        "required": ["task_id", "prompt"],
    },
}

PI_WORKSPACE_STEER = {
    "name": "pi_workspace_steer",
    "description": "Steer a running workspace session with an instruction prompt.",
    "parameters": PI_WORKSPACE_SEND["parameters"],
}

PI_WORKSPACE_FOLLOW_UP = {
    "name": "pi_workspace_follow_up",
    "description": "Send a follow-up prompt to a workspace session.",
    "parameters": PI_WORKSPACE_SEND["parameters"],
}

PI_WORKSPACE_HISTORY = {
    "name": "pi_workspace_history",
    "description": "Read prompt/history metadata for a workspace.",
    "parameters": {
        "type": "object",
        "properties": {
            "task_id": TASK_ID,
            "workspace_root": COMMON_CREATE_PROPS["workspace_root"],
            "limit": {"type": "integer", "minimum": 1, "maximum": 100},
        },
        "required": ["task_id"],
    },
}

PI_WORKSPACE_RESULT = {
    "name": "pi_workspace_result",
    "description": "Read .pepito/result.json for a workspace when the running Pi agent wrote one.",
    "parameters": PI_WORKSPACE_STATE["parameters"],
}

PI_WORKSPACE_STOP = {
    "name": "pi_workspace_stop",
    "description": "Stop the tmux session recorded for a workspace, if present.",
    "parameters": PI_WORKSPACE_STATE["parameters"],
}

PI_WORKSPACE_CLEAN = {
    "name": "pi_workspace_clean",
    "description": "Remove workspace worktrees and optionally delete created branches. Destructive; requires confirm=true.",
    "parameters": {
        "type": "object",
        "properties": {
            "task_id": TASK_ID,
            "workspace_root": COMMON_CREATE_PROPS["workspace_root"],
            "confirm": {"type": "boolean", "description": "Must be true."},
        },
        "required": ["task_id", "confirm"],
    },
}
