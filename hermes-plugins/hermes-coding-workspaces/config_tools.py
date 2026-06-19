"""Tool-facing configuration helpers for Hermes coding workspaces."""

from __future__ import annotations

from typing import Any

from . import config


def config_get(args: dict[str, Any]) -> dict[str, Any]:
    resolved = config.resolve_config(args)
    target = config.settings_path_for_scope(args)
    return {
        "success": True,
        "data": {
            "config": resolved.to_dict(),
            "diagnostics": resolved.diagnostics,
            "settingsPath": str(target),
            "scope": config.config_scope(args),
            "format": config.CONFIG_STORAGE_FORMAT,
            "editor": config.config_editor_metadata(),
        },
    }


def _field_from_error(message: str) -> str:
    if "unknown " in message and " field" in message:
        return message.split("field(s):", 1)[-1].strip().split(",", 1)[0]
    if message.startswith("scope "):
        return "scope"
    if message.startswith("cwd "):
        return "cwd"
    if message.startswith("taskIdMiddleToken "):
        return "taskIdMiddleToken"
    return "config"


def _invalid_config(exc: Exception, operation: str) -> dict[str, Any]:
    message = str(exc)
    return {
        "success": False,
        "data": {"valid": False, "errors": [{"code": "invalid-config", "field": _field_from_error(message), "message": message, "operation": operation}]},
        "error": message,
        "error_type": type(exc).__name__,
    }


_EXPECTED_CONFIG_ERROR_PREFIXES = (
    "scope is required",
    "cwd is required",
    "config must be an object",
    "unknown config field",
    "unknown dashboard config field",
    "unknown bridge config field",
    "unknown fallback config field",
    "unknown compatibility config field",
    "unknown harness",
    "harness ",
    "herdr.split must be",
    "commandTimeoutMs must be positive",
    "maxDiscoveryDepth must be non-negative",
    "taskIdMiddleToken must be",
    "workspaceRoot is required",
    "project_roots/projectRoots must contain",
    "invalid project root",
    "projectRoots must be",
    "dashboard must be an object",
    "bridge must be an object",
    "fallback must be an object",
    "compatibility must be an object",
    "settings field ",
    "failed to read settings file",
)


def _is_expected_config_error(exc: ValueError) -> bool:
    return str(exc).startswith(_EXPECTED_CONFIG_ERROR_PREFIXES)


def _expected_invalid_config(exc: ValueError, operation: str) -> dict[str, Any]:
    if _is_expected_config_error(exc):
        return _invalid_config(exc, operation)
    raise exc


def config_validate(args: dict[str, Any]) -> dict[str, Any]:
    try:
        config.require_config_write_scope(args)
        payload = config.canonical_persisted_config(args, validate_roots=True)
        resolved = config.resolve_config({**payload, "cwd": args.get("cwd")})
        target = config.settings_path_for_scope(args)
        return {"success": True, "data": {"valid": True, "config": resolved.to_dict(), "diagnostics": resolved.diagnostics, "settingsPath": str(target), "scope": config.config_scope(args), "format": config.CONFIG_STORAGE_FORMAT}}
    except ValueError as exc:
        return _expected_invalid_config(exc, "validate")


def config_set(args: dict[str, Any]) -> dict[str, Any]:
    try:
        result = config.persist_config(args)
        return {"success": True, "data": result, "summary": f"Hermes coding workspaces config saved to {result['settingsPath']}"}
    except ValueError as exc:
        return _expected_invalid_config(exc, "set")
