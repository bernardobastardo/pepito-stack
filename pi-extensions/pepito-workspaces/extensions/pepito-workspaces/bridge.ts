import * as fs from "node:fs";
import * as fsp from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import type {
	CommandExecutor,
	WorkspacePromptDeliveryState,
	WorkspacePromptMetadata,
	WorkspaceSettings,
} from "./types.ts";

export interface WorkspaceBridgeResolution {
	bridgeExtension?: string;
	bridgeBin?: string;
	diagnostics: string[];
}
export interface WorkspaceBridgeInstance {
	sessionFile: string;
	pid?: string;
	socket?: string;
	startedAt?: string;
	stale?: boolean;
	raw?: unknown;
}

async function exists(file: string): Promise<boolean> {
	try {
		await fsp.access(file);
		return true;
	} catch {
		return false;
	}
}
function homePiDir(env: NodeJS.ProcessEnv = process.env) {
	return path.resolve(
		env.PI_CODING_AGENT_DIR?.trim() || path.join(os.homedir(), ".pi/agent"),
	);
}
function projectPiDir(cwd: string) {
	let current = path.resolve(cwd);
	while (true) {
		const candidate = path.join(current, ".pi");
		if (fs.existsSync(candidate)) return candidate;
		const parent = path.dirname(current);
		if (parent === current) return path.join(path.resolve(cwd), ".pi");
		current = parent;
	}
}
function firstString(...values: unknown[]) {
	for (const value of values)
		if (typeof value === "string" && value.trim()) return value.trim();
	return undefined;
}

export function resolveSessionBridgeExtension(options: {
	cwd: string;
	settings?: WorkspaceSettings;
	env?: NodeJS.ProcessEnv;
}): string | undefined {
	const env = options.env ?? process.env;
	const configured = firstString(
		options.settings?.workspaceBridgeExtension,
		env.PI_SESSION_BRIDGE_EXTENSION,
	);
	const candidates = [
		configured,
		path.join(
			homePiDir(env),
			"packages/@vanillagreen/pi-session-bridge/extensions/session-bridge.ts",
		),
		path.join(
			projectPiDir(options.cwd),
			"packages/@vanillagreen/pi-session-bridge/extensions/session-bridge.ts",
		),
		path.join(
			options.cwd,
			"pi-extensions/pi-session-bridge/extensions/session-bridge.ts",
		),
	].filter((x): x is string => Boolean(x));
	for (const candidate of candidates) {
		if (fs.existsSync(candidate)) return path.resolve(candidate);
	}
	return undefined;
}

export async function resolvePiBridgeBin(options: {
	cwd: string;
	exec: CommandExecutor;
	settings?: WorkspaceSettings;
	env?: NodeJS.ProcessEnv;
}): Promise<string | undefined> {
	const env = options.env ?? process.env;
	const configured = firstString(
		options.settings?.workspaceBridgeBin,
		env.PI_BRIDGE_BIN,
	);
	const candidates = [
		configured,
		path.join(homePiDir(env), "bin/pi-bridge"),
		path.join(
			homePiDir(env),
			"packages/@vanillagreen/pi-session-bridge/bin/pi-bridge.js",
		),
		path.join(projectPiDir(options.cwd), "bin/pi-bridge"),
		path.join(
			projectPiDir(options.cwd),
			"packages/@vanillagreen/pi-session-bridge/bin/pi-bridge.js",
		),
	].filter((x): x is string => Boolean(x));
	for (const candidate of candidates)
		if (await exists(candidate)) return path.resolve(candidate);
	const found = await options.exec(
		"bash",
		["-lc", "command -v pi-bridge || true"],
		{ timeoutMs: 1500 },
	);
	const bin = found.stdout.trim().split(/\s+/)[0];
	return found.exitCode === 0 && bin ? bin : undefined;
}

export async function resolveWorkspaceBridgeSupport(options: {
	cwd: string;
	exec: CommandExecutor;
	settings?: WorkspaceSettings;
}): Promise<WorkspaceBridgeResolution> {
	if (options.settings?.workspaceBridgeEnabled === false)
		return { diagnostics: ["workspace bridge support disabled"] };
	const bridgeExtension = resolveSessionBridgeExtension(options);
	const bridgeBin = await resolvePiBridgeBin(options);
	const diagnostics: string[] = [];
	if (!bridgeExtension) diagnostics.push("session bridge extension not found");
	if (!bridgeBin) diagnostics.push("pi-bridge CLI unavailable");
	return { bridgeExtension, bridgeBin, diagnostics };
}

async function canonical(file: string): Promise<string> {
	try {
		return await fsp.realpath(file);
	} catch {
		return path.resolve(file);
	}
}
function extractInstances(parsed: any): any[] {
	if (Array.isArray(parsed)) return parsed;
	if (Array.isArray(parsed?.instances)) return parsed.instances;
	if (Array.isArray(parsed?.data)) return parsed.data;
	return [];
}

export async function discoverWorkspaceBridge(options: {
	bridgeBin: string;
	sessionFile: string;
	exec: CommandExecutor;
	timeoutMs: number;
	pollMs?: number;
}): Promise<{ instance?: WorkspaceBridgeInstance; diagnostics: string[] }> {
	const deadline = Date.now() + Math.max(0, options.timeoutMs);
	const diagnostics: string[] = [];
	const wanted = await canonical(options.sessionFile);
	while (true) {
		const result = await options.exec(options.bridgeBin, ["list", "--json"], {
			timeoutMs: 1500,
		});
		if (result.exitCode !== 0)
			diagnostics.push(
				`pi-bridge list failed: ${bound(result.stderr || result.stdout, 160)}`,
			);
		else {
			try {
				const matches: WorkspaceBridgeInstance[] = [];
				const stale: WorkspaceBridgeInstance[] = [];
				for (const raw of extractInstances(JSON.parse(result.stdout || "[]"))) {
					const sf = firstString(
						raw.sessionFile,
						raw.session_file,
						raw.session?.file,
					);
					if (!sf || (await canonical(sf)) !== wanted) continue;
					const instance = {
						sessionFile: sf,
						pid: raw.pid ? String(raw.pid) : undefined,
						socket: firstString(raw.socket, raw.socketPath, raw.socket_path),
						startedAt: firstString(raw.startedAt, raw.started_at),
						stale: Boolean(raw.stale),
						raw,
					};
					if (instance.stale) stale.push(instance);
					else matches.push(instance);
				}
				if (matches.length === 1) return { instance: matches[0], diagnostics };
				if (matches.length > 1)
					return {
						diagnostics: [
							...diagnostics,
							`ambiguous bridge matches for ${wanted}: ${matches.length}`,
						],
					};
				if (stale.length)
					return {
						diagnostics: [
							...diagnostics,
							`stale bridge matches for ${wanted}: ${stale.length}`,
						],
					};
			} catch (error) {
				diagnostics.push(
					`cannot parse pi-bridge json: ${error instanceof Error ? error.message : String(error)}`,
				);
			}
		}
		if (Date.now() >= deadline) return { diagnostics };
		await new Promise((resolve) => setTimeout(resolve, options.pollMs ?? 250));
	}
}

export function bridgeTargetArgs(instance: WorkspaceBridgeInstance): string[] {
	if (instance.socket) return ["--socket", instance.socket];
	if (instance.pid) return ["--pid", instance.pid];
	return [];
}
function bound(value: string, max: number) {
	return value.length > max ? `${value.slice(0, max)}…` : value;
}

export async function sendWorkspacePromptViaBridge(options: {
	bridgeBin: string;
	instance: WorkspaceBridgeInstance;
	prompt: string;
	cwd: string;
	deliverAs?: "auto" | "follow-up" | "steer";
	exec: CommandExecutor;
	maxOutputBytes: number;
}): Promise<{
	accepted: boolean;
	deliveryState: WorkspacePromptDeliveryState;
	command: string;
	args: string[];
	sentAt?: string;
	diagnostics: string[];
}> {
	const target = bridgeTargetArgs(options.instance);
	if (target.length === 0)
		return {
			accepted: false,
			deliveryState: "failed",
			command: options.bridgeBin,
			args: [],
			diagnostics: ["bridge target has no socket or pid"],
		};
	const mode = options.deliverAs ?? "auto";
	const args =
		mode === "follow-up"
			? ["follow-up", ...target, options.prompt]
			: mode === "steer"
				? ["steer", ...target, options.prompt]
				: ["send", ...target, "--auto", options.prompt];
	const result = await options.exec(options.bridgeBin, args, {
		cwd: options.cwd,
		timeoutMs: 5000,
	});
	const redacted = args.map((arg, index) =>
		index === args.length - 1 ? "<prompt>" : arg,
	);
	if (result.exitCode === 0)
		return {
			accepted: true,
			deliveryState: "sent",
			command: options.bridgeBin,
			args: redacted,
			sentAt: new Date().toISOString(),
			diagnostics: [],
		};
	return {
		accepted: false,
		deliveryState: "failed",
		command: options.bridgeBin,
		args: redacted,
		diagnostics: [
			bound(
				result.stderr ||
					result.stdout ||
					`pi-bridge failed (${result.exitCode})`,
				options.maxOutputBytes,
			),
		],
	};
}

export function normalizePromptDeliveryState(
	prompt?: WorkspacePromptMetadata,
): WorkspacePromptDeliveryState {
	if (!prompt) return "none";
	if (prompt.deliveryState) return prompt.deliveryState;
	if (prompt.status === "sent") return "sent";
	if (prompt.status === "delivered")
		return prompt.deliveryMethod === "bridge" ||
			prompt.acceptedAt ||
			prompt.sentAt
			? "sent"
			: "waiting-confirmation";
	if (prompt.status === "queued" || prompt.status === "queued-unconfirmed")
		return "waiting-confirmation";
	if (prompt.status === "written" || prompt.status === "manual-fallback")
		return "manual-action-required";
	if (prompt.status === "failed") return "failed";
	return "manual-action-required";
}
