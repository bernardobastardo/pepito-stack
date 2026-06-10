"""Pi workspace provider seam.

No concrete Hermes-side Pi workspace runtime exists in this repository yet. This
adapter preserves the contract and returns a structured blocked result until a
real integration is wired here.
"""

from __future__ import annotations

from typing import Any

from ..contracts import empty_workspace
from ..errors import structured_error


class PiWorkspacesProvider:
    name = "pi-workspaces"
    integration_point = (
        "plugins/hermes-task-orchestrator/workspace_providers/"
        "pi_workspaces.py::PiWorkspacesProvider.prepare"
    )

    def prepare(self, request: dict[str, Any], task: dict[str, Any]) -> dict[str, Any]:
        return {
            "ok": False,
            "workspace": empty_workspace(self.name),
            "error": structured_error(
                "unavailable-provider",
                "Pi workspace runtime is not available in this Hermes repository.",
                adapter=self.name,
                integration_point=self.integration_point,
                details={
                    "project_key": request.get("project_key"),
                    "task_id": task.get("id"),
                },
            ),
        }
