"""Shared configuration schema for Hermes-owned coding workspaces.

Slash/tool inputs and dashboard settings resolve through this module so both
surfaces use the same field names, defaults, validation, and diagnostics.
"""

from __future__ import annotations

import json
import os
import re
import shlex
import shutil
from dataclasses import asdict, dataclass, field
from pathlib import Path
from typing import Any
import tempfile

DEFAULT_WORKSPACE_ROOT = "~/pepito/workspaces"
DEFAULT_COMMAND_TIMEOUT_MS = 120000
DEFAULT_MAX_DISCOVERY_DEPTH = 6
DEFAULT_BRIDGE_BIN = "pi-bridge"
DEFAULT_HERDR_BIN = "herdr"
DEFAULT_TASK_ID_MIDDLE_TOKEN = "L"
BUILTIN_HARNESSES = {
    "pi": {"label": "Pi", "command": "pi", "protocol": "terminal", "initialPromptMode": "argv"},
    "claude-code": {"label": "Claude Code", "command": "claude"},
    "opencode": {"label": "OpenCode", "command": "opencode"},
    "codex": {"label": "Codex", "command": "codex", "initialPromptMode": "argv"},
}

LEGACY_KEY_MAP = {
    "workspace_root": "workspaceRoot",
    "project_roots": "projectRoots",
    "reuse": "reuseExisting",
    "tmux": "tmuxEnabled",
    "launch_pi": "launchPiDefault",
    "launch_harness": "launchHarnessDefault",
    "harness_id": "harness",
    "task_id_middle_token": "taskIdMiddleToken",
    "pi_bin": "piBin",
    "piCommand": "piBin",
    "timeout": "legacyTimeoutSeconds",
    "max_depth": "maxDiscoveryDepth",
    "workspacesEnabled": "enabled",
    "allow_tmux_fallback": "fallback.allowTmuxSendKeys",
    "workspaceDashboardEnabled": "dashboard.enabled",
    "workspaceDashboardDefaultMode": "dashboard.defaultMode",
    "workspaceDashboardAutoShow": "dashboard.autoShow",
    "workspaceDashboardMaxItems": "dashboard.maxItems",
    "workspaceDashboardRefreshTmux": "dashboard.refreshRuntime",
    "workspaceDashboardShowEmpty": "dashboard.showInactive",
    "workspaceDashboardRefreshIntervalMs": "dashboard.refreshIntervalMs",
    "workspaceBridgeEnabled": "bridge.enabled",
    "workspaceBridgeDiscoveryTimeoutMs": "bridge.discoveryTimeoutMs",
    "workspaceBridgeExtension": "bridge.extensionOverride",
    "workspaceBridgeBin": "bridge.bin",
}

CANONICAL_CONFIG_KEY = "hermes-coding-workspaces"
LEGACY_CONFIG_KEY = "hermes-pi-workspaces"
CONFIG_STORAGE_FORMAT = 'vstack.extensionManager.config["hermes-coding-workspaces"]'
LEGACY_CONFIG_STORAGE_FORMAT = 'vstack.extensionManager.config["hermes-pi-workspaces"]'

PLUGIN_CONFIG_KEYS = (LEGACY_CONFIG_KEY, CANONICAL_CONFIG_KEY)


@dataclass
class SourceDiagnostic:
    field: str
    source: str
    key: str
    compatibility: bool = False
    message: str | None = None

    def to_dict(self) -> dict[str, Any]:
        data = asdict(self)
        return {k: v for k, v in data.items() if v is not None}


@dataclass
class DashboardConfig:
    enabled: bool = True
    defaultMode: str = "list"
    autoShow: bool = False
    refreshIntervalMs: int = 5000
    maxItems: int = 50
    showInactive: bool = True
    showExternal: bool = True
    refreshRuntime: bool = True


@dataclass
class BridgeClientResolution:
    command: str | None
    searched: list[str]

    @property
    def found(self) -> bool:
        return bool(self.command)


@dataclass
class BridgeConfig:
    enabled: bool = True
    discoveryTimeoutMs: int = 2000
    requireAckForInteractiveControls: bool = False
    extensionOverride: str | None = None


@dataclass
class HerdrConfig:
    enabled: bool = True
    bin: str = DEFAULT_HERDR_BIN
    require: bool = True
    focus: bool = False
    split: str = "right"


@dataclass
class HarnessConfig:
    id: str = "pi"
    label: str = "Pi"
    command: str = "pi"
    argv: list[str] = field(default_factory=lambda: ["pi"])
    env: dict[str, str] = field(default_factory=dict)
    protocol: str = "terminal"
    initialPromptMode: str = "none"


@dataclass
class FallbackConfig:
    enabled: bool = True
    allowTmuxSendKeys: bool = False
    requireVerifiedCwd: bool = True
    labelDegradedControls: bool = True


@dataclass
class CompatibilityConfig:
    readLegacyMetadata: bool = True
    deprecationWarnings: bool = True
    compatibilityWindow: str = "migration"


@dataclass
class LaunchIntent:
    tmux_requested: bool
    launch_pi_requested: bool
    explicit_tmux: bool
    explicit_launch_pi: bool

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


@dataclass
class WorkspaceConfig:
    enabled: bool = True
    workspaceRoot: Path = field(default_factory=lambda: expand_path(DEFAULT_WORKSPACE_ROOT))
    projectRoots: list[Path] = field(default_factory=list)
    reuseExisting: bool = True
    tmuxEnabled: bool = True
    runtimeSelection: str = "auto"
    launchPiDefault: bool = True
    launchHarnessDefault: bool = True
    taskIdMiddleToken: str = DEFAULT_TASK_ID_MIDDLE_TOKEN
    piBin: str = "pi"
    harness: HarnessConfig = field(default_factory=HarnessConfig)
    harnesses: dict[str, Any] = field(default_factory=dict)
    herdr: HerdrConfig = field(default_factory=HerdrConfig)
    commandTimeoutMs: int = DEFAULT_COMMAND_TIMEOUT_MS
    maxDiscoveryDepth: int = DEFAULT_MAX_DISCOVERY_DEPTH
    dashboard: DashboardConfig = field(default_factory=DashboardConfig)
    bridge: BridgeConfig = field(default_factory=BridgeConfig)
    fallback: FallbackConfig = field(default_factory=FallbackConfig)
    compatibility: CompatibilityConfig = field(default_factory=CompatibilityConfig)
    diagnostics: list[dict[str, Any]] = field(default_factory=list)

    def validate(self, *, require_project_roots: bool = False, repos: Any = None) -> None:
        if self.commandTimeoutMs <= 0:
            raise ValueError("commandTimeoutMs must be positive")
        if self.maxDiscoveryDepth < 0:
            raise ValueError("maxDiscoveryDepth must be non-negative")
        if not str(self.workspaceRoot):
            raise ValueError("workspaceRoot is required")
        if require_project_roots and not self.projectRoots and not repos:
            raise ValueError("project_roots/projectRoots must contain at least one directory when repos are not passed")
        if require_project_roots:
            for root in self.projectRoots:
                if not root.exists() or not root.is_dir():
                    raise ValueError(f"invalid project root: {root}")
        if not self.harness.id:
            raise ValueError("harness id is required")
        if not self.harness.argv:
            raise ValueError(f"harness {self.harness.id} command is required")
        if not re.fullmatch(r"[A-Z0-9]{1,16}", self.taskIdMiddleToken):
            raise ValueError("taskIdMiddleToken must be 1-16 alphanumeric characters")
        if self.herdr.split not in {"right", "down"}:
            raise ValueError("herdr.split must be one of: right, down")

    def to_legacy_settings(self) -> dict[str, Any]:
        return {
            "enabled": self.enabled,
            "workspace_root": self.workspaceRoot,
            "project_roots": self.projectRoots,
            "reuse_existing": self.reuseExisting,
            "tmux_enabled": self.tmuxEnabled,
            "runtime_selection": self.runtimeSelection,
            "launch_pi": self.launchHarnessDefault,
            "launch_harness": self.launchHarnessDefault,
            "pi_bin": self.piBin,
            "task_id_middle_token": self.taskIdMiddleToken,
            "taskIdMiddleToken": self.taskIdMiddleToken,
            "harness": asdict(self.harness),
            "harnesses": self.harnesses,
            "herdr": asdict(self.herdr),
            "max_depth": self.maxDiscoveryDepth,
            "command_timeout": max(1, int(self.commandTimeoutMs / 1000)),
            "command_timeout_ms": self.commandTimeoutMs,
            "dashboard": asdict(self.dashboard),
            "bridge": asdict(self.bridge),
            "fallback": asdict(self.fallback),
            "compatibility": asdict(self.compatibility),
            "config_diagnostics": list(self.diagnostics),
        }

    def to_dict(self, *, include_diagnostics: bool = False) -> dict[str, Any]:
        data = asdict(self)
        data["workspaceRoot"] = str(self.workspaceRoot)
        data["projectRoots"] = [str(root) for root in self.projectRoots]
        if not include_diagnostics:
            data.pop("diagnostics", None)
        return data


def bridge_lookup_cwd(metadata: dict[str, Any] | None = None, task_workspace: str | os.PathLike[str] | None = None) -> str | None:
    metadata = metadata or {}
    repos = metadata.get("repos") if isinstance(metadata.get("repos"), list) else []
    first_repo = repos[0] if repos and isinstance(repos[0], dict) else {}
    value = first_repo.get("worktreePath") or metadata.get("taskWorkspacePath") or task_workspace
    return str(value) if value else None


def bridge_client_candidates(*, cwd: str | os.PathLike[str] | None = None) -> list[Path]:
    candidates: list[Path] = []
    if cwd:
        current = expand_path(cwd)
        for parent in (current, *current.parents):
            candidates.append(parent / ".pi" / "bin" / DEFAULT_BRIDGE_BIN)
            if (parent / ".git").exists() or (parent / ".pi").exists():
                break
    candidates.append(expand_path(os.environ.get("PI_CODING_AGENT_DIR", "~/.pi/agent")) / "bin" / DEFAULT_BRIDGE_BIN)
    candidates.append(expand_path("~/.pi/agent") / "bin" / DEFAULT_BRIDGE_BIN)
    unique: list[Path] = []
    seen: set[str] = set()
    for candidate in candidates:
        key = str(candidate)
        if key not in seen:
            seen.add(key)
            unique.append(candidate)
    return unique


def resolve_bridge_client(*, cwd: str | os.PathLike[str] | None = None) -> BridgeClientResolution:
    searched: list[str] = []
    path_match = shutil.which(DEFAULT_BRIDGE_BIN)
    searched.append(f"PATH:{DEFAULT_BRIDGE_BIN}")
    if path_match:
        return BridgeClientResolution(path_match, searched)
    for candidate in bridge_client_candidates(cwd=cwd):
        searched.append(str(candidate))
        if candidate.exists() and os.access(candidate, os.X_OK):
            return BridgeClientResolution(str(candidate), searched)
    return BridgeClientResolution(None, searched)


def expand_path(value: str | os.PathLike[str] | None, default: str | None = None) -> Path:
    raw = str(value) if value not in (None, "") else default
    if raw is None:
        raise ValueError("path value is required")
    return Path(os.path.expandvars(os.path.expanduser(raw))).resolve()


def normalize_task_id_middle_token(value: Any | None) -> str:
    raw = str(value or "").strip()
    if not raw:
        return DEFAULT_TASK_ID_MIDDLE_TOKEN
    token = raw.upper()
    if not re.fullmatch(r"[A-Z0-9]{1,16}", token):
        raise ValueError("taskIdMiddleToken must be 1-16 alphanumeric characters")
    return token


def project_settings_path(cwd: Path) -> Path:
    current = cwd
    while True:
        candidate = current / ".pi" / "settings.json"
        if candidate.exists() or (current / ".git").exists() or (current / ".pi").exists():
            return candidate
        if current.parent == current:
            return cwd / ".pi" / "settings.json"
        current = current.parent


def read_settings_file(path: Path) -> dict[str, Any]:
    if not path.exists():
        return {}
    try:
        parsed = json.loads(path.read_text(encoding="utf8"))
    except Exception as exc:
        return {"__configDiagnostics": [{"field": "settings", "source": str(path), "key": str(path), "message": f"failed to read settings file: {type(exc).__name__}: {exc}"}]}
    if not isinstance(parsed, dict):
        return {"__configDiagnostics": [{"field": "settings", "source": str(path), "key": str(path), "message": "failed to read settings file: top-level JSON value must be an object"}]}
    config = (((parsed.get("vstack") or {}).get("extensionManager") or {}).get("config") or {})
    if not isinstance(config, dict):
        return {"__configDiagnostics": [{"field": "settings", "source": str(path), "key": str(path), "message": "failed to read settings file: vstack.extensionManager.config must be an object"}]}
    merged: dict[str, Any] = {}
    diagnostics: list[dict[str, Any]] = []
    for key in PLUGIN_CONFIG_KEYS:
        if key not in config:
            continue
        value = config.get(key)
        if not isinstance(value, dict):
            diagnostics.append({"field": "settings", "source": str(path), "key": key, "message": f"plugin config {key} must be an object"})
            continue
        normalized, source_diagnostics = normalize_keys(value, key)
        _merge(merged, normalized)
        if key == LEGACY_CONFIG_KEY:
            diagnostics.append(
                SourceDiagnostic(
                    "config",
                    key,
                    key,
                    True,
                    "legacy plugin config key mapped to hermes-coding-workspaces",
                ).to_dict()
            )
        diagnostics.extend(diag.to_dict() for diag in source_diagnostics)
    if "hermesPiWorkspaces" in parsed:
        value = parsed.get("hermesPiWorkspaces")
        if not isinstance(value, dict):
            diagnostics.append({"field": "settings", "source": str(path), "key": "hermesPiWorkspaces", "message": "hermesPiWorkspaces must be an object"})
        else:
            normalized, source_diagnostics = normalize_keys(value, "hermesPiWorkspaces")
            _merge_missing(merged, normalized)
            diagnostics.extend(diag.to_dict() for diag in source_diagnostics)
    if diagnostics:
        merged["__configDiagnostics"] = diagnostics
    return merged


def _set_nested(target: dict[str, Any], dotted: str, value: Any) -> None:
    parts = dotted.split(".")
    current = target
    for part in parts[:-1]:
        current = current.setdefault(part, {})
    current[parts[-1]] = value


def normalize_keys(raw: dict[str, Any], source: str) -> tuple[dict[str, Any], list[SourceDiagnostic]]:
    normalized: dict[str, Any] = {}
    diagnostics: list[SourceDiagnostic] = []
    config_diagnostics = raw.get("__configDiagnostics", []) if isinstance(raw.get("__configDiagnostics"), list) else []
    for diagnostic in config_diagnostics:
        diagnostics.append(SourceDiagnostic(str(diagnostic.get("field") or "settings"), source, str(diagnostic.get("key") or source), bool(diagnostic.get("compatibility", False)), str(diagnostic.get("message") or diagnostic)))
    items = [(key, value, LEGACY_KEY_MAP.get(key, key)) for key, value in raw.items() if key != "__configDiagnostics"]
    items.sort(key=lambda item: item[2] == item[0])
    for key, value, canonical in items:
        compatibility = canonical != key
        diagnostic_field = "commandTimeoutMs" if canonical == "legacyTimeoutSeconds" else canonical
        if compatibility:
            diagnostics.append(SourceDiagnostic(diagnostic_field, source, key, True, "compatibility key mapped to Hermes schema"))
        if "." in canonical:
            _set_nested(normalized, canonical, value)
        else:
            if isinstance(value, dict) and isinstance(normalized.get(canonical), dict):
                _merge(normalized[canonical], value)
            else:
                normalized[canonical] = value
            diagnostics.append(SourceDiagnostic(diagnostic_field, source, key, compatibility))
    return normalized, diagnostics


def _merge(target: dict[str, Any], source: dict[str, Any]) -> None:
    for key, value in source.items():
        if isinstance(value, dict) and isinstance(target.get(key), dict):
            _merge(target[key], value)
        else:
            target[key] = value


def _merge_missing(target: dict[str, Any], source: dict[str, Any]) -> None:
    for key, value in source.items():
        if key not in target:
            target[key] = value
        elif isinstance(value, dict) and isinstance(target.get(key), dict):
            _merge_missing(target[key], value)


def _bool(value: Any, default: bool) -> bool:
    if value is None:
        return default
    if isinstance(value, bool):
        return value
    if isinstance(value, str):
        return value.strip().lower() not in {"0", "false", "no", "off", ""}
    return bool(value)


def _int(value: Any, default: int) -> int:
    if value in (None, ""):
        return default
    return int(value)


def _path_list(value: Any) -> list[Path]:
    if value in (None, ""):
        return []
    values = [value] if isinstance(value, str) else list(value)
    return [expand_path(item) for item in values if str(item).strip()]


def _string_map(value: Any) -> dict[str, str]:
    if not isinstance(value, dict):
        return {}
    return {str(k): str(v) for k, v in value.items() if v is not None}


def _argv_from_command(command: Any) -> list[str]:
    if isinstance(command, (list, tuple)):
        return [str(item) for item in command if str(item).strip()]
    text = str(command or "").strip()
    return shlex.split(text) if text else []


def _harness_specs(raw_harnesses: Any) -> dict[str, dict[str, Any]]:
    specs = {key: dict(value) for key, value in BUILTIN_HARNESSES.items()}
    if isinstance(raw_harnesses, dict):
        for key, value in raw_harnesses.items():
            harness_id = str(key).strip()
            if not harness_id:
                continue
            if isinstance(value, str):
                specs[harness_id] = {"label": harness_id, "command": value}
            elif isinstance(value, dict):
                specs[harness_id] = {"label": value.get("label") or harness_id, **value}
    return specs


def resolve_harness_config(merged: dict[str, Any]) -> HarnessConfig:
    specs = _harness_specs(merged.get("harnesses"))
    raw = merged.get("harness")
    if raw in (None, ""):
        raw = {"id": "pi"}
    if isinstance(raw, str):
        harness_id = raw.strip()
        override: dict[str, Any] = {}
    elif isinstance(raw, dict):
        harness_id = str(raw.get("id") or raw.get("name") or "").strip() or "pi"
        override = raw
    else:
        raise ValueError("harness must be a string or object")
    spec = dict(specs.get(harness_id) or {})
    spec.update({k: v for k, v in override.items() if v is not None})
    if not spec:
        raise ValueError(f"unknown harness: {harness_id}")
    command_value = spec.get("argv") if spec.get("argv") is not None else spec.get("command")
    if command_value in (None, "") and harness_id == "pi":
        command_value = merged.get("piBin") or os.environ.get("PI_BIN") or "pi"
    argv = _argv_from_command(command_value)
    if not argv:
        raise ValueError(f"harness {harness_id} command is required")
    protocol = str(spec.get("protocol") or spec.get("communication") or "terminal").strip().lower()
    initial_prompt_mode = str(spec.get("initialPromptMode") or spec.get("initial_prompt_mode") or "none").strip().lower()
    if protocol == "pi-rpc" and "--mode" not in argv:
        argv = [*argv, "--mode", "rpc"]
    return HarnessConfig(
        id=harness_id,
        label=str(spec.get("label") or harness_id),
        command=" ".join(shlex.quote(part) for part in argv),
        argv=argv,
        env=_string_map(spec.get("env")),
        protocol=protocol,
        initialPromptMode=initial_prompt_mode,
    )


def resolve_launch_intent(args: dict[str, Any] | None, config: "WorkspaceConfig") -> LaunchIntent:
    raw = {k: v for k, v in dict(args or {}).items() if v is not None}
    normalized, _ = normalize_keys(raw, "launch-intent")
    explicit_tmux = "tmuxEnabled" in normalized
    explicit_launch_pi = "launchPiDefault" in normalized or "launchPi" in raw or "launchHarnessDefault" in normalized or "launchHarness" in raw
    tmux_requested = _bool(normalized.get("tmuxEnabled"), config.tmuxEnabled)
    if "launchHarnessDefault" in normalized:
        launch_value = normalized.get("launchHarnessDefault")
    elif "launchHarness" in raw:
        launch_value = raw.get("launchHarness")
    elif "launchPiDefault" in normalized:
        launch_value = normalized.get("launchPiDefault")
    elif "launchPi" in raw:
        launch_value = raw.get("launchPi")
    else:
        launch_value = config.launchHarnessDefault
    launch_pi_requested = _bool(launch_value, config.launchHarnessDefault)
    if not tmux_requested and explicit_tmux and not explicit_launch_pi:
        launch_pi_requested = False
    return LaunchIntent(tmux_requested, launch_pi_requested, explicit_tmux, explicit_launch_pi)


CONFIG_FIELDS = {
    "enabled",
    "workspaceRoot",
    "projectRoots",
    "reuseExisting",
    "tmuxEnabled",
    "runtimeSelection",
    "launchPiDefault",
    "launchHarnessDefault",
    "taskIdMiddleToken",
    "piBin",
    "harness",
    "harnesses",
    "herdr",
    "commandTimeoutMs",
    "maxDiscoveryDepth",
    "dashboard",
    "bridge",
    "fallback",
    "compatibility",
}

RESPONSE_ONLY_CONFIG_FIELDS = {
    "diagnostics",
    "configDiagnostics",
    "config_diagnostics",
}

NESTED_CONFIG_FIELDS = {
    "dashboard": {"enabled", "defaultMode", "autoShow", "refreshIntervalMs", "maxItems", "showInactive", "showExternal", "refreshRuntime"},
    "bridge": {"enabled", "discoveryTimeoutMs", "requireAckForInteractiveControls", "extensionOverride"},
    "herdr": {"enabled", "bin", "require", "focus", "split"},
    "fallback": {"enabled", "allowTmuxSendKeys", "requireVerifiedCwd", "labelDegradedControls"},
    "compatibility": {"readLegacyMetadata", "deprecationWarnings", "compatibilityWindow"},
}


def config_editor_metadata() -> dict[str, Any]:
    """Return dashboard editor metadata owned by the backend config schema."""
    return {
        "defaults": WorkspaceConfig().to_dict(),
        "sections": [
            {
                "title": "Workspace",
                "description": "Core workspace and launch behavior.",
                "defaultOpen": False,
                "fields": [
                    {"path": "workspaceRoot", "label": "Workspace root", "control": "text", "placeholder": DEFAULT_WORKSPACE_ROOT},
                    {"path": "commandTimeoutMs", "label": "Command timeout ms", "control": "number", "min": 1},
                    {"path": "maxDiscoveryDepth", "label": "Max discovery depth", "control": "number", "min": 0},
                    {"path": "projectRoots", "label": "Project roots", "control": "textarea", "rows": 5, "placeholder": "/home/you/projects\n/home/you/other-projects", "help": "One root per line. These roots are scanned for pepito.toml repositories."},
                    {"path": "enabled", "label": "Workspaces enabled", "control": "checkbox"},
                    {"path": "reuseExisting", "label": "Reuse existing workspace", "control": "checkbox"},
                    {"path": "taskIdMiddleToken", "label": "Task ID middle token", "control": "text", "placeholder": "L", "help": "Inserted between the project key and sequence number, e.g. PROJECTKEY-L-0001."},
                    {"path": "launchHarnessDefault", "label": "Launch harness by default", "control": "checkbox", "help": "When enabled, Hermes starts the selected coding harness through Herdr."},
                    {"path": "runtimeSelection", "label": "Runtime broker", "control": "select", "options": [{"value": "herdr", "label": "Herdr"}, {"value": "auto", "label": "Auto compatibility"}, {"value": "tmux", "label": "Legacy tmux compatibility"}], "help": "Herdr is the canonical broker. auto/tmux are accepted only for migration diagnostics and do not provide prompt/control fallback."},
                ],
            },
            {
                "title": "Dashboard",
                "description": "Dashboard display and refresh behavior.",
                "defaultOpen": False,
                "fields": [
                    {"path": "dashboard.defaultMode", "label": "Default mode", "control": "select", "options": [{"value": "list", "label": "List"}, {"value": "detail", "label": "Detail"}]},
                    {"path": "dashboard.refreshIntervalMs", "label": "Refresh interval ms", "control": "number", "min": 1},
                    {"path": "dashboard.maxItems", "label": "Max items", "control": "number", "min": 0},
                    {"path": "dashboard.enabled", "label": "Dashboard enabled", "control": "checkbox"},
                    {"path": "dashboard.autoShow", "label": "Auto-show dashboard", "control": "checkbox"},
                    {"path": "dashboard.showInactive", "label": "Show inactive workspaces", "control": "checkbox"},
                    {"path": "dashboard.showExternal", "label": "Show external workspaces", "control": "checkbox"},
                    {"path": "dashboard.refreshRuntime", "label": "Refresh runtime state", "control": "checkbox"},
                ],
            },
            {
                "title": "Harness",
                "description": "Selected AI coding harness launched through Herdr.",
                "defaultOpen": False,
                "fields": [
                    {
                        "path": "harness.id",
                        "label": "Default harness id",
                        "control": "select",
                        "options": [{"value": "pi", "label": "Pi"}, {"value": "claude-code", "label": "Claude Code"}, {"value": "opencode", "label": "OpenCode"}, {"value": "codex", "label": "Codex"}],
                        "help": (
                            "Global default harness. Project pepito.toml can override it with [runtime].harness or "
                            "[workspace].harness. Built-in harness ids can be overridden by harnesses.<id> configuration."
                        ),
                    },
                    {"path": "piBin", "label": "Legacy Pi command alias", "control": "text", "placeholder": "pi", "help": "Compatibility input for harness id pi. New custom harnesses should use harness/harnesses config."},
                ],
            },
            {
                "title": "Herdr communication",
                "description": "Herdr owns workspace runtime launch, prompt delivery, and interactive controls.",
                "defaultOpen": False,
                "fields": [
                    {"path": "herdr.enabled", "label": "Herdr enabled", "control": "checkbox"},
                    {"path": "herdr.bin", "label": "Herdr command", "control": "text", "placeholder": "herdr"},
                    {"path": "herdr.require", "label": "Require Herdr", "control": "checkbox"},
                    {"path": "herdr.focus", "label": "Focus Herdr pane", "control": "checkbox"},
                    {"path": "herdr.split", "label": "Herdr split", "control": "select", "options": [{"value": "right", "label": "Right"}, {"value": "down", "label": "Down"}]},
                ],
            },
            {
                "title": "Legacy compatibility",
                "description": "Migration-window readers for old Pi/tmux/bridge settings and metadata. These are not canonical communication paths.",
                "advanced": True,
                "defaultOpen": False,
                "fields": [
                    {"path": "compatibility.compatibilityWindow", "label": "Compatibility window", "control": "text", "placeholder": "migration"},
                    {"path": "tmuxEnabled", "label": "Accept legacy tmuxEnabled flag", "control": "checkbox"},
                    {"path": "bridge.enabled", "label": "Read legacy bridge evidence", "control": "checkbox"},
                    {"path": "bridge.discoveryTimeoutMs", "label": "Legacy bridge discovery timeout ms", "control": "number", "min": 1},
                    {"path": "fallback.enabled", "label": "Read legacy fallback settings", "control": "checkbox"},
                    {"path": "fallback.allowTmuxSendKeys", "label": "Read legacy tmux send-keys flag", "control": "checkbox"},
                    {"path": "compatibility.readLegacyMetadata", "label": "Read legacy metadata", "control": "checkbox"},
                    {"path": "compatibility.deprecationWarnings", "label": "Show deprecation warnings", "control": "checkbox"},
                ],
            },
        ],
    }


def config_scope(args: dict[str, Any] | None = None) -> str:
    args = args or {}
    raw = str(args.get("scope") or "").strip().lower()
    if raw in {"project", "user"}:
        return raw
    if args.get("project") is True or args.get("projectScope") is True:
        return "project"
    return "user"


def require_config_write_scope(args: dict[str, Any] | None = None) -> str:
    args = args or {}
    raw = str(args.get("scope") or "").strip().lower()
    if raw not in {"user", "project"}:
        raise ValueError("scope is required and must be 'user' or 'project'")
    if raw == "project" and not str(args.get("cwd") or "").strip():
        raise ValueError("cwd is required for project scope")
    return raw


def settings_path_for_scope(args: dict[str, Any] | None = None) -> Path:
    args = dict(args or {})
    if config_scope(args) == "project":
        cwd = expand_path(args.get("cwd") or os.getcwd())
        return project_settings_path(cwd)
    return expand_path(os.environ.get("PI_CODING_AGENT_DIR", "~/.pi/agent")) / "settings.json"


def config_payload_from_args(args: dict[str, Any] | None = None) -> dict[str, Any]:
    args = dict(args or {})
    if "config" in args and not isinstance(args.get("config"), dict):
        raise ValueError("config must be an object")
    has_explicit_config = isinstance(args.get("config"), dict)
    raw = args.get("config") if has_explicit_config else args
    ignored = set(RESPONSE_ONLY_CONFIG_FIELDS)
    if not has_explicit_config:
        ignored.update({"scope", "project", "projectScope", "cwd", "dryRun"})
    payload = {k: v for k, v in raw.items() if k not in ignored and v is not None}
    normalized, _ = normalize_keys(payload, "config-tool")
    if isinstance(normalized.get("bridge"), dict):
        normalized["bridge"] = {key: value for key, value in normalized["bridge"].items() if key != "bin"}
    unknown = sorted(k for k in normalized if k not in CONFIG_FIELDS and k != "legacyTimeoutSeconds")
    if unknown:
        raise ValueError(f"unknown config field(s): {', '.join(unknown)}")
    if "legacyTimeoutSeconds" in normalized and "commandTimeoutMs" not in normalized:
        legacy_timeout = _int(normalized.pop("legacyTimeoutSeconds"), DEFAULT_COMMAND_TIMEOUT_MS)
        normalized["commandTimeoutMs"] = legacy_timeout * 1000 if legacy_timeout <= 1000 else legacy_timeout
    result = {k: v for k, v in normalized.items() if k in CONFIG_FIELDS}
    validate_config_shape(result)
    return result


def validate_config_shape(payload: dict[str, Any]) -> None:
    for section, allowed in NESTED_CONFIG_FIELDS.items():
        if section in payload and not isinstance(payload[section], dict):
            raise ValueError(f"{section} must be an object")
        if isinstance(payload.get(section), dict):
            unknown = sorted(k for k in payload[section] if k not in allowed)
            if unknown:
                raise ValueError(f"unknown {section} config field(s): {', '.join(unknown)}")
    if "projectRoots" in payload and not isinstance(payload["projectRoots"], (list, tuple, str)):
        raise ValueError("projectRoots must be a string or array of strings")
    if "runtimeSelection" in payload and str(payload["runtimeSelection"]).strip().lower() not in {"auto", "tmux", "herdr"}:
        raise ValueError("runtimeSelection must be one of: auto, tmux, herdr")
    if "harness" in payload and not isinstance(payload["harness"], (str, dict)):
        raise ValueError("harness must be a string or object")
    if "harnesses" in payload and not isinstance(payload["harnesses"], dict):
        raise ValueError("harnesses must be an object")


def canonical_persisted_config(args: dict[str, Any] | None = None, *, validate_roots: bool = False) -> dict[str, Any]:
    payload = config_payload_from_args(args)
    if validate_roots and "projectRoots" in payload:
        for root in _path_list(payload["projectRoots"]):
            if not root.exists() or not root.is_dir():
                raise ValueError(f"invalid project root: {root}")
    canonical: dict[str, Any] = {}
    for key, value in payload.items():
        if key == "workspaceRoot":
            canonical[key] = str(expand_path(value))
        elif key == "projectRoots":
            canonical[key] = [str(root) for root in _path_list(value)]
        elif key in {"commandTimeoutMs", "maxDiscoveryDepth"}:
            canonical[key] = _int(value, DEFAULT_COMMAND_TIMEOUT_MS if key == "commandTimeoutMs" else DEFAULT_MAX_DISCOVERY_DEPTH)
        elif key == "taskIdMiddleToken":
            canonical[key] = normalize_task_id_middle_token(value)
        else:
            canonical[key] = value
    return canonical


def read_settings_document(path: Path) -> dict[str, Any]:
    if not path.exists():
        return {}
    try:
        parsed = json.loads(path.read_text(encoding="utf8"))
    except Exception as exc:
        raise ValueError(f"failed to read settings file {path}: {type(exc).__name__}: {exc}") from exc
    if not isinstance(parsed, dict):
        raise ValueError(f"failed to read settings file {path}: top-level JSON value must be an object")
    return parsed


def prune_bridge_bin_from_config_object(value: Any) -> None:
    if not isinstance(value, dict):
        return
    value.pop("workspaceBridgeBin", None)
    bridge = value.get("bridge")
    if isinstance(bridge, dict):
        bridge.pop("bin", None)


def prune_legacy_aliases_from_config_object(value: Any) -> None:
    if not isinstance(value, dict):
        return
    for key in LEGACY_KEY_MAP:
        value.pop(key, None)


def prune_legacy_bridge_bins(settings: dict[str, Any]) -> None:
    prune_bridge_bin_from_config_object(settings.get("hermesPiWorkspaces"))
    config_root = (((settings.get("vstack") or {}).get("extensionManager") or {}).get("config") or {})
    if not isinstance(config_root, dict):
        return
    for key in PLUGIN_CONFIG_KEYS:
        prune_bridge_bin_from_config_object(config_root.get(key))


def persist_config(args: dict[str, Any] | None = None) -> dict[str, Any]:
    args = dict(args or {})
    require_config_write_scope(args)
    target = settings_path_for_scope(args)
    existing = read_settings_document(target)
    prune_legacy_bridge_bins(existing)
    payload = canonical_persisted_config(args, validate_roots=True)
    prewrite_resolved = resolve_config({**payload, "cwd": args.get("cwd")})
    vstack = existing.setdefault("vstack", {})
    if not isinstance(vstack, dict):
        raise ValueError("settings field vstack must be an object")
    extension_manager = vstack.setdefault("extensionManager", {})
    if not isinstance(extension_manager, dict):
        raise ValueError("settings field vstack.extensionManager must be an object")
    config_root = extension_manager.setdefault("config", {})
    if not isinstance(config_root, dict):
        raise ValueError("settings field vstack.extensionManager.config must be an object")
    current = config_root.setdefault(CANONICAL_CONFIG_KEY, {})
    if not isinstance(current, dict):
        raise ValueError(f"settings field {CONFIG_STORAGE_FORMAT} must be an object")
    prune_legacy_aliases_from_config_object(current)
    if isinstance(current.get("bridge"), dict):
        current["bridge"].pop("bin", None)
    _merge(current, payload)
    atomic_write_json(target, existing)
    resolved = resolve_config({"cwd": args.get("cwd")})
    return {
        "settingsPath": str(target),
        "scope": config_scope(args),
        "format": CONFIG_STORAGE_FORMAT,
        "saved": payload,
        "config": resolved.to_dict() if resolved else prewrite_resolved.to_dict(),
        "diagnostics": resolved.diagnostics,
    }


def atomic_write_json(target: Path, payload: dict[str, Any]) -> None:
    target.parent.mkdir(parents=True, exist_ok=True)
    rendered = json.dumps(payload, indent=2, sort_keys=True) + "\n"
    tmp_name = ""
    try:
        with tempfile.NamedTemporaryFile("w", encoding="utf8", dir=str(target.parent), delete=False) as handle:
            tmp_name = handle.name
            handle.write(rendered)
            handle.flush()
            os.fsync(handle.fileno())
        os.replace(tmp_name, target)
    finally:
        if tmp_name and Path(tmp_name).exists():
            try:
                Path(tmp_name).unlink()
            except OSError:
                pass


def resolve_config(args: dict[str, Any] | None = None, *, require_project_roots: bool = False) -> WorkspaceConfig:
    args = dict(args or {})
    cwd = expand_path(args.get("cwd") or os.getcwd())
    layers: list[tuple[str, dict[str, Any]]] = [
        ("user", read_settings_file(expand_path(os.environ.get("PI_CODING_AGENT_DIR", "~/.pi/agent")) / "settings.json")),
        ("project", read_settings_file(project_settings_path(cwd))),
    ]
    dashboard_settings = args.pop("dashboard_settings", None)
    if isinstance(dashboard_settings, dict):
        layers.append(("dashboard", dashboard_settings))
    layers.append(("explicit", {k: v for k, v in args.items() if v is not None}))

    merged: dict[str, Any] = {}
    diagnostics: list[dict[str, Any]] = []
    for source, raw in layers:
        normalized, source_diags = normalize_keys(raw, source)
        _merge(merged, normalized)
        diagnostics.extend(diag.to_dict() for diag in source_diags)

    if "commandTimeoutMs" in merged:
        command_timeout = _int(merged.get("commandTimeoutMs"), DEFAULT_COMMAND_TIMEOUT_MS)
    elif "legacyTimeoutSeconds" in merged:
        legacy_timeout = _int(merged.get("legacyTimeoutSeconds"), DEFAULT_COMMAND_TIMEOUT_MS)
        command_timeout = legacy_timeout * 1000 if legacy_timeout <= 1000 else legacy_timeout
    else:
        command_timeout = DEFAULT_COMMAND_TIMEOUT_MS

    for section in ("dashboard", "bridge", "herdr", "fallback", "compatibility"):
        if section in merged and not isinstance(merged.get(section), dict):
            diagnostics.append({"field": section, "source": "resolved", "key": section, "message": f"{section} must be an object; defaults were used"})
    dashboard = merged.get("dashboard") if isinstance(merged.get("dashboard"), dict) else {}
    bridge = {key: value for key, value in merged.get("bridge", {}).items() if key != "bin"} if isinstance(merged.get("bridge"), dict) else {}
    herdr = merged.get("herdr") if isinstance(merged.get("herdr"), dict) else {}
    fallback = merged.get("fallback") if isinstance(merged.get("fallback"), dict) else {}
    compatibility = merged.get("compatibility") if isinstance(merged.get("compatibility"), dict) else {}

    tmux_enabled = _bool(merged.get("tmuxEnabled"), True)
    runtime_selection = str(merged.get("runtimeSelection") or "herdr").strip().lower()
    if runtime_selection not in {"auto", "tmux", "herdr"}:
        diagnostics.append({"field": "runtimeSelection", "source": "resolved", "key": "runtimeSelection", "message": "invalid runtimeSelection; defaulting to herdr"})
        runtime_selection = "herdr"
    launch_harness_default = _bool(
        merged.get("launchHarnessDefault") if "launchHarnessDefault" in merged else merged.get("launchPiDefault") if "launchPiDefault" in merged else merged.get("launchPi"),
        True,
    )
    if not tmux_enabled and "launchHarnessDefault" not in merged and "launchPiDefault" not in merged and "launchPi" not in merged:
        launch_harness_default = False
    task_id_middle_token = normalize_task_id_middle_token(merged.get("taskIdMiddleToken"))
    harness_config = resolve_harness_config(merged)
    pi_bin = str(merged.get("piBin") or (harness_config.argv[0] if harness_config.id == "pi" else os.environ.get("PI_BIN") or "pi"))

    config = WorkspaceConfig(
        enabled=_bool(merged.get("enabled"), True),
        workspaceRoot=expand_path(merged.get("workspaceRoot") or DEFAULT_WORKSPACE_ROOT),
        projectRoots=_path_list(merged.get("projectRoots")),
        reuseExisting=_bool(merged.get("reuseExisting"), True),
        tmuxEnabled=tmux_enabled,
        runtimeSelection=runtime_selection,
        launchPiDefault=launch_harness_default,
        launchHarnessDefault=launch_harness_default,
        taskIdMiddleToken=task_id_middle_token,
        piBin=pi_bin,
        harness=harness_config,
        harnesses=merged.get("harnesses") if isinstance(merged.get("harnesses"), dict) else {},
        herdr=HerdrConfig(
            enabled=_bool(herdr.get("enabled"), True),
            bin=str(herdr.get("bin") or DEFAULT_HERDR_BIN),
            require=_bool(herdr.get("require"), True),
            focus=_bool(herdr.get("focus"), False),
            split=str(herdr.get("split") or "right"),
        ),
        commandTimeoutMs=command_timeout,
        maxDiscoveryDepth=_int(merged.get("maxDiscoveryDepth"), DEFAULT_MAX_DISCOVERY_DEPTH),
        dashboard=DashboardConfig(
            enabled=_bool(dashboard.get("enabled"), True),
            defaultMode=str(dashboard.get("defaultMode") or "list"),
            autoShow=_bool(dashboard.get("autoShow"), False),
            refreshIntervalMs=_int(dashboard.get("refreshIntervalMs"), 5000),
            maxItems=_int(dashboard.get("maxItems"), 50),
            showInactive=_bool(dashboard.get("showInactive"), True),
            showExternal=_bool(dashboard.get("showExternal"), True),
            refreshRuntime=_bool(dashboard.get("refreshRuntime"), True),
        ),
        bridge=BridgeConfig(
            enabled=_bool(bridge.get("enabled"), True),
            discoveryTimeoutMs=_int(bridge.get("discoveryTimeoutMs"), 2000),
            requireAckForInteractiveControls=_bool(bridge.get("requireAckForInteractiveControls"), False),
            extensionOverride=str(bridge.get("extensionOverride")) if bridge.get("extensionOverride") else None,
        ),
        fallback=FallbackConfig(
            enabled=_bool(fallback.get("enabled"), True),
            allowTmuxSendKeys=_bool(fallback.get("allowTmuxSendKeys"), False),
            requireVerifiedCwd=_bool(fallback.get("requireVerifiedCwd"), True),
            labelDegradedControls=_bool(fallback.get("labelDegradedControls"), True),
        ),
        compatibility=CompatibilityConfig(
            readLegacyMetadata=_bool(compatibility.get("readLegacyMetadata"), True),
            deprecationWarnings=_bool(compatibility.get("deprecationWarnings"), True),
            compatibilityWindow=str(compatibility.get("compatibilityWindow") or "migration"),
        ),
        diagnostics=diagnostics,
    )
    config.validate(require_project_roots=require_project_roots, repos=merged.get("repos"))
    if not require_project_roots:
        for root in config.projectRoots:
            if not root.exists() or not root.is_dir():
                config.diagnostics.append({"field": "projectRoots", "source": "resolved", "key": "projectRoots", "message": f"project root does not exist: {root}"})
    return config
