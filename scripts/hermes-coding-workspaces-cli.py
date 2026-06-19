#!/usr/bin/env python3
"""Manual CLI for exercising Hermes Coding Workspaces directly.

This is a thin local test wrapper around the same backend that Hermes uses.
The first supported command is `create`, which creates/reuses worktrees, launches
Herdr, and optionally sends an initial prompt.
"""

from __future__ import annotations

import argparse
import importlib
import importlib.util
import json
import sys
from dataclasses import asdict
from pathlib import Path
from typing import Any

REPO_ROOT = Path(__file__).resolve().parents[1]
PLUGIN_ROOT = REPO_ROOT / "hermes-plugins" / "hermes-coding-workspaces"
PACKAGE_NAME = "_hermes_coding_workspaces_cli"


def load_package() -> Any:
    spec = importlib.util.spec_from_file_location(
        PACKAGE_NAME,
        PLUGIN_ROOT / "__init__.py",
        submodule_search_locations=[str(PLUGIN_ROOT)],
    )
    if spec is None or spec.loader is None:
        raise RuntimeError(f"could not load plugin package from {PLUGIN_ROOT}")
    module = importlib.util.module_from_spec(spec)
    sys.modules[PACKAGE_NAME] = module
    spec.loader.exec_module(module)
    return module


def load_module(name: str) -> Any:
    load_package()
    return importlib.import_module(f"{PACKAGE_NAME}.{name}")


def load_workspace_manager() -> Any:
    return load_module("workspace_manager")


def load_config_module() -> Any:
    return load_module("config")


def load_herdr_client_module() -> Any:
    return load_module("herdr_client")


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(prog="hermes-coding-workspaces-cli", description="Manual Hermes Coding Workspaces test CLI")
    subparsers = parser.add_subparsers(dest="command", required=True)

    create = subparsers.add_parser("create", help="Create or reuse a workspace in Herdr")
    create.add_argument("--project-key", required=True, help="Project key used to discover repos and prefix/generated task ids")
    create.add_argument("--task-ref", help="Optional task reference / description slug. Defaults to PROJECTKEY-<hash>.")
    create.add_argument("--repo", dest="repos", action="append", default=[], help=argparse.SUPPRESS)
    create.add_argument("--workspace-root", help="Workspace root override")
    create.add_argument("--cwd", help=argparse.SUPPRESS)
    create.add_argument("--prompt", help="Optional initial prompt to send after launch")
    create.add_argument("--description", help="Optional description slug appended when --task-ref is omitted")
    create.add_argument("--prompt-file", help="Read initial prompt from file")
    create.add_argument("--harness", help="Harness id or JSON object string")
    create.add_argument("--runtime-selection", choices=["auto", "tmux", "herdr"], help="Runtime broker selector")
    create.add_argument("--herdr-bin", help="Herdr CLI binary path")
    create.add_argument("--reuse", dest="reuse", action="store_true", default=True, help="Reuse an existing workspace if present")
    create.add_argument("--no-reuse", dest="reuse", action="store_false", help="Do not reuse an existing workspace")
    create.add_argument("--dry-run", action="store_true", help="Plan the workspace without creating it")
    create.add_argument("--urgent", action="store_true", help="Use urgent branch policy when configured")
    create.add_argument("--base-branch", help="Override the base branch/ref")
    create.add_argument("--launch-harness", dest="launch_harness", action="store_true", default=True, help="Launch the selected harness inside Herdr")
    create.add_argument("--no-launch-harness", dest="launch_harness", action="store_false", help="Create the workspace without starting the harness")
    create.add_argument("--json", action="store_true", help="Force JSON output")
    smoke = subparsers.add_parser("herdr-create", help="Direct Herdr smoke test only: creates Herdr session but does not register Hermes dashboard metadata")
    smoke.add_argument("--cwd", required=True, help="Repository/worktree cwd to launch from")
    smoke.add_argument("--task-ref", help="Task reference / Herdr workspace label. Defaults to the cwd name.")
    smoke.add_argument("--harness", default="pi", help="Harness id or JSON object string")
    smoke.add_argument("--prompt", help="Prompt to send after the agent starts")
    smoke.add_argument("--herdr-bin", help="Herdr CLI binary path")
    smoke.add_argument("--split", default="right", choices=["right", "down"], help="Pane split direction")
    smoke.add_argument("--focus", dest="focus", action="store_true", default=False, help="Focus the new Herdr workspace/tab/pane")
    smoke.add_argument("--no-focus", dest="focus", action="store_false", help="Do not focus the new Herdr workspace/tab/pane")
    smoke.add_argument("--launch-harness", dest="launch_harness", action="store_true", default=True, help="Start the selected harness")
    smoke.add_argument("--no-launch-harness", dest="launch_harness", action="store_false", help="Create the Herdr workspace without starting the harness")
    smoke.add_argument("--json", action="store_true", help="Force JSON output")
    return parser


def coerce_harness(value: str | None) -> Any:
    if value is None:
        return None
    text = value.strip()
    if not text:
        return None
    if text.startswith("{"):
        return json.loads(text)
    return text


def build_smoke_settings(args: argparse.Namespace) -> dict[str, Any]:
    config = load_config_module()
    resolved_harness = config.resolve_harness_config({"harness": coerce_harness(args.harness), "harnesses": {}})
    return {
        "harness": asdict(resolved_harness),
        "herdr": {"bin": args.herdr_bin or "herdr", "split": args.split, "focus": args.focus},
        "command_timeout": 120,
    }


def create_command(args: argparse.Namespace) -> dict[str, Any]:
    wm = load_workspace_manager()
    payload: dict[str, Any] = {
        "taskRef": args.task_ref,
        "repos": args.repos or None,
        "workspaceRoot": args.workspace_root,
        "cwd": args.cwd,
        "projectKey": args.project_key,
        "prompt": args.prompt,
        "taskDescription": args.description,
        "prompt_file": args.prompt_file,
        "harness": coerce_harness(args.harness),
        "runtimeSelection": args.runtime_selection,
        "herdr": {"bin": args.herdr_bin} if args.herdr_bin else None,
        "reuse": args.reuse,
        "dryRun": args.dry_run,
        "urgent": args.urgent,
        "baseBranch": args.base_branch,
        "launchHarnessDefault": args.launch_harness,
    }
    payload = {key: value for key, value in payload.items() if value not in (None, [], {})}
    result = wm.create_workspace(payload)
    return result


def herdr_create_command(args: argparse.Namespace) -> dict[str, Any]:
    client_mod = load_herdr_client_module()
    config = load_config_module()
    cwd = Path(args.cwd).resolve()
    task_ref = str(args.task_ref or cwd.name or "herdr-smoke")
    resolved_harness = config.resolve_harness_config({"harness": coerce_harness(args.harness), "harnesses": {}})
    agent_suffix = resolved_harness.id if resolved_harness.protocol == "terminal" else resolved_harness.protocol if resolved_harness.protocol.startswith(f"{resolved_harness.id}-") else f"{resolved_harness.id}-{resolved_harness.protocol}"
    agent_name = f"{task_ref}-{agent_suffix}".replace("/", "-").replace(" ", "-")
    workspace_label = f"pepito-{task_ref}".replace("/", "-")
    client = client_mod.HerdrClient(bin_path=args.herdr_bin or "herdr", timeout=120)

    workspace = client.create_workspace(cwd=str(cwd), label=workspace_label, focus=bool(args.focus))
    if not workspace.ok:
        return {"success": False, "workspace": workspace.to_dict(), "launch": None, "prompt": None}
    workspace_id = client_mod.output_value(workspace.data, [("result", "workspace", "workspace_id"), ("result", "root_pane", "workspace_id"), ("workspace", "workspace_id"), ("workspace_id",), ("id",)]) or workspace_label
    tab_id = client_mod.output_value(workspace.data, [("result", "root_tab", "tab_id"), ("result", "root_pane", "tab_id"), ("root_tab", "tab_id"), ("root_pane", "tab_id")])

    launch = None
    prompt_result = None
    if args.launch_harness:
        launch_argv = [*resolved_harness.argv]
        prompt_delivered_by_launch = False
        if args.prompt and resolved_harness.initialPromptMode == "argv":
            launch_argv.append(args.prompt)
            prompt_delivered_by_launch = True
        launch = client.start_agent(agent_name, cwd=str(cwd), workspace_id=workspace_id, tab_id=tab_id, split=str(args.split), focus=bool(args.focus), argv=launch_argv)
        if not launch.ok:
            return {"success": False, "workspace": workspace.to_dict(), "launch": launch.to_dict(), "prompt": None}
        pane_id = client_mod.output_value(launch.data, [("result", "pane", "pane_id"), ("result", "agent", "pane_id"), ("result", "terminal", "pane_id"), ("pane", "pane_id"), ("agent", "pane_id"), ("pane_id",)])
        if args.prompt and prompt_delivered_by_launch:
            prompt_result = {"success": True, "deliveryMethod": "argv", "deliveryState": "sent", "confirmed": True}
        elif args.prompt:
            if resolved_harness.protocol in {"pi-rpc", "jsonl-rpc"} and pane_id:
                prompt = client.send_jsonl(pane_id, json.dumps({"type": "prompt", "message": args.prompt}, ensure_ascii=False, separators=(",", ":")))
            else:
                prompt = client.send_agent(agent_name, args.prompt, pane_id=pane_id)
            prompt_result = prompt.to_dict()
            prompt_result["success"] = prompt.ok
    elif args.prompt:
        if resolved_harness.protocol in {"pi-rpc", "jsonl-rpc"}:
            prompt_result = {"success": False, "diagnostics": ["RPC prompt delivery requires a launched harness pane id"]}
            prompt = None
        else:
            prompt = client.send_agent(agent_name, args.prompt)
            prompt_result = prompt.to_dict()
            prompt_result["success"] = prompt.ok

    return {
        "success": bool(workspace.ok) and (launch.ok if launch is not None else True) and (prompt_result is None or prompt_result.get("success") is not False),
        "dashboardManaged": False,
        "warning": "Direct Herdr smoke only; this does not create Hermes workspace metadata and will not appear in the Hermes dashboard. Use the `create --project-key <key>` command for dashboard-managed workspaces.",
        "dashboardCommandExample": f"python scripts/hermes-coding-workspaces-cli.py create --project-key <project-key> --task-ref {task_ref} --harness {resolved_harness.id} --prompt '<prompt>'",
        "workspace": workspace.to_dict(),
        "launch": launch.to_dict() if launch is not None else None,
        "prompt": prompt_result,
        "agentName": agent_name,
        "workspaceId": workspace_id,
        "tabId": tab_id,
        "harness": asdict(resolved_harness),
    }


def main() -> int:
    parser = build_parser()
    args = parser.parse_args()

    if args.command == "create":
        result = create_command(args)
    elif args.command == "herdr-create":
        result = herdr_create_command(args)
    else:
        parser.error(f"unsupported command: {args.command}")
        return 2
    text = json.dumps(result, ensure_ascii=False, indent=2, sort_keys=True)
    print(text)
    return 0 if result.get("success") else 1


if __name__ == "__main__":
    raise SystemExit(main())
