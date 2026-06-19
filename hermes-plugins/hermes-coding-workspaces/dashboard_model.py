"""Read-only dashboard projection for Hermes coding workspaces."""

from __future__ import annotations

from typing import Any

from .controls import capabilities_for_snapshot


def dashboard_item(snapshot: dict[str, Any], config: dict[str, Any] | None = None) -> dict[str, Any]:
    state = dashboard_state(snapshot)
    capabilities = capabilities_for_snapshot(snapshot, config)
    metadata = snapshot.get("metadata", {})
    herdr = snapshot.get("herdr", {}) if isinstance(snapshot.get("herdr"), dict) else {}
    harness = _harness(metadata, herdr)
    task_ref = str(snapshot.get("taskRef") or metadata.get("taskRef") or "unknown task")
    name = str(metadata.get("name") or metadata.get("taskName") or task_ref)
    return {
        "taskRef": task_ref,
        "name": name,
        "projectKey": metadata.get("projectKey"),
        "state": state,
        "workspaceState": snapshot.get("workspaceState"),
        "sessionState": snapshot.get("sessionState"),
        "taskState": snapshot.get("taskState"),
        "stateReason": snapshot.get("stateReason"),
        "workspacePath": snapshot.get("taskWorkspacePath"),
        "branch": _first_repo(metadata).get("branch"),
        "active": state in {"active", "running", "thinking", "waiting"},
        "degraded": bool(snapshot.get("degraded")),
        "refreshedAt": snapshot.get("refreshedAt"),
        "diagnostics": snapshot.get("diagnostics", []),
        "herdr": herdr,
        "harness": harness,
        "transport": "herdr",
        "transportStatus": herdr.get("status") or "unknown",
        "herdrPaneId": herdr.get("paneId"),
        "herdrSendTarget": herdr.get("sendTarget") or herdr.get("agentName") or herdr.get("paneId"),
        "herdrWorkspaceId": herdr.get("workspaceId"),
        "actions": capabilities["actions"],
    }


def dashboard_detail(snapshot: dict[str, Any], config: dict[str, Any] | None = None) -> dict[str, Any]:
    return {
        "item": dashboard_item(snapshot, config),
        "snapshot": snapshot,
        "history": snapshot.get("history", []),
        "result": snapshot.get("result"),
        "metadataPath": f"{snapshot.get('taskWorkspacePath')}/.pepito-workspace.yaml",
    }


def dashboard_state(snapshot: dict[str, Any]) -> str:
    if snapshot.get("workspaceState") == "failed" or snapshot.get("sessionState") == "error":
        return "error"
    task_state = snapshot.get("taskState")
    if task_state in {"running", "thinking", "waiting"}:
        return str(task_state)
    if task_state in {"failed", "blocked", "aborted"}:
        return "error"
    if snapshot.get("sessionState") == "active":
        return "active"
    if snapshot.get("sessionState") in {"inactive", "stale", "stopped"}:
        return "inactive"
    return "unknown"


def dashboard_collection(snapshots: list[dict[str, Any]], config: dict[str, Any] | None = None) -> dict[str, Any]:
    dashboard_config = (config or {}).get("dashboard") if isinstance((config or {}).get("dashboard"), dict) else {}
    show_inactive = dashboard_config.get("showInactive") is not False
    try:
        max_items = int(dashboard_config.get("maxItems") or 50)
    except Exception:
        max_items = 50
    items = [dashboard_item(snapshot, config) for snapshot in snapshots]
    if not show_inactive:
        items = [item for item in items if item.get("active")]
    if max_items >= 0:
        items = items[:max_items]
    counts: dict[str, int] = {}
    for item in items:
        counts[item["state"]] = counts.get(item["state"], 0) + 1
    return {"items": items, "counts": counts}


def _first_repo(metadata: dict[str, Any]) -> dict[str, Any]:
    repos = metadata.get("repos") or []
    return repos[0] if repos else {}


def _harness(metadata: dict[str, Any], herdr: dict[str, Any]) -> dict[str, Any]:
    value = herdr.get("harness") or metadata.get("harness") or {}
    if isinstance(value, str):
        return {"id": value, "label": value}
    if isinstance(value, dict):
        harness_id = str(value.get("id") or value.get("name") or "unknown")
        return {"id": harness_id, "label": str(value.get("label") or harness_id), "command": value.get("command"), "argv": value.get("argv")}
    return {"id": "unknown", "label": "unknown"}
