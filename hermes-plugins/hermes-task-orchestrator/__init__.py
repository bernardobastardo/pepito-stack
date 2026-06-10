"""Hermes task orchestrator plugin."""

from __future__ import annotations

import json
from typing import Any

from .orchestrator import TaskOrchestrator
from .schema import TASK_ORCHESTRATOR_SCHEMA


def _handle_task_orchestrator_run(args: dict[str, Any] | None = None, **_: Any) -> str:
    result = TaskOrchestrator().run(args or {})
    return json.dumps(result)


def register(ctx: Any) -> None:
    ctx.register_tool(
        name="task_orchestrator_run",
        toolset="task-orchestrator",
        schema=TASK_ORCHESTRATOR_SCHEMA,
        handler=_handle_task_orchestrator_run,
        description="Coordinate a durable task, workspace seam, and executor seam.",
        emoji="🧭",
    )
