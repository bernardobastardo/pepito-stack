import * as fsp from "node:fs/promises";
import { normalizePromptDeliveryState } from "./bridge.ts";
import { latestPrompt, scanWorkspaceMetadata } from "./metadata.ts";
import { shellQuote } from "./pi-launch.ts";
import { inspectWorkspaceTmuxSession, openWorkspaceFallbacks } from "./tmux.ts";
import type {
	CommandExecutor,
	WorkspaceDashboardDisplayMode,
	WorkspaceMetadata,
	WorkspaceSettings,
} from "./types.ts";

export type WorkspaceLaunchDisplayState =
	| "none"
	| "running"
	| "missing"
	| "unverified"
	| "manual-fallback"
	| "unavailable"
	| "failed";
export type WorkspaceAttentionState = "ok" | "attention" | "stale" | "failed";

export interface WorkspaceDashboardItem {
	taskRef: string;
	projectKey: string;
	workspaceStatus: WorkspaceMetadata["status"];
	launchState: WorkspaceLaunchDisplayState;
	attention: WorkspaceAttentionState;
	taskWorkspacePath: string;
	updatedAt: string;
	createdAt: string;
	repoCount: number;
	missingWorktreeCount?: number;
	tmuxSessionName?: string;
	launchCwd?: string;
	latestPrompt?: {
		id: string;
		kind: "initial" | "follow-up";
		status: string;
		createdAt: string;
	};
	fallbackCommands: string[];
	diagnostics: string[];
}

export interface WorkspaceDashboardSnapshot {
	refreshedAt?: string;
	workspaceRoot: string;
	items: Record<string, WorkspaceDashboardItem>;
	skipped: Array<{ path: string; reason: string }>;
	diagnostics: string[];
}

export interface WorkspaceDashboardState {
	visible: boolean;
	mode: WorkspaceDashboardDisplayMode;
	lastVisibleMode?: WorkspaceDashboardDisplayMode;
	hiddenByUser?: boolean;
	autoShownThisSession?: boolean;
	snapshot: WorkspaceDashboardSnapshot;
}

async function exists(target: string): Promise<boolean> {
	try {
		await fsp.access(target);
		return true;
	} catch {
		return false;
	}
}

function baseLaunchState(
	metadata: WorkspaceMetadata,
): WorkspaceLaunchDisplayState {
	const prompt = latestPrompt(metadata);
	const promptState = normalizePromptDeliveryState(prompt);
	if (promptState === "manual-action-required" || promptState === "failed")
		return promptState === "failed" ? "failed" : "manual-fallback";
	const launch = metadata.tmux?.launch;
	if (!metadata.tmux && !launch) return "none";
	if (launch?.status === "failed") return "failed";
	if (launch?.status === "unavailable") return "unavailable";
	if (launch?.status === "unverified") return "unverified";
	return launch?.tmuxSessionName || metadata.tmux?.sessionName
		? "unverified"
		: "none";
}

function attentionFor(
	metadata: WorkspaceMetadata,
	launchState: WorkspaceLaunchDisplayState,
): WorkspaceAttentionState {
	const promptState = normalizePromptDeliveryState(latestPrompt(metadata));
	if (
		metadata.status === "failed" ||
		metadata.status === "rolled-back" ||
		launchState === "failed"
	)
		return "failed";
	if (
		launchState === "missing" ||
		launchState === "unverified" ||
		launchState === "manual-fallback" ||
		launchState === "unavailable" ||
		promptState === "waiting-confirmation"
	)
		return "stale";
	return "ok";
}

function fallbackCommands(metadata: WorkspaceMetadata): string[] {
	const commands = new Set<string>();
	commands.add(`cd ${shellQuote(metadata.taskWorkspacePath)}`);
	for (const command of metadata.tmux?.fallbackCommands ?? [])
		commands.add(command);
	for (const command of metadata.tmux?.launch?.fallbackCommands ?? [])
		commands.add(command);
	for (const command of latestPrompt(metadata)?.fallbackCommands ?? [])
		commands.add(command);
	try {
		for (const command of openWorkspaceFallbacks(metadata))
			commands.add(command);
	} catch {
		// Repo selection ambiguity should not prevent dashboard state.
	}
	return [...commands];
}

export async function itemFromMetadata(options: {
	metadata: WorkspaceMetadata;
	launchState?: WorkspaceLaunchDisplayState;
	diagnostics?: string[];
}): Promise<WorkspaceDashboardItem> {
	const prompt = latestPrompt(options.metadata);
	const missingWorktreeCount = (
		await Promise.all(
			options.metadata.repos.map((repo) => exists(repo.worktreePath)),
		)
	).filter((present) => !present).length;
	const launchState = options.launchState ?? baseLaunchState(options.metadata);
	return {
		taskRef: options.metadata.taskRef,
		projectKey: options.metadata.projectKey,
		workspaceStatus: options.metadata.status,
		launchState,
		attention: attentionFor(options.metadata, launchState),
		taskWorkspacePath: options.metadata.taskWorkspacePath,
		updatedAt: options.metadata.updatedAt,
		createdAt: options.metadata.createdAt,
		repoCount: options.metadata.repos.length,
		missingWorktreeCount,
		tmuxSessionName:
			options.metadata.tmux?.launch?.tmuxSessionName ??
			options.metadata.tmux?.sessionName ??
			undefined,
		launchCwd: options.metadata.tmux?.launch?.cwd,
		latestPrompt: prompt
			? {
					id: prompt.id,
					kind: prompt.kind,
					status: normalizePromptDeliveryState(prompt),
					createdAt: prompt.createdAt,
				}
			: undefined,
		fallbackCommands: fallbackCommands(options.metadata),
		diagnostics: options.diagnostics ?? [],
	};
}

export function sortWorkspaceDashboardItems(
	items: WorkspaceDashboardItem[],
): WorkspaceDashboardItem[] {
	const rank = (item: WorkspaceDashboardItem) => {
		if (item.attention === "failed") return 0;
		if (
			item.launchState === "missing" ||
			item.launchState === "unverified" ||
			item.launchState === "manual-fallback"
		)
			return 1;
		if (item.launchState === "running") return 2;
		return 3;
	};
	return [...items].sort(
		(a, b) =>
			rank(a) - rank(b) ||
			b.updatedAt.localeCompare(a.updatedAt) ||
			a.taskRef.localeCompare(b.taskRef),
	);
}

export async function refreshWorkspaceDashboard(options: {
	workspaceRoot: string;
	settings: WorkspaceSettings;
	exec?: CommandExecutor;
	projectKey?: string;
}): Promise<WorkspaceDashboardSnapshot> {
	const scanned = await scanWorkspaceMetadata(
		options.workspaceRoot,
		options.projectKey,
	);
	const diagnostics: string[] = [];
	const items: Record<string, WorkspaceDashboardItem> = {};
	for (const metadata of scanned.entries) {
		let launchState = baseLaunchState(metadata);
		const sessionName =
			metadata.tmux?.launch?.tmuxSessionName ??
			metadata.tmux?.sessionName ??
			undefined;
		if (
			options.settings.workspaceDashboardRefreshTmux &&
			options.exec &&
			sessionName
		) {
			try {
				const inspected = await inspectWorkspaceTmuxSession({
					sessionName,
					expectedCwd: metadata.taskWorkspacePath,
					exec: options.exec,
				});
				launchState = inspected.exists
					? inspected.verified
						? "running"
						: "unverified"
					: "missing";
			} catch (error) {
				launchState = "unavailable";
				diagnostics.push(
					error instanceof Error ? error.message : String(error),
				);
			}
		}
		const item = await itemFromMetadata({ metadata, launchState, diagnostics });
		items[item.taskRef] = item;
	}
	return {
		refreshedAt: new Date().toISOString(),
		workspaceRoot: options.workspaceRoot,
		items,
		skipped: scanned.skipped,
		diagnostics,
	};
}

export function summarizeDashboardSnapshot(
	snapshot: WorkspaceDashboardSnapshot,
): string {
	const items = Object.values(snapshot.items);
	const attention = items.filter((item) => item.attention !== "ok").length;
	const running = items.filter((item) => item.launchState === "running").length;
	const missing = items.filter(
		(item) =>
			item.launchState === "missing" || item.launchState === "unverified",
	).length;
	return `workspace dashboard: known=${items.length} skipped=${snapshot.skipped.length} attention=${attention} running=${running} missing=${missing}`;
}

export function formatWorkspaceInspectText(
	item: WorkspaceDashboardItem,
): string {
	return [
		`workspace: ${item.taskRef}`,
		`project: ${item.projectKey}`,
		`status: ${item.workspaceStatus}`,
		`path: ${item.taskWorkspacePath}`,
		`repos: ${item.repoCount}${item.missingWorktreeCount ? ` (${item.missingWorktreeCount} missing)` : ""}`,
		`launch: ${item.launchState}${item.tmuxSessionName ? ` ${item.tmuxSessionName}` : ""}${item.launchCwd ? ` cwd=${item.launchCwd}` : ""}`,
		item.latestPrompt
			? `prompt: ${item.latestPrompt.status} ${item.latestPrompt.id}`
			: "prompt: none",
		...item.fallbackCommands.map((command) => `fallback: ${command}`),
		...item.diagnostics.map((diagnostic) => `diagnostic: ${diagnostic}`),
	].join("\n");
}
