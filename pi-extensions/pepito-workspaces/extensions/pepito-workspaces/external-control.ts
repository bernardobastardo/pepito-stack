import { inspectWorkspaceTmuxSession } from "./tmux.ts";
import {
	bridgeTargetArgs,
	sendWorkspacePromptViaBridge,
	type WorkspaceBridgeInstance,
} from "./bridge.ts";
import {
	writeExternalWorkspaceMetadata,
	type ExternalWorkspaceMetadata,
} from "./external-metadata.ts";
import type { CommandExecutor } from "./types.ts";

export type ExternalControlAction = "send" | "steer" | "follow-up";
export type ExternalControlErrorCode =
	| "BRIDGE_UNAVAILABLE"
	| "BRIDGE_COMMAND_FAILED"
	| "TMUX_FALLBACK_NOT_ALLOWED";

export class ExternalControlError extends Error {
	code: ExternalControlErrorCode;
	retryable: boolean;
	details?: Record<string, unknown>;
	diagnostics?: string[];

	constructor(
		code: ExternalControlErrorCode,
		message: string,
		retryable: boolean,
		details?: Record<string, unknown>,
		diagnostics?: string[],
	) {
		super(message);
		this.code = code;
		this.retryable = retryable;
		this.details = details;
		this.diagnostics = diagnostics;
	}
}

function instanceFromMetadata(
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

function deliverAs(
	action: ExternalControlAction,
): "auto" | "follow-up" | "steer" {
	if (action === "follow-up") return "follow-up";
	if (action === "steer") return "steer";
	return "auto";
}

async function persistLastControl(
	metadata: ExternalWorkspaceMetadata,
	lastControl: NonNullable<ExternalWorkspaceMetadata["lastControl"]>,
): Promise<ExternalWorkspaceMetadata> {
	const updated = {
		...metadata,
		updatedAt: lastControl.at,
		lastControl,
	};
	await writeExternalWorkspaceMetadata(updated);
	return updated;
}

export async function runExternalWorkspaceControl(options: {
	action: ExternalControlAction;
	message: string;
	metadata: ExternalWorkspaceMetadata;
	metadataPath: string;
	exec: CommandExecutor;
	allowTmuxFallback?: boolean;
	bridgeBin?: string;
	maxOutputBytes?: number;
}): Promise<{
	metadata: ExternalWorkspaceMetadata;
	data: Record<string, unknown>;
	diagnostics: string[];
}> {
	const bridgeBin = options.bridgeBin ?? "pi-bridge";
	const instance = instanceFromMetadata(options.metadata);
	if (instance) {
		const delivered = await sendWorkspacePromptViaBridge({
			bridgeBin,
			instance,
			prompt: options.message,
			cwd: options.metadata.workspace,
			deliverAs: deliverAs(options.action),
			exec: options.exec,
			maxOutputBytes: options.maxOutputBytes ?? 512,
		});
		if (!delivered.accepted) {
			await persistLastControl(options.metadata, {
				command: options.action,
				transport: "bridge",
				status: "failed",
				at: new Date().toISOString(),
			});
			throw new ExternalControlError(
				"BRIDGE_COMMAND_FAILED",
				"Bridge command failed",
				true,
				{
					taskId: options.metadata.taskId,
					metadataPath: options.metadataPath,
					command: delivered.command,
					args: delivered.args,
					diagnostics: delivered.diagnostics,
				},
				delivered.diagnostics,
			);
		}
		const at = delivered.sentAt ?? new Date().toISOString();
		const updated = await persistLastControl(options.metadata, {
			command: options.action,
			transport: "bridge",
			status: "accepted",
			at,
		});
		return {
			metadata: updated,
			data: {
				taskId: updated.taskId,
				action: options.action,
				transport: "bridge",
				deliveryState: delivered.deliveryState,
				target: {
					...(updated.bridge.socket ? { socket: updated.bridge.socket } : {}),
					...(updated.bridge.pid ? { pid: updated.bridge.pid } : {}),
				},
				command: delivered.command,
				args: delivered.args,
				metadataPath: options.metadataPath,
				lastControl: updated.lastControl,
			},
			diagnostics: delivered.diagnostics,
		};
	}

	const fallbackReason = `bridge unavailable: ${options.metadata.bridge.status}`;
	if (!options.metadata.tmux.session)
		throw new ExternalControlError(
			"BRIDGE_UNAVAILABLE",
			"No live bridge target or verified tmux fallback target is available.",
			true,
			{
				taskId: options.metadata.taskId,
				metadataPath: options.metadataPath,
				fallbackReason,
			},
			[fallbackReason],
		);
	if (!options.allowTmuxFallback)
		throw new ExternalControlError(
			"TMUX_FALLBACK_NOT_ALLOWED",
			"No live bridge target is available and tmux fallback was not explicitly allowed.",
			false,
			{
				taskId: options.metadata.taskId,
				metadataPath: options.metadataPath,
				fallbackReason,
				fallbackCommands: options.metadata.tmux.fallbackCommands ?? [],
			},
			[fallbackReason],
		);
	const inspected = await inspectWorkspaceTmuxSession({
		sessionName: options.metadata.tmux.session,
		expectedCwd: options.metadata.workspace,
		exec: options.exec,
	});
	if (!inspected.verified)
		throw new ExternalControlError(
			"BRIDGE_UNAVAILABLE",
			"No live bridge target or verified tmux fallback target is available.",
			true,
			{
				taskId: options.metadata.taskId,
				metadataPath: options.metadataPath,
				fallbackReason,
				tmuxReason: inspected.reason ?? "unverified",
			},
			[fallbackReason, `tmux target is ${inspected.reason ?? "unverified"}`],
		);
	const sent = await options.exec(
		"tmux",
		[
			"send-keys",
			"-t",
			options.metadata.tmux.session,
			options.message,
			"Enter",
		],
		{ cwd: options.metadata.workspace, timeoutMs: 5000 },
	);
	if (sent.exitCode !== 0)
		throw new ExternalControlError(
			"BRIDGE_COMMAND_FAILED",
			"Tmux fallback command failed",
			true,
			{
				taskId: options.metadata.taskId,
				metadataPath: options.metadataPath,
				fallbackReason,
				diagnostics: [
					sent.stderr || sent.stdout || `tmux failed (${sent.exitCode})`,
				],
			},
		);
	const updated = await persistLastControl(options.metadata, {
		command: options.action,
		transport: "tmux-fallback",
		status: "accepted",
		at: new Date().toISOString(),
	});
	return {
		metadata: updated,
		data: {
			taskId: updated.taskId,
			action: options.action,
			transport: "tmux",
			fallback: true,
			fallbackReason,
			target: { session: updated.tmux.session },
			metadataPath: options.metadataPath,
			lastControl: updated.lastControl,
		},
		diagnostics: [fallbackReason],
	};
}

export function hasBridgeTarget(metadata: ExternalWorkspaceMetadata): boolean {
	const instance = instanceFromMetadata(metadata);
	return !!instance && bridgeTargetArgs(instance).length > 0;
}
