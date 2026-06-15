"""Shared JSON-contract helpers for task orchestration."""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any

NORMALIZED_CREATED = "created/todo"
NORMALIZED_RUNNING = "running"
NORMALIZED_BLOCKED = "blocked"
NORMALIZED_NEEDS_REVIEW = "needs-review"
NORMALIZED_COMPLETED = "completed"
NORMALIZED_MANUAL_ACTION = "manual-action-required"
NORMALIZED_DEGRADED = "degraded"

SUPPORTED_SOURCE = "hermes-kanban"
SUPPORTED_WORKSPACE_PROVIDER = "pi-workspaces"
SUPPORTED_EXECUTOR = "pi"


@dataclass(frozen=True)
class OrchestratorRequest:
    source: str = SUPPORTED_SOURCE
    project_key: str = ""
    title: str = ""
    description: str | None = None
    prompt: str | None = None
    workspace_provider: str = SUPPORTED_WORKSPACE_PROVIDER
    executor: str = SUPPORTED_EXECUTOR
    repos: list[str] = field(default_factory=list)
    project_roots: list[str] = field(default_factory=list)
    base_branch: str | None = None

    @classmethod
    def from_args(cls, args: dict[str, Any] | None) -> "OrchestratorRequest":
        data = dict(args or {})
        return cls(
            source=_clean_string(data.get("source")) or SUPPORTED_SOURCE,
            project_key=_clean_string(data.get("project_key")),
            title=_clean_string(data.get("title")),
            description=_clean_optional_string(data.get("description")),
            prompt=_clean_optional_string(data.get("prompt")),
            workspace_provider=(
                _clean_string(data.get("workspace_provider"))
                or SUPPORTED_WORKSPACE_PROVIDER
            ),
            executor=_clean_string(data.get("executor")) or SUPPORTED_EXECUTOR,
            repos=_clean_string_list(data.get("repos")),
            project_roots=_clean_string_list(data.get("project_roots")),
            base_branch=_clean_optional_string(data.get("base_branch")),
        )

    def to_dict(self) -> dict[str, Any]:
        return {
            "source": self.source,
            "project_key": self.project_key,
            "title": self.title,
            "description": self.description,
            "prompt": self.prompt,
            "workspace_provider": self.workspace_provider,
            "executor": self.executor,
            "repos": list(self.repos),
            "project_roots": list(self.project_roots),
            "base_branch": self.base_branch,
        }


def _clean_string(value: Any) -> str:
    if value is None:
        return ""
    return str(value).strip()


def _clean_optional_string(value: Any) -> str | None:
    cleaned = _clean_string(value)
    return cleaned or None


def _clean_string_list(value: Any) -> list[str]:
    if value is None:
        return []
    if isinstance(value, str):
        values = [value]
    else:
        try:
            values = list(value)
        except TypeError:
            values = [value]
    return [str(item).strip() for item in values if str(item).strip()]


def empty_workspace(provider: str = SUPPORTED_WORKSPACE_PROVIDER) -> dict[str, Any]:
    return {
        "provider": provider,
        "workspace_id": None,
        "workspace_path": None,
        "branch": None,
        "prompt_artifact": None,
        "metadata_path": None,
        "status": None,
        "degraded": False,
        "diagnostics": [],
    }


def empty_executor(name: str = SUPPORTED_EXECUTOR, *, status: str = "failed") -> dict[str, Any]:
    return {
        "name": name,
        "run_id": None,
        "status": status,
        "pid": None,
        "url": None,
        "session_state": None,
        "task_state": None,
        "degraded": False,
        "manual_action_required": False,
        "diagnostics": [],
    }


def response(
    *,
    ok: bool,
    status: str,
    task: dict[str, Any] | None,
    workspace: dict[str, Any] | None,
    executor: dict[str, Any] | None,
    error: dict[str, Any] | None,
) -> dict[str, Any]:
    return {
        "ok": ok,
        "status": status,
        "task": task,
        "workspace": workspace,
        "executor": executor,
        "error": error,
    }
