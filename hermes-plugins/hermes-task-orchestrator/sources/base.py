"""Task-source adapter protocol."""

from __future__ import annotations

from typing import Any, Protocol


class TaskSourceAdapter(Protocol):
    name: str

    def create_or_resolve(self, request: dict[str, Any]) -> dict[str, Any]: ...

    def mark_blocked(self, task: dict[str, Any], reason: str | None) -> dict[str, Any]: ...

    def mark_running(self, task: dict[str, Any]) -> dict[str, Any]: ...

    def mark_needs_review(self, task: dict[str, Any]) -> dict[str, Any]: ...

    def mark_completed(self, task: dict[str, Any]) -> dict[str, Any]: ...
