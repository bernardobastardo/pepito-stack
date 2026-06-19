"""Tool schemas for the native hermes-coding-workspaces plugin."""

TASK_ID = {
    "type": "string",
    "description": "Optional task id/description slug. If omitted, Hermes generates PROJECTKEY-<hash>. If provided without the project-key prefix, Hermes prefixes it.",
}

PROMPT = {"type": "string", "description": "Instruction or prompt to send to the workspace harness. Built-in Pi receives the initial prompt via launch argv so the visible TUI opens normally; optional protocol transports remain configurable."}

REPOS = {
    "type": "array",
    "items": {"type": "string"},
    "description": "Compatibility escape hatch for explicit git repository paths. Normal callers should omit this; Hermes discovers repos from projectRoots and mandatory projectKey.",
}

COMMON_CONFIG_PROPS = {
    "workspaceRoot": {"type": "string", "description": "Canonical workspace root. Default: ~/pepito/workspaces or settings.json."},
    "projectRoots": {"type": "array", "items": {"type": "string"}, "description": "Canonical root directories to scan for pepito.toml git repos."},
    "reuseExisting": {"type": "boolean", "description": "Canonical reuse policy. Default true."},
    "tmuxEnabled": {"type": "boolean", "description": "Compatibility visible-runtime enablement. Herdr is the only communication/runtime intermediary; set false with launchHarnessDefault=false to create without launch."},
    "runtimeSelection": {"type": "string", "enum": ["auto", "tmux", "herdr"], "description": "Compatibility runtime selector. Herdr is canonical; tmux no longer acts as a communication fallback."},
    "launchHarnessDefault": {"type": "boolean", "description": "Canonical harness launch default. Default true; set false to create/open the workspace without launching a harness."},
    "harness": {
        "oneOf": [{"type": "string"}, {"type": "object"}],
        "description": (
            "Canonical harness selector or object. Built-ins include pi, claude-code, opencode, and codex. "
            "When omitted, Pi is the fallback default, and project pepito.toml can override it. "
            "Objects may include id, label, command/argv, env, protocol/communication (for example pi-rpc or jsonl-rpc), and initialPromptMode (for example argv)."
        ),
    },
    "harnesses": {"type": "object", "description": "Configured custom harness map keyed by harness id. Values may be command strings or objects with label, command/argv, and env."},
    "herdr": {"type": "object", "description": "Herdr settings such as bin, focus, split, enabled, and require."},
    "launchPiDefault": {"type": "boolean", "description": "Compatibility alias for launchHarnessDefault."},
    "piBin": {"type": "string", "description": "Compatibility Pi harness command alias. New callers should use harness."},
    "piCommand": {"type": "string", "description": "Compatibility alias for piBin/Pi command."},
    "commandTimeoutMs": {"type": "integer", "description": "Canonical command timeout in milliseconds."},
    "maxDiscoveryDepth": {"type": "integer", "description": "Canonical repo discovery depth."},
    "dashboard": {"type": "object", "description": "Dashboard settings that use the same shared WorkspaceConfig schema."},
    "bridge": {"type": "object", "description": "Legacy bridge settings retained for migration only; prompt/control delivery uses Herdr."},
    "fallback": {"type": "object", "description": "Legacy fallback settings retained for migration only; tmux send-keys fallback is not used for Herdr controls."},
    "compatibility": {"type": "object", "description": "Compatibility settings for legacy metadata/settings during migration."},
    "diagnostics": {"type": "boolean", "description": "Return source diagnostics where available."},
    # Compatibility aliases preserved during migration.
    "workspace_root": {"type": "string", "description": "Compatibility alias for workspaceRoot."},
    "project_roots": {"type": "array", "items": {"type": "string"}, "description": "Compatibility alias for projectRoots."},
    "reuse": {"type": "boolean", "description": "Compatibility alias for reuseExisting."},
    "tmux": {"type": "boolean", "description": "Compatibility alias for tmuxEnabled/requested visible runtime session."},
    "launch_pi": {"type": "boolean", "description": "Compatibility alias for launchHarnessDefault/requested harness launch."},
    "launch_harness": {"type": "boolean", "description": "Compatibility snake_case alias for launchHarnessDefault."},
    "harness_id": {"type": "string", "description": "Compatibility alias for harness selector."},
    "pi_bin": {"type": "string", "description": "Compatibility alias for piBin/Pi command."},
    "timeout": {"type": "integer", "description": "Compatibility timeout alias in seconds or milliseconds."},
}

COMMON_CREATE_PROPS = {
    "taskRef": TASK_ID,
    "task_id": TASK_ID,
    "projectKey": {"type": "string", "description": "Required project key from pepito.toml [project].key. Hermes discovers matching repos internally; matching is case-insensitive, with [project].name as fallback."},
    "project_key": {"type": "string", "description": "Compatibility alias for projectKey."},
    "repos": REPOS,
    "prompt": {"type": "string", "description": "Optional initial prompt text for the workspace. By default Hermes creates the selected visible runtime and launches Pi with the prompt as an argv argument, so the normal TUI opens and starts processing immediately."},
    "taskDescription": {"type": "string", "description": "Optional human slug appended to auto-generated task ids, e.g. GRU-a1b2c3-fix-login."},
    "task_description": {"type": "string", "description": "Compatibility alias for taskDescription."},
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
    "description": "Deterministically resolve configured projectRoots, read pepito.toml internally, generate/prefix the task id when needed, create/reuse worktrees and branches, then create a Herdr session, launch the selected harness command, and send any prompt inline through Herdr when available. AI callers should only call this tool; legacy skills/manual find/read/tmux steps are not part of this path.",
    "parameters": {"type": "object", "properties": COMMON_CREATE_PROPS, "required": ["projectKey"]},
}

PI_WORKSPACE_LIST = {
    "name": "pi_workspace_list",
    "description": "List Hermes-owned and compatible legacy coding workspaces from workspaceRoot metadata.",
    "parameters": {"type": "object", "properties": {**COMMON_CONFIG_PROPS, "projectKey": COMMON_CREATE_PROPS["projectKey"], "project_key": COMMON_CREATE_PROPS["project_key"], "status": {"type": "string"}}},
}

PI_WORKSPACE_STATE = {
    "name": "pi_workspace_state",
    "description": "Return durable metadata plus rebuilt runtime snapshot for a Hermes-owned workspace.",
    "parameters": {"type": "object", "properties": {"taskRef": TASK_ID, "task_id": TASK_ID, **COMMON_CONFIG_PROPS}},
}

PI_WORKSPACE_SEND = {
    "name": "pi_workspace_send",
    "description": "Send a prompt through Herdr using the recorded agent pane id. No pi-bridge or tmux send-keys fallback is used.",
    "parameters": {
        "type": "object",
        "properties": {"taskRef": TASK_ID, "task_id": TASK_ID, "prompt": PROMPT, **COMMON_CONFIG_PROPS},
        "required": ["prompt"],
    },
}

PI_WORKSPACE_STEER = {"name": "pi_workspace_steer", "description": "Steer a running workspace session when transport/task support is available.", "parameters": PI_WORKSPACE_SEND["parameters"]}
PI_WORKSPACE_FOLLOW_UP = {"name": "pi_workspace_follow_up", "description": "Send a follow-up prompt to a workspace session.", "parameters": PI_WORKSPACE_SEND["parameters"]}
PI_WORKSPACE_ABORT = {"name": "pi_workspace_abort", "description": "Attempt semantic abort. Currently unavailable for generic Herdr harnesses and separate from destructive stop.", "parameters": PI_WORKSPACE_STATE["parameters"]}

PI_WORKSPACE_HISTORY = {
    "name": "pi_workspace_history",
    "description": "Read prompt/control/history metadata for a workspace.",
    "parameters": {"type": "object", "properties": {"taskRef": TASK_ID, "task_id": TASK_ID, **COMMON_CONFIG_PROPS, "limit": {"type": "integer", "minimum": 1, "maximum": 100}}},
}
PI_WORKSPACE_RESULT = {"name": "pi_workspace_result", "description": "Read .pepito/result.json for a workspace when the selected harness wrote one.", "parameters": PI_WORKSPACE_STATE["parameters"]}
PI_WORKSPACE_STOP = {"name": "pi_workspace_stop", "description": "Stop the recorded Herdr pane/workspace for a workspace. This is destructive and separate from abort.", "parameters": PI_WORKSPACE_STATE["parameters"]}
PI_WORKSPACE_CLEAN = {
    "name": "pi_workspace_clean",
    "description": "Remove workspace worktrees and optionally delete created branches. Destructive; requires confirm=true.",
    "parameters": {"type": "object", "properties": {"taskRef": TASK_ID, "task_id": TASK_ID, **COMMON_CONFIG_PROPS, "confirm": {"type": "boolean", "description": "Must be true."}}, "required": ["confirm"]},
}

CONFIG_SCOPE = {"type": "string", "enum": ["user", "project"], "description": "Persist/read user-level settings or nearest project .pi/settings.json."}
CONFIG_PAYLOAD = {
    "type": "object",
    "description": "Canonical Hermes Coding Workspaces settings payload. Compatibility aliases are accepted and normalized on write.",
    "properties": COMMON_CONFIG_PROPS,
}
PI_WORKSPACE_CONFIG_GET = {
    "name": "pi_workspace_config_get",
    "description": "Return effective Hermes Coding Workspaces config, source diagnostics, and the target settings path for user/project scope.",
    "parameters": {"type": "object", "properties": {"scope": CONFIG_SCOPE, "cwd": COMMON_CREATE_PROPS["cwd"], **COMMON_CONFIG_PROPS}},
}
PI_WORKSPACE_CONFIG_VALIDATE = {
    "name": "pi_workspace_config_validate",
    "description": "Validate a Hermes Coding Workspaces config payload without persisting it.",
    "parameters": {"type": "object", "properties": {"scope": CONFIG_SCOPE, "cwd": COMMON_CREATE_PROPS["cwd"], "config": CONFIG_PAYLOAD, **COMMON_CONFIG_PROPS}},
}
PI_WORKSPACE_CONFIG_SET = {
    "name": "pi_workspace_config_set",
    "description": "Persist canonical Hermes Coding Workspaces config to user settings or nearest project .pi/settings.json while preserving unrelated settings.",
    "parameters": {"type": "object", "properties": {"scope": CONFIG_SCOPE, "cwd": COMMON_CREATE_PROPS["cwd"], "config": CONFIG_PAYLOAD, **COMMON_CONFIG_PROPS}},
}

DASHBOARD_ACTION = {"type": "string", "enum": ["send", "follow-up", "steer", "abort", "stop", "attach", "open", "clean", "inspect", "refresh"], "description": "Dashboard action. `open` launches/reuses the selected Herdr harness session by default and can send payload.prompt inline through Herdr."}
PI_WORKSPACE_DASHBOARD_LIST = {"name": "pi_workspace_dashboard_list", "description": "Return active/inactive/running/thinking/waiting/error dashboard projections.", "parameters": PI_WORKSPACE_LIST["parameters"]}
PI_WORKSPACE_DASHBOARD_DETAIL = {"name": "pi_workspace_dashboard_detail", "description": "Return detail projection, diagnostics, history, and result for one workspace.", "parameters": PI_WORKSPACE_STATE["parameters"]}
PI_WORKSPACE_DASHBOARD_REFRESH = {"name": "pi_workspace_dashboard_refresh", "description": "Refresh one workspace or the full dashboard projection.", "parameters": {"type": "object", "properties": {"taskRef": TASK_ID, "task_id": TASK_ID, **COMMON_CONFIG_PROPS}}}
PI_WORKSPACE_DASHBOARD_CAPABILITIES = {"name": "pi_workspace_dashboard_capabilities", "description": "Return action availability and unavailable reasons for one workspace.", "parameters": PI_WORKSPACE_STATE["parameters"]}
PI_WORKSPACE_DASHBOARD_ACTION = {"name": "pi_workspace_dashboard_action", "description": "Run a dashboard action through Hermes-owned workspace controls.", "parameters": {"type": "object", "properties": {"taskRef": TASK_ID, "task_id": TASK_ID, "action": DASHBOARD_ACTION, "payload": {"type": "object"}, "prompt": PROMPT, "confirm": {"type": "boolean"}, **COMMON_CONFIG_PROPS}, "required": ["action"]}}
