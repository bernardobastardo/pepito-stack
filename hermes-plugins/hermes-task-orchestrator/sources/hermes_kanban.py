"""Hermes Kanban task-source adapter."""

from __future__ import annotations

import hashlib
from typing import Any

from hermes_cli import kanban_db

from ..contracts import (
    NORMALIZED_BLOCKED,
    NORMALIZED_COMPLETED,
    NORMALIZED_CREATED,
    NORMALIZED_NEEDS_REVIEW,
    NORMALIZED_RUNNING,
)


class HermesKanbanSourceAdapter:
    name = "hermes-kanban"

    _KANBAN_TO_NORMALIZED = {
        "triage": NORMALIZED_CREATED,
        "todo": NORMALIZED_CREATED,
        "scheduled": NORMALIZED_CREATED,
        "ready": NORMALIZED_CREATED,
        "running": NORMALIZED_RUNNING,
        "blocked": NORMALIZED_BLOCKED,
        "review": NORMALIZED_NEEDS_REVIEW,
        "done": NORMALIZED_COMPLETED,
    }

    def create_or_resolve(self, request: dict[str, Any]) -> dict[str, Any]:
        board = request["project_key"]
        body = self._body_for_request(request)
        idempotency_key = self.idempotency_key(request)
        with kanban_db.connect(board=board) as conn:
            task_id = kanban_db.create_task(
                conn,
                title=request["title"],
                body=body,
                created_by="task-orchestrator",
                idempotency_key=idempotency_key,
                board=board,
            )
            task = kanban_db.get_task(conn, task_id)
        if task is None:
            raise RuntimeError(f"Kanban task was not found after create: {task_id}")
        return self._task_to_contract(task, board)

    def mark_blocked(self, task: dict[str, Any], reason: str | None) -> dict[str, Any]:
        board = task["project_key"]
        with kanban_db.connect(board=board) as conn:
            current = kanban_db.get_task(conn, task["id"])
            if current and current.status != "blocked":
                kanban_db.block_task(conn, task["id"], reason=reason)
            updated = kanban_db.get_task(conn, task["id"])
        return self._task_to_contract(updated, board)

    def mark_running(self, task: dict[str, Any]) -> dict[str, Any]:
        board = task["project_key"]
        with kanban_db.connect(board=board) as conn:
            current = kanban_db.get_task(conn, task["id"])
            if current and current.status == "ready":
                kanban_db.claim_task(conn, task["id"], claimer="task-orchestrator")
            elif current and current.status == "review":
                kanban_db.claim_review_task(conn, task["id"], claimer="task-orchestrator")
            updated = kanban_db.get_task(conn, task["id"])
        return self._task_to_contract(updated, board)

    def mark_needs_review(self, task: dict[str, Any]) -> dict[str, Any]:
        board = task["project_key"]
        with kanban_db.connect(board=board) as conn:
            self._mark_review(conn, task["id"])
            updated = kanban_db.get_task(conn, task["id"])
        return self._task_to_contract(updated, board)

    def mark_completed(self, task: dict[str, Any]) -> dict[str, Any]:
        board = task["project_key"]
        with kanban_db.connect(board=board) as conn:
            kanban_db.complete_task(conn, task["id"], result="completed by task orchestrator")
            updated = kanban_db.get_task(conn, task["id"])
        return self._task_to_contract(updated, board)

    def normalize_status(self, source_status: str) -> str:
        return self._KANBAN_TO_NORMALIZED.get(source_status, NORMALIZED_BLOCKED)

    def idempotency_key(self, request: dict[str, Any]) -> str:
        digest = hashlib.sha256(
            f"{request.get('title') or ''}{request.get('description') or ''}{request.get('prompt') or ''}".encode(
                "utf-8"
            )
        ).hexdigest()
        return f"task-orchestrator:v1:{request['source']}:{request['project_key']}:{digest}"

    @staticmethod
    def _body_for_request(request: dict[str, Any]) -> str | None:
        parts: list[str] = []
        if request.get("description"):
            parts.append(str(request["description"]).strip())
        if request.get("prompt"):
            parts.append(f"Prompt:\n{str(request['prompt']).strip()}")
        return "\n\n".join(parts) or None

    def _task_to_contract(self, task: Any, board: str) -> dict[str, Any]:
        if task is None:
            raise RuntimeError("Kanban task is missing")
        return {
            "source": self.name,
            "id": task.id,
            "project_key": board,
            "title": task.title,
            "status": self.normalize_status(task.status),
            "source_status": task.status,
            "body": task.body,
            "workspace_path": task.workspace_path,
            "branch_name": task.branch_name,
        }

    @staticmethod
    def _mark_review(conn: Any, task_id: str) -> None:
        with kanban_db.write_txn(conn):
            conn.execute(
                """
                UPDATE tasks
                   SET status = 'review',
                       claim_lock = NULL,
                       claim_expires = NULL,
                       worker_pid = NULL
                 WHERE id = ?
                   AND status IN ('running', 'ready', 'blocked', 'review')
                """,
                (task_id,),
            )
