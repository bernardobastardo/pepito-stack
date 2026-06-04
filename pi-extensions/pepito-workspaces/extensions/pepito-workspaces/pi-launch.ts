import * as fsp from "node:fs/promises";
import * as path from "node:path";
import {
	discoverWorkspaceBridge,
	resolveWorkspaceBridgeSupport,
	sendWorkspacePromptViaBridge,
} from "./bridge.ts";
import { tmuxSessionName } from "./names.ts";
import type {
	CommandExecutor,
	WorkspacePromptMetadata,
	WorkspaceSettings,
	WorkspaceTmuxMetadata,
} from "./types.ts";

export class WorkspaceLaunchHandoffError extends Error {
	override name = "WorkspaceLaunchHandoffError";
	readonly tmux: WorkspaceTmuxMetadata;
	constructor(message: string, tmux: WorkspaceTmuxMetadata) {
		super(message);
		this.tmux = tmux;
	}
}

export function safeFileName(value: string): string {
	return (
		value
			.trim()
			.toLowerCase()
			.replace(/[^a-z0-9._-]+/g, "-")
			.replace(/-+/g, "-")
			.replace(/^-|-$/g, "") || "workspace"
	);
}

export function shellQuote(value: string): string {
	return `'${value.replace(/'/g, "'\\''")}'`;
}

export const PROMPT_FILE_INSTRUCTION =
	"Follow the instructions in the attached prompt file.";

export function getPiInvocation(args: string[]): {
	command: string;
	args: string[];
} {
	const piBin = process.env.PI_BIN?.trim() || "pi";
	return { command: piBin, args };
}

export function workspaceLaunchPaths(taskWorkspacePath: string): {
	stateDir: string;
	sessionFile: string;
	launcherFile: string;
	promptsDir: string;
} {
	const stateDir = path.join(taskWorkspacePath, ".pepito-workspace");
	return {
		stateDir,
		sessionFile: path.join(stateDir, "pi", "session.jsonl"),
		launcherFile: path.join(stateDir, "launchers", "pi.sh"),
		promptsDir: path.join(stateDir, "prompts"),
	};
}

export function operationId(prefix = "prompt"): string {
	return `${new Date().toISOString().replace(/[-:.]/g, "").slice(0, 15)}-${safeFileName(prefix).slice(0, 24)}-${Math.random().toString(16).slice(2, 8)}`;
}

export function buildLauncherScript(options: {
	cwd: string;
	command: string;
	args: string[];
	env?: Record<string, string | undefined>;
	beforeExec?: string[];
}): string {
	const envLines = Object.entries(options.env ?? {})
		.filter((entry): entry is [string, string] => typeof entry[1] === "string")
		.map(([key, value]) => `export ${key}=${shellQuote(value)}`);
	const command = [options.command, ...options.args].map(shellQuote).join(" ");
	return [
		"#!/usr/bin/env bash",
		"set -euo pipefail",
		`cd ${shellQuote(options.cwd)}`,
		...envLines,
		...(options.beforeExec ?? []),
		`exec ${command}`,
		"",
	].join("\n");
}

export async function writePromptArtifact(options: {
	taskWorkspacePath: string;
	operationId: string;
	prompt: string;
	kind: "initial" | "follow-up";
}): Promise<WorkspacePromptMetadata> {
	const paths = workspaceLaunchPaths(options.taskWorkspacePath);
	await fsp.mkdir(paths.promptsDir, { recursive: true, mode: 0o700 });
	const promptArtifact = path.join(
		paths.promptsDir,
		`${safeFileName(options.operationId)}.md`,
	);
	await fsp.writeFile(promptArtifact, options.prompt, {
		encoding: "utf8",
		mode: 0o600,
	});
	return {
		id: options.operationId,
		kind: options.kind,
		status: "written",
		promptArtifact,
		createdAt: new Date().toISOString(),
		fallbackCommands: [`cat ${shellQuote(promptArtifact)}`],
	};
}

export async function writeWorkspacePiLauncher(options: {
	taskWorkspacePath: string;
	taskRef: string;
	sessionFile: string;
	promptArtifact?: string;
	bridgeExtension?: string;
	bridgeDeliveryExpected?: boolean;
}): Promise<string> {
	const paths = workspaceLaunchPaths(options.taskWorkspacePath);
	await fsp.mkdir(path.dirname(options.sessionFile), {
		recursive: true,
		mode: 0o700,
	});
	await fsp.mkdir(path.dirname(paths.launcherFile), {
		recursive: true,
		mode: 0o700,
	});
	const args = ["--session", options.sessionFile];
	if (options.bridgeExtension) args.push("-e", options.bridgeExtension);
	if (options.promptArtifact && !options.bridgeDeliveryExpected)
		args.push(`@${options.promptArtifact}`, PROMPT_FILE_INSTRUCTION);
	const pi = getPiInvocation(args);
	const script = buildLauncherScript({
		cwd: options.taskWorkspacePath,
		command: pi.command,
		args: pi.args,
		env: {
			PI_WORKSPACE_TASK_REF: options.taskRef,
			PI_WORKSPACE_ROOT: options.taskWorkspacePath,
			PI_WORKSPACE_SESSION_FILE: options.sessionFile,
		},
	});
	await fsp.writeFile(paths.launcherFile, script, {
		encoding: "utf8",
		mode: 0o700,
	});
	await fsp.chmod(paths.launcherFile, 0o700).catch(() => undefined);
	return paths.launcherFile;
}

export async function launchWorkspacePi(options: {
	taskRef: string;
	taskWorkspacePath: string;
	exec: CommandExecutor;
	prompt?: string;
	promptKind: "initial" | "follow-up";
	launchPi: boolean;
	requireLaunch?: boolean;
	requirePromptDelivery?: boolean;
	settings?: Partial<WorkspaceSettings>;
}): Promise<WorkspaceTmuxMetadata> {
	const sessionName = tmuxSessionName(options.taskRef);
	const paths = workspaceLaunchPaths(options.taskWorkspacePath);
	const bridgeSupport = await resolveWorkspaceBridgeSupport({
		cwd: options.taskWorkspacePath,
		exec: options.exec,
		settings: options.settings as WorkspaceSettings | undefined,
	});
	const fallbackCommands = [
		`cd ${shellQuote(options.taskWorkspacePath)}`,
		`tmux attach -t ${shellQuote(sessionName)}`,
		`pi --session ${shellQuote(paths.sessionFile)}`,
	];
	const prompts: WorkspacePromptMetadata[] = [];
	let promptArtifact: string | undefined;
	if (options.prompt !== undefined) {
		const prompt = await writePromptArtifact({
			taskWorkspacePath: options.taskWorkspacePath,
			operationId: operationId(options.promptKind),
			prompt: options.prompt,
			kind: options.promptKind,
		});
		promptArtifact = prompt.promptArtifact;
		prompts.push({
			...prompt,
			status: "manual-action-required",
			deliveryState: "manual-action-required",
			deliveryMethod: "manual",
			diagnostics: [
				"Prompt delivery uses artifact handoff; direct delivery is not verified in this runtime.",
			],
			fallbackCommands: [
				...prompt.fallbackCommands,
				`pi --session ${shellQuote(paths.sessionFile)} @${shellQuote(prompt.promptArtifact)} ${shellQuote(PROMPT_FILE_INSTRUCTION)}`,
			],
		});
	}
	if (!options.launchPi) {
		return {
			enabled: true,
			available: false,
			sessionName,
			created: false,
			launchPi: false,
			fallbackCommands,
			prompts,
		};
	}
	const now = new Date().toISOString();
	const baseLaunch = {
		enabled: true,
		requested: true,
		launchPi: true,
		cwd: options.taskWorkspacePath,
		tmuxSessionName: sessionName,
		sessionFile: paths.sessionFile,
		updatedAt: now,
		fallbackCommands,
		bridgeExtension: bridgeSupport.bridgeExtension ?? null,
		bridgeBin: bridgeSupport.bridgeBin ?? null,
		bridgeAvailable: Boolean(
			bridgeSupport.bridgeExtension && bridgeSupport.bridgeBin,
		),
		bridge: {
			extensionPath: bridgeSupport.bridgeExtension ?? null,
			binPath: bridgeSupport.bridgeBin ?? null,
			sessionFile: paths.sessionFile,
			status: (bridgeSupport.bridgeBin ? "unknown" : "unavailable") as
				| "unknown"
				| "unavailable",
			diagnostics: bridgeSupport.diagnostics,
		},
	};
	const version = await options.exec("tmux", ["-V"]);
	if (version.exitCode !== 0) {
		const tmux: WorkspaceTmuxMetadata = {
			enabled: true,
			available: false,
			sessionName,
			created: false,
			launchPi: true,
			fallbackCommands,
			launch: {
				...baseLaunch,
				status: "unavailable",
				diagnostics: [version.stderr || version.stdout || "tmux unavailable"],
			},
			prompts,
		};
		if (options.requireLaunch)
			throw new WorkspaceLaunchHandoffError(
				"Strict launch failed: unavailable",
				tmux,
			);
		if (options.requirePromptDelivery && prompts.length > 0)
			throw new WorkspaceLaunchHandoffError(
				"Strict prompt delivery failed: unavailable",
				tmux,
			);
		return tmux;
	}
	const has = await options.exec("tmux", ["has-session", "-t", sessionName]);
	if (has.exitCode === 0) {
		for (const prompt of prompts) {
			prompt.status = "manual-action-required";
			prompt.deliveryState = "manual-action-required";
			prompt.deliveryMethod = "manual";
		}
		const tmux: WorkspaceTmuxMetadata = {
			enabled: true,
			available: true,
			sessionName,
			created: false,
			launchPi: true,
			fallbackCommands,
			launch: {
				...baseLaunch,
				status: "unverified",
				tmuxCreated: false,
				diagnostics: [
					"Existing tmux session found; workspace cwd/ownership is unverified, so prompt delivery is manual fallback.",
				],
			},
			prompts,
		};
		if (options.requireLaunch)
			throw new WorkspaceLaunchHandoffError(
				"Strict launch failed: existing session unverified",
				tmux,
			);
		if (options.requirePromptDelivery && prompts.length > 0)
			throw new WorkspaceLaunchHandoffError(
				"Strict prompt delivery failed: existing session unverified",
				tmux,
			);
		return tmux;
	}
	const launcherFile = await writeWorkspacePiLauncher({
		taskWorkspacePath: options.taskWorkspacePath,
		taskRef: options.taskRef,
		sessionFile: paths.sessionFile,
		promptArtifact,
		bridgeExtension: bridgeSupport.bridgeExtension,
		bridgeDeliveryExpected: Boolean(
			bridgeSupport.bridgeExtension && bridgeSupport.bridgeBin,
		),
	});
	const created = await options.exec("tmux", [
		"new-session",
		"-d",
		"-s",
		sessionName,
		"-c",
		options.taskWorkspacePath,
		"bash",
		launcherFile,
	]);
	const ok = created.exitCode === 0;
	for (const prompt of prompts) {
		prompt.status = ok ? "waiting-confirmation" : "manual-action-required";
		prompt.deliveryState = ok
			? "waiting-confirmation"
			: "manual-action-required";
		prompt.deliveryMethod =
			ok && !(bridgeSupport.bridgeExtension && bridgeSupport.bridgeBin)
				? "initial-cli"
				: "manual";
		prompt.diagnostics = [
			...(prompt.diagnostics ?? []),
			ok
				? "Pi was launched, but live prompt delivery is not yet confirmed."
				: "Pi launch failed; prompt requires manual fallback.",
		];
	}
	if (ok && prompts.length > 0 && bridgeSupport.bridgeBin) {
		const discovered = await discoverWorkspaceBridge({
			bridgeBin: bridgeSupport.bridgeBin,
			sessionFile: paths.sessionFile,
			exec: options.exec,
			timeoutMs: options.settings?.workspaceBridgeDiscoveryTimeoutMs ?? 5000,
		});
		const instance = discovered.instance;
		if (instance) {
			for (const prompt of prompts) {
				const content = await fsp.readFile(prompt.promptArtifact, "utf8");
				const sent = await sendWorkspacePromptViaBridge({
					bridgeBin: bridgeSupport.bridgeBin,
					instance,
					prompt: content,
					cwd: options.taskWorkspacePath,
					exec: options.exec,
					maxOutputBytes: 512,
				});
				prompt.status = sent.deliveryState;
				prompt.deliveryState = sent.deliveryState;
				prompt.deliveryMethod = "bridge";
				prompt.sentAt = sent.sentAt;
				prompt.acceptedAt = sent.accepted ? sent.sentAt : undefined;
				prompt.bridgeCommand = sent.command;
				prompt.bridgeArgs = sent.args;
				prompt.bridgePid = instance.pid;
				prompt.bridgeSocket = instance.socket;
				prompt.diagnostics = sent.diagnostics;
			}
		} else {
			for (const prompt of prompts)
				prompt.diagnostics = [
					...(prompt.diagnostics ?? []),
					...discovered.diagnostics,
				];
		}
	}
	const tmux: WorkspaceTmuxMetadata = {
		enabled: true,
		available: ok,
		sessionName,
		created: ok,
		launchPi: true,
		fallbackCommands,
		launch: {
			...baseLaunch,
			status: ok ? "launched" : "failed",
			tmuxCreated: ok,
			launcherFile,
			startedAt: ok ? now : undefined,
			diagnostics: ok
				? []
				: [
						created.stderr ||
							created.stdout ||
							`tmux launch failed (${created.exitCode})`,
					],
		},
		prompts,
	};
	if (!ok && options.requireLaunch)
		throw new WorkspaceLaunchHandoffError("Strict launch failed: failed", tmux);
	if (
		options.requirePromptDelivery &&
		prompts.some(
			(prompt) => prompt.deliveryState !== "sent" && prompt.status !== "sent",
		)
	) {
		throw new WorkspaceLaunchHandoffError(
			"Strict prompt delivery failed",
			tmux,
		);
	}
	return tmux;
}
