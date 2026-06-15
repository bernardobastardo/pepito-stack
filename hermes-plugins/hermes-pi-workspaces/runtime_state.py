"""Runtime state projection for Hermes-owned Pi workspaces.

Durable metadata remains source of truth. This module adds live evidence from
result/control/history artifacts, tmux liveness/cwd, and optional bridge state.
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
    tmux: dict[str, Any] = field(default_factory=dict)
    bridge: dict[str, Any] = field(default_factory=dict)
    prompts: list[dict[str, Any]] = field(default_factory=list)
    history: list[dict[str, Any]] = field(default_factory=list)
    result: dict[str, Any] | None = None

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
            "tmux": self.tmux,
            "bridge": self.bridge,
            "prompts": self.prompts,
            "history": self.history,
            "result": self.result,
        }


def build_snapshot(task_workspace: Path, metadata: dict[str, Any], config: WorkspaceConfig | None = None) -> WorkspaceRuntimeSnapshot:
    config = config or resolve_config({"workspace_root": metadata.get("workspaceRoot")})
    diagnostics: list[dict[str, Any]] = []
    tmux = inspect_tmux(metadata)
    bridge = inspect_bridge(task_workspace, metadata, config)
    prompts = metadata.get("tmux", {}).get("prompts", []) or []
    history = read_jsonl(task_workspace / ".pepito" / "history.jsonl")
    result = read_json(task_workspace / ".pepito" / "result.json")

    workspace_state = workspace_state_from_metadata(task_workspace, metadata)
    session_state = session_state_from_evidence(metadata, tmux, bridge)
    task_state, reason = task_state_from_evidence(metadata, session_state, bridge, prompts, result)

    for source in (tmux, bridge):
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
        degraded=any(prompt.get("degraded") for prompt in prompts) or bridge.get("status") not in {"live", "verified"} or tmux.get("status") in {"cwd-mismatch", "uninspectable", "unavailable"},
        tmux=tmux,
        bridge=bridge,
        prompts=prompts,
        history=history,
        result=result,
    )


def workspace_state_from_metadata(task_workspace: Path, metadata: dict[str, Any]) -> str:
    status = str(metadata.get("status") or "unknown")
    if status in {"draft", "planned", "ready", "failed", "rolled-back", "cleaned", "unknown"}:
        if status == "ready" and not task_workspace.exists():
            return "unknown"
        return status
    return "unknown"


def session_state_from_evidence(metadata: dict[str, Any], tmux: dict[str, Any], bridge: dict[str, Any]) -> str:
    launch_status = metadata.get("tmux", {}).get("launch", {}).get("status")
    if launch_status == "stopped":
        return "stopped"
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
    bridge_task_state = bridge.get("taskState")
    bridge_status = bridge.get("status")
    if bridge_task_state in {"queued", "running", "thinking", "waiting", "completed", "blocked", "failed", "aborted", "unknown"}:
        if bridge_status in {"live", "verified"}:
            return str(bridge_task_state), "bridge state"
        if bridge_status == "stale":
            return "failed", "stale bridge task state is unverified"
        return "unknown", "unverified bridge task state ignored"
    if bridge.get("status") == "live" and bridge.get("isIdle") is False:
        return "thinking", "bridge reports non-idle Pi session"
    latest = prompts[-1] if prompts else None
    if latest:
        delivery = latest.get("deliveryState")
        if delivery in {"failed"}:
            return "failed", "latest prompt delivery failed"
        if delivery in {"waiting-confirmation", "manual-action-required"}:
            return "waiting", "latest prompt awaits confirmation or manual action"
    if session_state == "active":
        if bridge.get("isIdle") is True:
            return "waiting", "live Pi session is idle; no result has been recorded yet"
        return "running", "live Pi session detected; no result has been recorded yet"
    if metadata.get("status") == "failed":
        return "failed", "workspace metadata is failed"
    return "unknown", "insufficient runtime evidence"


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
    bridge_client = resolve_bridge_client(config.bridge.bin, cwd=bridge_lookup_cwd(metadata, task_workspace))
    if not bridge_client.found:
        return {"status": "unavailable", "diagnostics": [{"source": "bridge", "message": f"bridge client not found: {bridge_client.configured}", "searched": bridge_client.searched}]}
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
