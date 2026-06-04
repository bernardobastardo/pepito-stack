import { randomBytes } from "node:crypto";
import { mkdir } from "node:fs/promises";
import { runGit } from "./git.ts";
import { writeWorkspaceMetadata } from "./metadata.ts";
import {
	type CommandExecutor,
	type WorkspaceMetadata,
	type WorkspaceMetadataRepo,
	type WorkspacePlan,
	WorkspaceGitError,
} from "./types.ts";

function now(): string {
	return new Date().toISOString();
}
function opId(): string {
	return `${new Date().toISOString().replace(/[-:.]/g, "").slice(0, 15)}-${randomBytes(3).toString("hex")}`;
}

function metadataFromPlan(
	plan: WorkspacePlan,
	status: WorkspaceMetadata["status"],
	operationId: string,
	repoStatuses?: Map<string, Partial<WorkspaceMetadataRepo>>,
	tmux?: WorkspaceMetadata["tmux"],
): WorkspaceMetadata {
	const timestamp = now();
	return {
		schemaVersion: 1,
		kind: "pepito-workspace",
		taskRef: plan.taskRef,
		projectKey: plan.projectKey,
		status,
		workspaceRoot: plan.workspaceRoot,
		taskWorkspacePath: plan.taskWorkspacePath,
		createdAt: timestamp,
		updatedAt: timestamp,
		branchBaseKind: plan.branchBaseKind,
		requestedBaseBranch: plan.requestedBaseBranch ?? null,
		operation: {
			id: operationId,
			dryRun: plan.dryRun,
			reuseExisting: plan.reuseExisting,
		},
		repos: plan.repos.map((repo) => ({
			repoId: repo.repoId,
			projectKey: repo.projectKey,
			sourcePath: repo.sourcePath,
			sourceRealpath: repo.sourceRealpath,
			worktreePath: repo.worktreePath,
			branch: repo.branch,
			baseBranch: repo.baseBranch,
			baseCommit: repo.baseCommit,
			status: "planned",
			...(repoStatuses?.get(repo.repoId) ?? {}),
		})),
		tmux: tmux ?? {
			enabled: false,
			available: false,
			fallbackCommands: plan.repos.map((repo) => `cd ${repo.worktreePath}`),
		},
	};
}

export async function createWorkspaceTransaction(
	plan: WorkspacePlan,
	exec: CommandExecutor,
	options: { tmux?: WorkspaceMetadata["tmux"] } = {},
): Promise<{
	summary: string;
	details: {
		taskRef: string;
		workspacePath: string;
		metadataPath?: string;
		dryRun: boolean;
		repos: WorkspaceMetadataRepo[];
	};
}> {
	if (plan.dryRun) {
		const metadata = metadataFromPlan(
			plan,
			"draft",
			opId(),
			undefined,
			options.tmux,
		);
		return {
			summary: `Dry run: ${plan.repos.length} repo(s) planned for ${plan.taskRef}.`,
			details: {
				taskRef: plan.taskRef,
				workspacePath: plan.taskWorkspacePath,
				dryRun: true,
				repos: metadata.repos,
			},
		};
	}
	const operationId = opId();
	const states = new Map<string, Partial<WorkspaceMetadataRepo>>();
	const created: Array<{
		repoId: string;
		sourceRealpath: string;
		branch: string;
		worktreePath: string;
		branchCreated: boolean;
		worktreeCreated: boolean;
	}> = [];
	await mkdir(plan.taskWorkspacePath, { recursive: true });
	let metadataPath = await writeWorkspaceMetadata(
		metadataFromPlan(plan, "draft", operationId, states, options.tmux),
	);
	try {
		for (const repo of plan.repos) {
			let branchCreated = false;
			let worktreeCreated = false;
			if (repo.branchAction === "create") {
				await runGit(exec, repo.sourceRealpath, [
					"branch",
					repo.branch,
					repo.baseCommit,
				]);
				branchCreated = true;
			}
			if (repo.worktreeAction === "create") {
				await runGit(exec, repo.sourceRealpath, [
					"worktree",
					"add",
					repo.worktreePath,
					repo.branch,
				]);
				worktreeCreated = true;
			}
			created.push({
				repoId: repo.repoId,
				sourceRealpath: repo.sourceRealpath,
				branch: repo.branch,
				worktreePath: repo.worktreePath,
				branchCreated,
				worktreeCreated,
			});
			states.set(repo.repoId, {
				status: branchCreated || worktreeCreated ? "created" : "reused",
				branchCreated,
				worktreeCreated,
				rollback: {
					removeWorktree: worktreeCreated,
					deleteBranch: branchCreated,
					completed: false,
				},
			});
			metadataPath = await writeWorkspaceMetadata(
				metadataFromPlan(plan, "draft", operationId, states, options.tmux),
			);
		}
		metadataPath = await writeWorkspaceMetadata(
			metadataFromPlan(plan, "ready", operationId, states, options.tmux),
		);
		return {
			summary: `Workspace ${plan.taskRef} ready with ${plan.repos.length} repo(s).`,
			details: {
				taskRef: plan.taskRef,
				workspacePath: plan.taskWorkspacePath,
				metadataPath,
				dryRun: false,
				repos: metadataFromPlan(
					plan,
					"ready",
					operationId,
					states,
					options.tmux,
				).repos,
			},
		};
	} catch (error) {
		for (const item of created.reverse()) {
			const state = states.get(item.repoId) ?? {};
			const diagnostics = [...(state.diagnostics ?? [])];
			let worktreeRemoved = !item.worktreeCreated;
			if (item.worktreeCreated) {
				const remove = await runGit(
					exec,
					item.sourceRealpath,
					["worktree", "remove", "--force", item.worktreePath],
					{ allowFailure: true },
				);
				worktreeRemoved = remove.exitCode === 0;
				if (!worktreeRemoved)
					diagnostics.push(
						`Failed to remove worktree ${item.worktreePath}: ${remove.stderr || remove.stdout || `exit ${remove.exitCode}`}`,
					);
			}
			let branchDeleted = !item.branchCreated;
			if (item.branchCreated) {
				const worktrees = await runGit(
					exec,
					item.sourceRealpath,
					["worktree", "list", "--porcelain"],
					{ allowFailure: true },
				);
				if (
					worktrees.exitCode === 0 &&
					worktrees.stdout.includes(`branch refs/heads/${item.branch}`)
				) {
					diagnostics.push(
						`Branch ${item.branch} is still checked out; skipping unsafe branch deletion`,
					);
				} else if (worktreeRemoved) {
					const deleted = await runGit(
						exec,
						item.sourceRealpath,
						["branch", "-D", item.branch],
						{ allowFailure: true },
					);
					branchDeleted = deleted.exitCode === 0;
					if (!branchDeleted)
						diagnostics.push(
							`Failed to delete branch ${item.branch}: ${deleted.stderr || deleted.stdout || `exit ${deleted.exitCode}`}`,
						);
				} else {
					diagnostics.push(
						`Skipping branch deletion for ${item.branch} because worktree cleanup failed`,
					);
				}
			}
			states.set(item.repoId, {
				...state,
				status: diagnostics.length ? "failed" : "rolled-back",
				diagnostics,
				rollback: {
					removeWorktree: item.worktreeCreated,
					deleteBranch: item.branchCreated,
					completed: diagnostics.length === 0,
				},
			});
		}
		const rollbackFailed = Array.from(states.values()).some(
			(state) => state.status === "failed",
		);
		await writeWorkspaceMetadata(
			metadataFromPlan(
				plan,
				rollbackFailed ? "failed" : "rolled-back",
				operationId,
				states,
				options.tmux,
			),
		);
		throw new WorkspaceGitError(
			error instanceof Error ? error.message : String(error),
		);
	}
}
