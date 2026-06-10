#!/usr/bin/env python3
"""Hermes-style loader and native workspace smoke test."""

from __future__ import annotations

import importlib.util
import json
import os
import subprocess
import sys
import tempfile
from pathlib import Path

PLUGIN_DIR = Path(__file__).resolve().parent
PACKAGE_NAME = "hermes_pi_workspaces_test_plugin"


class FakeContext:
    def __init__(self) -> None:
        self.tools = []

    def register_tool(self, **kwargs):
        self.tools.append(kwargs)


def load_plugin():
    spec = importlib.util.spec_from_file_location(
        PACKAGE_NAME,
        PLUGIN_DIR / "__init__.py",
        submodule_search_locations=[str(PLUGIN_DIR)],
    )
    if spec is None or spec.loader is None:
        raise RuntimeError("could not create plugin import spec")
    module = importlib.util.module_from_spec(spec)
    sys.modules[PACKAGE_NAME] = module
    spec.loader.exec_module(module)
    return module


def run(cmd: list[str], cwd: Path | None = None) -> None:
    completed = subprocess.run(cmd, cwd=str(cwd) if cwd else None, text=True, capture_output=True, check=False)
    if completed.returncode != 0:
        raise RuntimeError(f"command failed {cmd}: {completed.stdout}\n{completed.stderr}")


def make_repo(root: Path) -> Path:
    repo = root / "repo"
    repo.mkdir()
    run(["git", "init", "-b", "main"], repo)
    (repo / "pepito.toml").write_text(
        "[project]\nname = 'demo-repo'\nkey = 'demo'\n\n[workspace]\ndefault_branch = 'main'\n",
        encoding="utf8",
    )
    (repo / "README.md").write_text("demo\n", encoding="utf8")
    run(["git", "add", "."], repo)
    run(["git", "-c", "user.name=Test", "-c", "user.email=test@example.invalid", "commit", "-m", "init"], repo)
    return repo


def main() -> None:
    module = load_plugin()
    ctx = FakeContext()
    module.register(ctx)

    names = [tool["name"] for tool in ctx.tools]
    expected = {
        "pi_workspace_create",
        "pi_workspace_create_for_kanban",
        "pi_workspace_list",
        "pi_workspace_state",
        "pi_workspace_send",
        "pi_workspace_steer",
        "pi_workspace_follow_up",
        "pi_workspace_history",
        "pi_workspace_result",
        "pi_workspace_stop",
        "pi_workspace_clean",
    }
    missing = sorted(expected - set(names))
    if missing:
        raise AssertionError(f"missing tools: {missing}")
    if any(tool.get("toolset") != "pi_workspaces" for tool in ctx.tools):
        raise AssertionError("all tools must use pi_workspaces toolset")

    handlers = {tool["name"]: tool["handler"] for tool in ctx.tools}
    with tempfile.TemporaryDirectory() as td:
        tmp = Path(td)
        repo = make_repo(tmp)
        workspace_root = tmp / "workspaces"

        created = json.loads(
            handlers["pi_workspace_create"](
                {
                    "task_id": "t_native001",
                    "repos": [str(repo)],
                    "workspace_root": str(workspace_root),
                    "prompt": "do it",
                    "tmux": False,
                    "launch_pi": False,
                }
            )
        )
        assert created["success"] is True, created
        worktree = workspace_root / "t_native001" / "repo"
        metadata = workspace_root / "t_native001" / ".pepito-workspace.yaml"
        assert worktree.exists(), created
        assert metadata.exists(), created
        assert json.loads(metadata.read_text())["kind"] == "pepito-workspace"
        assert json.loads(metadata.read_text())["tmux"]["enabled"] is False, created

        state = json.loads(handlers["pi_workspace_state"]({"task_id": "t_native001", "workspace_root": str(workspace_root)}))
        assert state["success"] is True, state
        assert state["data"]["repos"][0]["worktreeExists"] is True, state

        follow = json.loads(
            handlers["pi_workspace_follow_up"](
                {"task_id": "t_native001", "workspace_root": str(workspace_root), "prompt": "next"}
            )
        )
        assert follow["success"] is True, follow
        hist = json.loads(handlers["pi_workspace_history"]({"task_id": "t_native001", "workspace_root": str(workspace_root)}))
        assert len(hist["data"]["prompts"]) == 2, hist

        legacy = workspace_root / "legacy-yaml"
        legacy.mkdir()
        (legacy / ".pepito-workspace.yaml").write_text(
            f"""schemaVersion: 1
kind: pepito-workspace
taskRef: legacy-yaml
projectKey: demo
status: ready
workspaceRoot: {workspace_root}
taskWorkspacePath: {legacy}
repos:
  - repoId: repo
    worktreePath: {worktree}
    branch: t_native001
tmux:
  enabled: false
  prompts: []
""",
            encoding="utf8",
        )
        legacy_state = json.loads(handlers["pi_workspace_state"]({"task_id": "legacy-yaml", "workspace_root": str(workspace_root)}))
        assert legacy_state["success"] is True, legacy_state
        listed = json.loads(handlers["pi_workspace_list"]({"workspace_root": str(workspace_root)}))
        assert listed["success"] is True, listed
        assert any(entry.get("taskRef") == "legacy-yaml" for entry in listed["data"]["entries"]), listed
        assert not listed["data"]["skipped"], listed

        os.environ["HERMES_KANBAN_TASK"] = "t_kanban001"
        os.environ["HERMES_KANBAN_WORKSPACE"] = str(tmp / "kanban-ws")
        os.environ["HERMES_KANBAN_RUN_ID"] = "5"
        created2 = json.loads(
            handlers["pi_workspace_create_for_kanban"](
                {"repos": [str(repo)], "workspace_root": str(workspace_root), "tmux": False, "launch_pi": False}
            )
        )
        assert created2["success"] is True, created2
        assert (workspace_root / "t_kanban001" / ".pepito-workspace.yaml").exists(), created2

    print(json.dumps({"registered_tools": names, "native_workspace_smoke_test": "ok"}, indent=2))


if __name__ == "__main__":
    main()
