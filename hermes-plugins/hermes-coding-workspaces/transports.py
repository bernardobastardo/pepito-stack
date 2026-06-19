"""Transport adapters for Hermes workspace controls.

Herdr is the canonical prompt/control transport. Legacy bridge and tmux helpers
remain only for migration tests and compatibility diagnostics.
"""

from __future__ import annotations

import json
import subprocess
import shutil
import time
from dataclasses import asdict, dataclass, field
from typing import Any

from .config import DEFAULT_BRIDGE_BIN, WorkspaceConfig, bridge_lookup_cwd, resolve_bridge_client
from .herdr_client import HerdrClient
from .runtime_state import herdr_send_target
from .workspace_manager import now, run


@dataclass
class TransportOutcome:
    status: str
    method: str
    degraded: bool = False
    confirmed: bool = False
    diagnostics: list[str] = field(default_factory=list)
    correlationId: str | None = None
    fallbackCommands: list[str] = field(default_factory=list)

    def to_dict(self) -> dict[str, Any]:
        data = asdict(self)
        return {k: v for k, v in data.items() if v not in (None, [])}


class PiBridgeTransport:
    name = "bridge"

    def __init__(self, config: WorkspaceConfig) -> None:
        self.config = config

    def send(self, metadata: dict[str, Any], prompt_text: str, kind: str) -> TransportOutcome:
        if not self.config.bridge.enabled:
            return TransportOutcome("unavailable", self.name, diagnostics=["bridge disabled by config"])
        bridge_client = resolve_bridge_client(cwd=bridge_target_cwd(metadata))
        if not bridge_client.found:
            return TransportOutcome("unavailable", self.name, diagnostics=[f"bridge unavailable; pi-bridge runtime tool was not found; searched: {', '.join(bridge_client.searched)}"])
        timeout = max(1, int(self.config.bridge.discoveryTimeoutMs / 1000))
        target, diagnostics = self._wait_for_target(metadata, timeout, bridge_client.command or DEFAULT_BRIDGE_BIN)
        if target is None:
            return TransportOutcome("unavailable", self.name, diagnostics=diagnostics)
        pid = target.get("pid")
        if not pid:
            return TransportOutcome("unavailable", self.name, diagnostics=[*diagnostics, "bridge target did not expose a pid"])
        command = [bridge_client.command or DEFAULT_BRIDGE_BIN, "request", "--pid", str(pid), "-"]
        request = json.dumps({"type": request_type(kind), "message": prompt_text, "deliverAs": "auto"})
        try:
            completed = subprocess.run(command, input=request, text=True, capture_output=True, timeout=timeout, check=False)
        except Exception as exc:
            return TransportOutcome("failed", self.name, diagnostics=[f"{type(exc).__name__}: {exc}; command={' '.join(command)}; timeout={timeout}s"])
        if completed.returncode == 0:
            text = (completed.stdout or "").strip()
            return TransportOutcome("sent", self.name, confirmed=not self.config.bridge.requireAckForInteractiveControls, correlationId=text or None)
        return TransportOutcome("failed", self.name, diagnostics=[completed.stderr.strip() or completed.stdout.strip() or f"bridge exit {completed.returncode}; command={' '.join(command)}; stdout={completed.stdout.strip()}; stderr={completed.stderr.strip()}"])

    def _wait_for_target(self, metadata: dict[str, Any], timeout: int, bridge_bin: str) -> tuple[dict[str, Any] | None, list[str]]:
        target_cwd = bridge_target_cwd(metadata)
        deadline = time.monotonic() + timeout
        last_error = "bridge target not found"
        command = [bridge_bin, "list", "--json"]
        while True:
            try:
                completed = subprocess.run(command, text=True, capture_output=True, timeout=timeout, check=False)
            except Exception as exc:
                return None, [f"bridge list failed: {type(exc).__name__}: {exc}; command={' '.join(command)}; timeout={timeout}s"]
            if completed.returncode == 0:
                try:
                    sessions = json.loads(completed.stdout or "[]")
                except Exception as exc:
                    return None, [f"bridge list returned invalid JSON: {type(exc).__name__}: {exc}"]
                matches = [item for item in sessions if bridge_session_matches(item, target_cwd)] if isinstance(sessions, list) else []
                if matches:
                    matches.sort(key=lambda item: (str(item.get("updatedAt") or item.get("startedAt") or ""), int(item.get("pid") or 0)), reverse=True)
                    return matches[0], []
                last_error = f"bridge target not found for cwd {target_cwd}"
            else:
                last_error = completed.stderr.strip() or completed.stdout.strip() or f"bridge list exit {completed.returncode}"
            if time.monotonic() >= deadline:
                return None, [last_error]
            time.sleep(0.1)


def bridge_target_cwd(metadata: dict[str, Any]) -> str:
    return str(bridge_lookup_cwd(metadata) or "")


def bridge_session_matches(item: Any, target_cwd: str) -> bool:
    if not isinstance(item, dict):
        return False
    if item.get("alive") is False or item.get("stale") is True or item.get("socketExists") is False:
        return False
    cwd = str(item.get("cwd") or "")
    return bool(target_cwd and cwd == target_cwd)


def request_type(kind: str) -> str:
    if kind == "steer":
        return "steer"
    if kind == "follow-up":
        return "follow_up"
    return "prompt"


class TmuxFallbackTransport:
    name = "tmux-fallback"

    def __init__(self, config: WorkspaceConfig) -> None:
        self.config = config

    def send(self, metadata: dict[str, Any], prompt_text: str, kind: str, snapshot: dict[str, Any] | None = None) -> TransportOutcome:
        del kind
        if not self.config.fallback.enabled or not self.config.fallback.allowTmuxSendKeys:
            return TransportOutcome("unavailable", self.name, degraded=True, diagnostics=["tmux fallback is disabled"])
        session = metadata.get("tmux", {}).get("sessionName")
        if not session:
            return manual_outcome(metadata, prompt_text, ["no tmux session recorded"])
        if self.config.fallback.requireVerifiedCwd:
            cwd_status = ((snapshot or {}).get("tmux") or {}).get("cwdStatus")
            if cwd_status != "verified":
                return TransportOutcome(
                    "unavailable",
                    self.name,
                    degraded=True,
                    diagnostics=[f"tmux fallback requires verified cwd; observed {cwd_status or 'unknown'}"],
                    fallbackCommands=[f"tmux attach -t {session}", "recover the Herdr pane and resend through Herdr"],
                )
        if shutil.which("tmux") is None:
            return manual_outcome(metadata, prompt_text, ["tmux binary not found"])
        result = run(["tmux", "send-keys", "-t", str(session), prompt_text, "Enter"], allow_failure=True, timeout=5)
        if result.returncode == 0:
            return TransportOutcome("sent", self.name, degraded=True, confirmed=False, diagnostics=["delivered through degraded tmux fallback"])
        return TransportOutcome("failed", self.name, degraded=True, diagnostics=[result.stderr or result.stdout or f"tmux exit {result.returncode}"])


class TransportRouter:
    def __init__(self, config: WorkspaceConfig) -> None:
        self.config = config
        self.client = HerdrClient(bin_path=config.herdr.bin, timeout=max(1, int(config.commandTimeoutMs / 1000)))

    def send(self, metadata: dict[str, Any], prompt_text: str, kind: str, snapshot: dict[str, Any] | None = None) -> TransportOutcome:
        del snapshot
        target = herdr_send_target(metadata)
        if not target:
            return TransportOutcome("unavailable", "herdr", diagnostics=["Herdr send target is not recorded for this workspace"])
        herdr = metadata.get("herdr") if isinstance(metadata.get("herdr"), dict) else {}
        launch = herdr.get("launch") if isinstance(herdr.get("launch"), dict) else {}
        pane_id = str(herdr.get("paneId") or launch.get("herdrPane") or "").strip() or None
        protocol = harness_protocol(metadata)
        if protocol in {"pi-rpc", "jsonl-rpc"}:
            if not pane_id:
                return TransportOutcome("unavailable", protocol, diagnostics=["Herdr RPC pane id is not recorded for this workspace"])
            result = self.client.send_jsonl(pane_id, json.dumps(rpc_prompt_payload(prompt_text, kind), ensure_ascii=False, separators=(",", ":")))
            method = protocol
        else:
            result = self.client.send_agent(str(target), prompt_text, pane_id=pane_id)
            method = "herdr"
        if result.ok:
            return TransportOutcome("sent", method, confirmed=True, correlationId=(result.stdout or "").strip() or None)
        return TransportOutcome("failed", method, diagnostics=result.diagnostics or [result.stderr or result.stdout or "Herdr send failed"])


def harness_protocol(metadata: dict[str, Any]) -> str:
    herdr = metadata.get("herdr") if isinstance(metadata.get("herdr"), dict) else {}
    launch = herdr.get("launch") if isinstance(herdr.get("launch"), dict) else {}
    for container in (metadata.get("harness"), herdr.get("harness"), launch.get("harness")):
        if isinstance(container, dict):
            value = str(container.get("protocol") or container.get("communication") or "").strip().lower()
            if value:
                return value
    return "terminal"


def rpc_prompt_payload(prompt_text: str, kind: str) -> dict[str, Any]:
    if kind == "steer":
        command = "steer"
    elif kind in {"follow-up", "follow_up", "followUp"}:
        command = "follow_up"
    else:
        command = "prompt"
    return {"type": command, "message": prompt_text}


def manual_outcome(metadata: dict[str, Any], prompt_text: str, diagnostics: list[str] | None = None) -> TransportOutcome:
    del prompt_text
    task_path = metadata.get("taskWorkspacePath") or "."
    session = metadata.get("tmux", {}).get("sessionName")
    commands = [f"cd {task_path}", "start or recover the Herdr target, then resend through Herdr"]
    if session:
        commands.insert(0, f"tmux attach -t {session}")
    return TransportOutcome(
        "manual-action-required",
        "manual",
        degraded=True,
        confirmed=False,
        diagnostics=diagnostics or [],
        fallbackCommands=commands,
    )


def apply_outcome_to_prompt(entry: dict[str, Any], outcome: TransportOutcome) -> dict[str, Any]:
    state = outcome.status
    if state == "accepted" and outcome.confirmed:
        state = "sent"
    entry.update(
        {
            "status": state,
            "deliveryState": state,
            "deliveryMethod": outcome.method,
            "degraded": outcome.degraded,
            "confirmed": outcome.confirmed,
            "diagnostics": outcome.diagnostics,
            "fallbackCommands": outcome.fallbackCommands,
            "sentAt": now() if outcome.status in {"accepted", "sent", "waiting-confirmation"} else None,
        }
    )
    if outcome.correlationId:
        entry["correlationId"] = outcome.correlationId
    return entry
