"""Composition flow for task source, workspace provider, and executor adapters."""

from __future__ import annotations

from typing import Any

from .contracts import (
    NORMALIZED_BLOCKED,
    NORMALIZED_COMPLETED,
    NORMALIZED_NEEDS_REVIEW,
    NORMALIZED_RUNNING,
    OrchestratorRequest,
    response,
)
from .errors import structured_error, validation_error


class TaskOrchestrator:
    def __init__(
        self,
        *,
        source_adapters: dict[str, Any] | None = None,
        workspace_providers: dict[str, Any] | None = None,
        executors: dict[str, Any] | None = None,
    ) -> None:
        self.source_adapters = source_adapters if source_adapters is not None else self._default_sources()
        self.workspace_providers = (
            workspace_providers if workspace_providers is not None else self._default_workspace_providers()
        )
        self.executors = executors if executors is not None else self._default_executors()

    def run(self, args: dict[str, Any] | None) -> dict[str, Any]:
        request = OrchestratorRequest.from_args(args).to_dict()
        validation = self._validate(request)
        if validation is not None:
            return response(
                ok=False,
                status=NORMALIZED_BLOCKED,
                task=None,
                workspace=None,
                executor=None,
                error=validation,
            )

        source = self.source_adapters[request["source"]]
        provider = self.workspace_providers[request["workspace_provider"]]
        executor = self.executors[request["executor"]]

        task = source.create_or_resolve(request)
        workspace_result = provider.prepare(request, task)
        workspace = workspace_result.get("workspace")
        if not workspace_result.get("ok"):
            error = workspace_result.get("error") or structured_error(
                "unavailable-provider",
                "Workspace provider failed without a structured error.",
                adapter=request["workspace_provider"],
            )
            blocked_task = source.mark_blocked(task, error.get("message"))
            return response(
                ok=False,
                status=NORMALIZED_BLOCKED,
                task=blocked_task,
                workspace=workspace,
                executor=None,
                error=error,
            )

        executor_result = executor.launch(request, task, workspace)
        executor_payload = executor_result.get("executor")
        if not executor_result.get("ok"):
            error = executor_result.get("error") or structured_error(
                "unavailable-executor",
                "Executor failed without a structured error.",
                adapter=request["executor"],
            )
            blocked_task = source.mark_blocked(task, error.get("message"))
            return response(
                ok=False,
                status=NORMALIZED_BLOCKED,
                task=blocked_task,
                workspace=workspace,
                executor=executor_payload,
                error=error,
            )

        status = self._normalize_executor_status(executor_payload.get("status"))
        updated_task = self._record_success_status(source, task, status)
        return response(
            ok=True,
            status=status,
            task=updated_task,
            workspace=workspace,
            executor=executor_payload,
            error=None,
        )

    def _validate(self, request: dict[str, Any]) -> dict[str, Any] | None:
        if not request["title"]:
            return validation_error("title is required")
        if not request.get("description") and not request.get("prompt"):
            return validation_error(
                "title plus at least one of description or prompt is required",
                details={"missing": ["description", "prompt"]},
            )
        if not request["project_key"]:
            return validation_error("project_key is required")
        if request["source"] not in self.source_adapters:
            return validation_error(
                f"unsupported source: {request['source']}",
                details={"supported": sorted(self.source_adapters)},
            )
        if request["workspace_provider"] not in self.workspace_providers:
            return validation_error(
                f"unsupported workspace_provider: {request['workspace_provider']}",
                details={"supported": sorted(self.workspace_providers)},
            )
        if request["executor"] not in self.executors:
            return validation_error(
                f"unsupported executor: {request['executor']}",
                details={"supported": sorted(self.executors)},
            )
        return None

    @staticmethod
    def _normalize_executor_status(status: str | None) -> str:
        if status in {NORMALIZED_RUNNING, NORMALIZED_NEEDS_REVIEW, NORMALIZED_COMPLETED}:
            return status
        return NORMALIZED_BLOCKED

    @staticmethod
    def _record_success_status(source: Any, task: dict[str, Any], status: str) -> dict[str, Any]:
        if status == NORMALIZED_RUNNING:
            return source.mark_running(task)
        if status == NORMALIZED_NEEDS_REVIEW:
            return source.mark_needs_review(task)
        if status == NORMALIZED_COMPLETED:
            return source.mark_completed(task)
        return source.mark_blocked(task, f"unsupported executor status: {status}")

    @staticmethod
    def _default_sources() -> dict[str, Any]:
        from .sources.hermes_kanban import HermesKanbanSourceAdapter

        adapter = HermesKanbanSourceAdapter()
        return {adapter.name: adapter}

    @staticmethod
    def _default_workspace_providers() -> dict[str, Any]:
        from .workspace_providers.pi_workspaces import PiWorkspacesProvider

        provider = PiWorkspacesProvider()
        return {provider.name: provider}

    @staticmethod
    def _default_executors() -> dict[str, Any]:
        from .executors.pi import PiExecutor

        executor = PiExecutor()
        return {executor.name: executor}
