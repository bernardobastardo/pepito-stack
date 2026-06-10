"""Handlers for the hermes-pi-workspaces plugin.

Unlike the old Pi-side `pepito-workspaces` extension, this plugin owns the
workspace control plane inside Hermes: discovery, worktree/branch creation,
metadata, optional tmux/Pi launch, status/history/result, and cleanup.
"""

from __future__ import annotations

import json
import shutil
from collections.abc import Callable
from typing import Any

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


def _env_string(key: str) -> str | None:
    import os

    value = os.environ.get(key)
    if value is None or not value.strip():
        return None
    return value.strip()


def _create_for_kanban(args: dict[str, Any]) -> dict[str, Any]:
    enriched = dict(args)
    enriched.setdefault("task_id", _env_string("HERMES_KANBAN_TASK"))
    enriched.setdefault("cwd", _env_string("HERMES_KANBAN_WORKSPACE"))
    enriched.setdefault("requested_by", "hermes-kanban")
    enriched.setdefault("request_id", _env_string("HERMES_KANBAN_RUN_ID") or enriched.get("task_id"))
    if not enriched.get("task_id"):
        raise wm.WorkspaceValidationError("task_id is required outside a Hermes Kanban worker")
    return wm.create_workspace(enriched)


def _handler(fn: Callable[[dict[str, Any]], dict[str, Any]]) -> Callable[..., str]:
    def wrapped(args: dict[str, Any], **kwargs: Any) -> str:
        del kwargs
        return _handle_errors(fn, args or {})

    return wrapped


TOOLS = [
    {"name": "pi_workspace_create", "schema": schemas.PI_WORKSPACE_CREATE, "handler": _handler(wm.create_workspace)},
    {"name": "pi_workspace_create_for_kanban", "schema": schemas.PI_WORKSPACE_CREATE_FOR_KANBAN, "handler": _handler(_create_for_kanban)},
    {"name": "pi_workspace_list", "schema": schemas.PI_WORKSPACE_LIST, "handler": _handler(wm.list_workspaces)},
    {"name": "pi_workspace_state", "schema": schemas.PI_WORKSPACE_STATE, "handler": _handler(wm.state_workspace)},
    {"name": "pi_workspace_send", "schema": schemas.PI_WORKSPACE_SEND, "handler": _handler(lambda args: wm.prompt_command(args, "send"))},
    {"name": "pi_workspace_steer", "schema": schemas.PI_WORKSPACE_STEER, "handler": _handler(lambda args: wm.prompt_command(args, "steer"))},
    {"name": "pi_workspace_follow_up", "schema": schemas.PI_WORKSPACE_FOLLOW_UP, "handler": _handler(lambda args: wm.prompt_command(args, "follow-up"))},
    {"name": "pi_workspace_history", "schema": schemas.PI_WORKSPACE_HISTORY, "handler": _handler(wm.history_workspace)},
    {"name": "pi_workspace_result", "schema": schemas.PI_WORKSPACE_RESULT, "handler": _handler(wm.result_workspace)},
    {"name": "pi_workspace_stop", "schema": schemas.PI_WORKSPACE_STOP, "handler": _handler(wm.stop_workspace)},
    {"name": "pi_workspace_clean", "schema": schemas.PI_WORKSPACE_CLEAN, "handler": _handler(wm.clean_workspace)},
]
