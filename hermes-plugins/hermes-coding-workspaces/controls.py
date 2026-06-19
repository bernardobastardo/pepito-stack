"""Hermes-owned workspace control service."""

from __future__ import annotations

from pathlib import Path
from typing import Any

from .config import resolve_config
from .runtime_state import build_snapshot, herdr_send_target
from .transports import TransportRouter, apply_outcome_to_prompt, harness_protocol
from . import workspace_manager as wm


def deliver_prompt(task_path: Path, metadata: dict[str, Any], prompt: str, kind: str, config: Any) -> dict[str, Any]:
    entry = wm.record_prompt(metadata, prompt, kind)
    metadata.setdefault("tmux", {}).setdefault("prompts", []).append(entry)
    snapshot = build_snapshot(task_path, metadata, config).to_dict()
    outcome = TransportRouter(config).send(metadata, prompt, kind, snapshot=snapshot)
    apply_outcome_to_prompt(entry, outcome)
    wm.write_history_event(task_path, {"type": "control", "action": kind, "prompt": entry, "transport": outcome.to_dict()})
    metadata["lastControl"] = {"action": kind, "status": outcome.status, "transport": outcome.method, "degraded": outcome.degraded, "updatedAt": wm.now()}
    metadata["updatedAt"] = wm.now()
    wm.write_metadata(metadata)
    updated = build_snapshot(task_path, metadata, config).to_dict()
    return {
        "success": outcome.status not in {"failed", "unavailable"},
        "data": {
            "action": kind,
            "status": outcome.status,
            "transport": outcome.method,
            "degraded": outcome.degraded,
            "confirmed": outcome.confirmed,
            "prompt": entry,
            "snapshot": updated,
            "diagnostics": outcome.diagnostics,
        },
        "summary": f"{kind} {outcome.status} for {metadata.get('taskRef')}",
    }


class WorkspaceControlService:
    def __init__(self, args: dict[str, Any] | None = None) -> None:
        self.args = dict(args or {})
        self.config = resolve_config(self.args)

    def _load(self, task_id: str) -> tuple[Path, dict[str, Any]]:
        return wm.resolve_metadata(self.config.workspaceRoot, task_id)

    def snapshot(self, task_id: str) -> dict[str, Any]:
        task_path, metadata = self._load(task_id)
        return build_snapshot(task_path, metadata, self.config).to_dict()

    def capabilities(self, task_id: str) -> dict[str, Any]:
        return capabilities_for_snapshot(self.snapshot(task_id), self.config.to_dict())

    def send(self, task_id: str, prompt: str, *, kind: str = "send") -> dict[str, Any]:
        task_path, metadata = self._load(task_id)
        if kind == "abort":
            return self.abort(task_id)
        if kind == "steer":
            snapshot = build_snapshot(task_path, metadata, self.config).to_dict()
            if snapshot.get("taskState") not in {"running", "thinking", "waiting"}:
                return self._action_result("steer", "unavailable", metadata, reason="steer requires an active task")
        return deliver_prompt(task_path, metadata, prompt, kind, self.config)

    def abort(self, task_id: str) -> dict[str, Any]:
        task_path, metadata = self._load(task_id)
        snapshot = build_snapshot(task_path, metadata, self.config).to_dict()
        wm.write_history_event(task_path, {"type": "control", "action": "abort", "status": "unavailable", "reason": "semantic abort is unsupported for generic Herdr harnesses"})
        return {
            "success": False,
            "data": {
                "action": "abort",
                "status": "unavailable",
                "reason": "Semantic abort is unavailable; use stop only as a separate destructive session action.",
                "snapshot": snapshot,
            },
            "summary": f"abort unavailable for {metadata.get('taskRef')}",
        }

    def stop(self, task_id: str) -> dict[str, Any]:
        return wm.stop_workspace({**self.args, "task_id": task_id})

    def attach(self, task_id: str) -> dict[str, Any]:
        snapshot = self.snapshot(task_id)
        herdr = snapshot.get("metadata", {}).get("herdr", {})
        pane_id = herdr.get("paneId") or herdr.get("launch", {}).get("herdrPane")
        if not pane_id:
            return self._action_result("attach", "unavailable", snapshot.get("metadata", {}), reason="no Herdr pane recorded")
        return self._action_result("attach", "manual-action-required", snapshot.get("metadata", {}), commands=[f"herdr pane get {pane_id}", f"herdr pane focus --pane {pane_id}"])

    def open(self, task_id: str, prompt: str | None = None) -> dict[str, Any]:
        task_path, metadata = self._load(task_id)
        result = wm.apply_launch_and_prompt(task_path, metadata, self.args, self.config.to_legacy_settings(), prompt, kind="open", record_undelivered_prompt=False)
        snapshot = build_snapshot(task_path, metadata, self.config).to_dict()
        launch = metadata.get("herdr", {}).get("launch", {})
        if result.get("prompt") is not None:
            return result["prompt"]
        if launch.get("status") in {"launched", "reused"}:
            return {
                "success": True,
                "data": {"action": "open", "status": launch.get("status"), "launch": launch, "snapshot": snapshot},
                "summary": f"open {launch.get('status')} for {metadata.get('taskRef')}",
            }
        path = snapshot.get("taskWorkspacePath")
        return self._action_result("open", "manual-action-required", metadata, commands=[f"cd {path}"], reason="Herdr harness launch unavailable")

    def clean(self, task_id: str, *, confirm: bool = False) -> dict[str, Any]:
        return wm.clean_workspace({**self.args, "task_id": task_id, "confirm": confirm})

    @staticmethod
    def _action_result(action: str, status: str, metadata: dict[str, Any], *, reason: str | None = None, commands: list[str] | None = None) -> dict[str, Any]:
        return {
            "success": status not in {"failed", "unavailable"},
            "data": {
                "action": action,
                "status": status,
                "taskRef": metadata.get("taskRef"),
                "reason": reason,
                "fallbackCommands": commands or [],
            },
            "summary": f"{action} {status}" + (f": {reason}" if reason else ""),
        }


def capabilities_for_snapshot(snapshot: dict[str, Any], config: dict[str, Any] | None = None) -> dict[str, Any]:
    metadata = snapshot.get("metadata", {})
    workspace_ready = snapshot.get("workspaceState") == "ready"
    task_active = snapshot.get("taskState") in {"running", "thinking", "waiting"}
    herdr = metadata.get("herdr", {}) if isinstance(metadata.get("herdr"), dict) else {}
    pane_id = herdr.get("paneId") or herdr.get("launch", {}).get("herdrPane")
    can_herdr = bool(herdr_send_target(metadata)) and herdr.get("available") is True
    transport = harness_protocol(metadata)
    if transport == "terminal":
        transport = "herdr"
    send_available = workspace_ready and can_herdr
    actions = {
        "inspect": {"available": True, "reason": "metadata record is discoverable"},
        "refresh": {"available": True, "reason": "snapshot is rebuildable"},
        "send": {"available": send_available, "transport": transport, "degraded": False if can_herdr else True, "reason": None if can_herdr else "Herdr send target unavailable"},
        "follow-up": {"available": send_available, "transport": transport, "degraded": False if can_herdr else True, "reason": None if can_herdr else "Herdr send target unavailable"},
        "steer": {"available": send_available and task_active, "transport": transport, "reason": None if task_active else "steer requires a running/thinking/waiting task"},
        "abort": {"available": False, "reason": "semantic abort unsupported for generic Herdr harnesses"},
        "stop": {"available": bool(pane_id or herdr.get("workspaceId")), "reason": "destructive Herdr pane/workspace stop; separate from abort"},
        "attach": {"available": bool(pane_id), "reason": None if pane_id else "requires recorded Herdr pane"},
        "open": {"available": True, "reason": "launches or reuses the workspace Herdr harness session"},
        "clean": {"available": True, "reason": "requires confirm=true"},
    }
    primary_send_action = next((action for action in ("send", "follow-up", "steer") if actions[action]["available"]), None)
    visible_actions = [action for action in ("send", "inspect", "refresh", "open", "stop", "clean") if actions[action]["available"]]
    return {
        "taskRef": metadata.get("taskRef"),
        "actions": actions,
        "primarySendAction": primary_send_action,
        "visibleActions": visible_actions,
    }
