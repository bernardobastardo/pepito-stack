"""Hermes Coding Workspaces dashboard plugin backend routes.

Mounted at /api/plugins/hermes-coding-workspaces/ by the Hermes dashboard plugin
system. This layer is intentionally thin and delegates to existing workspace
and config services so tool and dashboard behavior cannot drift.
"""

from __future__ import annotations

import importlib
import importlib.util
import logging
import secrets
import sys
from pathlib import Path
from typing import Any, Callable

try:
    from fastapi import APIRouter, Body, Request
except ImportError:  # Allows local verification without FastAPI installed.
    class _FakeRoute:
        def __init__(self, path: str, methods: set[str]) -> None:
            self.path = path
            self.methods = methods

    class APIRouter:  # type: ignore
        def __init__(self) -> None:
            self.routes: list[_FakeRoute] = []

        def get(self, path: str, *_args, **_kwargs):
            self.routes.append(_FakeRoute(path, {"GET"}))
            return lambda fn: fn

        def post(self, path: str, *_args, **_kwargs):
            self.routes.append(_FakeRoute(path, {"POST"}))
            return lambda fn: fn

    def Body(default=None):  # type: ignore
        return default

    class Request:  # type: ignore
        query_params: dict[str, Any] = {}


log = logging.getLogger(__name__)
router = APIRouter()
_PLUGIN_ROOT = Path(__file__).resolve().parents[1]
_PACKAGE_NAME = "_hermes_coding_workspaces_dashboard_backend"
_ACTIONS = {"send", "follow-up", "steer", "abort", "stop", "attach", "open", "clean", "inspect", "detail", "refresh"}


def _load_backend_package():
    existing = sys.modules.get(_PACKAGE_NAME)
    if existing is not None:
        return existing
    spec = importlib.util.spec_from_file_location(
        _PACKAGE_NAME,
        _PLUGIN_ROOT / "__init__.py",
        submodule_search_locations=[str(_PLUGIN_ROOT)],
    )
    if spec is None or spec.loader is None:
        raise RuntimeError(f"could not load Hermes Coding Workspaces package from {_PLUGIN_ROOT}")
    module = importlib.util.module_from_spec(spec)
    sys.modules[_PACKAGE_NAME] = module
    spec.loader.exec_module(module)
    return module


def _backend_module(name: str):
    _load_backend_package()
    return importlib.import_module(f"{_PACKAGE_NAME}.{name}")


def _workspace_manager():
    return _backend_module("workspace_manager")


def _query_args(request: Request | None) -> dict[str, Any]:
    if request is None:
        return {}
    params = getattr(request, "query_params", {}) or {}
    return {str(key): value for key, value in dict(params).items() if value is not None and value != ""}


def _merge_args(request: Request | None, body: dict[str, Any] | None = None) -> dict[str, Any]:
    args = _query_args(request)
    if isinstance(body, dict):
        args.update(body)
    return args


def _validate_task_ref(task_ref: str) -> str:
    return _workspace_manager().validate_task_ref(task_ref)


def _validate_action(action: str) -> str:
    value = str(action or "").strip()
    if value not in _ACTIONS:
        raise _workspace_manager().WorkspaceValidationError(f"unsupported dashboard action: {value or '<empty>'}")
    return value


def _known_config_value_error(exc: ValueError) -> bool:
    message = str(exc)
    prefixes = (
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
    return message.startswith(prefixes)


def _error_payload(exc: Exception, *, operation: str, task_ref: str | None = None) -> dict[str, Any]:
    wm = None
    try:
        wm = _workspace_manager()
    except Exception:
        wm = None
    is_workspace_validation = wm is not None and isinstance(exc, getattr(wm, "WorkspaceValidationError"))
    is_workspace = wm is not None and isinstance(exc, getattr(wm, "WorkspaceError"))
    is_config_validation = isinstance(exc, ValueError) and _known_config_value_error(exc)
    expected = is_workspace_validation or is_workspace or is_config_validation
    correlation_id = f"hcw-{secrets.token_hex(6)}"
    if expected:
        safe_error = str(exc)
        code = "validation-error" if is_workspace_validation or is_config_validation else "workspace-error"
    else:
        log.exception("Unexpected Hermes Coding Workspaces dashboard API error operation=%s taskRef=%s correlationId=%s", operation, task_ref, correlation_id)
        safe_error = f"unexpected dashboard API error during {operation}; see server logs with correlation id {correlation_id}"
        code = "unexpected-error"
    diagnostic = {"operation": operation, "code": code, "message": safe_error, "correlationId": correlation_id}
    if task_ref is not None:
        diagnostic["taskRef"] = task_ref
    return {
        "success": False,
        "error": safe_error,
        "error_type": type(exc).__name__,
        "errors": [diagnostic],
        "diagnostics": [diagnostic],
        "correlationId": correlation_id,
    }


def _safe_call(operation: str, fn: Callable[[], dict[str, Any]], *, task_ref: str | None = None) -> dict[str, Any]:
    try:
        result = fn()
        if isinstance(result, dict) and result.get("success") is False:
            nested_errors = result.get("errors")
            if not nested_errors and isinstance(result.get("data"), dict):
                nested_errors = result["data"].get("errors")
            diagnostics = result.get("diagnostics") or nested_errors or []
            return {**result, "errors": nested_errors or [{"operation": operation, "message": result.get("error") or "operation failed"}], "diagnostics": diagnostics}
        return result
    except Exception as exc:
        return _error_payload(exc, operation=operation, task_ref=task_ref)


def _dashboard_list(args: dict[str, Any] | None = None) -> dict[str, Any]:
    return _backend_module("dashboard_api").dashboard_list(dict(args or {}))


def _dashboard_detail(task_ref: str, args: dict[str, Any] | None = None) -> dict[str, Any]:
    payload = dict(args or {})
    payload["taskRef"] = _validate_task_ref(task_ref)
    return _backend_module("dashboard_api").dashboard_detail_tool(payload)


def _dashboard_refresh(args: dict[str, Any] | None = None) -> dict[str, Any]:
    payload = dict(args or {})
    if payload.get("taskRef") or payload.get("task_id") or payload.get("task"):
        key = "taskRef" if payload.get("taskRef") else "task_id" if payload.get("task_id") else "task"
        payload[key] = _validate_task_ref(str(payload[key]))
    return _backend_module("dashboard_api").dashboard_refresh(payload)


def _dashboard_action(task_ref: str, action: str, args: dict[str, Any] | None = None) -> dict[str, Any]:
    payload = dict(args or {})
    payload["taskRef"] = _validate_task_ref(task_ref)
    payload["action"] = _validate_action(action)
    return _backend_module("dashboard_api").dashboard_action(payload)


def _config_get(args: dict[str, Any] | None = None) -> dict[str, Any]:
    return _backend_module("config_tools").config_get(dict(args or {}))


def _config_validate(args: dict[str, Any] | None = None) -> dict[str, Any]:
    return _backend_module("config_tools").config_validate(dict(args or {}))


def _config_set(args: dict[str, Any] | None = None) -> dict[str, Any]:
    return _backend_module("config_tools").config_set(dict(args or {}))


@router.get("/status")
async def status(request: Request):
    return _safe_call("status", lambda: _dashboard_list(_query_args(request)))


@router.get("/workspaces")
async def workspaces(request: Request):
    return _safe_call("workspaces", lambda: _dashboard_list(_query_args(request)))


@router.get("/workspaces/{task_ref}")
async def workspace_detail(task_ref: str, request: Request):
    return _safe_call("workspace-detail", lambda: _dashboard_detail(task_ref, _query_args(request)), task_ref=task_ref)


@router.post("/refresh")
async def refresh(request: Request, body: dict[str, Any] | None = Body(default=None)):
    return _safe_call("refresh", lambda: _dashboard_refresh(_merge_args(request, body)))


@router.get("/config")
async def config_get(request: Request):
    return _safe_call("config-get", lambda: _config_get(_query_args(request)))


@router.post("/config/validate")
async def config_validate(request: Request, body: dict[str, Any] | None = Body(default=None)):
    return _safe_call("config-validate", lambda: _config_validate(_merge_args(request, body)))


@router.post("/config")
async def config_set(request: Request, body: dict[str, Any] | None = Body(default=None)):
    return _safe_call("config-set", lambda: _config_set(_merge_args(request, body)))


@router.post("/actions/{task_ref}/{action}")
async def workspace_action(task_ref: str, action: str, request: Request, body: dict[str, Any] | None = Body(default=None)):
    return _safe_call("workspace-action", lambda: _dashboard_action(task_ref, action, _merge_args(request, body)), task_ref=task_ref)
