"""Runtime state projection for Hermes-owned coding workspaces.

Durable metadata remains source of truth. This module adds live evidence from
result/control/history artifacts, Herdr metadata, and compatibility tmux/bridge evidence.
"""

from __future__ import annotations

import json
import shutil
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from .config import WorkspaceConfig, bridge_lookup_cwd, resolve_bridge_client, resolve_config
from .workspace_manager import now, run


@dataclass
class WorkspaceRuntimeSnapshot:
    taskRef: str
    workspaceState: str
    sessionState: str
    taskState: str
    stateReason: str
    metadata: dict[str, Any]
    taskWorkspacePath: str
    refreshedAt: str
    diagnostics: list[dict[str, Any]] = field(default_factory=list)
    degraded: bool = False
    herdr: dict[str, Any] = field(default_factory=dict)
    tmux: dict[str, Any] = field(default_factory=dict)
    bridge: dict[str, Any] = field(default_factory=dict)
    prompts: list[dict[str, Any]] = field(default_factory=list)
    history: list[dict[str, Any]] = field(default_factory=list)
    result: dict[str, Any] | None = None
    lastMessage: str | None = None

    def to_dict(self) -> dict[str, Any]:
        return {
            "taskRef": self.taskRef,
            "workspaceState": self.workspaceState,
            "sessionState": self.sessionState,
            "taskState": self.taskState,
            "stateReason": self.stateReason,
            "metadata": self.metadata,
            "taskWorkspacePath": self.taskWorkspacePath,
            "refreshedAt": self.refreshedAt,
            "diagnostics": self.diagnostics,
            "degraded": self.degraded,
            "herdr": self.herdr,
            "tmux": self.tmux,
            "bridge": self.bridge,
            "prompts": self.prompts,
            "history": self.history,
            "result": self.result,
            "lastMessage": self.lastMessage,
        }


def build_snapshot(task_workspace: Path, metadata: dict[str, Any], config: WorkspaceConfig | None = None) -> WorkspaceRuntimeSnapshot:
    config = config or resolve_config({"workspace_root": metadata.get("workspaceRoot")})
    diagnostics: list[dict[str, Any]] = []
    herdr = inspect_herdr(metadata)
    tmux = inspect_tmux(metadata)
    bridge = inspect_bridge(task_workspace, metadata, config)
    prompts = metadata.get("tmux", {}).get("prompts", []) or []
    history = read_jsonl(task_workspace / ".pepito" / "history.jsonl")
    result = read_json(task_workspace / ".pepito" / "result.json")

    workspace_state = workspace_state_from_metadata(task_workspace, metadata)
    session_state = session_state_from_evidence(metadata, tmux, bridge, herdr)
    task_state, reason = task_state_from_evidence(metadata, session_state, bridge, prompts, result, herdr)
    last_message = summarize_last_message(history, result, herdr, prompts)

    for source in (herdr, tmux, bridge):
        for diagnostic in source.get("diagnostics", []) or []:
            diagnostics.append(diagnostic if isinstance(diagnostic, dict) else {"message": str(diagnostic)})

    if result and isinstance(result.get("diagnostics"), list):
        diagnostics.extend({"source": "result", "message": str(item)} for item in result["diagnostics"])

    return WorkspaceRuntimeSnapshot(
        taskRef=str(metadata.get("taskRef") or task_workspace.name),
        workspaceState=workspace_state,
        sessionState=session_state,
        taskState=task_state,
        stateReason=reason,
        metadata=metadata,
        taskWorkspacePath=str(task_workspace),
        refreshedAt=now(),
        diagnostics=diagnostics,
        degraded=any(prompt.get("degraded") for prompt in prompts) or herdr.get("status") not in {"live", "verified"},
        herdr=herdr,
        tmux=tmux,
        bridge=bridge,
        prompts=prompts,
        history=history,
        result=result,
        lastMessage=last_message,
    )


def herdr_send_target(metadata: dict[str, Any]) -> str | None:
    herdr = metadata.get("herdr") if isinstance(metadata.get("herdr"), dict) else {}
    launch = herdr.get("launch") if isinstance(herdr.get("launch"), dict) else {}
    launch_harness = launch.get("harness") if isinstance(launch.get("harness"), dict) else {}
    herdr_harness = herdr.get("harness") if isinstance(herdr.get("harness"), dict) else {}
    for candidate in (
        launch.get("agentName"),
        launch_harness.get("id"),
        herdr.get("agentName"),
        herdr_harness.get("id"),
        herdr.get("paneId"),
        launch.get("herdrPane"),
    ):
        value = str(candidate or "").strip()
        if value:
            return value
    return None


def workspace_state_from_metadata(task_workspace: Path, metadata: dict[str, Any]) -> str:
    status = str(metadata.get("status") or "unknown")
    if status in {"draft", "planned", "ready", "failed", "rolled-back", "cleaned", "unknown"}:
        if status == "ready" and not task_workspace.exists():
            return "unknown"
        return status
    return "unknown"


def session_state_from_evidence(metadata: dict[str, Any], tmux: dict[str, Any], bridge: dict[str, Any], herdr: dict[str, Any] | None = None) -> str:
    herdr = herdr or {}
    launch_status = metadata.get("herdr", {}).get("launch", {}).get("status") or metadata.get("tmux", {}).get("launch", {}).get("status")
    if launch_status == "stopped":
        return "stopped"
    if herdr.get("status") in {"live", "verified"}:
        return "active"
    if bridge.get("status") == "live":
        return "active"
    if tmux.get("status") == "alive" and tmux.get("cwdStatus") == "verified":
        return "active"
    if tmux.get("status") == "uninspectable":
        return "unknown"
    if tmux.get("status") == "missing":
        return "stale" if metadata.get("tmux", {}).get("sessionName") else "inactive"
    if tmux.get("status") == "unavailable":
        return "unknown"
    if tmux.get("status") == "cwd-mismatch":
        return "error"
    return "inactive"


def task_state_from_evidence(
    metadata: dict[str, Any],
    session_state: str,
    bridge: dict[str, Any],
    prompts: list[dict[str, Any]],
    result: dict[str, Any] | None,
    herdr: dict[str, Any] | None = None,
) -> tuple[str, str]:
    if result:
        status = str(result.get("status") or result.get("result") or "").lower()
        if status in {"completed", "complete", "success", "succeeded"}:
            return "completed", "result artifact reports completion"
        if status in {"blocked"}:
            return "blocked", "result artifact reports blocked"
        if status in {"failed", "failure", "error"} or result.get("error"):
            return "failed", "result artifact reports failure"
        if status in {"aborted", "abort", "cancelled", "canceled"}:
            return "aborted", "result artifact reports abort"
    herdr = herdr or {}
    bridge_task_state = bridge.get("taskState")
    bridge_status = bridge.get("status")
    if bridge_task_state in {"queued", "running", "thinking", "waiting", "completed", "blocked", "failed", "aborted", "unknown"}:
        if bridge_status in {"live", "verified"}:
            return str(bridge_task_state), "bridge state"
        if bridge_status == "stale":
            return "failed", "stale bridge task state is unverified"
        return "unknown", "unverified bridge task state ignored"
    if bridge.get("status") == "live" and bridge.get("isIdle") is False:
        return "thinking", "legacy bridge reports non-idle session"
    latest = prompts[-1] if prompts else None
    if latest:
        delivery = latest.get("deliveryState")
        if delivery in {"failed"}:
            return "failed", "latest prompt delivery failed"
        if delivery in {"waiting-confirmation", "manual-action-required"}:
            return "waiting", "latest prompt awaits confirmation or manual action"
    if session_state == "active":
        if herdr.get("status") in {"live", "verified"}:
            harness = herdr.get("harness") if isinstance(herdr.get("harness"), dict) else {}
            label = harness.get("label") or harness.get("id") or "selected harness"
            return "running", f"Herdr harness session is active for {label}; no result has been recorded yet"
        if bridge.get("isIdle") is True:
            return "waiting", "legacy bridge session is idle; no result has been recorded yet"
        return "running", "legacy live session detected; no result has been recorded yet"
    if metadata.get("status") == "failed":
        return "failed", "workspace metadata is failed"
    return "unknown", "insufficient runtime evidence"


def summarize_last_message(
    history: list[dict[str, Any]],
    result: dict[str, Any] | None,
    herdr: dict[str, Any],
    prompts: list[dict[str, Any]],
) -> str:
    summary = summarize_result(result)
    if summary:
        return summary
    for event in reversed(history):
        summary = summarize_history_event(event)
        if summary:
            return summary
    latest_prompt = prompts[-1] if prompts else None
    if isinstance(latest_prompt, dict):
        kind = str(latest_prompt.get("kind") or "prompt")
        text = first_text(latest_prompt, "promptText", "message", "text", "summary")
        if text:
            return f"{kind}: {compact_text(text)}"
    if herdr.get("status") in {"live", "verified"}:
        harness = herdr.get("harness") if isinstance(herdr.get("harness"), dict) else {}
        label = harness.get("label") or harness.get("id") or "selected harness"
        return f"Herdr live · {label}"
    if herdr.get("status") == "stopped":
        return "Herdr stopped"
    return "No recent event recorded"


def summarize_history_event(event: dict[str, Any]) -> str | None:
    if not isinstance(event, dict):
        return None
    event_type = str(event.get("type") or "").strip().lower()
    if event_type == "control":
        action = str(event.get("action") or "control").strip() or "control"
        prompt = event.get("prompt") if isinstance(event.get("prompt"), dict) else {}
        prompt_text = first_text(prompt, "promptText", "message", "text", "summary")
        transport = event.get("transport") if isinstance(event.get("transport"), dict) else {}
        transport_status = first_text(transport, "status")
        reason = first_text(event, "reason", "message")
        if prompt_text:
            return f"{action}: {compact_text(prompt_text)}"
        if transport_status:
            return f"{action}: {compact_text(transport_status)}"
        if reason:
            return f"{action}: {compact_text(reason)}"
        return action
    if event_type == "prompt":
        prompt = event.get("prompt") if isinstance(event.get("prompt"), dict) else event
        kind = str(event.get("kind") or (prompt.get("kind") if isinstance(prompt, dict) else None) or "prompt").strip() or "prompt"
        text = first_text(prompt, "promptText", "message", "text", "summary")
        if text:
            return f"{kind}: {compact_text(text)}"
        return kind
    text = first_text(event, "summary", "message", "text", "reason")
    if text:
        label = event_type or "event"
        return f"{label}: {compact_text(text)}" if event_type else compact_text(text)
    return None


def summarize_result(result: dict[str, Any] | None) -> str | None:
    if not isinstance(result, dict):
        return None
    status = str(result.get("status") or result.get("result") or "").strip().lower()
    text = first_text(result, "summary", "message", "error", "reason")
    if text and status:
        return f"result {status}: {compact_text(text)}"
    if text:
        return compact_text(text)
    if status:
        return f"result: {status}"
    return None


def first_text(source: dict[str, Any] | None, *keys: str) -> str | None:
    if not isinstance(source, dict):
        return None
    for key in keys:
        value = source.get(key)
        if value is None:
            continue
        text = str(value).strip()
        if text:
            return text
    return None


def compact_text(text: str, limit: int = 120) -> str:
    cleaned = " ".join(str(text).split())
    if len(cleaned) <= limit:
        return cleaned
    return cleaned[: max(0, limit - 1)].rstrip() + "…"


def inspect_herdr(metadata: dict[str, Any]) -> dict[str, Any]:
    herdr = metadata.get("herdr") if isinstance(metadata.get("herdr"), dict) else {}
    launch = herdr.get("launch") if isinstance(herdr.get("launch"), dict) else {}
    pane_id = herdr.get("paneId") or launch.get("herdrPane")
    workspace_id = herdr.get("workspaceId") or launch.get("herdrWorkspace")
    send_target = herdr_send_target(metadata)
    diagnostics = normalize_diagnostics(launch.get("diagnostics"), source="herdr")
    harness = herdr.get("harness") or launch.get("harness")
    protocol = str((harness or {}).get("protocol") or (harness or {}).get("communication") or "terminal").strip().lower() if isinstance(harness, dict) else "terminal"
    transport = protocol if protocol != "terminal" else "herdr"
    if launch.get("status") == "stopped":
        return {"status": "stopped", "paneId": pane_id, "workspaceId": workspace_id, "sendTarget": send_target, "diagnostics": diagnostics}
    if herdr.get("available") is True and send_target:
        return {"status": "live", "transport": transport, "paneId": pane_id, "workspaceId": workspace_id, "sendTarget": send_target, "tabId": herdr.get("tabId") or launch.get("herdrTab"), "harness": harness, "diagnostics": diagnostics}
    if launch.get("status") == "unavailable":
        return {"status": "unavailable", "paneId": pane_id, "workspaceId": workspace_id, "sendTarget": send_target, "diagnostics": diagnostics or [{"source": "herdr", "message": "Herdr runtime is unavailable"}]}
    return {"status": "missing", "paneId": pane_id, "workspaceId": workspace_id, "sendTarget": send_target, "diagnostics": diagnostics}


def inspect_tmux(metadata: dict[str, Any]) -> dict[str, Any]:
    session = metadata.get("tmux", {}).get("sessionName")
    expected_cwd = _expected_cwd(metadata)
    if not session:
        return {"status": "missing", "sessionName": None, "cwdStatus": "unknown", "diagnostics": []}
    if shutil.which("tmux") is None:
        return {"status": "unavailable", "sessionName": session, "cwdStatus": "unknown", "diagnostics": [{"source": "tmux", "message": "tmux binary not found"}]}
    has = run(["tmux", "has-session", "-t", str(session)], allow_failure=True, timeout=5)
    if has.returncode != 0:
        return {"status": "missing", "sessionName": session, "cwdStatus": "unknown", "diagnostics": [{"source": "tmux", "message": "recorded tmux session is not live"}]}
    cwd_result = run(["tmux", "display-message", "-p", "-t", str(session), "#{pane_current_path}"], allow_failure=True, timeout=5)
    diagnostics: list[dict[str, Any]] = []
    if cwd_result.returncode != 0:
        diagnostics.append({"source": "tmux", "message": "tmux cwd inspection failed", "returncode": cwd_result.returncode, "stdout": cwd_result.stdout.strip(), "stderr": cwd_result.stderr.strip()})
    cwd = cwd_result.stdout.strip() if cwd_result.returncode == 0 else None
    cwd_status = "uninspectable"
    status = "uninspectable" if cwd_result.returncode != 0 else "alive"
    if cwd and expected_cwd:
        try:
            cwd_status = "verified" if Path(cwd).resolve() == Path(expected_cwd).resolve() else "mismatch"
            if cwd_status == "mismatch":
                status = "cwd-mismatch"
        except OSError as exc:
            cwd_status = "unknown"
            status = "uninspectable"
            diagnostics.append({"source": "tmux", "message": "tmux cwd resolution failed", "cwd": cwd, "expectedCwd": expected_cwd, "error": str(exc)})
    return {"status": status, "sessionName": session, "cwd": cwd, "expectedCwd": expected_cwd, "cwdStatus": cwd_status, "diagnostics": diagnostics}


def inspect_bridge(task_workspace: Path, metadata: dict[str, Any], config: WorkspaceConfig) -> dict[str, Any]:
    state_file = task_workspace / ".pepito" / "bridge-state.json"
    if state_file.exists():
        data = read_json(state_file) or {}
        if data.get("error"):
            return {"status": "unknown", "source": "artifact", "diagnostics": [{"source": "bridge", "message": "malformed bridge-state artifact", "path": str(state_file), "error": data.get("error")}]}
        if "value" in data:
            return {"status": "unknown", "source": "artifact", "diagnostics": [{"source": "bridge", "message": "bridge-state artifact must be a JSON object", "path": str(state_file)}]}
        if not data.get("status"):
            return {"status": "unknown", "source": "artifact", "diagnostics": [{"source": "bridge", "message": "bridge-state artifact is missing status", "path": str(state_file)}]}
        data.setdefault("source", "artifact")
        data["diagnostics"] = normalize_diagnostics(data.get("diagnostics"), source="bridge")
        if data.get("taskState") and data.get("status") not in {"live", "verified"}:
            data["diagnostics"].append({"source": "bridge", "message": "bridge taskState ignored because bridge status is not live", "status": data.get("status"), "taskState": data.get("taskState")})
        return data
    if not config.bridge.enabled:
        return {"status": "unavailable", "diagnostics": [{"source": "bridge", "message": "bridge disabled by config"}]}
    bridge_client = resolve_bridge_client(cwd=bridge_lookup_cwd(metadata, task_workspace))
    if not bridge_client.found:
        return {"status": "unavailable", "diagnostics": [{"source": "bridge", "message": "bridge unavailable; pi-bridge runtime tool was not found", "searched": bridge_client.searched}]}
    return {"status": "unknown", "diagnostics": [{"source": "bridge", "message": "bridge target discovery is not recorded for this workspace"}]}


def normalize_diagnostics(value: Any, *, source: str) -> list[dict[str, Any]]:
    if value is None:
        return []
    if not isinstance(value, list):
        return [{"source": source, "message": "diagnostics field must be a list", "invalidDiagnostics": value}]
    diagnostics: list[dict[str, Any]] = []
    for item in value:
        if isinstance(item, dict):
            diagnostics.append(item)
        else:
            diagnostics.append({"source": source, "message": str(item)})
    return diagnostics


def read_json(path: Path) -> dict[str, Any] | None:
    if not path.exists():
        return None
    try:
        parsed = json.loads(path.read_text(encoding="utf8"))
    except Exception as exc:
        return {"error": str(exc), "path": str(path)}
    return parsed if isinstance(parsed, dict) else {"value": parsed}


def read_jsonl(path: Path) -> list[dict[str, Any]]:
    if not path.exists():
        return []
    rows = []
    for line in path.read_text(encoding="utf8").splitlines():
        if not line.strip():
            continue
        try:
            parsed = json.loads(line)
        except Exception as exc:
            rows.append({"error": str(exc), "raw": line})
            continue
        if isinstance(parsed, dict):
            rows.append(parsed)
    return rows


def _expected_cwd(metadata: dict[str, Any]) -> str | None:
    repos = metadata.get("repos") or []
    if repos and repos[0].get("worktreePath"):
        return str(repos[0]["worktreePath"])
    return metadata.get("taskWorkspacePath")
