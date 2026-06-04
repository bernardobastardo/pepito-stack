import * as fsp from "node:fs/promises";
import * as path from "node:path";
import { readWorkspaceMetadata, scanWorkspaceMetadata } from "./metadata.ts";
import type { WorkspaceMetadata } from "./types.ts";

export const EXTERNAL_METADATA_FILE = "metadata.json";
export const EXTERNAL_RESULT_FILE = "result.json";
export type ExternalWorkspaceStatus =
	| "creating"
	| "running"
	| "waiting"
	| "needs_attention"
	| "completed"
	| "failed"
	| "stopped";
export type BridgeStatus =
	| "live"
	| "missing"
	| "stale"
	| "unavailable"
	| "unknown";
export type TmuxStatus = "alive" | "missing" | "unavailable" | "unverified";

export class WorkspaceExternalValidationError extends Error {}
export class WorkspaceExternalConflictError extends Error {}

export interface ExternalWorkspaceMetadata {
	metadataVersion: 1;
	taskId: string;
	taskRef: string;
	requestId?: string;
	requestedBy?: string;
	status: ExternalWorkspaceStatus;
	createdAt: string;
	updatedAt: string;
	workspace: string;
	repos: Array<{
		name: string;
		path: string;
		origin?: string;
		repoId?: string;
		branch?: string;
	}>;
	tmux: {
		status: TmuxStatus;
		session?: string;
		pane?: string;
		fallbackCommands?: string[];
	};
	bridge: {
		status: BridgeStatus;
		pid?: string;
		socket?: string;
		sessionId?: string;
		sessionName?: string;
		sessionFile?: string;
		discoveredAt?: string;
		diagnostics?: string[];
	};
	promptPath?: string;
	resultPath: string;
	historyPath?: string;
	lastControl?: {
		command: "send" | "steer" | "follow-up" | "stop";
		transport: "bridge" | "tmux-fallback" | "none";
		status: "accepted" | "failed" | "manual-action-required";
		at: string;
	};
	diagnostics?: string[];
}
export interface ExternalWorkspaceResult {
	resultVersion: 1;
	taskId: string;
	status: Extract<
		ExternalWorkspaceStatus,
		"completed" | "failed" | "stopped" | "needs_attention" | "running"
	>;
	summary?: string;
	filesChanged: string[];
	validation: string[];
	artifacts: string[];
	notes?: string;
	completedAt?: string;
	updatedAt: string;
	diagnostics?: string[];
}

const TERMINAL = new Set<ExternalWorkspaceStatus>([
	"completed",
	"failed",
	"stopped",
]);
const metadataPath = (workspace: string) =>
	path.join(workspace, EXTERNAL_METADATA_FILE);
const resultPath = (workspace: string) =>
	path.join(workspace, EXTERNAL_RESULT_FILE);
async function exists(file: string): Promise<boolean> {
	try {
		await fsp.access(file);
		return true;
	} catch {
		return false;
	}
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return !!value && typeof value === "object" && !Array.isArray(value);
}
function str(value: unknown, field: string): string {
	if (typeof value !== "string" || !value.trim())
		throw new WorkspaceExternalValidationError(`${field} is required`);
	return value;
}
function strings(value: unknown, field: string): string[] {
	if (!Array.isArray(value) || value.some((entry) => typeof entry !== "string"))
		throw new WorkspaceExternalValidationError(
			`${field} must be a string array`,
		);
	return value;
}
function status(value: unknown): ExternalWorkspaceStatus {
	if (
		[
			"creating",
			"running",
			"waiting",
			"needs_attention",
			"completed",
			"failed",
			"stopped",
		].includes(String(value))
	)
		return value as ExternalWorkspaceStatus;
	throw new WorkspaceExternalValidationError("status is invalid");
}
function resultStatus(value: unknown): ExternalWorkspaceResult["status"] {
	if (
		["completed", "failed", "stopped", "needs_attention", "running"].includes(
			String(value),
		)
	)
		return value as ExternalWorkspaceResult["status"];
	throw new WorkspaceExternalValidationError("result status is invalid");
}
function compact<T extends Record<string, unknown>>(value: T): T {
	for (const key of Object.keys(value))
		if (value[key] === undefined) delete value[key];
	return value;
}
function bridge(value: unknown): ExternalWorkspaceMetadata["bridge"] {
	const record = isRecord(value) ? value : { status: "unknown" };
	const raw = String(record.status ?? "unknown");
	if (!["live", "missing", "stale", "unavailable", "unknown"].includes(raw))
		throw new WorkspaceExternalValidationError("bridge.status is invalid");
	return {
		...record,
		status: raw as BridgeStatus,
	} as ExternalWorkspaceMetadata["bridge"];
}
function tmux(value: unknown): ExternalWorkspaceMetadata["tmux"] {
	const record = isRecord(value) ? value : { status: "missing" };
	const raw = String(record.status ?? "missing");
	if (!["alive", "missing", "unavailable", "unverified"].includes(raw))
		throw new WorkspaceExternalValidationError("tmux.status is invalid");
	return {
		...record,
		status: raw as TmuxStatus,
	} as ExternalWorkspaceMetadata["tmux"];
}
function lastControl(value: unknown): ExternalWorkspaceMetadata["lastControl"] {
	if (value === undefined) return undefined;
	if (!isRecord(value))
		throw new WorkspaceExternalValidationError("lastControl is invalid");
	const command = String(value.command ?? "");
	const transport = String(value.transport ?? "");
	const status = String(value.status ?? "");
	if (!["send", "steer", "follow-up", "stop"].includes(command))
		throw new WorkspaceExternalValidationError(
			"lastControl.command is invalid",
		);
	if (!["bridge", "tmux-fallback", "none"].includes(transport))
		throw new WorkspaceExternalValidationError(
			"lastControl.transport is invalid",
		);
	if (!["accepted", "failed", "manual-action-required"].includes(status))
		throw new WorkspaceExternalValidationError("lastControl.status is invalid");
	return {
		command: command as NonNullable<
			ExternalWorkspaceMetadata["lastControl"]
		>["command"],
		transport: transport as NonNullable<
			ExternalWorkspaceMetadata["lastControl"]
		>["transport"],
		status: status as NonNullable<
			ExternalWorkspaceMetadata["lastControl"]
		>["status"],
		at: str(value.at, "lastControl.at"),
	};
}

export function normalizeExternalWorkspaceMetadata(
	value: unknown,
): ExternalWorkspaceMetadata {
	if (!isRecord(value) || value.metadataVersion !== 1)
		throw new WorkspaceExternalValidationError(
			"Invalid external metadata schema",
		);
	const repos = value.repos;
	if (!Array.isArray(repos) || repos.length === 0)
		throw new WorkspaceExternalValidationError("repos are required");
	const metadata: ExternalWorkspaceMetadata = {
		metadataVersion: 1,
		taskId: str(value.taskId, "taskId"),
		taskRef: str(value.taskRef, "taskRef"),
		requestId: str(value.requestId, "requestId"),
		requestedBy: str(value.requestedBy, "requestedBy"),
		status: status(value.status),
		createdAt: str(value.createdAt, "createdAt"),
		updatedAt: str(value.updatedAt, "updatedAt"),
		workspace: str(value.workspace, "workspace"),
		repos: repos.map((repo, index) => {
			if (!isRecord(repo))
				throw new WorkspaceExternalValidationError(
					`repos[${index}] is invalid`,
				);
			return {
				...repo,
				name: str(repo.name, "repo.name"),
				path: str(repo.path, "repo.path"),
			} as ExternalWorkspaceMetadata["repos"][number];
		}),
		tmux: tmux(value.tmux),
		bridge: bridge(value.bridge),
		promptPath:
			typeof value.promptPath === "string" ? value.promptPath : undefined,
		resultPath: str(value.resultPath, "resultPath"),
		historyPath:
			typeof value.historyPath === "string" ? value.historyPath : undefined,
		lastControl: lastControl(value.lastControl),
		diagnostics: Array.isArray(value.diagnostics)
			? strings(value.diagnostics, "diagnostics")
			: undefined,
	};
	return compact(
		metadata as unknown as Record<string, unknown>,
	) as unknown as ExternalWorkspaceMetadata;
}
export function normalizeExternalWorkspaceResult(
	value: unknown,
): ExternalWorkspaceResult {
	if (!isRecord(value) || value.resultVersion !== 1)
		throw new WorkspaceExternalValidationError(
			"Invalid external result schema",
		);
	const result: ExternalWorkspaceResult = {
		resultVersion: 1,
		taskId: str(value.taskId, "taskId"),
		status: resultStatus(value.status),
		summary: typeof value.summary === "string" ? value.summary : undefined,
		filesChanged: strings(value.filesChanged, "filesChanged"),
		validation: strings(value.validation, "validation"),
		artifacts: strings(value.artifacts, "artifacts"),
		notes: typeof value.notes === "string" ? value.notes : undefined,
		completedAt:
			typeof value.completedAt === "string" ? value.completedAt : undefined,
		updatedAt: str(value.updatedAt, "updatedAt"),
		diagnostics: Array.isArray(value.diagnostics)
			? strings(value.diagnostics, "diagnostics")
			: undefined,
	};
	return compact(
		result as unknown as Record<string, unknown>,
	) as unknown as ExternalWorkspaceResult;
}

async function atomicJson(file: string, value: unknown): Promise<string> {
	await fsp.mkdir(path.dirname(file), { recursive: true });
	const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
	await fsp.writeFile(tmp, `${JSON.stringify(value, null, 2)}\n`, "utf8");
	await fsp.rename(tmp, file);
	return file;
}
export async function writeExternalWorkspaceMetadata(
	metadata: ExternalWorkspaceMetadata,
): Promise<string> {
	return atomicJson(
		metadataPath(metadata.workspace),
		normalizeExternalWorkspaceMetadata(metadata),
	);
}
export async function readExternalWorkspaceMetadata(
	workspace: string,
): Promise<ExternalWorkspaceMetadata> {
	try {
		return normalizeExternalWorkspaceMetadata(
			JSON.parse(await fsp.readFile(metadataPath(workspace), "utf8")),
		);
	} catch (error) {
		if (error instanceof WorkspaceExternalValidationError) throw error;
		throw new WorkspaceExternalValidationError(
			`Cannot read external metadata ${metadataPath(workspace)}: ${error instanceof Error ? error.message : String(error)}`,
		);
	}
}
export async function writeExternalWorkspaceResult(
	metadata: ExternalWorkspaceMetadata,
	result: ExternalWorkspaceResult,
): Promise<string> {
	return atomicJson(
		metadata.resultPath,
		normalizeExternalWorkspaceResult(result),
	);
}
export async function readExternalWorkspaceResult(
	file: string,
): Promise<ExternalWorkspaceResult> {
	try {
		return normalizeExternalWorkspaceResult(
			JSON.parse(await fsp.readFile(file, "utf8")),
		);
	} catch (error) {
		if (error instanceof WorkspaceExternalValidationError) throw error;
		throw new WorkspaceExternalValidationError(
			`Cannot read external result ${file}: ${error instanceof Error ? error.message : String(error)}`,
		);
	}
}
export async function resolveExternalWorkspaceResult(
	metadata: ExternalWorkspaceMetadata,
): Promise<{
	resultAvailable: boolean;
	resultPath: string;
	result?: ExternalWorkspaceResult;
}> {
	try {
		return {
			resultAvailable: true,
			resultPath: metadata.resultPath,
			result: await readExternalWorkspaceResult(metadata.resultPath),
		};
	} catch {
		return { resultAvailable: false, resultPath: metadata.resultPath };
	}
}

export function assertExternalMetadataCompatible(
	metadata: ExternalWorkspaceMetadata,
	expected: {
		requestId?: string;
		requestedBy?: string;
		workspace?: string;
		repos?: ExternalWorkspaceMetadata["repos"];
	},
): void {
	if (expected.requestId && metadata.requestId !== expected.requestId)
		throw new WorkspaceExternalConflictError("Incompatible requestId");
	if (expected.requestedBy && metadata.requestedBy !== expected.requestedBy)
		throw new WorkspaceExternalConflictError("Incompatible requestedBy");
	if (
		expected.workspace &&
		path.resolve(metadata.workspace) !== path.resolve(expected.workspace)
	)
		throw new WorkspaceExternalConflictError("Incompatible workspace");
	if (expected.repos) {
		const actual = metadata.repos
			.map((repo) => `${repo.origin ?? ""}|${path.resolve(repo.path)}`)
			.sort();
		const wanted = expected.repos
			.map((repo) => `${repo.origin ?? ""}|${path.resolve(repo.path)}`)
			.sort();
		if (JSON.stringify(actual) !== JSON.stringify(wanted))
			throw new WorkspaceExternalConflictError("Incompatible repos");
	}
}
export function mergeExternalWorkspaceStatus(
	existing: ExternalWorkspaceStatus,
	next: ExternalWorkspaceStatus,
): ExternalWorkspaceStatus {
	return TERMINAL.has(existing) ? existing : next;
}
function legacyStatus(metadata: WorkspaceMetadata): ExternalWorkspaceStatus {
	if (metadata.status === "draft") return "creating";
	if (metadata.status === "failed" || metadata.status === "rolled-back")
		return "failed";
	return metadata.tmux?.launch?.status === "failed"
		? "needs_attention"
		: "running";
}
export function synthesizeExternalMetadataFromWorkspaceMetadata(
	metadata: WorkspaceMetadata,
	options: { taskId?: string; requestId?: string; requestedBy?: string } = {},
): ExternalWorkspaceMetadata {
	return {
		metadataVersion: 1,
		taskId: options.taskId ?? metadata.taskRef,
		taskRef: metadata.taskRef,
		requestId: options.requestId,
		requestedBy: options.requestedBy,
		status: legacyStatus(metadata),
		createdAt: metadata.createdAt,
		updatedAt: metadata.updatedAt,
		workspace: metadata.taskWorkspacePath,
		repos: metadata.repos.map((repo) => ({
			name: repo.repoId,
			path: repo.worktreePath,
			origin: repo.sourcePath,
			repoId: repo.repoId,
			branch: repo.branch,
		})),
		tmux: {
			status: metadata.tmux?.available ? "alive" : "missing",
			session:
				metadata.tmux?.launch?.tmuxSessionName ??
				metadata.tmux?.sessionName ??
				undefined,
			fallbackCommands: metadata.tmux?.fallbackCommands ?? [],
		},
		bridge: metadata.tmux?.launch?.bridge
			? {
					status: metadata.tmux.launch.bridge.status ?? "unknown",
					pid: metadata.tmux.launch.bridge.pid ?? undefined,
					socket: metadata.tmux.launch.bridge.socket ?? undefined,
					sessionFile: metadata.tmux.launch.bridge.sessionFile ?? undefined,
				}
			: { status: "unknown" },
		promptPath:
			metadata.tmux?.prompts?.[0]?.promptArtifact ??
			path.join(metadata.taskWorkspacePath, "prompt.md"),
		resultPath: resultPath(metadata.taskWorkspacePath),
	};
}

export async function resolveExternalWorkspaceMetadata(
	workspaceRoot: string,
	taskIdOrRef: string,
): Promise<{
	metadata: ExternalWorkspaceMetadata;
	source: "external-json" | "legacy-yaml";
	metadataPath: string;
}> {
	const direct = path.join(workspaceRoot, taskIdOrRef);
	const directMetadataPath = metadataPath(direct);
	if (await exists(directMetadataPath))
		return {
			metadata: await readExternalWorkspaceMetadata(direct),
			source: "external-json",
			metadataPath: directMetadataPath,
		};
	const scan = await listExternalWorkspaceSummaries(workspaceRoot);
	const match = scan.items.find(
		(item) => item.taskId === taskIdOrRef || item.taskRef === taskIdOrRef,
	);
	if (match)
		return {
			metadata: match.metadata,
			source: match.source,
			metadataPath: match.metadataPath,
		};
	throw new WorkspaceExternalValidationError(
		`Workspace ${taskIdOrRef} not found`,
	);
}

export async function listExternalWorkspaceSummaries(
	workspaceRoot: string,
	filter: {
		status?: ExternalWorkspaceStatus | string;
		requestedBy?: string;
	} = {},
): Promise<{
	items: Array<{
		taskId: string;
		taskRef: string;
		requestId?: string;
		requestedBy?: string;
		status: ExternalWorkspaceStatus;
		workspace: string;
		metadataPath: string;
		createdAt: string;
		updatedAt: string;
		source: "external-json" | "legacy-yaml";
		metadata: ExternalWorkspaceMetadata;
	}>;
	counts: Record<string, number>;
	skipped: Array<{ path: string; reason: string }>;
}> {
	const items: Awaited<
		ReturnType<typeof listExternalWorkspaceSummaries>
	>["items"] = [];
	const skipped: Array<{ path: string; reason: string }> = [];
	let entries;
	try {
		entries = await fsp.readdir(workspaceRoot, { withFileTypes: true });
	} catch (error) {
		return {
			items,
			counts: {},
			skipped: [
				{
					path: workspaceRoot,
					reason: error instanceof Error ? error.message : String(error),
				},
			],
		};
	}
	for (const entry of entries) {
		if (!entry.isDirectory()) continue;
		const workspace = path.join(workspaceRoot, entry.name);
		try {
			let metadata: ExternalWorkspaceMetadata;
			let source: "external-json" | "legacy-yaml" = "external-json";
			if (await exists(metadataPath(workspace)))
				metadata = await readExternalWorkspaceMetadata(workspace);
			else {
				metadata = synthesizeExternalMetadataFromWorkspaceMetadata(
					await readWorkspaceMetadata(workspace),
				);
				source = "legacy-yaml";
			}
			if (filter.status && metadata.status !== filter.status) continue;
			if (filter.requestedBy && metadata.requestedBy !== filter.requestedBy)
				continue;
			items.push({
				taskId: metadata.taskId,
				taskRef: metadata.taskRef,
				requestId: metadata.requestId,
				requestedBy: metadata.requestedBy,
				status: metadata.status,
				workspace: metadata.workspace,
				metadataPath:
					source === "external-json"
						? metadataPath(workspace)
						: path.join(workspace, ".pepito-workspace.yaml"),
				createdAt: metadata.createdAt,
				updatedAt: metadata.updatedAt,
				source,
				metadata,
			});
		} catch (error) {
			skipped.push({
				path: workspace,
				reason: error instanceof Error ? error.message : String(error),
			});
		}
	}
	items.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
	return {
		items,
		counts: items.reduce<Record<string, number>>(
			(acc, item) => ({ ...acc, [item.status]: (acc[item.status] ?? 0) + 1 }),
			{},
		),
		skipped: skipped.slice(0, 20),
	};
}

export async function legacyWorkspaceSummaries(
	workspaceRoot: string,
): Promise<ExternalWorkspaceMetadata[]> {
	return (await scanWorkspaceMetadata(workspaceRoot)).entries.map((entry) =>
		synthesizeExternalMetadataFromWorkspaceMetadata(entry),
	);
}
