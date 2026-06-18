"""Native Hermes-side workspace manager for the hermes-pi-workspaces plugin.

This module ports the core responsibilities that used to live in the Pi
workspace extension into a Hermes plugin: repo discovery, branch and
worktree creation/reuse, workspace metadata, inline prompt records, default tmux/Pi
launch, and lifecycle/status operations.
"""

from __future__ import annotations

import json
import os
import re
import secrets
import shutil
import subprocess
import time
from dataclasses import dataclass
from datetime import date, datetime, timezone
from pathlib import Path
from typing import Any

try:  # Python 3.11+
    import tomllib
except ModuleNotFoundError:  # pragma: no cover
    tomllib = None  # type: ignore[assignment]

try:
    import yaml
except ModuleNotFoundError:  # pragma: no cover
    yaml = None  # type: ignore[assignment]

from .config import DEFAULT_WORKSPACE_ROOT, project_settings_path, resolve_config, resolve_launch_intent

METADATA_FILE = ".pepito-workspace.yaml"
METADATA_KIND = "pepito-workspace"
METADATA_SCHEMA_VERSION = 1
IGNORED_DIRS = {".git", "node_modules", ".pnpm-store", ".yarn", ".cache", "dist", "build", "coverage", "vendor"}
MAX_OUTPUT_CHARS = 12000


class WorkspaceError(RuntimeError):
    pass


class WorkspaceValidationError(WorkspaceError):
    pass


class WorkspaceConflictError(WorkspaceError):
    pass


@dataclass
class RepoInfo:
    source_path: Path
    source_realpath: Path
    root_realpath: Path
    repo_id: str
    project_key: str
    project_name: str | None
    project_name_key: str | None
    declared_project_key: str | None
    default_branch: str
    urgent_branch: str | None


def now() -> str:
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")


def op_id() -> str:
    return datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%S") + "-" + secrets.token_hex(3)


def expand_path(value: str | None, default: str | None = None) -> Path:
    raw = value if value not in (None, "") else default
    if raw is None:
        raise WorkspaceValidationError("path value is required")
    return Path(os.path.expandvars(os.path.expanduser(raw))).resolve()


def short(text: str | None) -> str:
    value = text or ""
    return value if len(value) <= MAX_OUTPUT_CHARS else f"{value[:MAX_OUTPUT_CHARS]}…<truncated {len(value) - MAX_OUTPUT_CHARS} chars>"


def run(command: list[str], cwd: Path | None = None, timeout: int = 120, allow_failure: bool = False) -> subprocess.CompletedProcess[str]:
    completed = subprocess.run(command, cwd=str(cwd) if cwd else None, text=True, capture_output=True, timeout=timeout, check=False)
    if completed.returncode != 0 and not allow_failure:
        raise WorkspaceError(
            f"command failed ({completed.returncode}): {' '.join(command)}\nstdout: {short(completed.stdout)}\nstderr: {short(completed.stderr)}"
        )
    return completed


def git(repo: Path, args: list[str], allow_failure: bool = False, timeout: int = 120) -> subprocess.CompletedProcess[str]:
    return run(["git", *args], cwd=repo, timeout=timeout, allow_failure=allow_failure)


def normalize_slug(value: str, fallback: str = "workspace") -> str:
    slug = re.sub(r"[^a-zA-Z0-9._/-]+", "-", value.strip()).strip("-/")
    slug = re.sub(r"-+", "-", slug)
    return slug[:96] or fallback


def normalize_project_key(value: str | None) -> str:
    return normalize_slug((value or "default").lower(), "default")


def validate_task_ref(value: str) -> str:
    task_id = str(value or "").strip()
    if not task_id:
        raise WorkspaceValidationError("task_id is required")
    if task_id in {".", ".."} or "/" in task_id or "\\" in task_id or not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._-]{0,95}", task_id):
        raise WorkspaceValidationError("task_id must be a slug without path separators")
    return task_id


def load_settings(args: dict[str, Any], require_project_roots: bool = False) -> dict[str, Any]:
    try:
        return resolve_config(args, require_project_roots=require_project_roots).to_legacy_settings()
    except ValueError as exc:
        raise WorkspaceValidationError(str(exc)) from exc


def launch_intent_for_args(args: dict[str, Any], config: Any | None = None) -> Any:
    try:
        resolved = config or resolve_config(args)
        return resolve_launch_intent(args, resolved)
    except ValueError as exc:
        raise WorkspaceValidationError(str(exc)) from exc


def _project_settings_path(cwd: Path) -> Path:
    return project_settings_path(cwd)


def git_top_level(path: Path) -> Path | None:
    result = run(["git", "-C", str(path), "rev-parse", "--show-toplevel"], allow_failure=True, timeout=10)
    if result.returncode != 0 or not result.stdout.strip():
        return None
    return Path(result.stdout.strip()).resolve()


def load_repo_config(repo: Path) -> dict[str, Any]:
    config_path = repo / "pepito.toml"
    if not config_path.exists():
        return {}
    if tomllib is None:
        raise WorkspaceValidationError("tomllib is required to parse pepito.toml")
    data = tomllib.loads(config_path.read_text(encoding="utf8"))
    project = data.get("project") or {}
    workspace = data.get("workspace") or {}
    branches = data.get("branches") or {}
    raw_key = str(project.get("key")).strip() if project.get("key") is not None else ""
    raw_name = str(project.get("name")).strip() if project.get("name") is not None else ""
    declared_project_key = normalize_project_key(raw_key) if raw_key else None
    project_name_key = normalize_project_key(raw_name) if raw_name else None
    effective_key = declared_project_key or project_name_key or normalize_project_key(repo.name)
    return {
        "project_key": effective_key,
        "declared_project_key": declared_project_key,
        "project_name": raw_name or None,
        "project_name_key": project_name_key,
        "default_branch": str(workspace.get("default_branch") or branches.get("default") or "main"),
        "urgent_branch": str(branches.get("urgent")) if branches.get("urgent") else None,
    }


def repo_slug_map(paths: list[Path]) -> dict[Path, str]:
    names: dict[str, int] = {}
    for p in paths:
        names[p.name] = names.get(p.name, 0) + 1
    result: dict[Path, str] = {}
    for p in paths:
        if names[p.name] == 1:
            result[p] = normalize_slug(p.name, "repo")
        else:
            result[p] = normalize_slug(f"{p.parent.name}-{p.name}", "repo")
    return result


def discover_repos(project_roots: list[Path], project_key: str, max_depth: int) -> list[RepoInfo]:
    candidates: list[tuple[Path, Path, Path]] = []
    for root in project_roots:
        if not root.is_dir():
            raise WorkspaceValidationError(f"invalid project root: {root}")
        root_real = root.resolve()
        queue: list[tuple[Path, int]] = [(root_real, 0)]
        seen: set[Path] = set()
        while queue:
            current, depth = queue.pop(0)
            if current in seen:
                continue
            seen.add(current)
            top = git_top_level(current)
            if top and top == current.resolve():
                candidates.append((root_real, current, top))
            if depth >= max_depth:
                continue
            try:
                entries = list(current.iterdir())
            except OSError:
                continue
            for entry in sorted(entries, key=lambda item: item.name):
                if entry.is_dir() and entry.name not in IGNORED_DIRS and not entry.name.startswith("."):
                    queue.append((entry, depth + 1))

    unique_paths = sorted({top for _, _, top in candidates})
    slugs = repo_slug_map(unique_paths)
    discovered: list[RepoInfo] = []
    for root, source, top in candidates:
        config = load_repo_config(top)
        if not config:
            continue
        discovered.append(
            RepoInfo(
                source,
                top,
                root,
                slugs[top],
                config["project_key"],
                config["project_name"],
                config.get("project_name_key"),
                config.get("declared_project_key"),
                config["default_branch"],
                config["urgent_branch"],
            )
        )

    key_matches = [repo for repo in discovered if repo.declared_project_key == project_key]
    if key_matches:
        return sorted(key_matches, key=lambda r: r.repo_id)

    name_matches = sorted([repo for repo in discovered if repo.project_name_key == project_key], key=lambda r: r.repo_id)
    if len(name_matches) == 1:
        return name_matches
    if len(name_matches) > 1:
        details = ", ".join(f"{repo.repo_id}={repo.source_realpath}" for repo in name_matches[:10])
        raise WorkspaceValidationError(f"ambiguous project name fallback for {project_key}: {details}")

    raise WorkspaceValidationError(f"no matching repos found for project key or project name {project_key}")


def repos_from_args(args: dict[str, Any], settings: dict[str, Any], project_key: str) -> list[RepoInfo]:
    raw_repos = args.get("repos")
    if raw_repos:
        if not isinstance(raw_repos, list):
            raise WorkspaceValidationError("repos must be an array")
        paths: list[Path] = []
        for raw in raw_repos:
            if not isinstance(raw, str) or not raw.strip():
                raise WorkspaceValidationError("repo entries must be non-empty strings")
            path = expand_path(raw)
            top = git_top_level(path)
            if not top:
                raise WorkspaceValidationError(f"repo is not inside a git worktree: {path}")
            paths.append(top)
        unique = sorted(set(paths))
        slugs = repo_slug_map(unique)
        result: list[RepoInfo] = []
        for top in unique:
            config = load_repo_config(top)
            result.append(
                RepoInfo(
                    source_path=top,
                    source_realpath=top,
                    root_realpath=top.parent,
                    repo_id=slugs[top],
                    project_key=config.get("project_key") or project_key,
                    project_name=config.get("project_name"),
                    project_name_key=config.get("project_name_key"),
                    declared_project_key=config.get("declared_project_key"),
                    default_branch=config.get("default_branch") or "main",
                    urgent_branch=config.get("urgent_branch"),
                )
            )
        return result
    return discover_repos(settings["project_roots"], project_key, int(settings["max_depth"]))


def metadata_path(task_workspace: Path) -> Path:
    return task_workspace / METADATA_FILE


def write_metadata(metadata: dict[str, Any]) -> Path:
    target = metadata_path(Path(metadata["taskWorkspacePath"]))
    target.parent.mkdir(parents=True, exist_ok=True)
    metadata["updatedAt"] = now()
    target.write_text(json.dumps(metadata, indent=2, sort_keys=True) + "\n", encoding="utf8")
    return target


def pepito_dir(task_workspace: Path) -> Path:
    target = task_workspace / ".pepito"
    target.mkdir(parents=True, exist_ok=True)
    return target


def history_path(task_workspace: Path) -> Path:
    return pepito_dir(task_workspace) / "history.jsonl"


def write_history_event(task_workspace: Path, event: dict[str, Any]) -> dict[str, Any]:
    record = {"timestamp": now(), **json_safe(event)}
    with history_path(task_workspace).open("a", encoding="utf8") as handle:
        handle.write(json.dumps(record, sort_keys=True) + "\n")
    return record


def control_path(task_workspace: Path, control_id: str) -> Path:
    target = pepito_dir(task_workspace) / "controls" / f"{control_id}.json"
    target.parent.mkdir(parents=True, exist_ok=True)
    return target


def write_control_record(task_workspace: Path, record: dict[str, Any]) -> dict[str, Any]:
    control_id = str(record.get("id") or op_id())
    enriched = {"id": control_id, "createdAt": now(), **json_safe(record)}
    control_path(task_workspace, control_id).write_text(json.dumps(enriched, indent=2, sort_keys=True) + "\n", encoding="utf8")
    write_history_event(task_workspace, {"type": "control", **enriched})
    return enriched


def result_path(task_workspace: Path) -> Path:
    return pepito_dir(task_workspace) / "result.json"


def json_safe(value: Any) -> Any:
    if isinstance(value, dict):
        return {str(k): json_safe(v) for k, v in value.items()}
    if isinstance(value, list):
        return [json_safe(v) for v in value]
    if isinstance(value, tuple):
        return [json_safe(v) for v in value]
    if isinstance(value, datetime):
        return value.isoformat().replace("+00:00", "Z")
    if isinstance(value, date):
        return value.isoformat()
    return value


def parse_metadata_text(text: str, target: Path) -> dict[str, Any]:
    try:
        parsed = json.loads(text)
    except json.JSONDecodeError as json_exc:
        if yaml is None:
            raise WorkspaceValidationError(f"cannot read workspace metadata {target}: not valid JSON and PyYAML is unavailable: {json_exc}") from json_exc
        try:
            parsed = yaml.safe_load(text)
        except Exception as yaml_exc:
            raise WorkspaceValidationError(f"cannot read workspace metadata {target}: JSON error: {json_exc}; YAML error: {yaml_exc}") from yaml_exc
    except Exception as exc:
        raise WorkspaceValidationError(f"cannot read workspace metadata {target}: {exc}") from exc
    parsed = json_safe(parsed)
    if not isinstance(parsed, dict):
        raise WorkspaceValidationError(f"invalid workspace metadata {target}: expected object")
    return parsed


def read_metadata(task_workspace: Path) -> dict[str, Any]:
    target = metadata_path(task_workspace)
    metadata = parse_metadata_text(target.read_text(encoding="utf8"), target)
    if metadata.get("kind") != METADATA_KIND or metadata.get("schemaVersion") != METADATA_SCHEMA_VERSION:
        raise WorkspaceValidationError(f"invalid workspace metadata schema {target}")
    return metadata


def resolve_metadata(workspace_root: Path, task_id: str) -> tuple[Path, dict[str, Any]]:
    task_id = validate_task_ref(task_id)
    root = workspace_root.resolve()
    exact = (root / task_id).resolve()
    try:
        exact.relative_to(root)
    except ValueError as exc:
        raise WorkspaceValidationError("workspace path escapes workspaceRoot") from exc
    if exact.parent != root:
        raise WorkspaceValidationError("workspace task path must be a direct child of workspaceRoot")
    if metadata_path(exact).exists():
        return exact, read_metadata(exact)
    matches: list[tuple[Path, dict[str, Any]]] = []
    if workspace_root.exists():
        for child in workspace_root.iterdir():
            if child.is_dir() and metadata_path(child).exists():
                try:
                    md = read_metadata(child)
                except WorkspaceError:
                    continue
                if md.get("taskRef") == task_id or str(md.get("taskRef", "")).endswith(f"-{task_id}"):
                    matches.append((child, md))
    if len(matches) == 1:
        return matches[0]
    available = []
    if workspace_root.exists():
        for child in workspace_root.iterdir():
            if child.is_dir() and metadata_path(child).exists():
                available.append(child.name)
    raise WorkspaceValidationError(f"workspace {task_id} not found" + (f". Available: {', '.join(available[:5])}" if available else ""))


def parse_worktrees(stdout: str) -> list[dict[str, str]]:
    entries: list[dict[str, str]] = []
    current: dict[str, str] = {}
    for line in stdout.splitlines():
        if line.startswith("worktree "):
            if current:
                entries.append(current)
            current = {"path": line.removeprefix("worktree ")}
        elif line.startswith("branch "):
            current["branch"] = line.removeprefix("branch refs/heads/").removeprefix("branch ")
    if current:
        entries.append(current)
    return entries


def create_workspace(args: dict[str, Any]) -> dict[str, Any]:
    settings = load_settings(args, require_project_roots=not bool(args.get("repos")))
    if not settings["enabled"]:
        return {"success": False, "error": "workspaces are disabled"}

    task_source = args.get("task_id") or args.get("taskRef") or args.get("task") or os.environ.get("HERMES_KANBAN_TASK")
    if task_source is None:
        task_ref = validate_task_ref(normalize_slug(f"task-{int(time.time())}", "task"))
    else:
        task_ref = validate_task_ref(str(task_source))
    prompt = args.get("prompt")
    prompt_file = args.get("prompt_file")
    if prompt is None and prompt_file:
        prompt = Path(str(prompt_file)).read_text(encoding="utf8")
    project_key = normalize_project_key(args.get("project_key") or args.get("projectKey"))
    repos = repos_from_args(args, settings, project_key)
    if args.get("project_key") is None and args.get("projectKey") is None and repos:
        project_key = repos[0].project_key

    workspace_root = settings["workspace_root"]
    workspace_root.mkdir(parents=True, exist_ok=True)
    task_workspace = workspace_root / task_ref
    reuse = bool(args.get("reuse", args.get("reuseExisting", settings["reuse_existing"])))
    dry_run = bool(args.get("dry_run", args.get("dryRun", False)))
    if reuse and not dry_run and metadata_path(task_workspace).exists():
        existing = read_metadata(task_workspace)
        apply_launch_and_prompt(task_workspace, existing, args, settings, prompt, kind="initial", record_undelivered_prompt=False)
        return {"success": True, "summary": f"Workspace {task_ref} reused with {len(existing.get('repos', []))} repo(s).", "data": existing | {"metadataPath": str(metadata_path(task_workspace)), "reused": True}}
    base_branch_arg = args.get("base_branch") or args.get("baseBranch")
    urgent = bool(args.get("urgent", False))
    branch_base_kind = "explicit" if base_branch_arg else "urgent" if urgent else "default"
    project_match = "explicit-repos" if args.get("repos") else "key" if any(repo.declared_project_key == project_key for repo in repos) else "project-name-fallback"

    planned: list[dict[str, Any]] = []
    for repo in repos:
        base_branch = str(base_branch_arg or (repo.urgent_branch if urgent and repo.urgent_branch else repo.default_branch))
        base = git(repo.source_realpath, ["rev-parse", "--verify", f"{base_branch}^{{commit}}"], timeout=settings["command_timeout"])
        base_commit = base.stdout.strip()
        branch_exists = git(repo.source_realpath, ["show-ref", "--verify", f"refs/heads/{task_ref}"], allow_failure=True, timeout=30).returncode == 0
        worktree_path = task_workspace / repo.repo_id
        worktrees = parse_worktrees(git(repo.source_realpath, ["worktree", "list", "--porcelain"], timeout=30).stdout)
        branch_wt = next((wt for wt in worktrees if wt.get("branch") == task_ref), None)
        if branch_wt and Path(branch_wt["path"]).resolve() != worktree_path.resolve():
            raise WorkspaceConflictError(f"branch {task_ref} is already checked out in unmanaged worktree {branch_wt['path']}")
        path_wt = next((wt for wt in worktrees if Path(wt["path"]).resolve() == worktree_path.resolve()), None)
        if worktree_path.exists() and not path_wt and not reuse:
            raise WorkspaceConflictError(f"planned worktree path already exists: {worktree_path}")
        planned.append({
            "repo": repo,
            "repoId": repo.repo_id,
            "projectKey": repo.project_key,
            "projectName": repo.project_name,
            "projectMatch": "key" if repo.declared_project_key == project_key else "project-name-fallback" if repo.project_name_key == project_key else "explicit-repo",
            "sourcePath": str(repo.source_path),
            "sourceRealpath": str(repo.source_realpath),
            "worktreePath": str(worktree_path),
            "branch": task_ref,
            "baseBranch": base_branch,
            "baseCommit": base_commit,
            "branchAction": "reuse" if branch_exists else "create",
            "worktreeAction": "reuse" if path_wt else "create",
        })

    operation = op_id()
    created_at = now()
    metadata: dict[str, Any] = {
        "schemaVersion": METADATA_SCHEMA_VERSION,
        "kind": METADATA_KIND,
        "taskRef": task_ref,
        "projectKey": project_key,
        "projectResolution": {"requested": project_key, "match": project_match, "source": "explicit-repos" if args.get("repos") else "configured-projectRoots"},
        "status": "draft" if dry_run else "ready",
        "workspaceRoot": str(workspace_root),
        "taskWorkspacePath": str(task_workspace),
        "createdAt": created_at,
        "updatedAt": created_at,
        "branchBaseKind": branch_base_kind,
        "requestedBaseBranch": str(base_branch_arg) if base_branch_arg else None,
        "operation": {"id": operation, "dryRun": dry_run, "reuseExisting": reuse},
        "configDiagnostics": settings.get("config_diagnostics", []),
        "artifacts": {
            "history": str(history_path(task_workspace)),
            "result": str(result_path(task_workspace)),
            "controls": str(pepito_dir(task_workspace) / "controls"),
        },
        "repos": [],
        "tmux": {"enabled": False, "available": shutil.which("tmux") is not None, "fallbackCommands": [f"cd {item['worktreePath']}" for item in planned], "prompts": []},
    }

    if dry_run:
        metadata["repos"] = [{k: v for k, v in item.items() if k != "repo"} | {"status": "planned"} for item in planned]
        return {"success": True, "summary": f"Dry run: {len(planned)} repo(s) planned for {task_ref}.", "data": metadata}

    task_workspace.mkdir(parents=True, exist_ok=True)
    created_items: list[dict[str, Any]] = []
    try:
        for item in planned:
            repo = item.pop("repo")
            branch_created = False
            worktree_created = False
            if item["branchAction"] == "create":
                git(repo.source_realpath, ["branch", item["branch"], item["baseCommit"]], timeout=settings["command_timeout"])
                branch_created = True
            if item["worktreeAction"] == "create":
                git(repo.source_realpath, ["worktree", "add", item["worktreePath"], item["branch"]], timeout=settings["command_timeout"])
                worktree_created = True
            created_items.append({"repo": repo, "item": item, "branchCreated": branch_created, "worktreeCreated": worktree_created})
            metadata["repos"].append(item | {"status": "created" if branch_created or worktree_created else "reused", "branchCreated": branch_created, "worktreeCreated": worktree_created})
            write_metadata(metadata)
    except Exception:
        metadata["status"] = "failed"
        write_metadata(metadata)
        raise

    apply_launch_and_prompt(task_workspace, metadata, args, settings, prompt, kind="initial")
    path = write_metadata(metadata)
    return {"success": True, "summary": f"Workspace {task_ref} ready with {len(metadata['repos'])} repo(s).", "data": metadata | {"metadataPath": str(path)}}


def apply_launch_and_prompt(task_workspace: Path, metadata: dict[str, Any], args: dict[str, Any], settings: dict[str, Any], prompt: Any = None, *, kind: str = "initial", record_undelivered_prompt: bool = True) -> dict[str, Any]:
    config = resolve_config(args)
    intent = launch_intent_for_args(args, config)
    prompt_result = None
    if intent.tmux_requested or intent.launch_pi_requested:
        metadata["tmux"] = launch_runtime(metadata, settings, launch_pi=intent.launch_pi_requested)
    if prompt:
        launch = metadata.get("tmux", {}).get("launch", {})
        can_deliver = intent.launch_pi_requested and metadata.get("tmux", {}).get("available") is True and launch.get("status") in {"launched", "reused"} and not launch.get("diagnostics")
        if can_deliver:
            from .controls import deliver_prompt

            prompt_result = deliver_prompt(task_workspace, metadata, str(prompt), kind, config)
        elif record_undelivered_prompt:
            prompt_entry = record_prompt(metadata, str(prompt), kind)
            metadata.setdefault("tmux", {}).setdefault("prompts", []).append(prompt_entry)
            write_history_event(task_workspace, {"type": "prompt", "kind": kind, "prompt": prompt_entry})
    metadata["updatedAt"] = now()
    write_metadata(metadata)
    return {"intent": intent.to_dict(), "prompt": prompt_result, "metadata": metadata}


def record_prompt(metadata: dict[str, Any], prompt: str, kind: str) -> dict[str, Any]:
    return {
        "id": datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%S") + "-" + secrets.token_hex(2),
        "kind": kind,
        "status": "written",
        "deliveryState": "none",
        "deliveryMethod": "inline",
        "promptText": prompt,
        "createdAt": now(),
        "fallbackCommands": [],
    }


def write_prompt(task_workspace: Path, metadata: dict[str, Any], prompt: str, kind: str) -> dict[str, Any]:
    """Explicit audit/debug prompt file writer; not used by the default inline flow."""
    entry = record_prompt(metadata, prompt, kind)
    prompts_dir = pepito_dir(task_workspace) / "prompts"
    prompts_dir.mkdir(parents=True, exist_ok=True)
    safe_kind = normalize_slug(kind, "prompt")
    target = prompts_dir / f"{entry['id']}-{safe_kind}.md"
    target.write_text(prompt, encoding="utf8")
    entry.update({"deliveryMethod": "artifact", "promptArtifact": str(target)})
    return entry


def launch_runtime(metadata: dict[str, Any], settings: dict[str, Any], launch_pi: bool) -> dict[str, Any]:
    selection = str(settings.get("runtime_selection") or "auto").lower()
    herdr_env = os.environ.get("HERDR_ENV") == "1" or bool(os.environ.get("HERDR_SOCKET_PATH"))
    if selection in {"auto", "herdr"} and herdr_env and shutil.which("herdr"):
        return launch_herdr(metadata, settings, launch_pi)
    if selection == "herdr":
        first_repo = metadata["repos"][0]["worktreePath"] if metadata.get("repos") else metadata["taskWorkspacePath"]
        return {"enabled": True, "runtime": "herdr", "available": False, "sessionName": f"pepito-{metadata['taskRef']}", "launchPi": launch_pi, "fallbackCommands": [f"cd {first_repo}"], "prompts": metadata.get("tmux", {}).get("prompts", []), "launch": {"status": "unavailable", "runtime": "herdr", "cwd": first_repo, "updatedAt": now(), "diagnostics": ["Herdr runtime requested but HERDR_ENV/HERDR_SOCKET_PATH or herdr CLI is unavailable"]}}
    return launch_tmux(metadata, settings, launch_pi)


def tmux_session_name(task_ref: str) -> str:
    return normalize_slug(f"pepito-{task_ref}", "pepito-workspace").replace("/", "-")[:80]


def launch_tmux(metadata: dict[str, Any], settings: dict[str, Any], launch_pi: bool) -> dict[str, Any]:
    tmux_available = shutil.which("tmux") is not None
    pi_bin = settings["pi_bin"]
    pi_available = shutil.which(pi_bin) is not None
    first_repo = metadata["repos"][0]["worktreePath"] if metadata.get("repos") else metadata["taskWorkspacePath"]
    session = tmux_session_name(metadata["taskRef"])
    fallback = [f"cd {first_repo}"]
    if launch_pi:
        fallback.append(pi_bin)
    if not tmux_available:
        return {"enabled": True, "available": False, "sessionName": session, "launchPi": launch_pi, "fallbackCommands": fallback, "prompts": metadata.get("tmux", {}).get("prompts", []), "launch": {"status": "unavailable", "cwd": first_repo, "updatedAt": now(), "diagnostics": ["tmux binary not found"], "fallbackCommands": fallback}}

    has = run(["tmux", "has-session", "-t", session], allow_failure=True, timeout=5)
    created = has.returncode != 0
    if created:
        if launch_pi and pi_available:
            cmd = f"exec {shlex_quote(pi_bin)}"
        else:
            cmd = "exec ${SHELL:-bash}"
        run(["tmux", "new-session", "-d", "-s", session, "-c", first_repo, cmd], allow_failure=False, timeout=10)
    prompts = metadata.get("tmux", {}).get("prompts", [])
    diagnostics = [] if pi_available or not launch_pi else [f"{pi_bin} binary not found; tmux shell opened"]
    return {"enabled": True, "runtime": "tmux", "available": True, "sessionName": session, "created": created, "launchPi": launch_pi, "fallbackCommands": fallback, "prompts": prompts, "launch": {"enabled": True, "requested": True, "status": "launched" if created else "reused", "runtime": "tmux", "launchPi": launch_pi, "cwd": first_repo, "tmuxSessionName": session, "tmuxCreated": created, "updatedAt": now(), "fallbackCommands": fallback, "diagnostics": diagnostics}}


def launch_herdr(metadata: dict[str, Any], settings: dict[str, Any], launch_pi: bool) -> dict[str, Any]:
    pi_bin = settings["pi_bin"]
    pi_available = shutil.which(pi_bin) is not None
    first_repo = metadata["repos"][0]["worktreePath"] if metadata.get("repos") else metadata["taskWorkspacePath"]
    session = tmux_session_name(metadata["taskRef"])
    fallback = [f"cd {first_repo}"]
    if launch_pi:
        fallback.append(pi_bin)
    workspace = run(["herdr", "workspace", "create", "--cwd", first_repo, "--label", session], allow_failure=True, timeout=10)
    if workspace.returncode != 0:
        return {"enabled": True, "runtime": "herdr", "available": False, "sessionName": session, "launchPi": launch_pi, "fallbackCommands": fallback, "prompts": metadata.get("tmux", {}).get("prompts", []), "launch": {"status": "unavailable", "runtime": "herdr", "cwd": first_repo, "updatedAt": now(), "diagnostics": [workspace.stderr or workspace.stdout or "herdr workspace create failed"], "fallbackCommands": fallback}}
    workspace_id = herdr_output_value(workspace.stdout, [("result", "workspace", "workspace_id"), ("result", "root_pane", "workspace_id"), ("workspace", "workspace_id"), ("workspace_id",)]) or session
    tab = run(["herdr", "tab", "create", "--workspace", workspace_id, "--label", "pi"], allow_failure=True, timeout=10)
    tab_id = herdr_output_value(tab.stdout, [("result", "tab", "tab_id"), ("result", "root_pane", "tab_id"), ("tab", "tab_id"), ("tab_id",)]) if tab.returncode == 0 else None
    split_target = herdr_output_value(tab.stdout, [("result", "root_pane", "pane_id"), ("root_pane", "pane_id"), ("pane", "pane_id"), ("pane_id",)]) if tab.returncode == 0 else None
    pane = run(["herdr", "pane", "split", split_target or tab_id or workspace_id, "--direction", "right"], allow_failure=True, timeout=10)
    if pane.returncode == 0 and launch_pi and pi_available:
        pane_id = herdr_output_value(pane.stdout, [("result", "pane", "pane_id"), ("result", "new_pane", "pane_id"), ("pane", "pane_id"), ("new_pane", "pane_id"), ("pane_id",)])
        if pane_id:
            run(["herdr", "pane", "run", pane_id, f"exec {shlex_quote(pi_bin)}"], cwd=Path(first_repo), allow_failure=True, timeout=10)
    prompts = metadata.get("tmux", {}).get("prompts", [])
    diagnostics = [] if pi_available or not launch_pi else [f"{pi_bin} binary not found; Herdr shell opened"]
    if tab.returncode != 0:
        diagnostics.append(tab.stderr or tab.stdout or "herdr tab create failed")
    if pane.returncode != 0:
        diagnostics.append(pane.stderr or pane.stdout or "herdr pane split failed")
    return {"enabled": True, "runtime": "herdr", "available": True, "sessionName": session, "created": True, "launchPi": launch_pi, "fallbackCommands": fallback, "prompts": prompts, "launch": {"enabled": True, "requested": True, "status": "launched", "runtime": "herdr", "launchPi": launch_pi, "cwd": first_repo, "herdrWorkspace": workspace_id, "updatedAt": now(), "fallbackCommands": fallback, "diagnostics": diagnostics}}


def herdr_output_value(stdout: str, paths: list[tuple[str, ...]]) -> str | None:
    text = stdout.strip()
    if not text:
        return None
    if not text.startswith(("{", "[")):
        return first_output_token(text)
    try:
        data = json.loads(text)
    except json.JSONDecodeError:
        return first_output_token(text)
    for path in paths:
        value: Any = data
        for key in path:
            if not isinstance(value, dict) or key not in value:
                value = None
                break
            value = value[key]
        if isinstance(value, str) and value.strip() and not value.startswith("cli:"):
            return value.strip()
    return None


def first_output_token(text: str) -> str | None:
    line = next((line.strip() for line in text.splitlines() if line.strip()), "")
    token = line.split()[0] if line.split() else ""
    return token if token and not token.startswith("cli:") else None


def shlex_quote(value: str) -> str:
    import shlex

    return shlex.quote(value)


def list_workspaces(args: dict[str, Any]) -> dict[str, Any]:
    settings = load_settings(args, require_project_roots=False)
    root = settings["workspace_root"]
    entries = []
    skipped = []
    if root.exists():
        for child in sorted(root.iterdir(), key=lambda p: p.stat().st_mtime if p.exists() else 0, reverse=True):
            if not child.is_dir() or not metadata_path(child).exists():
                continue
            try:
                md = read_metadata(child)
                project_filter = args.get("project_key") or args.get("projectKey")
                if project_filter and md.get("projectKey") != normalize_project_key(project_filter):
                    continue
                if args.get("status") and md.get("status") != args.get("status"):
                    continue
                entries.append(md)
            except Exception as exc:
                skipped.append({"path": str(child), "reason": str(exc)})
    return {"success": True, "data": {"entries": entries, "skipped": skipped[:20], "workspaceRoot": str(root), "configDiagnostics": settings.get("config_diagnostics", [])}}


def state_workspace(args: dict[str, Any]) -> dict[str, Any]:
    settings = load_settings(args, require_project_roots=False)
    task_id = require_task(args)
    task_path, md = resolve_metadata(settings["workspace_root"], task_id)
    repos = []
    for repo in md.get("repos", []):
        repos.append({"repoId": repo.get("repoId"), "worktreeExists": Path(repo.get("worktreePath", "")).exists(), "branch": repo.get("branch")})
    from .runtime_state import build_snapshot
    from .config import resolve_config

    snapshot = build_snapshot(task_path, md, resolve_config(args)).to_dict()
    return {"success": True, "data": {"metadata": md, "taskWorkspacePath": str(task_path), "taskWorkspaceExists": task_path.exists(), "repos": repos, "tmuxAlive": snapshot.get("tmux", {}).get("status") == "alive", "snapshot": snapshot}}


def prompt_command(args: dict[str, Any], kind: str) -> dict[str, Any]:
    prompt = str(args.get("prompt") or "").strip()
    if not prompt:
        raise WorkspaceValidationError("prompt is required")
    from .controls import WorkspaceControlService

    return WorkspaceControlService(args).send(require_task(args), prompt, kind=kind)


def history_workspace(args: dict[str, Any]) -> dict[str, Any]:
    settings = load_settings(args, require_project_roots=False)
    task_path, md = resolve_metadata(settings["workspace_root"], require_task(args))
    prompts = md.get("tmux", {}).get("prompts", [])
    events = []
    path = history_path(task_path)
    if path.exists():
        for line in path.read_text(encoding="utf8").splitlines():
            if line.strip():
                try:
                    events.append(json.loads(line))
                except Exception:
                    events.append({"raw": line})
    limit = int(args.get("limit") or max(len(prompts), len(events)) or 100)
    return {"success": True, "data": {"taskRef": md.get("taskRef"), "prompts": prompts[-limit:], "events": events[-limit:], "historyPath": str(path)}}


def result_workspace(args: dict[str, Any]) -> dict[str, Any]:
    settings = load_settings(args, require_project_roots=False)
    task_path, md = resolve_metadata(settings["workspace_root"], require_task(args))
    result_file = result_path(task_path)
    result = None
    if result_file.exists():
        try:
            result = json.loads(result_file.read_text(encoding="utf8"))
        except Exception as exc:
            result = {"error": str(exc), "path": str(result_file)}
    return {"success": True, "data": {"taskRef": md.get("taskRef"), "status": md.get("status"), "result": result, "resultPath": str(result_file)}}


def stop_workspace(args: dict[str, Any]) -> dict[str, Any]:
    settings = load_settings(args, require_project_roots=False)
    _, md = resolve_metadata(settings["workspace_root"], require_task(args))
    session = md.get("tmux", {}).get("sessionName")
    stopped = False
    if session and shutil.which("tmux"):
        stopped = run(["tmux", "kill-session", "-t", session], allow_failure=True, timeout=10).returncode == 0
    md.setdefault("tmux", {}).setdefault("launch", {})["status"] = "stopped" if stopped else "missing"
    write_history_event(Path(md["taskWorkspacePath"]), {"type": "control", "action": "stop", "status": "stopped" if stopped else "missing", "sessionName": session})
    write_metadata(md)
    return {"success": True, "data": {"taskRef": md.get("taskRef"), "sessionName": session, "stopped": stopped, "action": "stop"}}


def clean_workspace(args: dict[str, Any]) -> dict[str, Any]:
    if args.get("confirm") is not True:
        raise WorkspaceValidationError("clean requires confirm=true")
    settings = load_settings(args, require_project_roots=False)
    task_path, md = resolve_metadata(settings["workspace_root"], require_task(args))
    stop_workspace(args)
    diagnostics = []
    for repo in md.get("repos", []):
        source = Path(repo["sourceRealpath"])
        wt = repo.get("worktreePath")
        branch = repo.get("branch")
        if wt:
            res = git(source, ["worktree", "remove", "--force", wt], allow_failure=True, timeout=120)
            if res.returncode != 0:
                diagnostics.append(f"failed to remove worktree {wt}: {res.stderr or res.stdout}")
        if branch and repo.get("branchCreated"):
            res = git(source, ["branch", "-D", branch], allow_failure=True, timeout=30)
            if res.returncode != 0:
                diagnostics.append(f"failed to delete branch {branch}: {res.stderr or res.stdout}")
    shutil.rmtree(task_path, ignore_errors=True)
    return {"success": not diagnostics, "data": {"removedWorkspacePath": str(task_path), "diagnostics": diagnostics}}


def require_task(args: dict[str, Any]) -> str:
    task_id = args.get("task_id") or args.get("taskRef") or args.get("task")
    if not isinstance(task_id, str) or not task_id.strip():
        raise WorkspaceValidationError("task_id is required")
    return validate_task_ref(task_id)
