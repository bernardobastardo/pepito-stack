import * as fsp from "node:fs/promises";
import * as path from "node:path";
import { normalizePromptDeliveryState } from "./bridge.ts";
import { normalizeProjectKey } from "./names.ts";
import {
	METADATA_FILE,
	METADATA_KIND,
	METADATA_SCHEMA_VERSION,
	type WorkspaceMetadata,
	WorkspaceConflictError,
	WorkspaceValidationError,
} from "./types.ts";
import { parseYaml, stringifyYaml } from "./yaml.ts";

function metadataPath(taskWorkspacePath: string): string {
	return path.join(taskWorkspacePath, METADATA_FILE);
}

export async function writeWorkspaceMetadata(
	metadata: WorkspaceMetadata,
): Promise<string> {
	await fsp.mkdir(metadata.taskWorkspacePath, { recursive: true });
	const target = metadataPath(metadata.taskWorkspacePath);
	await fsp.writeFile(target, stringifyYaml(metadata), "utf8");
	return target;
}

export async function readWorkspaceMetadata(
	taskWorkspacePath: string,
): Promise<WorkspaceMetadata> {
	const target = metadataPath(taskWorkspacePath);
	let parsed: unknown;
	try {
		parsed = parseYaml(await fsp.readFile(target, "utf8"), target);
	} catch (error) {
		throw new WorkspaceValidationError(
			`Cannot read workspace metadata ${target}: ${error instanceof Error ? error.message : String(error)}`,
		);
	}
	if (!parsed || typeof parsed !== "object" || Array.isArray(parsed))
		throw new WorkspaceValidationError(`Invalid workspace metadata ${target}`);
	const candidate = parsed as WorkspaceMetadata;
	if (
		candidate.schemaVersion !== METADATA_SCHEMA_VERSION ||
		candidate.kind !== METADATA_KIND ||
		!candidate.taskRef ||
		!candidate.projectKey ||
		!Array.isArray(candidate.repos)
	)
		throw new WorkspaceValidationError(
			`Invalid workspace metadata schema ${target}`,
		);
	return candidate;
}

function normalizeSuffix(value: string): string {
	return value
		.trim()
		.toLowerCase()
		.replace(/[^a-z0-9._-]+/g, "-")
		.replace(/-+/g, "-")
		.replace(/^-|-$/g, "");
}

export async function resolveWorkspaceMetadata(
	workspaceRoot: string,
	taskRef: string,
): Promise<{ metadata: WorkspaceMetadata; taskWorkspacePath: string }> {
	const exactPath = path.join(workspaceRoot, taskRef);
	try {
		return {
			metadata: await readWorkspaceMetadata(exactPath),
			taskWorkspacePath: exactPath,
		};
	} catch {
		// Fall through to suffix suggestions below.
	}
	const entries = await listWorkspaces(workspaceRoot);
	const wanted = normalizeSuffix(taskRef);
	const matches = entries.filter(
		(entry) =>
			entry.taskRef.endsWith(`-${taskRef}`) ||
			normalizeSuffix(entry.taskRef) === wanted,
	);
	if (matches.length === 1) {
		const taskWorkspacePath = path.join(workspaceRoot, matches[0]!.taskRef);
		return { metadata: matches[0]!, taskWorkspacePath };
	}
	if (matches.length > 1)
		throw new WorkspaceValidationError(
			`Workspace ${taskRef} not found. Did you mean: ${matches.map((entry) => entry.taskRef).join(", ")}`,
		);
	const suggestions = entries
		.slice(0, 5)
		.map((entry) => entry.taskRef)
		.join(", ");
	throw new WorkspaceValidationError(
		`Workspace ${taskRef} not found${suggestions ? `. Available: ${suggestions}` : ""}`,
	);
}

export async function scanWorkspaceMetadata(
	workspaceRoot: string,
	projectKey?: string,
): Promise<{
	entries: WorkspaceMetadata[];
	skipped: Array<{ path: string; reason: string }>;
}> {
	const wanted = projectKey ? normalizeProjectKey(projectKey) : undefined;
	let entries;
	try {
		entries = await fsp.readdir(workspaceRoot, { withFileTypes: true });
	} catch (error) {
		return {
			entries: [],
			skipped: [
				{
					path: workspaceRoot,
					reason: error instanceof Error ? error.message : String(error),
				},
			],
		};
	}
	const list: WorkspaceMetadata[] = [];
	const skipped: Array<{ path: string; reason: string }> = [];
	for (const entry of entries) {
		if (!entry.isDirectory()) continue;
		const taskPath = path.join(workspaceRoot, entry.name);
		try {
			const metadata = await readWorkspaceMetadata(taskPath);
			if (!wanted || normalizeProjectKey(metadata.projectKey) === wanted)
				list.push(metadata);
		} catch (error) {
			skipped.push({
				path: taskPath,
				reason: error instanceof Error ? error.message : String(error),
			});
		}
	}
	return {
		entries: list.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
		skipped: skipped.slice(0, 20),
	};
}

export async function listWorkspaces(
	workspaceRoot: string,
	projectKey?: string,
): Promise<WorkspaceMetadata[]> {
	return (await scanWorkspaceMetadata(workspaceRoot, projectKey)).entries;
}

export function validateMetadataCompatibility(
	metadata: WorkspaceMetadata,
	expected: {
		projectKey: string;
		taskRef: string;
		repos: Array<{ sourceRealpath: string; worktreePath: string }>;
	},
): void {
	if (
		metadata.projectKey !== normalizeProjectKey(expected.projectKey) ||
		metadata.taskRef !== expected.taskRef
	)
		throw new WorkspaceConflictError(
			"Incompatible existing workspace metadata",
		);
	const actual = new Map(
		metadata.repos.map((repo) => [
			repo.sourceRealpath,
			path.resolve(repo.worktreePath),
		]),
	);
	if (actual.size !== expected.repos.length)
		throw new WorkspaceConflictError(
			"Incompatible existing workspace repo mapping",
		);
	for (const repo of expected.repos)
		if (actual.get(repo.sourceRealpath) !== path.resolve(repo.worktreePath))
			throw new WorkspaceConflictError(
				"Incompatible existing workspace repo mapping",
			);
}

async function exists(target: string): Promise<boolean> {
	try {
		await fsp.access(target);
		return true;
	} catch {
		return false;
	}
}

export function latestPrompt(metadata: WorkspaceMetadata) {
	return metadata.tmux?.prompts?.at(-1);
}

export function normalizedLatestPromptState(metadata: WorkspaceMetadata) {
	return normalizePromptDeliveryState(latestPrompt(metadata));
}

export async function updateWorkspaceLaunchMetadata(
	taskWorkspacePath: string,
	update: NonNullable<WorkspaceMetadata["tmux"]>,
): Promise<WorkspaceMetadata> {
	const metadata = await readWorkspaceMetadata(taskWorkspacePath);
	const prompts = [...(metadata.tmux?.prompts ?? [])];
	for (const prompt of update.prompts ?? []) {
		const existing = prompts.findIndex((entry) => entry.id === prompt.id);
		if (existing >= 0) prompts[existing] = { ...prompts[existing]!, ...prompt };
		else prompts.push(prompt);
	}
	metadata.tmux = {
		...(metadata.tmux ?? {
			enabled: false,
			available: false,
			fallbackCommands: [],
		}),
		...update,
		prompts,
	};
	metadata.updatedAt = new Date().toISOString();
	await writeWorkspaceMetadata(metadata);
	return metadata;
}

export async function statusWorkspace(
	workspaceRoot: string,
	taskRef: string,
): Promise<{
	metadata: WorkspaceMetadata;
	taskWorkspaceExists: boolean;
	repos: Array<{ repoId: string; worktreeExists: boolean; branch: string }>;
}> {
	const taskWorkspacePath = path.join(workspaceRoot, taskRef);
	const metadata = await readWorkspaceMetadata(taskWorkspacePath);
	return {
		metadata,
		taskWorkspaceExists: await exists(taskWorkspacePath),
		repos: await Promise.all(
			metadata.repos.map(async (repo) => ({
				repoId: repo.repoId,
				worktreeExists: await exists(repo.worktreePath),
				branch: repo.branch,
			})),
		),
	};
}
