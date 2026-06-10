"""Workspace-provider adapter protocol."""

from __future__ import annotations

from typing import Any, Protocol


class WorkspaceProvider(Protocol):
    name: str

    def prepare(self, request: dict[str, Any], task: dict[str, Any]) -> dict[str, Any]: ...
