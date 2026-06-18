"""Tool schemas for the native hermes-pi-workspaces plugin."""

TASK_ID = {
    "type": "string",
    "description": "Workspace task id. Canonical field is taskRef; task_id/task remain compatibility aliases.",
}

PROMPT = {"type": "string", "description": "Instruction or prompt to send inline to the workspace Pi session through pi-bridge."}

REPOS = {
    "type": "array",
    "items": {"type": "string"},
    "description": "Explicit git repository paths. If omitted, the plugin discovers repos from projectRoots/project_roots and projectKey/project_key.",
}

COMMON_CONFIG_PROPS = {
    "workspaceRoot": {"type": "string", "description": "Canonical workspace root. Default: ~/pepito/workspaces or settings.json."},
    "projectRoots": {"type": "array", "items": {"type": "string"}, "description": "Canonical root directories to scan for pepito.toml git repos."},
    "reuseExisting": {"type": "boolean", "description": "Canonical reuse policy. Default true."},
    "tmuxEnabled": {"type": "boolean", "description": "Canonical visible-runtime enablement. Default true; set false to opt out when Pi launch is also false/omitted."},
    "runtimeSelection": {"type": "string", "enum": ["auto", "tmux", "herdr"], "description": "Visible runtime selector. Default auto prefers Herdr when HERDR_ENV=1 or HERDR_SOCKET_PATH is set and the herdr CLI is available, otherwise tmux."},
    "launchPiDefault": {"type": "boolean", "description": "Canonical Pi launch default. Default true; set false to create/open the workspace without launching Pi."},
    "piBin": {"type": "string", "description": "Canonical Pi command launched inside the selected visible runtime; tmux/Herdr use exec. Default PI_BIN or pi. This is not pi-bridge."},
    "piCommand": {"type": "string", "description": "Compatibility alias for piBin/Pi command."},
    "commandTimeoutMs": {"type": "integer", "description": "Canonical command timeout in milliseconds."},
    "maxDiscoveryDepth": {"type": "integer", "description": "Canonical repo discovery depth."},
    "dashboard": {"type": "object", "description": "Dashboard settings that use the same shared WorkspaceConfig schema."},
    "bridge": {"type": "object", "description": "Bridge settings: enabled, discoveryTimeoutMs, requireAckForInteractiveControls. The pi-bridge runtime tool is not configured here."},
    "fallback": {"type": "object", "description": "Fallback settings: enabled, allowTmuxSendKeys, requireVerifiedCwd, labelDegradedControls."},
    "compatibility": {"type": "object", "description": "Compatibility settings for legacy metadata/settings during migration."},
    "diagnostics": {"type": "boolean", "description": "Return source diagnostics where available."},
    # Compatibility aliases preserved during migration.
    "workspace_root": {"type": "string", "description": "Compatibility alias for workspaceRoot."},
    "project_roots": {"type": "array", "items": {"type": "string"}, "description": "Compatibility alias for projectRoots."},
    "reuse": {"type": "boolean", "description": "Compatibility alias for reuseExisting."},
    "tmux": {"type": "boolean", "description": "Compatibility alias for tmuxEnabled/requested visible runtime session."},
    "launch_pi": {"type": "boolean", "description": "Compatibility alias for launchPiDefault/requested Pi launch."},
    "pi_bin": {"type": "string", "description": "Compatibility alias for piBin/Pi command."},
    "timeout": {"type": "integer", "description": "Compatibility timeout alias in seconds or milliseconds."},
}

COMMON_CREATE_PROPS = {
    "taskRef": TASK_ID,
    "task_id": TASK_ID,
    "projectKey": {"type": "string", "description": "Canonical project key from pepito.toml [project].key. Matching is case-insensitive; if no key matches, the tool falls back to [project].name. Optional when repos are explicit."},
    "project_key": {"type": "string", "description": "Compatibility alias for projectKey."},
    "repos": REPOS,
    "prompt": {"type": "string", "description": "Initial prompt text for the workspace. By default Hermes creates the selected visible runtime, launches Pi, waits for bridge registration, and sends this text inline through bridge control."},
    "prompt_file": {"type": "string", "description": "Explicit debug/audit prompt source file to read into the inline prompt. Normal sends do not require or create .md prompt files."},
    "cwd": {"type": "string", "description": "Caller cwd/launch context for resolving project-scoped configuration."},
    "requested_by": {"type": "string", "description": "External caller identity, e.g. hermes, jira, or another orchestrator."},
    "request_id": {"type": "string", "description": "Idempotency/correlation id for the external request."},
    "baseBranch": {"type": "string", "description": "Canonical git base branch/ref."},
    "base_branch": {"type": "string", "description": "Compatibility alias for baseBranch."},
    "urgent": {"type": "boolean", "description": "Use urgent branch policy when configured."},
    "dryRun": {"type": "boolean", "description": "Canonical plan without creating branches/worktrees."},
    "dry_run": {"type": "boolean", "description": "Compatibility alias for dryRun."},
    **COMMON_CONFIG_PROPS,
}

PI_WORKSPACE_CREATE = {
    "name": "pi_workspace_create",
    "description": "Deterministically resolve configured projectRoots, read pepito.toml internally, create/reuse worktrees and branches, then create the selected visible runtime, launch the Pi command, and send any prompt inline through the standard pi-bridge runtime protocol when available. AI callers should only call this tool; legacy skills/manual find/read/tmux steps are not part of this path.",
    "parameters": {"type": "object", "properties": COMMON_CREATE_PROPS},
}

PI_WORKSPACE_LIST = {
    "name": "pi_workspace_list",
    "description": "List Hermes-owned and compatible legacy Pi/vstack workspaces from workspaceRoot metadata.",
    "parameters": {"type": "object", "properties": {**COMMON_CONFIG_PROPS, "projectKey": COMMON_CREATE_PROPS["projectKey"], "project_key": COMMON_CREATE_PROPS["project_key"], "status": {"type": "string"}}},
}

PI_WORKSPACE_STATE = {
    "name": "pi_workspace_state",
    "description": "Return durable metadata plus rebuilt runtime snapshot for a Hermes-owned workspace.",
    "parameters": {"type": "object", "properties": {"taskRef": TASK_ID, "task_id": TASK_ID, **COMMON_CONFIG_PROPS}},
}

PI_WORKSPACE_SEND = {
    "name": "pi_workspace_send",
    "description": "Send a prompt through pi-bridge first, then explicit degraded/manual fallback if configured.",
    "parameters": {
        "type": "object",
        "properties": {"taskRef": TASK_ID, "task_id": TASK_ID, "prompt": PROMPT, **COMMON_CONFIG_PROPS},
        "required": ["prompt"],
    },
}

PI_WORKSPACE_STEER = {"name": "pi_workspace_steer", "description": "Steer a running workspace session when transport/task support is available.", "parameters": PI_WORKSPACE_SEND["parameters"]}
PI_WORKSPACE_FOLLOW_UP = {"name": "pi_workspace_follow_up", "description": "Send a follow-up prompt to a workspace session.", "parameters": PI_WORKSPACE_SEND["parameters"]}
PI_WORKSPACE_ABORT = {"name": "pi_workspace_abort", "description": "Attempt semantic abort. Currently unavailable unless bridge abort support exists; does not kill tmux.", "parameters": PI_WORKSPACE_STATE["parameters"]}

PI_WORKSPACE_HISTORY = {
    "name": "pi_workspace_history",
    "description": "Read prompt/control/history metadata for a workspace.",
    "parameters": {"type": "object", "properties": {"taskRef": TASK_ID, "task_id": TASK_ID, **COMMON_CONFIG_PROPS, "limit": {"type": "integer", "minimum": 1, "maximum": 100}}},
}
PI_WORKSPACE_RESULT = {"name": "pi_workspace_result", "description": "Read .pepito/result.json for a workspace when the running Pi agent wrote one.", "parameters": PI_WORKSPACE_STATE["parameters"]}
PI_WORKSPACE_STOP = {"name": "pi_workspace_stop", "description": "Stop the tmux session recorded for a workspace. This is destructive and separate from abort.", "parameters": PI_WORKSPACE_STATE["parameters"]}
PI_WORKSPACE_CLEAN = {
    "name": "pi_workspace_clean",
    "description": "Remove workspace worktrees and optionally delete created branches. Destructive; requires confirm=true.",
    "parameters": {"type": "object", "properties": {"taskRef": TASK_ID, "task_id": TASK_ID, **COMMON_CONFIG_PROPS, "confirm": {"type": "boolean", "description": "Must be true."}}, "required": ["confirm"]},
}

CONFIG_SCOPE = {"type": "string", "enum": ["user", "project"], "description": "Persist/read user-level settings or nearest project .pi/settings.json."}
CONFIG_PAYLOAD = {
    "type": "object",
    "description": "Canonical Hermes Pi Workspaces settings payload. Compatibility aliases are accepted and normalized on write.",
    "properties": COMMON_CONFIG_PROPS,
}
PI_WORKSPACE_CONFIG_GET = {
    "name": "pi_workspace_config_get",
    "description": "Return effective Hermes Pi Workspaces config, source diagnostics, and the target settings path for user/project scope.",
    "parameters": {"type": "object", "properties": {"scope": CONFIG_SCOPE, "cwd": COMMON_CREATE_PROPS["cwd"], **COMMON_CONFIG_PROPS}},
}
PI_WORKSPACE_CONFIG_VALIDATE = {
    "name": "pi_workspace_config_validate",
    "description": "Validate a Hermes Pi Workspaces config payload without persisting it.",
    "parameters": {"type": "object", "properties": {"scope": CONFIG_SCOPE, "cwd": COMMON_CREATE_PROPS["cwd"], "config": CONFIG_PAYLOAD, **COMMON_CONFIG_PROPS}},
}
PI_WORKSPACE_CONFIG_SET = {
    "name": "pi_workspace_config_set",
    "description": "Persist canonical Hermes Pi Workspaces config to user settings or nearest project .pi/settings.json while preserving unrelated settings.",
    "parameters": {"type": "object", "properties": {"scope": CONFIG_SCOPE, "cwd": COMMON_CREATE_PROPS["cwd"], "config": CONFIG_PAYLOAD, **COMMON_CONFIG_PROPS}},
}

DASHBOARD_ACTION = {"type": "string", "enum": ["send", "follow-up", "steer", "abort", "stop", "attach", "open", "clean", "inspect", "refresh"], "description": "Dashboard action. `open` launches/reuses the selected visible runtime + Pi by default and can send payload.prompt inline through bridge."}
PI_WORKSPACE_DASHBOARD_LIST = {"name": "pi_workspace_dashboard_list", "description": "Return active/inactive/running/thinking/waiting/error dashboard projections.", "parameters": PI_WORKSPACE_LIST["parameters"]}
PI_WORKSPACE_DASHBOARD_DETAIL = {"name": "pi_workspace_dashboard_detail", "description": "Return detail projection, diagnostics, history, and result for one workspace.", "parameters": PI_WORKSPACE_STATE["parameters"]}
PI_WORKSPACE_DASHBOARD_REFRESH = {"name": "pi_workspace_dashboard_refresh", "description": "Refresh one workspace or the full dashboard projection.", "parameters": {"type": "object", "properties": {"taskRef": TASK_ID, "task_id": TASK_ID, **COMMON_CONFIG_PROPS}}}
PI_WORKSPACE_DASHBOARD_CAPABILITIES = {"name": "pi_workspace_dashboard_capabilities", "description": "Return action availability and unavailable reasons for one workspace.", "parameters": PI_WORKSPACE_STATE["parameters"]}
PI_WORKSPACE_DASHBOARD_ACTION = {"name": "pi_workspace_dashboard_action", "description": "Run a dashboard action through Hermes-owned workspace controls.", "parameters": {"type": "object", "properties": {"taskRef": TASK_ID, "task_id": TASK_ID, "action": DASHBOARD_ACTION, "payload": {"type": "object"}, "prompt": PROMPT, "confirm": {"type": "boolean"}, **COMMON_CONFIG_PROPS}, "required": ["action"]}}
