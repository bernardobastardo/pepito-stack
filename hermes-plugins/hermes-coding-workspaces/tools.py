"""Handlers for the hermes-coding-workspaces plugin.

Unlike the old Pi-side workspace extension, this plugin owns the
workspace control plane inside Hermes: discovery, worktree/branch creation,
metadata, visible runtime/Pi launch, status/history/result, and cleanup.
"""

from __future__ import annotations

import json
import shutil
from collections.abc import Callable
from typing import Any

from . import config_tools
from . import dashboard_api
from . import schemas
from . import workspace_manager as wm


def check_available() -> bool:
    """Expose tools when the minimum native workspace dependency is present."""
    return shutil.which("git") is not None


def _json(payload: dict[str, Any]) -> str:
    if "success" not in payload:
        payload = {"success": True, **payload}
    return json.dumps(payload, ensure_ascii=False)


def _handle_errors(fn: Callable[[dict[str, Any]], dict[str, Any]], args: dict[str, Any]) -> str:
    try:
        return _json(fn(args or {}))
    except Exception as exc:  # Hermes handlers should return JSON on all paths.
        return json.dumps(
            {
                "success": False,
                "error": str(exc),
                "error_type": type(exc).__name__,
            },
            ensure_ascii=False,
        )


def _handler(fn: Callable[[dict[str, Any]], dict[str, Any]]) -> Callable[..., str]:
    def wrapped(args: dict[str, Any], **kwargs: Any) -> str:
        del kwargs
        return _handle_errors(fn, args or {})

    return wrapped


def _schema_with_name(schema: dict[str, Any], name: str) -> dict[str, Any]:
    aliased = dict(schema)
    aliased["name"] = name
    return aliased


def _tool(name: str, schema: dict[str, Any], handler: Callable[..., str], toolset: str) -> dict[str, Any]:
    return {"name": name, "schema": _schema_with_name(schema, name), "handler": handler, "toolset": toolset}


_TOOL_DEFS = [
    ("pi_workspace_config_get", schemas.PI_WORKSPACE_CONFIG_GET, _handler(config_tools.config_get)),
    ("pi_workspace_config_set", schemas.PI_WORKSPACE_CONFIG_SET, _handler(config_tools.config_set)),
    ("pi_workspace_config_validate", schemas.PI_WORKSPACE_CONFIG_VALIDATE, _handler(config_tools.config_validate)),
    ("pi_workspace_create", schemas.PI_WORKSPACE_CREATE, _handler(wm.create_workspace)),
    ("pi_workspace_list", schemas.PI_WORKSPACE_LIST, _handler(wm.list_workspaces)),
    ("pi_workspace_state", schemas.PI_WORKSPACE_STATE, _handler(wm.state_workspace)),
    ("pi_workspace_send", schemas.PI_WORKSPACE_SEND, _handler(lambda args: wm.prompt_command(args, "send"))),
    ("pi_workspace_steer", schemas.PI_WORKSPACE_STEER, _handler(lambda args: wm.prompt_command(args, "steer"))),
    ("pi_workspace_follow_up", schemas.PI_WORKSPACE_FOLLOW_UP, _handler(lambda args: wm.prompt_command(args, "follow-up"))),
    ("pi_workspace_abort", schemas.PI_WORKSPACE_ABORT, _handler(lambda args: wm.prompt_command({**args, "prompt": "abort"}, "abort"))),
    ("pi_workspace_history", schemas.PI_WORKSPACE_HISTORY, _handler(wm.history_workspace)),
    ("pi_workspace_result", schemas.PI_WORKSPACE_RESULT, _handler(wm.result_workspace)),
    ("pi_workspace_stop", schemas.PI_WORKSPACE_STOP, _handler(wm.stop_workspace)),
    ("pi_workspace_clean", schemas.PI_WORKSPACE_CLEAN, _handler(wm.clean_workspace)),
    ("pi_workspace_dashboard_list", schemas.PI_WORKSPACE_DASHBOARD_LIST, _handler(dashboard_api.dashboard_list)),
    ("pi_workspace_dashboard_detail", schemas.PI_WORKSPACE_DASHBOARD_DETAIL, _handler(dashboard_api.dashboard_detail_tool)),
    ("pi_workspace_dashboard_refresh", schemas.PI_WORKSPACE_DASHBOARD_REFRESH, _handler(dashboard_api.dashboard_refresh)),
    ("pi_workspace_dashboard_capabilities", schemas.PI_WORKSPACE_DASHBOARD_CAPABILITIES, _handler(dashboard_api.dashboard_capabilities)),
    ("pi_workspace_dashboard_action", schemas.PI_WORKSPACE_DASHBOARD_ACTION, _handler(dashboard_api.dashboard_action)),
]

TOOLS = [
    _tool(name.replace("pi_workspace", "coding_workspace", 1), schema, handler, "coding_workspaces")
    for name, schema, handler in _TOOL_DEFS
] + [
    _tool(name, schema, handler, "pi_workspaces")
    for name, schema, handler in _TOOL_DEFS
]
