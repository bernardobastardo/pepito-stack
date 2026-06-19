"""Dashboard-facing API backed by Hermes workspace services."""

from __future__ import annotations

from typing import Any

from .config import resolve_config
from .controls import WorkspaceControlService
from .dashboard_model import dashboard_collection, dashboard_detail
from .runtime_state import build_snapshot
from . import workspace_manager as wm


class WorkspaceDashboardAPI:
    def __init__(self, args: dict[str, Any] | None = None) -> None:
        self.args = dict(args or {})
        self.config = resolve_config(self.args)
        self.controls = WorkspaceControlService(args)

    def list(self, args: dict[str, Any] | None = None) -> dict[str, Any]:
        payload = wm.list_workspaces({**self.args, **(args or {})})
        snapshots = []
        for metadata in payload.get("data", {}).get("entries", []):
            task_path = wm.expand_path(metadata.get("taskWorkspacePath"))
            snapshots.append(build_snapshot(task_path, metadata, self.config).to_dict())
        collection = dashboard_collection(snapshots, self.config.to_dict())
        return {"success": True, "data": {**collection, "pluginName": "hermes-coding-workspaces", "pluginLabel": "Coding Workspaces", "transport": "herdr", "skipped": payload.get("data", {}).get("skipped", []), "workspaceRoot": str(self.config.workspaceRoot), "config": self.config.to_dict(), "configDiagnostics": self.config.diagnostics}}

    def detail(self, task_id: str) -> dict[str, Any]:
        task_path, metadata = wm.resolve_metadata(self.config.workspaceRoot, task_id)
        snapshot = build_snapshot(task_path, metadata, self.config).to_dict()
        detail = dashboard_detail(snapshot, self.config.to_dict())
        detail["pluginName"] = "hermes-coding-workspaces"
        detail["pluginLabel"] = "Coding Workspaces"
        detail["transport"] = "herdr"
        detail["config"] = self.config.to_dict()
        detail["configDiagnostics"] = self.config.diagnostics
        return {"success": True, "data": detail}

    def refresh(self, task_id: str | None = None) -> dict[str, Any]:
        if task_id:
            return self.detail(task_id)
        return self.list({})

    def capabilities(self, task_id: str) -> dict[str, Any]:
        return {"success": True, "data": self.controls.capabilities(task_id)}

    def action(self, task_id: str, action: str, payload: dict[str, Any] | None = None) -> dict[str, Any]:
        payload = payload or {}
        if action in {"send", "follow-up", "steer"}:
            prompt = str(payload.get("prompt") or "").strip()
            if not prompt:
                raise wm.WorkspaceValidationError("prompt is required")
            return self.controls.send(task_id, prompt, kind=action)
        if action == "abort":
            return self.controls.abort(task_id)
        if action == "stop":
            return self.controls.stop(task_id)
        if action == "attach":
            return self.controls.attach(task_id)
        if action == "open":
            prompt = payload.get("prompt") or payload.get("command")
            return self.controls.open(task_id, str(prompt).strip() if prompt else None)
        if action == "clean":
            return self.controls.clean(task_id, confirm=payload.get("confirm") is True)
        if action in {"inspect", "detail"}:
            return self.detail(task_id)
        if action == "refresh":
            return self.refresh(task_id)
        raise wm.WorkspaceValidationError(f"unsupported dashboard action: {action}")


def dashboard_list(args: dict[str, Any]) -> dict[str, Any]:
    return WorkspaceDashboardAPI(args).list(args)


def dashboard_detail_tool(args: dict[str, Any]) -> dict[str, Any]:
    return WorkspaceDashboardAPI(args).detail(wm.require_task(args))


def dashboard_refresh(args: dict[str, Any]) -> dict[str, Any]:
    task_id = args.get("task_id") or args.get("taskRef") or args.get("task")
    return WorkspaceDashboardAPI(args).refresh(str(task_id) if task_id else None)


def dashboard_capabilities(args: dict[str, Any]) -> dict[str, Any]:
    return WorkspaceDashboardAPI(args).capabilities(wm.require_task(args))


def dashboard_action(args: dict[str, Any]) -> dict[str, Any]:
    action = str(args.get("action") or "").strip()
    if not action:
        raise wm.WorkspaceValidationError("action is required")
    return WorkspaceDashboardAPI(args).action(wm.require_task(args), action, args.get("payload") if isinstance(args.get("payload"), dict) else args)
