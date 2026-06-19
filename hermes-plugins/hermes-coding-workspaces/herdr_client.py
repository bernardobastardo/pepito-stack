"""Herdr CLI adapter for Hermes Coding Workspaces.

The Herdr CLI commands used here are documented as socket/API helpers:
`workspace list/get/create`, `tab list/get/create`, `pane list/get/send-text`,
`agent start/send`, `pane close`, and `workspace close`.
"""

from __future__ import annotations

import json
import shutil
import subprocess
from dataclasses import asdict, dataclass, field
from pathlib import Path
from typing import Any


@dataclass
class HerdrResult:
    ok: bool
    command: list[str]
    returncode: int = 0
    stdout: str = ""
    stderr: str = ""
    data: dict[str, Any] = field(default_factory=dict)
    diagnostics: list[str] = field(default_factory=list)

    def to_dict(self) -> dict[str, Any]:
        data = asdict(self)
        return {key: value for key, value in data.items() if value not in (None, [], {}, "")}


class HerdrClient:
    def __init__(self, *, bin_path: str = "herdr", timeout: int = 120) -> None:
        self.bin_path = bin_path or "herdr"
        self.timeout = max(1, int(timeout))

    @property
    def resolved_bin(self) -> str | None:
        return shutil.which(self.bin_path)

    def available(self) -> bool:
        return self.resolved_bin is not None

    def unavailable_result(self, action: str) -> HerdrResult:
        return HerdrResult(False, [self.bin_path, action], diagnostics=[f"Herdr CLI not found: {self.bin_path}"])

    def run(self, args: list[str], *, cwd: str | Path | None = None, env: dict[str, str] | None = None) -> HerdrResult:
        resolved = self.resolved_bin
        command = [resolved or self.bin_path, *args]
        if resolved is None:
            return HerdrResult(False, command, diagnostics=[f"Herdr CLI not found: {self.bin_path}"])
        try:
            completed = subprocess.run(
                command,
                cwd=str(cwd) if cwd else None,
                env=env,
                text=True,
                capture_output=True,
                timeout=self.timeout,
                check=False,
            )
        except Exception as exc:
            return HerdrResult(False, command, diagnostics=[f"{type(exc).__name__}: {exc}"])
        data = parse_output(completed.stdout)
        diagnostics = [] if completed.returncode == 0 else [completed.stderr.strip() or completed.stdout.strip() or f"Herdr command exited {completed.returncode}"]
        return HerdrResult(completed.returncode == 0, command, completed.returncode, completed.stdout, completed.stderr, data, diagnostics)

    def list_workspaces(self) -> HerdrResult:
        return self.run(["workspace", "list"])

    def get_workspace(self, workspace_id: str) -> HerdrResult:
        return self.run(["workspace", "get", workspace_id])

    def create_workspace(self, *, cwd: str, label: str, env: dict[str, str] | None = None, focus: bool = False) -> HerdrResult:
        args = ["workspace", "create", "--cwd", cwd, "--label", label, "--focus" if focus else "--no-focus"]
        for key, value in (env or {}).items():
            args.extend(["--env", f"{key}={value}"])
        return self.run(args)

    def list_tabs(self, *, workspace_id: str | None = None) -> HerdrResult:
        args = ["tab", "list"]
        if workspace_id:
            args.extend(["--workspace", workspace_id])
        return self.run(args)

    def get_tab(self, tab_id: str) -> HerdrResult:
        return self.run(["tab", "get", tab_id])

    def create_tab(self, *, workspace_id: str, cwd: str, label: str, env: dict[str, str] | None = None, focus: bool = False) -> HerdrResult:
        args = ["tab", "create", "--workspace", workspace_id, "--cwd", cwd, "--label", label, "--focus" if focus else "--no-focus"]
        for key, value in (env or {}).items():
            args.extend(["--env", f"{key}={value}"])
        return self.run(args)

    def list_panes(self, *, workspace_id: str | None = None) -> HerdrResult:
        args = ["pane", "list"]
        if workspace_id:
            args.extend(["--workspace", workspace_id])
        return self.run(args)

    def get_pane(self, pane_id: str) -> HerdrResult:
        return self.run(["pane", "get", pane_id])

    def split_pane(self, target: str, *, cwd: str, direction: str = "right", env: dict[str, str] | None = None, focus: bool = False) -> HerdrResult:
        args = ["pane", "split", target, "--direction", direction, "--cwd", cwd, "--focus" if focus else "--no-focus"]
        for key, value in (env or {}).items():
            args.extend(["--env", f"{key}={value}"])
        return self.run(args)

    def run_pane(self, pane_id: str, argv: list[str], *, cwd: str | Path | None = None) -> HerdrResult:
        command = "exec " + " ".join(shell_quote(part) for part in argv)
        return self.run(["pane", "run", pane_id, command], cwd=cwd)

    def list_agents(self) -> HerdrResult:
        return self.run(["agent", "list"])

    def start_agent(self, name: str, *, cwd: str, workspace_id: str | None = None, tab_id: str | None = None, split: str = "right", env: dict[str, str] | None = None, focus: bool = False, argv: list[str]) -> HerdrResult:
        args = ["agent", "start", name, "--cwd", cwd]
        if workspace_id:
            args.extend(["--workspace", workspace_id])
        if tab_id:
            args.extend(["--tab", tab_id])
        if split:
            args.extend(["--split", split])
        for key, value in (env or {}).items():
            args.extend(["--env", f"{key}={value}"])
        args.append("--focus" if focus else "--no-focus")
        args.append("--")
        args.extend(argv)
        return self.run(args)

    def run_text(self, pane_id: str, text: str) -> HerdrResult:
        return self.run(["pane", "run", pane_id, text])

    def send_keys(self, pane_id: str, *keys: str) -> HerdrResult:
        return self.run(["pane", "send-keys", pane_id, *keys])

    def get_agent(self, target: str) -> HerdrResult:
        return self.run(["agent", "get", target])

    def send_agent(self, target: str, text: str, *, pane_id: str | None = None) -> HerdrResult:
        resolved_pane = str(pane_id or "").strip() or self.resolve_agent_pane_id(target)
        if resolved_pane:
            typed = self.send_text(resolved_pane, text)
            if not typed.ok:
                return typed
            submitted = self.send_keys(resolved_pane, "Return")
            if submitted.ok:
                submitted.stdout = submitted.stdout or typed.stdout
                return submitted
            submitted.diagnostics = [
                *(typed.diagnostics or []),
                *(submitted.diagnostics or [submitted.stderr or submitted.stdout or "Herdr pane send-keys Return failed"]),
            ]
            return submitted
        return HerdrResult(
            False,
            [self.resolved_bin or self.bin_path, "pane", "send-text", "<unresolved>", text],
            diagnostics=[f"Herdr pane id could not be resolved for agent target: {target}"],
        )

    def resolve_agent_pane_id(self, target: str) -> str | None:
        value = str(target or "").strip()
        if not value:
            return None
        if ":" in value:
            return value
        result = self.get_agent(value)
        if not result.ok:
            return None
        return output_value(
            result.data,
            [
                ("result", "pane", "pane_id"),
                ("result", "agent", "pane_id"),
                ("result", "terminal", "pane_id"),
                ("pane", "pane_id"),
                ("agent", "pane_id"),
                ("terminal", "pane_id"),
                ("pane_id",),
            ],
        )

    def send_text(self, pane_id: str, text: str) -> HerdrResult:
        return self.run(["pane", "send-text", pane_id, text])

    def send_jsonl(self, pane_id: str, payload: str) -> HerdrResult:
        typed = self.send_text(pane_id, payload)
        if not typed.ok:
            return typed
        submitted = self.send_keys(pane_id, "Enter")
        if submitted.ok:
            submitted.stdout = submitted.stdout or typed.stdout
            return submitted
        submitted.diagnostics = [
            *(typed.diagnostics or []),
            *(submitted.diagnostics or [submitted.stderr or submitted.stdout or "Herdr pane send-keys Enter failed"]),
        ]
        return submitted

    def close_pane(self, pane_id: str) -> HerdrResult:
        return self.run(["pane", "close", pane_id])

    def close_workspace(self, workspace_id: str) -> HerdrResult:
        return self.run(["workspace", "close", workspace_id])


def parse_output(stdout: str) -> dict[str, Any]:
    text = (stdout or "").strip()
    if not text:
        return {}
    if text.startswith("{"):
        try:
            parsed = json.loads(text)
            return parsed if isinstance(parsed, dict) else {"value": parsed}
        except json.JSONDecodeError:
            pass
    token = first_output_token(text)
    return {"id": token} if token else {"raw": text}


def first_output_token(text: str) -> str | None:
    line = next((line.strip() for line in text.splitlines() if line.strip()), "")
    token = line.split()[0] if line.split() else ""
    return token if token and not token.startswith("cli:") else None


def output_value(data: dict[str, Any], paths: list[tuple[str, ...]]) -> str | None:
    for path in paths:
        value: Any = data
        for key in path:
            if not isinstance(value, dict) or key not in value:
                value = None
                break
            value = value[key]
        if isinstance(value, str) and value.strip() and not value.startswith("cli:"):
            return value.strip()
    fallback = data.get("id")
    if fallback and not str(fallback).startswith("cli:"):
        return str(fallback).strip()
    return None


def shell_quote(value: str) -> str:
    import shlex

    return shlex.quote(str(value))
