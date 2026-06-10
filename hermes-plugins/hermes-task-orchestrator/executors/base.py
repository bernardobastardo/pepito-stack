"""Executor adapter protocol."""

from __future__ import annotations

from typing import Any, Protocol


class Executor(Protocol):
    name: str

    def launch(
        self,
        request: dict[str, Any],
        task: dict[str, Any],
        workspace: dict[str, Any],
    ) -> dict[str, Any]: ...
