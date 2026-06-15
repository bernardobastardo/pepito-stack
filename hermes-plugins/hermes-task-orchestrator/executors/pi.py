"""Pi executor backed by Hermes workspace runtime/control APIs."""

from __future__ import annotations

from pathlib import Path
from typing import Any

from ..contracts import NORMALIZED_BLOCKED, NORMALIZED_RUNNING, empty_executor
from ..errors import structured_error
from ..workspace_providers.pi_workspaces import _load_workspace_package


class PiExecutor:
    name = "pi"
    integration_point = "plugins/hermes-task-orchestrator/executors/pi.py::PiExecutor.launch"

    def launch(
        self,
        request: dict[str, Any],
        task: dict[str, Any],
        workspace: dict[str, Any],
    ) -> dict[str, Any]:
        try:
            package = _load_workspace_package()
            wm = package.workspace_manager
            config = package.config.resolve_config({"workspaceRoot": _workspace_root(workspace)})
            task_path, metadata = wm.resolve_metadata(config.workspaceRoot, str(workspace.get("workspace_id") or task.get("id")))
            tmux = metadata.setdefault("tmux", {})
            launch = tmux.get("launch") or {}
            prompt_for_launch = request.get("prompt") or workspace.get("prepared_prompt_text") or workspace.get("prompt_artifact") or task.get("body") or task.get("title")
            if launch.get("status") not in {"launched", "reused"}:
                tmux.update(wm.launch_tmux(metadata, config.to_legacy_settings(), launch_pi=True, prompt=prompt_for_launch))
                wm.write_history_event(task_path, {"type": "executor", "executor": self.name, "action": "launch-or-attach", "tmux": tmux.get("launch")})
                wm.write_metadata(metadata)
            snapshot = package.runtime_state.build_snapshot(task_path, metadata, config).to_dict()
        except Exception as exc:
            return {
                "ok": False,
                "executor": empty_executor(self.name),
                "error": structured_error(
                    "executor-launch-failed",
                    str(exc),
                    adapter=self.name,
                    integration_point=self.integration_point,
                    details={"project_key": request.get("project_key"), "task_id": task.get("id"), "workspace_id": workspace.get("workspace_id")},
                ),
            }

        running = snapshot.get("sessionState") == "active"
        blocked_reason = None if running else "Pi runtime requires manual action or tmux is unavailable"
        executor = {
            "name": self.name,
            "run_id": snapshot.get("metadata", {}).get("tmux", {}).get("sessionName"),
            "status": NORMALIZED_RUNNING if running else NORMALIZED_BLOCKED,
            "pid": None,
            "url": None,
            "session_state": snapshot.get("sessionState"),
            "task_state": snapshot.get("taskState"),
            "degraded": bool(snapshot.get("degraded")),
            "manual_action_required": not running,
            "diagnostics": snapshot.get("diagnostics", []) + ([{"message": blocked_reason}] if blocked_reason else []),
        }
        return {"ok": True, "executor": executor, "error": None}


def _workspace_root(workspace: dict[str, Any]) -> str | None:
    path = workspace.get("workspace_path")
    if not path:
        return None
    return str(Path(path).parent)
