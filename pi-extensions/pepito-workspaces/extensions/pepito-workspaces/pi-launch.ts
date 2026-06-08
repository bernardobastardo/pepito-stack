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
	const bridgeExpected = Boolean(
		bridgeSupport.bridgeExtension && bridgeSupport.bridgeBin,
	);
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
		bridgeAvailable: bridgeExpected,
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
	let bridgeInstance:
		| { pid?: string; socket?: string }
		| undefined;
	let bridgeDiscoveryFailed = false;
	const bridgeMetadata = () => ({
		...baseLaunch.bridge,
		pid: bridgeInstance?.pid ?? null,
		socket: bridgeInstance?.socket ?? null,
		status: (bridgeInstance
			? "live"
			: bridgeSupport.bridgeBin
				? "missing"
				: "unavailable") as "live" | "missing" | "unavailable",
		discoveredAt: bridgeInstance ? new Date().toISOString() : undefined,
	});
	const markPromptsAfterLaunch = (ok: boolean) => {
		for (const prompt of prompts) {
			prompt.status = ok ? "waiting-confirmation" : "manual-action-required";
			prompt.deliveryState = ok
				? "waiting-confirmation"
				: "manual-action-required";
			prompt.deliveryMethod = ok && !bridgeExpected ? "initial-cli" : "manual";
			prompt.diagnostics = [
				...(prompt.diagnostics ?? []),
				ok
					? bridgeExpected
						? "Pi was launched; waiting for pi-bridge prompt delivery."
						: "Pi was launched with the prompt file because bridge delivery is unavailable."
					: "Pi launch failed; prompt requires manual fallback.",
			];
		}
	};
	const hasSessionMarker = async () => {
		try {
			await fsp.stat(paths.sessionFile);
			return true;
		} catch {
			return false;
		}
	};
	const deliverPromptsViaBridge = async () => {
		if (!bridgeSupport.bridgeBin || prompts.length === 0) return;
		const discovered = await discoverWorkspaceBridge({
			bridgeBin: bridgeSupport.bridgeBin,
			sessionFile: paths.sessionFile,
			exec: options.exec,
			timeoutMs: options.settings?.workspaceBridgeDiscoveryTimeoutMs ?? 5000,
		});
		if (!discovered.instance) {
			bridgeDiscoveryFailed = true;
			for (const prompt of prompts)
				prompt.diagnostics = [
					...(prompt.diagnostics ?? []),
					...discovered.diagnostics,
				];
			return;
		}
		bridgeDiscoveryFailed = false;
		bridgeInstance = discovered.instance;
		for (const prompt of prompts) {
			if (prompt.deliveryState === "sent" || prompt.status === "sent") continue;
			const content = await fsp.readFile(prompt.promptArtifact, "utf8");
			const sent = await sendWorkspacePromptViaBridge({
				bridgeBin: bridgeSupport.bridgeBin,
				instance: discovered.instance,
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
			prompt.bridgePid = discovered.instance.pid;
			prompt.bridgeSocket = discovered.instance.socket;
			prompt.diagnostics = sent.diagnostics;
		}
	};
	const deliverPromptsViaTmuxFallback = async (
		targetPane?: string,
		allowWithoutBridgeExpected = false,
	) => {
		if (!targetPane || prompts.length === 0) return;
		if (bridgeExpected && !bridgeDiscoveryFailed) return;
		if (!bridgeExpected && !allowWithoutBridgeExpected) return;
		for (const prompt of prompts) {
			if (prompt.deliveryState === "sent" || prompt.status === "sent") continue;
			const bufferName = safeFileName(`pepito-${prompt.id}`).slice(0, 48);
			const handoff = `@${prompt.promptArtifact} ${PROMPT_FILE_INSTRUCTION}`;
			const setBuffer = await options.exec("tmux", [
				"set-buffer",
				"-b",
				bufferName,
				handoff,
			]);
			const paste =
				setBuffer.exitCode === 0
					? await options.exec("tmux", [
							"paste-buffer",
							"-t",
							targetPane,
							"-b",
							bufferName,
						])
					: setBuffer;
			const enter =
				paste.exitCode === 0
					? await options.exec("tmux", ["send-keys", "-t", targetPane, "Enter"])
					: paste;
			await options.exec("tmux", ["delete-buffer", "-b", bufferName]).catch(
				() => undefined,
			);
			if (
				setBuffer.exitCode === 0 &&
				paste.exitCode === 0 &&
				enter.exitCode === 0
			) {
				prompt.status = "sent";
				prompt.deliveryState = "sent";
				prompt.deliveryMethod = "artifact";
				prompt.sentAt = new Date().toISOString();
				prompt.diagnostics = [
					"pi-bridge did not become available; prompt artifact was delivered through tmux fallback.",
				];
			} else {
				prompt.status = "manual-action-required";
				prompt.deliveryState = "manual-action-required";
				prompt.deliveryMethod = "manual";
				prompt.diagnostics = [
					...(prompt.diagnostics ?? []),
					setBuffer.stderr ||
						paste.stderr ||
						enter.stderr ||
						"tmux prompt fallback failed",
				];
			}
		}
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
	const launcherFile = await writeWorkspacePiLauncher({
		taskWorkspacePath: options.taskWorkspacePath,
		taskRef: options.taskRef,
		sessionFile: paths.sessionFile,
		promptArtifact,
		bridgeExtension: bridgeSupport.bridgeExtension,
		bridgeDeliveryExpected: bridgeExpected,
	});
	const has = await options.exec("tmux", ["has-session", "-t", sessionName]);
	if (has.exitCode === 0) {
		const diagnostics = [
			"Existing tmux session found; reusing it for workspace Pi launch.",
		];
		let existingPiPane: string | undefined;
		const pane = await options.exec(
			"tmux",
			[
				"display-message",
				"-p",
				"-t",
				sessionName,
				"#{pane_id}\t#{pane_current_command}\t#{pane_current_path}",
			],
			{ timeoutMs: 1500 },
		);
		if (pane.exitCode === 0) {
			const [paneId, currentCommand, currentPath] = pane.stdout
				.trim()
				.split("\t");
			if (currentPath) {
				try {
					const actual = await fsp.realpath(currentPath);
					const expected = await fsp.realpath(options.taskWorkspacePath);
					if (actual !== expected)
						diagnostics.push(
							`Existing tmux pane cwd differs from workspace: ${actual}`,
						);
					else if (
						paneId &&
						currentCommand === "pi" &&
						(await hasSessionMarker())
					)
						existingPiPane = paneId;
				} catch {
					diagnostics.push("Existing tmux pane cwd could not be verified.");
				}
			}
		} else
			diagnostics.push(
				pane.stderr || "Existing tmux pane could not be inspected.",
			);
		await deliverPromptsViaBridge();
		let launchedInExisting = false;
		let launchedPane: string | undefined;
		if (!bridgeInstance && !existingPiPane) {
			const launched = await options.exec("tmux", [
				"new-window",
				"-P",
				"-F",
				"#{pane_id}",
				"-t",
				sessionName,
				"-n",
				"pi",
				"-c",
				options.taskWorkspacePath,
				"bash",
				launcherFile,
			]);
			launchedInExisting = launched.exitCode === 0;
			launchedPane = launched.stdout.trim() || undefined;
			markPromptsAfterLaunch(launchedInExisting);
			if (launchedInExisting) {
				await deliverPromptsViaBridge();
				await deliverPromptsViaTmuxFallback(launchedPane);
			} else
				diagnostics.push(
					launched.stderr ||
						launched.stdout ||
						"Pi launch in existing tmux session failed.",
				);
		} else if (!bridgeInstance && existingPiPane) {
			await deliverPromptsViaTmuxFallback(existingPiPane, true);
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
				status: "reused",
				tmuxCreated: false,
				launcherFile,
				startedAt: launchedInExisting ? now : undefined,
				bridge: bridgeMetadata(),
				bridgePid: bridgeInstance?.pid ?? null,
				bridgeSocket: bridgeInstance?.socket ?? null,
				diagnostics,
			},
			prompts,
		};
		if (
			options.requireLaunch &&
			!bridgeInstance &&
			!existingPiPane &&
			!launchedInExisting
		)
			throw new WorkspaceLaunchHandoffError(
				"Strict launch failed: existing session launch failed",
				tmux,
			);
		if (
			options.requirePromptDelivery &&
			prompts.some(
				(prompt) =>
					prompt.deliveryState !== "sent" && prompt.status !== "sent",
			)
		) {
			throw new WorkspaceLaunchHandoffError(
				"Strict prompt delivery failed",
				tmux,
			);
		}
		return tmux;
	}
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
	let launchedPane: string | undefined;
	if (ok) {
		const pane = await options.exec(
			"tmux",
			["display-message", "-p", "-t", sessionName, "#{pane_id}"],
			{ timeoutMs: 1500 },
		);
		launchedPane = pane.exitCode === 0 ? pane.stdout.trim() : undefined;
	}
	markPromptsAfterLaunch(ok);
	if (ok) {
		await deliverPromptsViaBridge();
		await deliverPromptsViaTmuxFallback(launchedPane);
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
			bridge: bridgeMetadata(),
			bridgePid: bridgeInstance?.pid ?? null,
			bridgeSocket: bridgeInstance?.socket ?? null,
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
