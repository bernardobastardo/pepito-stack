import * as path from "node:path";
import * as fsp from "node:fs/promises";
import {
	discoverWorkspaceBridge,
	normalizePromptDeliveryState,
	resolvePiBridgeBin,
} from "./bridge.ts";
import { launchWorkspacePi, shellQuote } from "./pi-launch.ts";
import { tmuxSessionName } from "./names.ts";
import {
	type CommandExecutor,
	type WorkspaceMetadata,
	type WorkspaceRuntimeVerification,
	type WorkspaceSettings,
	WorkspaceValidationError,
} from "./types.ts";

export async function prepareTmux(options: {
	enabled: boolean;
	taskRef: string;
	cwd: string;
	exec: CommandExecutor;
}): Promise<{
	enabled: boolean;
	available: boolean;
	sessionName?: string;
	created: boolean;
	fallbackCommands: string[];
}> {
	const sessionName = tmuxSessionName(options.taskRef);
	const fallbackCommands = [
		`cd ${shellQuote(options.cwd)}`,
		`tmux new-session -s ${shellQuote(sessionName)} -c ${shellQuote(options.cwd)}`,
		`tmux attach -t ${shellQuote(sessionName)}`,
	];
	if (!options.enabled)
		return {
			enabled: false,
			available: false,
			sessionName,
			created: false,
			fallbackCommands: [`cd ${shellQuote(options.cwd)}`],
		};
	const version = await options.exec("tmux", ["-V"]);
	if (version.exitCode !== 0)
		return {
			enabled: true,
			available: false,
			sessionName,
			created: false,
			fallbackCommands,
		};
	const has = await options.exec("tmux", ["has-session", "-t", sessionName]);
	if (has.exitCode === 0)
		return {
			enabled: true,
			available: true,
			sessionName,
			created: false,
			fallbackCommands,
		};
	const created = await options.exec("tmux", [
		"new-session",
		"-d",
		"-s",
		sessionName,
		"-c",
		options.cwd,
	]);
	return {
		enabled: true,
		available: created.exitCode === 0,
		sessionName,
		created: created.exitCode === 0,
		fallbackCommands,
	};
}

export async function prepareWorkspaceTmux(options: {
	enabled: boolean;
	launchPi: boolean;
	taskRef: string;
	taskWorkspacePath: string;
	exec: CommandExecutor;
	prompt?: string;
	promptKind?: "initial" | "follow-up";
	requireLaunch?: boolean;
	requirePromptDelivery?: boolean;
	settings?: Partial<WorkspaceSettings>;
}): Promise<NonNullable<WorkspaceMetadata["tmux"]>> {
	if (options.launchPi) {
		return launchWorkspacePi({
			taskRef: options.taskRef,
			taskWorkspacePath: options.taskWorkspacePath,
			exec: options.exec,
			prompt: options.prompt,
			promptKind: options.promptKind ?? "initial",
			launchPi: true,
			requireLaunch: options.requireLaunch,
			requirePromptDelivery: options.requirePromptDelivery,
			settings: options.settings,
		});
	}
	return {
		...(await prepareTmux({
			enabled: options.enabled,
			taskRef: options.taskRef,
			cwd: options.taskWorkspacePath,
			exec: options.exec,
		})),
		launchPi: false,
	};
}

export async function inspectWorkspaceTmuxSession(options: {
	sessionName: string;
	expectedCwd: string;
	exec: CommandExecutor;
}): Promise<{
	exists: boolean;
	verified: boolean;
	reason?: "missing" | "cwd-mismatch" | "uninspectable";
	panePid?: string;
	actualCwd?: string;
}> {
	const has = await options.exec(
		"tmux",
		["has-session", "-t", options.sessionName],
		{ timeoutMs: 1500 },
	);
	if (has.exitCode !== 0)
		return { exists: false, verified: false, reason: "missing" };
	const pane = await options.exec(
		"tmux",
		["display-message", "-p", "-t", options.sessionName, "#{pane_pid}"],
		{ timeoutMs: 1500 },
	);
	const [panePid, reportedCwd] = pane.stdout.trim().split(/\s+/);
	if (!panePid || pane.exitCode !== 0)
		return { exists: true, verified: false, reason: "uninspectable" };
	try {
		const actualCwd = reportedCwd
			? await fsp.realpath(reportedCwd)
			: await fsp.realpath(`/proc/${panePid}/cwd`);
		const expected = await fsp.realpath(options.expectedCwd);
		return {
			exists: true,
			verified: actualCwd === expected,
			reason: actualCwd === expected ? undefined : "cwd-mismatch",
			panePid,
			actualCwd,
		};
	} catch {
		return { exists: true, verified: false, reason: "uninspectable", panePid };
	}
}

export async function attachWorkspaceTmuxSession(options: {
	sessionName: string;
	expectedCwd: string;
	exec: CommandExecutor;
	requireVerified: boolean;
}): Promise<{
	attached: boolean;
	fallbackCommands: string[];
	diagnostics: string[];
}> {
	const fallbackCommands = [
		`tmux attach -t ${shellQuote(options.sessionName)}`,
	];
	const inspected = await inspectWorkspaceTmuxSession(options);
	if (!inspected.exists)
		return {
			attached: false,
			fallbackCommands,
			diagnostics: ["tmux session is missing"],
		};
	if (options.requireVerified && !inspected.verified)
		return {
			attached: false,
			fallbackCommands,
			diagnostics: [
				`tmux session is unverified: ${inspected.reason ?? "unknown"}`,
			],
		};
	const attached = await options.exec("tmux", [
		"attach-session",
		"-t",
		options.sessionName,
	]);
	return {
		attached: attached.exitCode === 0,
		fallbackCommands,
		diagnostics:
			attached.exitCode === 0 ? [] : [attached.stderr || "tmux attach failed"],
	};
}

export async function cleanWorkspaceRuntime(options: {
	metadata: WorkspaceMetadata;
	exec: CommandExecutor;
	confirm: boolean;
}): Promise<{
	cleaned: boolean;
	removedWorkspacePath: string;
	killedTmux: boolean;
	diagnostics: string[];
}> {
	if (options.confirm !== true)
		throw new WorkspaceValidationError("clean requires confirm");
	const workspaceRoot = path.resolve(options.metadata.workspaceRoot);
	const taskWorkspacePath = path.resolve(options.metadata.taskWorkspacePath);
	const relative = path.relative(workspaceRoot, taskWorkspacePath);
	if (
		!relative ||
		relative === "." ||
		relative.startsWith("..") ||
		path.isAbsolute(relative)
	)
		throw new WorkspaceValidationError(
			"Refusing to clean workspace outside workspaceRoot",
		);
	const diagnostics: string[] = [];
	let killedTmux = false;
	const sessionName =
		options.metadata.tmux?.launch?.tmuxSessionName ??
		options.metadata.tmux?.sessionName ??
		undefined;
	if (sessionName) {
		const inspected = await inspectWorkspaceTmuxSession({
			sessionName,
			expectedCwd: taskWorkspacePath,
			exec: options.exec,
		});
		if (inspected.exists && inspected.verified) {
			const killed = await options.exec("tmux", [
				"kill-session",
				"-t",
				sessionName,
			]);
			killedTmux = killed.exitCode === 0;
			if (!killedTmux) diagnostics.push(killed.stderr || "tmux kill failed");
		} else if (inspected.exists) {
			diagnostics.push(
				`tmux session not killed because it is unverified: ${inspected.reason ?? "unknown"}`,
			);
		}
	}
	await fsp.rm(taskWorkspacePath, { recursive: true, force: true });
	return {
		cleaned: true,
		removedWorkspacePath: taskWorkspacePath,
		killedTmux,
		diagnostics,
	};
}

async function sessionFileState(
	file?: string | null,
): Promise<WorkspaceRuntimeVerification["sessionFile"]> {
	if (!file) return "unknown";
	try {
		const stat = await fsp.stat(file);
		return stat.size > 0 ? "present" : "empty";
	} catch {
		return "missing";
	}
}

export async function verifyWorkspaceRuntime(options: {
	metadata: WorkspaceMetadata;
	exec: CommandExecutor;
	bridgeTimeoutMs?: number;
	maxOutputBytes: number;
	settings?: Partial<WorkspaceSettings>;
}): Promise<WorkspaceRuntimeVerification> {
	const metadata = options.metadata;
	const sessionName =
		metadata.tmux?.launch?.tmuxSessionName ??
		metadata.tmux?.sessionName ??
		undefined;
	const sessionFile = metadata.tmux?.launch?.sessionFile ?? undefined;
	const diagnostics: string[] = [];
	const verification: WorkspaceRuntimeVerification = {
		tmux: sessionName ? "unverified" : "missing",
		cwd: "unknown",
		piProcess: "unknown",
		sessionFile: await sessionFileState(sessionFile),
		bridge: "unknown",
		latestPrompt: normalizePromptDeliveryState(metadata.tmux?.prompts?.at(-1)),
		sessionName,
		sessionFilePath: sessionFile ?? undefined,
		diagnostics,
		fallbackCommands:
			metadata.tmux?.fallbackCommands ??
			(sessionName
				? [`tmux attach -t ${shellQuote(sessionName)}`]
				: [`cd ${shellQuote(metadata.taskWorkspacePath)}`]),
	};
	if (!sessionName) {
		diagnostics.push("no tmux session recorded");
		return verification;
	}
	const version = await options.exec("tmux", ["-V"], { timeoutMs: 1500 });
	if (version.exitCode !== 0) {
		verification.tmux = "unavailable";
		return verification;
	}
	const has = await options.exec("tmux", ["has-session", "-t", sessionName], {
		timeoutMs: 1500,
	});
	if (has.exitCode !== 0) verification.tmux = "missing";
	else {
		verification.tmux = "alive";
		const pane = await options.exec(
			"tmux",
			[
				"display-message",
				"-p",
				"-t",
				sessionName,
				"#{pane_pid}\t#{pane_current_command}\t#{pane_current_path}",
			],
			{ timeoutMs: 1500 },
		);
		if (pane.exitCode === 0) {
			const [panePid, currentCommand, currentPath] = pane.stdout
				.trim()
				.split("\t");
			verification.panePid = panePid || undefined;
			if (currentPath) {
				try {
					const actual = await fsp.realpath(currentPath);
					const expected = await fsp.realpath(metadata.taskWorkspacePath);
					verification.actualCwd = actual;
					verification.cwd = actual === expected ? "verified" : "mismatch";
				} catch {
					verification.cwd = "uninspectable";
				}
			} else verification.cwd = "uninspectable";
			verification.piProcess = /^(pi|node|bun)$/i.test(currentCommand ?? "")
				? "running"
				: currentCommand
					? "not-pi"
					: "unknown";
		} else verification.cwd = "uninspectable";
	}
	if (options.settings?.workspaceBridgeEnabled === false) {
		verification.bridge = "unavailable";
		return verification;
	}
	const bridgeBin = await resolvePiBridgeBin({
		cwd: metadata.taskWorkspacePath,
		exec: options.exec,
		settings: options.settings as WorkspaceSettings | undefined,
	});
	if (!bridgeBin) verification.bridge = "unavailable";
	else if (!sessionFile || verification.sessionFile === "missing")
		verification.bridge = "unknown";
	else {
		const discovered = await discoverWorkspaceBridge({
			bridgeBin,
			sessionFile,
			exec: options.exec,
			timeoutMs: options.bridgeTimeoutMs ?? 0,
		});
		if (discovered.instance) {
			verification.bridge = "live";
			verification.bridgePid = discovered.instance.pid;
			verification.bridgeSocket = discovered.instance.socket;
		} else {
			verification.bridge = discovered.diagnostics.some((entry) =>
				/stale/i.test(entry),
			)
				? "stale"
				: "missing";
			diagnostics.push(...discovered.diagnostics);
		}
	}
	return verification;
}

export function openWorkspaceFallbacks(
	metadata: WorkspaceMetadata,
	repo?: string,
): string[] {
	let repos = metadata.repos;
	if (repo)
		repos = repos.filter(
			(entry) =>
				entry.repoId === repo ||
				entry.sourcePath.endsWith(repo) ||
				entry.worktreePath.endsWith(repo),
		);
	if (repos.length === 0)
		throw new WorkspaceValidationError(
			`No repo matched ${repo ?? "selection"}`,
		);
	if (repos.length > 1)
		throw new WorkspaceValidationError(
			`Choose a repo: ${repos.map((entry) => entry.repoId).join(", ")}`,
		);
	const commands = [`cd ${shellQuote(repos[0]!.worktreePath)}`];
	if (metadata.tmux?.sessionName)
		commands.push(`tmux attach -t ${shellQuote(metadata.tmux.sessionName)}`);
	return commands;
}
