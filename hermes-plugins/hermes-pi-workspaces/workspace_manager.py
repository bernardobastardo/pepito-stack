"""Native Hermes-side workspace manager for the hermes-pi-workspaces plugin.

This module ports the core responsibilities that used to live in the Pi
`pepito-workspaces` extension into a Hermes plugin: repo discovery, branch and
worktree creation/reuse, workspace metadata, prompt artifacts, optional tmux/Pi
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

METADATA_FILE = ".pepito-workspace.yaml"
METADATA_KIND = "pepito-workspace"
METADATA_SCHEMA_VERSION = 1
DEFAULT_WORKSPACE_ROOT = "~/pepito/workspaces"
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


def load_settings(args: dict[str, Any], require_project_roots: bool = False) -> dict[str, Any]:
    def read_settings_file(path: Path) -> dict[str, Any]:
        try:
            parsed = json.loads(path.read_text(encoding="utf8"))
        except Exception:
            return {}
        config = (((parsed.get("vstack") or {}).get("extensionManager") or {}).get("config") or {})
        merged: dict[str, Any] = {}
        for key in ("pepito-agent", "@pepito/pepito-workspaces", "pepito-workspaces"):
            if isinstance(config.get(key), dict):
                merged.update(config[key])
        return merged

    cwd = expand_path(args.get("cwd") or os.environ.get("HERMES_KANBAN_WORKSPACE") or os.getcwd())
    pi_settings = expand_path(os.environ.get("PI_CODING_AGENT_DIR", "~/.pi/agent")) / "settings.json"
    project_settings = _project_settings_path(cwd)
    merged: dict[str, Any] = {}
    merged.update(read_settings_file(pi_settings))
    merged.update(read_settings_file(project_settings))
    merged.update({k: v for k, v in args.items() if v is not None})

    workspace_root = expand_path(str(merged.get("workspace_root") or merged.get("workspaceRoot") or DEFAULT_WORKSPACE_ROOT))
    roots_raw = merged.get("project_roots") or merged.get("projectRoots") or []
    if isinstance(roots_raw, str):
        roots = [roots_raw]
    elif isinstance(roots_raw, list):
        roots = [x for x in roots_raw if isinstance(x, str) and x.strip()]
    else:
        roots = []
    project_roots = [expand_path(x) for x in roots]
    if require_project_roots and not project_roots and not merged.get("repos"):
        raise WorkspaceValidationError("project_roots/projectRoots must contain at least one directory when repos are not passed")

    return {
        "enabled": bool(merged.get("workspacesEnabled", merged.get("enabled", True))),
        "workspace_root": workspace_root,
        "project_roots": project_roots,
        "reuse_existing": bool(merged.get("reuse", merged.get("reuseExisting", True))),
        "tmux_enabled": bool(merged.get("tmux", merged.get("tmuxEnabled", True))),
        "launch_pi": bool(merged.get("launch_pi", merged.get("launchPi", False))),
        "pi_bin": str(merged.get("pi_bin") or merged.get("piBin") or os.environ.get("PI_BIN") or "pi"),
        "max_depth": int(merged.get("max_depth", merged.get("maxDiscoveryDepth", 6))),
        "command_timeout": int(merged.get("timeout", merged.get("commandTimeoutMs", 120000))) // 1000 if int(merged.get("timeout", merged.get("commandTimeoutMs", 120000))) > 1000 else int(merged.get("timeout", 120)),
    }


def _project_settings_path(cwd: Path) -> Path:
    current = cwd
    while True:
        candidate = current / ".pi" / "settings.json"
        if candidate.exists() or (current / ".git").exists() or (current / ".pi").exists():
            return candidate
        if current.parent == current:
            return cwd / ".pi" / "settings.json"
        current = current.parent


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
    key = project.get("key") or project.get("name") or repo.name
    return {
        "project_key": normalize_project_key(str(key)),
        "project_name": str(project.get("name")) if project.get("name") else None,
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
            for entry in entries:
                if entry.is_dir() and entry.name not in IGNORED_DIRS and not entry.name.startswith("."):
                    queue.append((entry, depth + 1))

    unique_paths = sorted({top for _, _, top in candidates})
    slugs = repo_slug_map(unique_paths)
    repos: list[RepoInfo] = []
    for root, source, top in candidates:
        config = load_repo_config(top)
        if not config or config["project_key"] != project_key:
            continue
        repos.append(RepoInfo(source, top, root, slugs[top], config["project_key"], config["project_name"], config["default_branch"], config["urgent_branch"]))
    if not repos:
        raise WorkspaceValidationError(f"no matching repos found for project {project_key}")
    return sorted(repos, key=lambda r: r.repo_id)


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
    exact = workspace_root / task_id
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

    task_id = str(args.get("task_id") or args.get("task") or os.environ.get("HERMES_KANBAN_TASK") or f"task-{int(time.time())}")
    task_ref = normalize_slug(task_id, "task")
    prompt = args.get("prompt")
    prompt_file = args.get("prompt_file")
    if prompt is None and prompt_file:
        prompt = Path(str(prompt_file)).read_text(encoding="utf8")
    project_key = normalize_project_key(args.get("project_key") or args.get("projectKey"))
    repos = repos_from_args(args, settings, project_key)
    if args.get("project_key") is None and repos:
        project_key = repos[0].project_key

    workspace_root = settings["workspace_root"]
    workspace_root.mkdir(parents=True, exist_ok=True)
    task_workspace = workspace_root / task_ref
    reuse = bool(args.get("reuse", settings["reuse_existing"]))
    dry_run = bool(args.get("dry_run", args.get("dryRun", False)))
    base_branch_arg = args.get("base_branch") or args.get("baseBranch")
    urgent = bool(args.get("urgent", False))
    branch_base_kind = "explicit" if base_branch_arg else "urgent" if urgent else "default"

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
        "status": "draft" if dry_run else "ready",
        "workspaceRoot": str(workspace_root),
        "taskWorkspacePath": str(task_workspace),
        "createdAt": created_at,
        "updatedAt": created_at,
        "branchBaseKind": branch_base_kind,
        "requestedBaseBranch": str(base_branch_arg) if base_branch_arg else None,
        "operation": {"id": operation, "dryRun": dry_run, "reuseExisting": reuse},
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

    if prompt:
        prompt_entry = write_prompt(task_workspace, metadata, str(prompt), "initial")
        metadata["tmux"]["prompts"].append(prompt_entry)

    tmux_requested = bool(args.get("tmux", settings["tmux_enabled"]))
    launch_pi_requested = bool(args.get("launch_pi", args.get("launchPi", settings["launch_pi"])))
    if tmux_requested or launch_pi_requested:
        metadata["tmux"] = launch_tmux(metadata, settings, launch_pi=launch_pi_requested, prompt=prompt)

    path = write_metadata(metadata)
    return {"success": True, "summary": f"Workspace {task_ref} ready with {len(metadata['repos'])} repo(s).", "data": metadata | {"metadataPath": str(path)}}


def write_prompt(task_workspace: Path, metadata: dict[str, Any], prompt: str, kind: str) -> dict[str, Any]:
    prompts_dir = task_workspace / ".pepito" / "prompts"
    prompts_dir.mkdir(parents=True, exist_ok=True)
    prompt_id = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%S") + "-" + secrets.token_hex(2)
    target = prompts_dir / f"{prompt_id}-{kind}.md"
    target.write_text(prompt, encoding="utf8")
    return {
        "id": prompt_id,
        "kind": "follow-up" if kind != "initial" else "initial",
        "status": "written",
        "deliveryState": "none",
        "deliveryMethod": "artifact",
        "promptArtifact": str(target),
        "createdAt": now(),
        "fallbackCommands": [],
    }


def tmux_session_name(task_ref: str) -> str:
    return normalize_slug(f"pepito-{task_ref}", "pepito-workspace").replace("/", "-")[:80]


def launch_tmux(metadata: dict[str, Any], settings: dict[str, Any], launch_pi: bool, prompt: Any = None) -> dict[str, Any]:
    tmux_available = shutil.which("tmux") is not None
    pi_bin = settings["pi_bin"]
    pi_available = shutil.which(pi_bin) is not None
    first_repo = metadata["repos"][0]["worktreePath"] if metadata.get("repos") else metadata["taskWorkspacePath"]
    session = tmux_session_name(metadata["taskRef"])
    fallback = [f"cd {first_repo}"]
    if prompt:
        latest = metadata.get("tmux", {}).get("prompts", [])[-1]
        fallback.append(f"{pi_bin} @{latest['promptArtifact']}")
    if not tmux_available:
        return {"enabled": True, "available": False, "sessionName": session, "launchPi": launch_pi, "fallbackCommands": fallback, "prompts": metadata.get("tmux", {}).get("prompts", []), "launch": {"status": "unavailable", "cwd": first_repo, "updatedAt": now(), "diagnostics": ["tmux binary not found"], "fallbackCommands": fallback}}

    has = run(["tmux", "has-session", "-t", session], allow_failure=True, timeout=5)
    created = has.returncode != 0
    if created:
        if launch_pi and pi_available and prompt:
            latest = metadata.get("tmux", {}).get("prompts", [])[-1]
            cmd = f"exec {shlex_quote(pi_bin)} @{shlex_quote(latest['promptArtifact'])}"
        elif launch_pi and pi_available:
            cmd = f"exec {shlex_quote(pi_bin)}"
        else:
            cmd = "exec ${SHELL:-bash}"
        run(["tmux", "new-session", "-d", "-s", session, "-c", first_repo, cmd], allow_failure=False, timeout=10)
    elif prompt:
        latest = metadata.get("tmux", {}).get("prompts", [])[-1]
        run(["tmux", "send-keys", "-t", session, f"@{latest['promptArtifact']}", "Enter"], allow_failure=True, timeout=5)
    prompts = metadata.get("tmux", {}).get("prompts", [])
    if prompt and prompts:
        prompts[-1] = prompts[-1] | {"status": "sent", "deliveryState": "sent", "deliveryMethod": "initial-cli" if created else "manual", "sentAt": now(), "fallbackCommands": fallback}
    return {"enabled": True, "available": True, "sessionName": session, "created": created, "launchPi": launch_pi, "fallbackCommands": fallback, "prompts": prompts, "launch": {"enabled": True, "requested": True, "status": "launched" if created else "reused", "launchPi": launch_pi, "cwd": first_repo, "tmuxSessionName": session, "tmuxCreated": created, "updatedAt": now(), "fallbackCommands": fallback, "diagnostics": [] if pi_available or not launch_pi else [f"{pi_bin} binary not found; tmux shell opened"]}}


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
                if args.get("project_key") and md.get("projectKey") != normalize_project_key(args.get("project_key")):
                    continue
                if args.get("status") and md.get("status") != args.get("status"):
                    continue
                entries.append(md)
            except Exception as exc:
                skipped.append({"path": str(child), "reason": str(exc)})
    return {"success": True, "data": {"entries": entries, "skipped": skipped[:20], "workspaceRoot": str(root)}}


def state_workspace(args: dict[str, Any]) -> dict[str, Any]:
    settings = load_settings(args, require_project_roots=False)
    task_id = require_task(args)
    task_path, md = resolve_metadata(settings["workspace_root"], task_id)
    repos = []
    for repo in md.get("repos", []):
        repos.append({"repoId": repo.get("repoId"), "worktreeExists": Path(repo.get("worktreePath", "")).exists(), "branch": repo.get("branch")})
    session = md.get("tmux", {}).get("sessionName")
    tmux_alive = None
    if session and shutil.which("tmux"):
        tmux_alive = run(["tmux", "has-session", "-t", session], allow_failure=True, timeout=5).returncode == 0
    return {"success": True, "data": {"metadata": md, "taskWorkspacePath": str(task_path), "taskWorkspaceExists": task_path.exists(), "repos": repos, "tmuxAlive": tmux_alive}}


def prompt_command(args: dict[str, Any], kind: str) -> dict[str, Any]:
    settings = load_settings(args, require_project_roots=False)
    task_path, md = resolve_metadata(settings["workspace_root"], require_task(args))
    prompt = str(args.get("prompt") or "").strip()
    if not prompt:
        raise WorkspaceValidationError("prompt is required")
    entry = write_prompt(task_path, md, prompt, "follow-up")
    prompts = md.setdefault("tmux", {}).setdefault("prompts", [])
    prompts.append(entry)
    session = md.get("tmux", {}).get("sessionName")
    delivered = False
    diagnostics = []
    if session and shutil.which("tmux"):
        result = run(["tmux", "send-keys", "-t", session, f"@{entry['promptArtifact']}", "Enter"], allow_failure=True, timeout=5)
        delivered = result.returncode == 0
        if not delivered:
            diagnostics.append(result.stderr or result.stdout or f"tmux exit {result.returncode}")
    elif args.get("allow_tmux_fallback") is True:
        diagnostics.append("no tmux session recorded")
    entry.update({"status": "sent" if delivered else "manual-fallback", "deliveryState": "sent" if delivered else "manual-action-required", "deliveryMethod": "manual", "sentAt": now() if delivered else None, "diagnostics": diagnostics, "fallbackCommands": [f"tmux send-keys -t {session} @{entry['promptArtifact']} Enter" if session else f"cd {task_path} && pi @{entry['promptArtifact']}"]})
    md["updatedAt"] = now()
    write_metadata(md)
    return {"success": delivered or True, "data": {"prompt": entry, "delivered": delivered, "metadata": md}, "summary": f"{kind} prompt {'delivered' if delivered else 'written for manual delivery'} for {md['taskRef']}"}


def history_workspace(args: dict[str, Any]) -> dict[str, Any]:
    settings = load_settings(args, require_project_roots=False)
    _, md = resolve_metadata(settings["workspace_root"], require_task(args))
    prompts = md.get("tmux", {}).get("prompts", [])
    limit = int(args.get("limit") or len(prompts) or 100)
    return {"success": True, "data": {"taskRef": md.get("taskRef"), "prompts": prompts[-limit:]}}


def result_workspace(args: dict[str, Any]) -> dict[str, Any]:
    settings = load_settings(args, require_project_roots=False)
    task_path, md = resolve_metadata(settings["workspace_root"], require_task(args))
    result_file = task_path / ".pepito" / "result.json"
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
    write_metadata(md)
    return {"success": True, "data": {"taskRef": md.get("taskRef"), "sessionName": session, "stopped": stopped}}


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
    return task_id.strip()
