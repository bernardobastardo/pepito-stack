"""Transport adapters for Hermes workspace controls.

Bridge delivery is preferred. Tmux/manual fallbacks are explicit degraded modes
and never report bridge acknowledgement.
"""

from __future__ import annotations

import subprocess
import shutil
from dataclasses import asdict, dataclass, field
from pathlib import Path
from typing import Any

from .config import WorkspaceConfig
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

    def send(self, metadata: dict[str, Any], prompt_artifact: str, kind: str) -> TransportOutcome:
        if not self.config.bridge.enabled:
            return TransportOutcome("unavailable", self.name, diagnostics=["bridge disabled by config"])
        if shutil.which(self.config.bridge.bin) is None:
            return TransportOutcome("unavailable", self.name, diagnostics=[f"{self.config.bridge.bin} binary not found"])
        command = [self.config.bridge.bin, "send", "--workspace", str(metadata.get("taskRef")), "--prompt-file", prompt_artifact]
        if kind in {"follow-up", "steer", "abort"}:
            command.extend(["--kind", kind])
        timeout = max(1, int(self.config.bridge.discoveryTimeoutMs / 1000))
        try:
            completed = subprocess.run(command, text=True, capture_output=True, timeout=timeout, check=False)
        except Exception as exc:
            return TransportOutcome("failed", self.name, diagnostics=[f"{type(exc).__name__}: {exc}; command={' '.join(command)}; timeout={timeout}s"])
        if completed.returncode == 0:
            text = (completed.stdout or "").strip()
            return TransportOutcome("sent", self.name, confirmed=not self.config.bridge.requireAckForInteractiveControls, correlationId=text or None)
        return TransportOutcome("failed", self.name, diagnostics=[completed.stderr.strip() or completed.stdout.strip() or f"bridge exit {completed.returncode}; command={' '.join(command)}; stdout={completed.stdout.strip()}; stderr={completed.stderr.strip()}"])


class TmuxFallbackTransport:
    name = "tmux-fallback"

    def __init__(self, config: WorkspaceConfig) -> None:
        self.config = config

    def send(self, metadata: dict[str, Any], prompt_artifact: str, kind: str, snapshot: dict[str, Any] | None = None) -> TransportOutcome:
        del kind
        if not self.config.fallback.enabled or not self.config.fallback.allowTmuxSendKeys:
            return TransportOutcome("unavailable", self.name, degraded=True, diagnostics=["tmux fallback is disabled"])
        session = metadata.get("tmux", {}).get("sessionName")
        if not session:
            return manual_outcome(metadata, prompt_artifact, ["no tmux session recorded"])
        if self.config.fallback.requireVerifiedCwd:
            cwd_status = ((snapshot or {}).get("tmux") or {}).get("cwdStatus")
            if cwd_status != "verified":
                return TransportOutcome(
                    "unavailable",
                    self.name,
                    degraded=True,
                    diagnostics=[f"tmux fallback requires verified cwd; observed {cwd_status or 'unknown'}"],
                    fallbackCommands=[f"tmux attach -t {session}", f"cat {prompt_artifact}"],
                )
        if shutil.which("tmux") is None:
            return manual_outcome(metadata, prompt_artifact, ["tmux binary not found"])
        result = run(["tmux", "send-keys", "-t", str(session), f"@{prompt_artifact}", "Enter"], allow_failure=True, timeout=5)
        if result.returncode == 0:
            return TransportOutcome("sent", self.name, degraded=True, confirmed=False, diagnostics=["delivered through degraded tmux fallback"])
        return TransportOutcome("failed", self.name, degraded=True, diagnostics=[result.stderr or result.stdout or f"tmux exit {result.returncode}"])


class TransportRouter:
    def __init__(self, config: WorkspaceConfig) -> None:
        self.config = config
        self.bridge = PiBridgeTransport(config)
        self.tmux = TmuxFallbackTransport(config)

    def send(self, metadata: dict[str, Any], prompt_artifact: str, kind: str, snapshot: dict[str, Any] | None = None) -> TransportOutcome:
        bridge = self.bridge.send(metadata, prompt_artifact, kind)
        if bridge.status in {"accepted", "sent", "waiting-confirmation"}:
            return bridge
        fallback = self.tmux.send(metadata, prompt_artifact, kind, snapshot=snapshot)
        if fallback.status in {"sent", "waiting-confirmation", "failed"}:
            fallback.diagnostics = [*bridge.diagnostics, *fallback.diagnostics]
            return fallback
        manual = manual_outcome(metadata, prompt_artifact, [*bridge.diagnostics, *fallback.diagnostics])
        return manual


def manual_outcome(metadata: dict[str, Any], prompt_artifact: str, diagnostics: list[str] | None = None) -> TransportOutcome:
    task_path = metadata.get("taskWorkspacePath") or "."
    session = metadata.get("tmux", {}).get("sessionName")
    commands = [f"cd {task_path} && pi @{prompt_artifact}"]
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
