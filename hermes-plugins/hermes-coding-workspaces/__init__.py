"""Hermes plugin for coding workspaces.

Hermes owns workspace creation/management here: repository discovery, task
branches/worktrees, metadata, optional visible runtime/Pi launch, prompt artifacts, status,
history, result, stop, and cleanup. Pi is only the runtime launched inside an
already-created Hermes workspace.
"""

from . import compatibility, config, controls, dashboard_api, dashboard_model, runtime_state, transports, workspace_manager
from .tools import TOOLS, check_available


def register(ctx) -> None:
    """Register coding workspace tools with Hermes."""
    for tool in TOOLS:
        ctx.register_tool(
            name=tool["name"],
            toolset=tool.get("toolset", "coding_workspaces"),
            schema=tool["schema"],
            handler=tool["handler"],
            check_fn=check_available,
            emoji="🧩",
            description=tool["schema"].get("description"),
        )
