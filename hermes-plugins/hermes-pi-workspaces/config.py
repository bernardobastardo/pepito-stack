"""Shared configuration schema for Hermes-owned Pi workspaces.

Slash/tool inputs and dashboard settings resolve through this module so both
surfaces use the same field names, defaults, validation, and diagnostics.
"""

from __future__ import annotations

import json
import os
from dataclasses import asdict, dataclass, field
from pathlib import Path
from typing import Any
import tempfile

DEFAULT_WORKSPACE_ROOT = "~/pepito/workspaces"
DEFAULT_COMMAND_TIMEOUT_MS = 120000
DEFAULT_MAX_DISCOVERY_DEPTH = 6

LEGACY_KEY_MAP = {
    "workspace_root": "workspaceRoot",
    "project_roots": "projectRoots",
    "reuse": "reuseExisting",
    "tmux": "tmuxEnabled",
    "launch_pi": "launchPiDefault",
    "pi_bin": "piBin",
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

CANONICAL_CONFIG_KEY = "hermes-pi-workspaces"
CONFIG_STORAGE_FORMAT = 'vstack.extensionManager.config["hermes-pi-workspaces"]'

PLUGIN_CONFIG_KEYS = (
    "pepito-agent",
    "@pepito/pepito-workspaces",
    "pepito-workspaces",
    "pi-workspaces",
    CANONICAL_CONFIG_KEY,
)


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
class BridgeConfig:
    enabled: bool = True
    bin: str = "pi-bridge"
    discoveryTimeoutMs: int = 2000
    requireAckForInteractiveControls: bool = False
    extensionOverride: str | None = None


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
class WorkspaceConfig:
    enabled: bool = True
    workspaceRoot: Path = field(default_factory=lambda: expand_path(DEFAULT_WORKSPACE_ROOT))
    projectRoots: list[Path] = field(default_factory=list)
    reuseExisting: bool = True
    tmuxEnabled: bool = True
    launchPiDefault: bool = False
    piBin: str = "pi"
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

    def to_legacy_settings(self) -> dict[str, Any]:
        return {
            "enabled": self.enabled,
            "workspace_root": self.workspaceRoot,
            "project_roots": self.projectRoots,
            "reuse_existing": self.reuseExisting,
            "tmux_enabled": self.tmuxEnabled,
            "launch_pi": self.launchPiDefault,
            "pi_bin": self.piBin,
            "max_depth": self.maxDiscoveryDepth,
            "command_timeout": max(1, int(self.commandTimeoutMs / 1000)),
            "command_timeout_ms": self.commandTimeoutMs,
            "dashboard": asdict(self.dashboard),
            "bridge": asdict(self.bridge),
            "fallback": asdict(self.fallback),
            "compatibility": asdict(self.compatibility),
            "config_diagnostics": list(self.diagnostics),
        }

    def to_dict(self) -> dict[str, Any]:
        data = asdict(self)
        data["workspaceRoot"] = str(self.workspaceRoot)
        data["projectRoots"] = [str(root) for root in self.projectRoots]
        return data


def expand_path(value: str | os.PathLike[str] | None, default: str | None = None) -> Path:
    raw = str(value) if value not in (None, "") else default
    if raw is None:
        raise ValueError("path value is required")
    return Path(os.path.expandvars(os.path.expanduser(raw))).resolve()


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
        diagnostics.extend(diag.to_dict() for diag in source_diagnostics)
    if "hermesPiWorkspaces" in parsed:
        value = parsed.get("hermesPiWorkspaces")
        if not isinstance(value, dict):
            diagnostics.append({"field": "settings", "source": str(path), "key": "hermesPiWorkspaces", "message": "hermesPiWorkspaces must be an object"})
        else:
            normalized, source_diagnostics = normalize_keys(value, "hermesPiWorkspaces")
            _merge(merged, normalized)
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
    for key, value in raw.items():
        if key == "__configDiagnostics":
            continue
        canonical = LEGACY_KEY_MAP.get(key, key)
        compatibility = canonical != key
        diagnostic_field = "commandTimeoutMs" if canonical == "legacyTimeoutSeconds" else canonical
        if compatibility:
            diagnostics.append(SourceDiagnostic(diagnostic_field, source, key, True, "compatibility key mapped to Hermes schema"))
        if "." in canonical:
            _set_nested(normalized, canonical, value)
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


CONFIG_FIELDS = {
    "enabled",
    "workspaceRoot",
    "projectRoots",
    "reuseExisting",
    "tmuxEnabled",
    "launchPiDefault",
    "piBin",
    "commandTimeoutMs",
    "maxDiscoveryDepth",
    "dashboard",
    "bridge",
    "fallback",
    "compatibility",
}

NESTED_CONFIG_FIELDS = {
    "dashboard": {"enabled", "defaultMode", "autoShow", "refreshIntervalMs", "maxItems", "showInactive", "showExternal", "refreshRuntime"},
    "bridge": {"enabled", "bin", "discoveryTimeoutMs", "requireAckForInteractiveControls", "extensionOverride"},
    "fallback": {"enabled", "allowTmuxSendKeys", "requireVerifiedCwd", "labelDegradedControls"},
    "compatibility": {"readLegacyMetadata", "deprecationWarnings", "compatibilityWindow"},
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
        cwd = expand_path(args.get("cwd") or os.environ.get("HERMES_KANBAN_WORKSPACE") or os.getcwd())
        return project_settings_path(cwd)
    return expand_path(os.environ.get("PI_CODING_AGENT_DIR", "~/.pi/agent")) / "settings.json"


def config_payload_from_args(args: dict[str, Any] | None = None) -> dict[str, Any]:
    args = dict(args or {})
    if "config" in args and not isinstance(args.get("config"), dict):
        raise ValueError("config must be an object")
    has_explicit_config = isinstance(args.get("config"), dict)
    raw = args.get("config") if has_explicit_config else args
    ignored = set() if has_explicit_config else {"scope", "project", "projectScope", "cwd", "dryRun", "diagnostics"}
    payload = {k: v for k, v in raw.items() if k not in ignored and v is not None}
    normalized, _ = normalize_keys(payload, "config-tool")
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


def persist_config(args: dict[str, Any] | None = None) -> dict[str, Any]:
    args = dict(args or {})
    require_config_write_scope(args)
    target = settings_path_for_scope(args)
    existing = read_settings_document(target)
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
    cwd = expand_path(args.get("cwd") or os.environ.get("HERMES_KANBAN_WORKSPACE") or os.getcwd())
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

    for section in ("dashboard", "bridge", "fallback", "compatibility"):
        if section in merged and not isinstance(merged.get(section), dict):
            diagnostics.append({"field": section, "source": "resolved", "key": section, "message": f"{section} must be an object; defaults were used"})
    dashboard = merged.get("dashboard") if isinstance(merged.get("dashboard"), dict) else {}
    bridge = merged.get("bridge") if isinstance(merged.get("bridge"), dict) else {}
    fallback = merged.get("fallback") if isinstance(merged.get("fallback"), dict) else {}
    compatibility = merged.get("compatibility") if isinstance(merged.get("compatibility"), dict) else {}

    config = WorkspaceConfig(
        enabled=_bool(merged.get("enabled"), True),
        workspaceRoot=expand_path(merged.get("workspaceRoot") or DEFAULT_WORKSPACE_ROOT),
        projectRoots=_path_list(merged.get("projectRoots")),
        reuseExisting=_bool(merged.get("reuseExisting"), True),
        tmuxEnabled=_bool(merged.get("tmuxEnabled"), True),
        launchPiDefault=_bool(merged.get("launchPiDefault") if "launchPiDefault" in merged else merged.get("launchPi"), False),
        piBin=str(merged.get("piBin") or os.environ.get("PI_BIN") or "pi"),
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
            bin=str(bridge.get("bin") or os.environ.get("PI_BRIDGE_BIN") or "pi-bridge"),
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
