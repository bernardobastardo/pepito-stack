import * as fsp from "node:fs/promises";
import * as path from "node:path";
import { execFile } from "node:child_process";
import {
	EXTERNAL_METADATA_FILE,
	EXTERNAL_RESULT_FILE,
	WorkspaceExternalConflictError,
	assertExternalMetadataCompatible,
	listExternalWorkspaceSummaries,
	mergeExternalWorkspaceStatus,
	readExternalWorkspaceMetadata,
	readExternalWorkspaceResult,
	resolveExternalWorkspaceMetadata,
	resolveExternalWorkspaceResult,
	writeExternalWorkspaceMetadata,
	type ExternalWorkspaceMetadata,
	type ExternalWorkspaceStatus,
} from "./external-metadata.ts";
import {
	ExternalControlError,
	runExternalWorkspaceControl,
	type ExternalControlAction,
} from "./external-control.ts";
import { bridgeTargetArgs, type WorkspaceBridgeInstance } from "./bridge.ts";
import { inspectWorkspaceTmuxSession } from "./tmux.ts";
import type { CommandExecutor } from "./types.ts";

export type PiWorkspaceCliCommand =
	| "create"
	| "list"
	| "state"
	| "send"
	| "steer"
	| "follow-up"
	| "history"
	| "result"
	| "stop";

export interface PiWorkspaceCliArgs {
	command: PiWorkspaceCliCommand;
	json: boolean;
	taskId?: string;
	prompt?: string;
	promptFile?: string;
	repos?: string[];
	cwd?: string;
	requestedBy?: string;
	requestId?: string;
	status?: string;
	limit?: number;
	raw?: boolean;
	allowTmuxFallback?: boolean;
	message?: string;
}

export interface CliSuccess<T = Record<string, unknown>> {
	ok: true;
	command: PiWorkspaceCliCommand;
	taskId?: string;
	status?: ExternalWorkspaceStatus | "not_implemented";
	data: T;
	diagnostics?: string[];
}

type CliErrorCode =
	| "INVALID_ARGS"
	| "NOT_IMPLEMENTED"
	| "WORKSPACE_NOT_FOUND"
	| "WORKSPACE_CONFLICT"
	| "BRIDGE_UNAVAILABLE"
	| "BRIDGE_COMMAND_FAILED"
	| "TMUX_FALLBACK_NOT_ALLOWED"
	| "IO_ERROR"
	| "INTERNAL_ERROR";

export interface CliError {
	ok: false;
	command?: string;
	taskId?: string;
	error: {
		code: CliErrorCode;
		message: string;
		retryable: boolean;
		details?: Record<string, unknown>;
		diagnostics?: string[];
	};
}

const COMMANDS = new Set([
	"create",
	"list",
	"state",
	"send",
	"steer",
	"follow-up",
	"history",
	"result",
	"stop",
]);
const VALUE_FLAGS = new Set([
	"--task-id",
	"--repo",
	"--prompt",
	"--prompt-file",
	"--cwd",
	"--requested-by",
	"--request-id",
	"--status",
	"--limit",
]);
const ALLOWED_FLAGS: Record<PiWorkspaceCliCommand, Set<string>> = {
	create: new Set([
		"--task-id",
		"--repo",
		"--prompt",
		"--prompt-file",
		"--cwd",
		"--requested-by",
		"--request-id",
		"--json",
	]),
	list: new Set(["--status", "--requested-by", "--json"]),
	state: new Set(["--json"]),
	send: new Set(["--prompt", "--allow-tmux-fallback", "--json"]),
	steer: new Set(["--prompt", "--allow-tmux-fallback", "--json"]),
	"follow-up": new Set(["--prompt", "--allow-tmux-fallback", "--json"]),
	history: new Set(["--limit", "--raw", "--json"]),
	result: new Set(["--json"]),
	stop: new Set(["--allow-tmux-fallback", "--json"]),
};
const TASK_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
const MAX_PUBLIC_STRING_LENGTH = 512;
const MAX_PUBLIC_ARRAY_ITEMS = 20;
const MAX_PUBLIC_DEPTH = 8;

function publicString(
	value: string,
): string | { redacted: true; length: number } {
	return value.length > MAX_PUBLIC_STRING_LENGTH
		? { redacted: true, length: value.length }
		: value;
}

function publicValue(value: unknown, depth = 0): unknown {
	if (typeof value === "string") return publicString(value);
	if (
		value === null ||
		typeof value === "number" ||
		typeof value === "boolean" ||
		value === undefined
	)
		return value;
	if (depth >= MAX_PUBLIC_DEPTH) return { redacted: true, depth };
	if (Array.isArray(value)) {
		const items = value
			.slice(0, MAX_PUBLIC_ARRAY_ITEMS)
			.map((item) => publicValue(item, depth + 1));
		return value.length > MAX_PUBLIC_ARRAY_ITEMS
			? [
					...items,
					{ truncated: true, omitted: value.length - MAX_PUBLIC_ARRAY_ITEMS },
				]
			: items;
	}
	if (typeof value === "object") {
		return Object.fromEntries(
			Object.entries(value as Record<string, unknown>).map(([key, entry]) => [
				key,
				publicValue(entry, depth + 1),
			]),
		);
	}
	return String(value);
}

function value(argv: string[], index: number, flag: string): string {
	const next = argv[index + 1];
	if (next === undefined || next.startsWith("--"))
		throw new Error(`${flag} requires a value`);
	return next;
}

function taskId(value: string | undefined): string {
	if (!value || !TASK_ID.test(value))
		throw new Error(
			"Invalid task id; use letters, numbers, dot, underscore, or hyphen",
		);
	return value;
}

function message(value: string | undefined): string {
	if (!value?.trim()) throw new Error("message is required");
	return value.trim();
}

function repo(value: string): string {
	if (!value.trim()) throw new Error("--repo requires a non-empty value");
	return value;
}

export function parsePiWorkspaceCliArgs(argv: string[]): PiWorkspaceCliArgs {
	const [rawCommand, ...rest] = argv;
	if (!rawCommand) throw new Error("Command is required");
	if (!COMMANDS.has(rawCommand))
		throw new Error(`Unsupported command ${rawCommand}`);
	const parsed: PiWorkspaceCliArgs = {
		command: rawCommand as PiWorkspaceCliCommand,
		json: false,
	};
	const positionals: string[] = [];
	for (let i = 0; i < rest.length; i++) {
		const token = rest[i]!;
		if (!token.startsWith("--")) {
			positionals.push(token);
			continue;
		}
		if (!ALLOWED_FLAGS[parsed.command].has(token))
			throw new Error(`${token} is not valid for ${parsed.command}`);
		if (token === "--json") parsed.json = true;
		else if (token === "--raw") parsed.raw = true;
		else if (token === "--allow-tmux-fallback") parsed.allowTmuxFallback = true;
		else if (VALUE_FLAGS.has(token)) {
			const next = value(rest, i, token);
			i++;
			if (token === "--task-id") parsed.taskId = next;
			else if (token === "--repo")
				parsed.repos = [...(parsed.repos ?? []), repo(next)];
			else if (token === "--prompt") parsed.prompt = next;
			else if (token === "--prompt-file") parsed.promptFile = next;
			else if (token === "--cwd") parsed.cwd = next;
			else if (token === "--requested-by") parsed.requestedBy = next;
			else if (token === "--request-id") parsed.requestId = next;
			else if (token === "--status") parsed.status = next;
			else {
				const limit = Number(next);
				if (!Number.isInteger(limit) || limit < 1)
					throw new Error("--limit must be a positive integer");
				parsed.limit = limit;
			}
		} else throw new Error(`Unknown flag ${token}`);
	}
	if (parsed.prompt && parsed.promptFile)
		throw new Error("Use either --prompt or --prompt-file, not both");
	if (parsed.taskId) parsed.taskId = taskId(parsed.taskId);
	if (parsed.command === "create") {
		if (positionals.length > 0)
			throw new Error(`Unexpected argument ${positionals[0]} for create`);
		if (!parsed.prompt?.trim() && !parsed.promptFile)
			throw new Error("create requires --prompt or --prompt-file");
		if (!parsed.repos?.length)
			throw new Error("create requires at least one --repo");
		return parsed;
	}
	if (parsed.command === "list") {
		if (positionals.length > 0)
			throw new Error(`Unexpected argument ${positionals[0]} for list`);
		return parsed;
	}
	parsed.taskId = taskId(positionals.shift());
	if (["send", "steer", "follow-up"].includes(parsed.command)) {
		if (parsed.promptFile)
			throw new Error(
				`${parsed.command} does not accept --prompt-file in Slice 1`,
			);
		parsed.message = message(parsed.prompt ?? positionals.join(" "));
		delete parsed.prompt;
	} else if (positionals.length > 0)
		throw new Error(`Unexpected argument ${positionals[0]}`);
	return parsed;
}

function redactText(value: string): { redacted: true; length: number } {
	return { redacted: true, length: value.length };
}

function safeParsed(args: PiWorkspaceCliArgs): Record<string, unknown> {
	const { prompt, message, ...safe } = args;
	return {
		...safe,
		...(prompt === undefined ? {} : { prompt: redactText(prompt) }),
		...(message === undefined ? {} : { message: redactText(message) }),
	};
}

function envelope(args: PiWorkspaceCliArgs): CliSuccess {
	return {
		ok: true,
		command: args.command,
		taskId: args.taskId,
		status: "not_implemented",
		data: {
			sideEffects: false,
			slice: 1,
			parsed: safeParsed(args),
			message:
				"pi-workspace parser/bin slice accepted the command; runtime workspace behavior is not implemented in this slice.",
		},
		diagnostics: [],
	};
}

class CliRuntimeError extends Error {
	code: CliErrorCode;
	exitCode: number;
	retryable: boolean;
	details?: Record<string, unknown>;
	diagnostics?: string[];

	constructor(
		code: CliErrorCode,
		message: string,
		exitCode: number,
		retryable: boolean,
		details?: Record<string, unknown>,
		diagnostics?: string[],
	) {
		super(message);
		this.code = code;
		this.exitCode = exitCode;
		this.retryable = retryable;
		this.details = details;
		this.diagnostics = diagnostics;
	}
}

function errorEnvelope(error: unknown, parsed?: PiWorkspaceCliArgs): CliError {
	const message = error instanceof Error ? error.message : String(error);
	const runtime = error instanceof CliRuntimeError ? error : undefined;
	return {
		ok: false,
		command: parsed?.command,
		taskId: parsed?.taskId,
		error: {
			code: runtime?.code ?? "INVALID_ARGS",
			message: message.length > 512 ? `${message.slice(0, 512)}…` : message,
			retryable: runtime?.retryable ?? false,
			...(runtime?.details
				? { details: publicValue(runtime.details) as Record<string, unknown> }
				: {}),
			...(runtime?.diagnostics
				? { diagnostics: publicValue(runtime.diagnostics) as string[] }
				: {}),
		},
	};
}

function workspaceRoot(io: Partial<Pick<NodeJS.Process, "cwd">>): string {
	return typeof io.cwd === "function" ? io.cwd() : process.cwd();
}

function defaultExec(
	command: string,
	args: string[],
	options: { cwd?: string; timeoutMs?: number } = {},
) {
	return new Promise<{ exitCode: number; stdout: string; stderr: string }>(
		(resolve) => {
			const child = execFile(
				command,
				args,
				{ cwd: options.cwd, timeout: options.timeoutMs ?? 5000 },
				(error, stdout, stderr) => {
					resolve({
						exitCode:
							typeof (error as any)?.code === "number"
								? (error as any).code
								: error
									? 1
									: 0,
						stdout: String(stdout ?? ""),
						stderr: String(stderr ?? ""),
					});
				},
			);
			child.on("error", (error) =>
				resolve({ exitCode: 1, stdout: "", stderr: error.message }),
			);
		},
	);
}

function commandExecutor(
	io: Partial<{ exec: CommandExecutor }>,
): CommandExecutor {
	return io.exec ?? defaultExec;
}

async function pathExists(file: string): Promise<boolean> {
	try {
		await fsp.access(file);
		return true;
	} catch {
		return false;
	}
}

async function directory(value: string, field: string): Promise<string> {
	const resolved = path.resolve(value);
	try {
		if (!(await fsp.stat(resolved)).isDirectory())
			throw new Error(`${field} must be a directory`);
		return resolved;
	} catch (error) {
		if (error instanceof Error && error.message.includes("must be"))
			throw error;
		throw new Error(`${field} must exist`);
	}
}

function generatedTaskId(): string {
	return `task-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function repoName(input: string): string {
	const trimmed = input.replace(/\/+$/, "");
	const last = trimmed.split("/").filter(Boolean).pop() ?? "repo";
	return last.replace(/\.git$/i, "") || "repo";
}

function adaptRepos(
	repos: string[],
	workspace: string,
): ExternalWorkspaceMetadata["repos"] {
	const seen = new Map<string, number>();
	return repos.map((origin) => {
		const base = repoName(origin);
		const count = seen.get(base) ?? 0;
		seen.set(base, count + 1);
		const name = count === 0 ? base : `${base}-${count + 1}`;
		return {
			name,
			path: path.join(workspace, "repos", name),
			origin,
		};
	});
}

async function promptText(args: PiWorkspaceCliArgs): Promise<string> {
	const text =
		args.promptFile === undefined
			? (args.prompt ?? "")
			: await fsp.readFile(path.resolve(args.promptFile), "utf8");
	return text.endsWith("\n") ? text : `${text}\n`;
}

async function createEnvelope(
	args: PiWorkspaceCliArgs,
	root: string,
): Promise<CliSuccess> {
	const workspaceRoot = path.resolve(root);
	const taskId = args.taskId ?? generatedTaskId();
	const workspace = path.join(workspaceRoot, taskId);
	const requestId = args.requestId ?? taskId;
	const requestedBy = args.requestedBy ?? "external-cli";
	const repos = adaptRepos(args.repos ?? [], workspace);
	const acceptedCwd = args.cwd ? await directory(args.cwd, "--cwd") : workspace;
	const now = new Date().toISOString();
	const metadata: ExternalWorkspaceMetadata = {
		metadataVersion: 1,
		taskId,
		taskRef: taskId,
		requestId,
		requestedBy,
		status: "running",
		createdAt: now,
		updatedAt: now,
		workspace,
		repos,
		tmux: { status: "missing", fallbackCommands: [] },
		bridge: {
			status: "unknown",
			diagnostics: ["Workspace launch is deferred in this CLI create slice."],
		},
		promptPath: path.join(workspace, "prompt.md"),
		resultPath: path.join(workspace, EXTERNAL_RESULT_FILE),
		diagnostics: [
			"Created external metadata without launching Pi/tmux in this slice.",
		],
	};
	if (await pathExists(path.join(workspace, EXTERNAL_METADATA_FILE))) {
		try {
			const existing = await readExternalWorkspaceMetadata(workspace);
			assertExternalMetadataCompatible(existing, {
				requestId,
				requestedBy,
				workspace,
				repos,
			});
			return {
				ok: true,
				command: "create",
				taskId: existing.taskId,
				status: existing.status,
				data: publicValue({
					created: false,
					reused: true,
					requestId: existing.requestId,
					requestedBy: existing.requestedBy,
					status: existing.status,
					workspace: existing.workspace,
					repos: existing.repos,
					metadataPath: path.join(workspace, EXTERNAL_METADATA_FILE),
					promptPath: existing.promptPath,
					resultPath: existing.resultPath,
					acceptedCwd,
					metadata: existing,
				}) as Record<string, unknown>,
				diagnostics: ["Reused compatible external workspace metadata."],
			};
		} catch (error) {
			if (error instanceof WorkspaceExternalConflictError)
				throw new CliRuntimeError(
					"WORKSPACE_CONFLICT",
					error.message,
					4,
					false,
					{
						workspace,
						metadataPath: path.join(workspace, EXTERNAL_METADATA_FILE),
					},
				);
			throw error;
		}
	}
	let prompt: string;
	try {
		prompt = await promptText(args);
	} catch (error) {
		throw new CliRuntimeError(
			"IO_ERROR",
			`Cannot read prompt file: ${error instanceof Error ? error.message : String(error)}`,
			6,
			false,
			{ promptFile: args.promptFile },
		);
	}
	await fsp.mkdir(workspace, { recursive: true });
	await fsp.writeFile(metadata.promptPath!, prompt, "utf8");
	const metadataPath = await writeExternalWorkspaceMetadata(metadata);
	return {
		ok: true,
		command: "create",
		taskId,
		status: metadata.status,
		data: publicValue({
			created: true,
			reused: false,
			taskId,
			requestId,
			requestedBy,
			status: metadata.status,
			workspace,
			repos,
			metadataPath,
			promptPath: metadata.promptPath,
			resultPath: metadata.resultPath,
			acceptedCwd,
			metadata,
		}) as Record<string, unknown>,
		diagnostics: ["Workspace launch is deferred in this CLI create slice."],
	};
}

async function controlEnvelope(
	args: PiWorkspaceCliArgs,
	root: string,
	exec: CommandExecutor,
): Promise<CliSuccess> {
	const resolved = await resolveExternalWorkspaceMetadata(root, args.taskId!);
	try {
		const result = await runExternalWorkspaceControl({
			action: args.command as ExternalControlAction,
			message: args.message!,
			metadata: resolved.metadata,
			metadataPath: resolved.metadataPath,
			exec,
			allowTmuxFallback: args.allowTmuxFallback,
		});
		return {
			ok: true,
			command: args.command,
			taskId: result.metadata.taskId,
			status: result.metadata.status,
			data: publicValue(result.data) as Record<string, unknown>,
			diagnostics: publicValue(result.diagnostics) as string[],
		};
	} catch (error) {
		if (error instanceof ExternalControlError) {
			const exitCode = error.code === "TMUX_FALLBACK_NOT_ALLOWED" ? 4 : 5;
			throw new CliRuntimeError(
				error.code,
				error.message,
				exitCode,
				error.retryable,
				error.details,
				error.diagnostics,
			);
		}
		throw error;
	}
}

async function listEnvelope(
	args: PiWorkspaceCliArgs,
	root: string,
): Promise<CliSuccess> {
	const summaries = await listExternalWorkspaceSummaries(root, {
		status: args.status,
		requestedBy: args.requestedBy,
	});
	const skipped = summaries.skipped.map((item) => ({
		path: publicString(item.path),
		reason: publicString(item.reason),
		metadataPath: publicString(path.join(item.path, EXTERNAL_METADATA_FILE)),
	}));
	return {
		ok: true,
		command: "list",
		data: publicValue({
			workspaceRoot: root,
			items: summaries.items,
			counts: summaries.counts,
			skipped,
		}) as Record<string, unknown>,
		diagnostics:
			skipped.length > 0
				? [
						`${skipped.length} workspace metadata entr${skipped.length === 1 ? "y" : "ies"} skipped`,
					]
				: [],
	};
}

const TERMINAL_STATUSES = new Set<ExternalWorkspaceStatus>([
	"completed",
	"failed",
	"stopped",
]);

function bridgeInstance(
	metadata: ExternalWorkspaceMetadata,
): WorkspaceBridgeInstance | undefined {
	if (metadata.bridge.status !== "live") return undefined;
	if (!metadata.bridge.socket && !metadata.bridge.pid) return undefined;
	return {
		sessionFile: metadata.bridge.sessionFile ?? metadata.workspace,
		pid: metadata.bridge.pid,
		socket: metadata.bridge.socket,
	};
}

async function runtimeTarget(
	root: string,
	taskId: string,
): Promise<Awaited<ReturnType<typeof resolveExternalWorkspaceMetadata>>> {
	try {
		return await resolveExternalWorkspaceMetadata(root, taskId);
	} catch (error) {
		const message = error instanceof Error ? error.message : String(error);
		if (/not found/i.test(message))
			throw new CliRuntimeError("WORKSPACE_NOT_FOUND", message, 3, true, {
				workspaceRoot: root,
				taskId,
			});
		throw error;
	}
}

function cappedLimit(value: number | undefined): number {
	return Math.min(Math.max(value ?? 50, 1), 100);
}

async function safeHistoryPath(
	metadata: ExternalWorkspaceMetadata,
): Promise<string> {
	if (!metadata.historyPath)
		throw new CliRuntimeError("IO_ERROR", "historyPath is missing", 6, false, {
			taskId: metadata.taskId,
		});
	const workspace = await fsp.realpath(metadata.workspace);
	const historyPath = await fsp.realpath(metadata.historyPath);
	const relative = path.relative(workspace, historyPath);
	if (!relative || relative.startsWith("..") || path.isAbsolute(relative))
		throw new CliRuntimeError(
			"IO_ERROR",
			"unsafe historyPath outside task workspace",
			6,
			false,
			{ taskId: metadata.taskId, historyPath: metadata.historyPath },
		);
	return historyPath;
}

async function historyEnvelope(
	args: PiWorkspaceCliArgs,
	root: string,
	exec: CommandExecutor,
): Promise<CliSuccess> {
	const resolved = await runtimeTarget(root, args.taskId!);
	const metadata = resolved.metadata;
	const limit = cappedLimit(args.limit);
	const instance = bridgeInstance(metadata);
	if (instance) {
		const target = bridgeTargetArgs(instance);
		const result = await exec(
			"pi-bridge",
			["history", ...target, "--limit", String(limit), "--json"],
			{
				cwd: metadata.workspace,
				timeoutMs: 5000,
			},
		);
		if (result.exitCode === 0) {
			let items: unknown[] = [];
			try {
				const parsed = JSON.parse(result.stdout || "{}");
				items = Array.isArray(parsed)
					? parsed
					: Array.isArray(parsed.items)
						? parsed.items
						: [];
			} catch {
				items = result.stdout.split(/\r?\n/).filter(Boolean);
			}
			return {
				ok: true,
				command: "history",
				taskId: metadata.taskId,
				status: metadata.status,
				data: publicValue({
					source: "bridge",
					limit,
					items: items.slice(0, limit),
					truncated: items.length > limit,
				}) as Record<string, unknown>,
				diagnostics: [],
			};
		}
	}
	if (!metadata.historyPath)
		return {
			ok: true,
			command: "history",
			taskId: metadata.taskId,
			status: metadata.status,
			data: { source: "none", limit, items: [], truncated: false },
			diagnostics: ["history source unavailable"],
		};
	const content = await fsp.readFile(await safeHistoryPath(metadata), "utf8");
	const lines = content.split(/\r?\n/).filter(Boolean);
	return {
		ok: true,
		command: "history",
		taskId: metadata.taskId,
		status: metadata.status,
		data: publicValue({
			source: "session-file",
			limit,
			items: lines
				.slice(0, limit)
				.map((line) => (args.raw ? { raw: line } : { text: line })),
			truncated: lines.length > limit,
		}) as Record<string, unknown>,
		diagnostics: [],
	};
}

async function resultEnvelope(
	args: PiWorkspaceCliArgs,
	root: string,
): Promise<CliSuccess> {
	const resolved = await runtimeTarget(root, args.taskId!);
	try {
		const result = await readExternalWorkspaceResult(
			resolved.metadata.resultPath,
		);
		const status = mergeExternalWorkspaceStatus(
			resolved.metadata.status,
			result.status,
		);
		return {
			ok: true,
			command: "result",
			taskId: resolved.metadata.taskId,
			status,
			data: publicValue({
				resultAvailable: true,
				resultPath: resolved.metadata.resultPath,
				result,
			}) as Record<string, unknown>,
			diagnostics: [],
		};
	} catch (error) {
		if (await pathExists(resolved.metadata.resultPath))
			throw new CliRuntimeError(
				"IO_ERROR",
				`Cannot read external result: ${error instanceof Error ? error.message : String(error)}`,
				6,
				false,
				{ resultPath: resolved.metadata.resultPath },
			);
		return {
			ok: true,
			command: "result",
			taskId: resolved.metadata.taskId,
			status: resolved.metadata.status,
			data: publicValue({
				resultAvailable: false,
				resultPath: resolved.metadata.resultPath,
				status: resolved.metadata.status,
			}) as Record<string, unknown>,
			diagnostics: [],
		};
	}
}

async function stopEnvelope(
	args: PiWorkspaceCliArgs,
	root: string,
	exec: CommandExecutor,
): Promise<CliSuccess> {
	const resolved = await runtimeTarget(root, args.taskId!);
	const metadata = resolved.metadata;
	const instance = bridgeInstance(metadata);
	const now = new Date().toISOString();
	const stoppedStatus: ExternalWorkspaceStatus = TERMINAL_STATUSES.has(
		metadata.status,
	)
		? metadata.status
		: "stopped";
	if (instance) {
		const target = bridgeTargetArgs(instance);
		const stopped = await exec("pi-bridge", ["stop", ...target], {
			cwd: metadata.workspace,
			timeoutMs: 5000,
		});
		if (stopped.exitCode !== 0)
			throw new CliRuntimeError(
				"BRIDGE_COMMAND_FAILED",
				"Bridge stop command failed",
				5,
				true,
				{
					taskId: metadata.taskId,
					metadataPath: resolved.metadataPath,
					diagnostics: [
						stopped.stderr ||
							stopped.stdout ||
							`pi-bridge stop failed (${stopped.exitCode})`,
					],
				},
			);
		const updated = {
			...metadata,
			status: stoppedStatus,
			updatedAt: now,
			lastControl: {
				command: "stop" as const,
				transport: "bridge" as const,
				status: "accepted" as const,
				at: now,
			},
		};
		await writeExternalWorkspaceMetadata(updated);
		return {
			ok: true,
			command: "stop",
			taskId: metadata.taskId,
			status: updated.status,
			data: publicValue({
				taskId: metadata.taskId,
				transport: "bridge",
				status: updated.status,
				metadataPath: resolved.metadataPath,
				lastControl: updated.lastControl,
			}) as Record<string, unknown>,
			diagnostics: [],
		};
	}
	const fallbackReason = `bridge unavailable: ${metadata.bridge.status}`;
	if (!args.allowTmuxFallback)
		throw new CliRuntimeError(
			"TMUX_FALLBACK_NOT_ALLOWED",
			"No live bridge target is available and tmux fallback was not explicitly allowed.",
			4,
			false,
			{
				taskId: metadata.taskId,
				metadataPath: resolved.metadataPath,
				fallbackReason,
			},
		);
	if (!metadata.tmux.session)
		throw new CliRuntimeError(
			"BRIDGE_UNAVAILABLE",
			"No live bridge target or verified tmux fallback target is available.",
			5,
			true,
			{
				taskId: metadata.taskId,
				metadataPath: resolved.metadataPath,
				fallbackReason,
			},
		);
	const inspected = await inspectWorkspaceTmuxSession({
		sessionName: metadata.tmux.session,
		expectedCwd: metadata.workspace,
		exec,
	});
	if (!inspected.verified)
		throw new CliRuntimeError(
			"BRIDGE_UNAVAILABLE",
			"No live bridge target or verified tmux fallback target is available.",
			5,
			true,
			{
				taskId: metadata.taskId,
				metadataPath: resolved.metadataPath,
				fallbackReason,
				tmuxReason: inspected.reason ?? "unverified",
			},
		);
	const killed = await exec(
		"tmux",
		["kill-session", "-t", metadata.tmux.session],
		{ cwd: metadata.workspace, timeoutMs: 5000 },
	);
	if (killed.exitCode !== 0)
		throw new CliRuntimeError(
			"BRIDGE_COMMAND_FAILED",
			"Tmux stop command failed",
			5,
			true,
			{
				taskId: metadata.taskId,
				metadataPath: resolved.metadataPath,
				diagnostics: [
					killed.stderr ||
						killed.stdout ||
						`tmux kill failed (${killed.exitCode})`,
				],
			},
		);
	const updated = {
		...metadata,
		status: stoppedStatus,
		updatedAt: now,
		lastControl: {
			command: "stop" as const,
			transport: "tmux-fallback" as const,
			status: "accepted" as const,
			at: now,
		},
	};
	await writeExternalWorkspaceMetadata(updated);
	return {
		ok: true,
		command: "stop",
		taskId: metadata.taskId,
		status: updated.status,
		data: publicValue({
			taskId: metadata.taskId,
			transport: "tmux",
			fallback: true,
			fallbackReason,
			status: updated.status,
			metadataPath: resolved.metadataPath,
			lastControl: updated.lastControl,
		}) as Record<string, unknown>,
		diagnostics: [fallbackReason],
	};
}

async function stateEnvelope(
	args: PiWorkspaceCliArgs,
	root: string,
): Promise<CliSuccess> {
	const requestedTaskId = args.taskId!;
	let resolved: Awaited<ReturnType<typeof resolveExternalWorkspaceMetadata>>;
	try {
		resolved = await resolveExternalWorkspaceMetadata(root, requestedTaskId);
	} catch (error) {
		const message = error instanceof Error ? error.message : String(error);
		const metadataPath = path.join(
			root,
			requestedTaskId,
			EXTERNAL_METADATA_FILE,
		);
		if (/not found/i.test(message))
			throw new CliRuntimeError("WORKSPACE_NOT_FOUND", message, 3, true, {
				workspaceRoot: root,
				taskId: requestedTaskId,
			});
		throw new CliRuntimeError("IO_ERROR", message, 6, false, {
			workspaceRoot: root,
			taskId: requestedTaskId,
			metadataPath,
		});
	}
	const resultState = await resolveExternalWorkspaceResult(resolved.metadata);
	const effectiveStatus = resultState.result
		? mergeExternalWorkspaceStatus(
				resolved.metadata.status,
				resultState.result.status,
			)
		: resolved.metadata.status;
	const metadata =
		effectiveStatus === resolved.metadata.status
			? resolved.metadata
			: { ...resolved.metadata, status: effectiveStatus };
	const data = {
		...metadata,
		metadata,
		metadataPath: resolved.metadataPath,
		source: resolved.source,
		bridge: metadata.bridge,
		tmux: metadata.tmux,
		resultAvailable: resultState.resultAvailable,
		resultPath: resultState.resultPath,
		...(resultState.result ? { result: resultState.result } : {}),
		runtime: {
			refresh: "deferred",
			bridge: metadata.bridge,
			tmux: metadata.tmux,
			diagnostics: [
				"Live bridge/tmux refresh is deferred in this list/state CLI slice.",
			],
		},
	};
	return {
		ok: true,
		command: "state",
		taskId: metadata.taskId,
		status: effectiveStatus,
		data: publicValue(data) as Record<string, unknown>,
		diagnostics: [
			"Live bridge/tmux refresh is deferred in this list/state CLI slice.",
		],
	};
}

export async function runPiWorkspaceCli(
	argv: string[],
	io: Pick<NodeJS.Process, "stdout" | "stderr"> &
		Partial<Pick<NodeJS.Process, "cwd">> = process,
): Promise<number> {
	let parsed: PiWorkspaceCliArgs | undefined;
	try {
		parsed = parsePiWorkspaceCliArgs(argv);
		const root = workspaceRoot(io);
		const exec = commandExecutor(io as Partial<{ exec: CommandExecutor }>);
		const response =
			parsed.command === "create"
				? await createEnvelope(parsed, root)
				: ["send", "steer", "follow-up"].includes(parsed.command)
					? await controlEnvelope(parsed, root, exec)
					: parsed.command === "history"
						? await historyEnvelope(parsed, root, exec)
						: parsed.command === "result"
							? await resultEnvelope(parsed, root)
							: parsed.command === "stop"
								? await stopEnvelope(parsed, root, exec)
								: parsed.command === "list"
									? await listEnvelope(parsed, root)
									: parsed.command === "state"
										? await stateEnvelope(parsed, root)
										: envelope(parsed);
		io.stdout.write(`${JSON.stringify(response)}\n`);
		return 0;
	} catch (error) {
		io.stdout.write(`${JSON.stringify(errorEnvelope(error, parsed))}\n`);
		return error instanceof CliRuntimeError ? error.exitCode : 2;
	}
}
