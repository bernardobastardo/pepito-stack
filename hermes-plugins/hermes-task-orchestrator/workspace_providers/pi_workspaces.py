"""Pi workspace provider backed by Hermes-owned hermes-pi-workspaces APIs."""

from __future__ import annotations

import importlib.util
import sys
from pathlib import Path
from typing import Any

from ..contracts import empty_workspace
from ..errors import structured_error

PACKAGE_NAME = "hermes_pi_workspaces_runtime"


class PiWorkspacesProvider:
    name = "pi-workspaces"
    integration_point = "plugins/hermes-task-orchestrator/workspace_providers/pi_workspaces.py::PiWorkspacesProvider.prepare"

    def prepare(self, request: dict[str, Any], task: dict[str, Any]) -> dict[str, Any]:
        try:
            workspace_manager = _load_workspace_package().workspace_manager
            prepared_prompt = request.get("prompt") or request.get("description") or task.get("body") or task.get("title")
            args = {
                "taskRef": task.get("id"),
                "projectKey": request.get("project_key"),
                "repos": request.get("repos") or [],
                "projectRoots": request.get("project_roots") or [],
                "baseBranch": request.get("base_branch"),
                "workspaceRoot": request.get("workspaceRoot") or request.get("workspace_root"),
                "prompt": prepared_prompt,
                "requested_by": "hermes-task-orchestrator",
                "request_id": task.get("id"),
                "tmuxEnabled": False,
                "launchPiDefault": False,
                "reuseExisting": True,
            }
            result = workspace_manager.create_workspace(args)
        except Exception as exc:
            return {
                "ok": False,
                "workspace": empty_workspace(self.name),
                "error": structured_error(
                    "workspace-prepare-failed",
                    str(exc),
                    adapter=self.name,
                    integration_point=self.integration_point,
                    details={"project_key": request.get("project_key"), "task_id": task.get("id")},
                ),
            }

        if not result.get("success"):
            return {
                "ok": False,
                "workspace": empty_workspace(self.name),
                "error": structured_error(
                    "workspace-prepare-failed",
                    str(result.get("error") or result.get("summary") or "workspace preparation failed"),
                    adapter=self.name,
                    integration_point=self.integration_point,
                    details=result.get("data") if isinstance(result.get("data"), dict) else None,
                ),
            }
        metadata = result.get("data") or {}
        prompts = metadata.get("tmux", {}).get("prompts", []) or []
        if prepared_prompt and not prompts and metadata.get("taskWorkspacePath"):
            task_path = Path(str(metadata["taskWorkspacePath"]))
            prompt_entry = workspace_manager.write_prompt(task_path, metadata, str(prepared_prompt), "initial")
            metadata.setdefault("tmux", {}).setdefault("prompts", []).append(prompt_entry)
            workspace_manager.write_history_event(task_path, {"type": "prompt", "kind": "initial", "prompt": prompt_entry, "source": "hermes-task-orchestrator-reuse"})
            metadata["metadataPath"] = str(workspace_manager.write_metadata(metadata))
            prompts = metadata.get("tmux", {}).get("prompts", []) or []
        first_repo = (metadata.get("repos") or [{}])[0]
        workspace = {
            "provider": self.name,
            "workspace_id": metadata.get("taskRef"),
            "workspace_path": metadata.get("taskWorkspacePath"),
            "branch": first_repo.get("branch"),
            "prompt_artifact": prompts[-1].get("promptArtifact") if prompts else None,
            "prepared_prompt": prompts[-1].get("promptArtifact") if prompts else (prepared_prompt if 'prepared_prompt' in locals() else None),
            "prepared_prompt_text": prepared_prompt if 'prepared_prompt' in locals() else None,
            "metadata_path": metadata.get("metadataPath"),
            "status": metadata.get("status"),
            "degraded": False,
            "diagnostics": metadata.get("configDiagnostics", []),
        }
        return {"ok": True, "workspace": workspace, "error": None}


def _load_workspace_package() -> Any:
    if PACKAGE_NAME in sys.modules:
        return sys.modules[PACKAGE_NAME]
    plugin_dir = Path(__file__).resolve().parents[2] / "hermes-pi-workspaces"
    spec = importlib.util.spec_from_file_location(
        PACKAGE_NAME,
        plugin_dir / "__init__.py",
        submodule_search_locations=[str(plugin_dir)],
    )
    if spec is None or spec.loader is None:
        raise RuntimeError("could not load hermes-pi-workspaces package")
    module = importlib.util.module_from_spec(spec)
    sys.modules[PACKAGE_NAME] = module
    spec.loader.exec_module(module)
    return module
