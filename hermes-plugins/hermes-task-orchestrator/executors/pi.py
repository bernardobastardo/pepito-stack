"""Pi executor seam.

No concrete Hermes-side Pi execution runtime exists in this repository yet. This
adapter preserves gathered task and workspace context and returns a structured
blocked result until a real integration is wired here.
"""

from __future__ import annotations

from typing import Any

from ..contracts import empty_executor
from ..errors import structured_error


class PiExecutor:
    name = "pi"
    integration_point = "plugins/hermes-task-orchestrator/executors/pi.py::PiExecutor.launch"

    def launch(
        self,
        request: dict[str, Any],
        task: dict[str, Any],
        workspace: dict[str, Any],
    ) -> dict[str, Any]:
        return {
            "ok": False,
            "executor": empty_executor(self.name),
            "error": structured_error(
                "unavailable-executor",
                "Pi executor runtime is not available in this Hermes repository.",
                adapter=self.name,
                integration_point=self.integration_point,
                details={
                    "project_key": request.get("project_key"),
                    "task_id": task.get("id"),
                    "workspace_id": workspace.get("workspace_id"),
                    "workspace_path": workspace.get("workspace_path"),
                },
            ),
        }
