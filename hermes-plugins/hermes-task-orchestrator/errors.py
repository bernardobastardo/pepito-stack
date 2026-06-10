"""Structured errors for task orchestration."""

from __future__ import annotations

from typing import Any


def structured_error(
    code: str,
    message: str,
    *,
    adapter: str | None = None,
    integration_point: str | None = None,
    details: dict[str, Any] | None = None,
) -> dict[str, Any]:
    error: dict[str, Any] = {
        "code": code,
        "message": message,
    }
    if adapter is not None:
        error["adapter"] = adapter
    if integration_point is not None:
        error["integration_point"] = integration_point
    if details:
        error["details"] = details
    return error


def validation_error(message: str, *, details: dict[str, Any] | None = None) -> dict[str, Any]:
    return structured_error("validation-error", message, details=details)
