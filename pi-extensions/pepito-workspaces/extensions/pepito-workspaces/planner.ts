import * as fsp from "node:fs/promises";
import * as path from "node:path";
import { parseWorktreeList, runGit } from "./git.ts";
import {
	readWorkspaceMetadata,
	validateMetadataCompatibility,
} from "./metadata.ts";
import { resolveBaseBranch } from "./repo-config.ts";
import {
	type CommandExecutor,
	type DiscoveredRepo,
	type WorkspacePlan,
	WorkspaceConflictError,
	WorkspaceValidationError,
} from "./types.ts";

async function pathExists(target: string): Promise<boolean> {
	try {
		await fsp.access(target);
		return true;
	} catch {
		return false;
	}
}

export async function createWorkspacePlan(options: {
	projectKey: string;
	taskRef: string;
	workspaceRoot: string;
	taskWorkspacePath: string;
	repos: DiscoveredRepo[];
	urgent?: boolean;
	explicitBaseBranch?: string;
	reuseExisting: boolean;
	dryRun: boolean;
	exec: CommandExecutor;
	commandTimeoutMs?: number;
	maxCommandOutputBytes?: number;
}): Promise<WorkspacePlan> {
	if (options.repos.length === 0)
		throw new WorkspaceValidationError(
			`No matching repos found for project ${options.projectKey}`,
		);
	const existingMetadataPath = path.join(
		options.taskWorkspacePath,
		".pepito-workspace.yaml",
	);
	if (await pathExists(existingMetadataPath)) {
		if (!options.reuseExisting)
			throw new WorkspaceConflictError(
				`Workspace ${options.taskWorkspacePath} already exists and reuse disabled`,
			);
		const metadata = await readWorkspaceMetadata(options.taskWorkspacePath);
		validateMetadataCompatibility(metadata, {
			projectKey: options.projectKey,
			taskRef: options.taskRef,
			repos: options.repos.map((repo) => ({
				sourceRealpath: repo.sourceRealpath,
				worktreePath: path.join(options.taskWorkspacePath, repo.repoId),
			})),
		});
	}
	const branchBaseKind = options.explicitBaseBranch
		? "explicit"
		: options.urgent
			? "urgent"
			: "default";
	const repos = [];
	for (const repo of [...options.repos].sort((a, b) =>
		a.repoId.localeCompare(b.repoId),
	)) {
		const baseBranch = resolveBaseBranch(repo, {
			urgent: options.urgent,
			explicitBaseBranch: options.explicitBaseBranch,
		});
		const base = await runGit(
			options.exec,
			repo.sourceRealpath,
			["rev-parse", "--verify", `${baseBranch}^{commit}`],
			{
				allowFailure: false,
				timeoutMs: options.commandTimeoutMs,
				maxOutputBytes: options.maxCommandOutputBytes,
			},
		);
		const baseCommit = base.stdout.trim();
		const branchResult = await runGit(
			options.exec,
			repo.sourceRealpath,
			["show-ref", "--verify", `refs/heads/${options.taskRef}`],
			{ allowFailure: true, timeoutMs: options.commandTimeoutMs },
		);
		const branchExists = branchResult.exitCode === 0;
		const worktreeResult = await runGit(
			options.exec,
			repo.sourceRealpath,
			["worktree", "list", "--porcelain"],
			{ allowFailure: false, timeoutMs: options.commandTimeoutMs },
		);
		const worktreePath = path.join(options.taskWorkspacePath, repo.repoId);
		const worktrees = parseWorktreeList(worktreeResult.stdout);
		const branchWorktree = worktrees.find(
			(entry) => entry.branch === options.taskRef,
		);
		if (
			branchWorktree &&
			path.resolve(branchWorktree.path) !== path.resolve(worktreePath)
		)
			throw new WorkspaceConflictError(
				`Branch ${options.taskRef} is already checked out in unmanaged worktree ${branchWorktree.path}`,
			);
		const plannedWorktree = worktrees.find(
			(entry) => path.resolve(entry.path) === path.resolve(worktreePath),
		);
		if (!plannedWorktree && (await pathExists(worktreePath)))
			throw new WorkspaceConflictError(
				`Planned worktree path already exists and is not managed by git: ${worktreePath}`,
			);
		if (plannedWorktree && plannedWorktree.branch !== options.taskRef)
			throw new WorkspaceConflictError(
				`Planned worktree path is used by branch ${plannedWorktree.branch ?? "unknown"}`,
			);
		repos.push({
			...repo,
			worktreePath,
			branch: options.taskRef,
			baseBranch,
			baseCommit,
			branchExists,
			worktreeExists: Boolean(plannedWorktree),
			branchAction: branchExists ? ("reuse" as const) : ("create" as const),
			worktreeAction: plannedWorktree
				? ("reuse" as const)
				: ("create" as const),
		});
	}
	return {
		projectKey: options.projectKey,
		taskRef: options.taskRef,
		workspaceRoot: options.workspaceRoot,
		taskWorkspacePath: options.taskWorkspacePath,
		branchBaseKind,
		requestedBaseBranch: options.explicitBaseBranch,
		reuseExisting: options.reuseExisting,
		dryRun: options.dryRun,
		repos,
	};
}
