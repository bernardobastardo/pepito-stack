import type { PaneRegistryEntry } from "./types.js";

export type PaneRuntimeKind = "tmux" | "herdr";
export type PaneRuntimeSelection = "auto" | PaneRuntimeKind;

export type ExecCaptureFn = (command: string, args: string[], options?: { cwd?: string }) => Promise<{ code: number; stdout: string; stderr: string; error?: unknown }>;

export interface PaneRuntimeAvailability {
	available: boolean;
	reason?: string;
}

export interface PaneLaunchOptions {
	agentName: string;
	cwd: string;
	launcherFile: string;
	placement: "split" | "window";
	windowName: string;
	registry: Record<string, PaneRegistryEntry>;
	primaryPaneId?: string;
	layoutGroup?: number;
	getPrimaryPaneId?: () => Promise<string>;
	nextLayoutGroup?: () => number;
	groupEntries?: (group: number) => PaneRegistryEntry[];
}

export interface PaneLaunchResult {
	paneId: string;
	windowId?: string;
	layoutGroup?: number;
	primaryPaneId?: string;
}

export interface PaneRuntime {
	kind: PaneRuntimeKind;
	available(): Promise<PaneRuntimeAvailability>;
	launch(options: PaneLaunchOptions): Promise<PaneLaunchResult>;
	exists(entry: PaneRegistryEntry): Promise<boolean>;
	focus(entry: PaneRegistryEntry): Promise<{ code: number; stdout: string; stderr: string }>;
	stop(entry: PaneRegistryEntry): Promise<void>;
}

export class TmuxPaneRuntime implements PaneRuntime {
	readonly kind = "tmux" as const;
	constructor(private readonly execCapture: ExecCaptureFn) {}

	async available(): Promise<PaneRuntimeAvailability> {
		if (!process.env.TMUX) return { available: false, reason: "tmux runtime requires $TMUX to point at the current tmux session" };
		const result = await this.tmux(["display-message", "-p", "#S"]);
		return result.code === 0 ? { available: true } : { available: false, reason: (result.stderr || result.stdout || "tmux display-message failed").trim() };
	}

	async tmux(args: string[]): Promise<{ code: number; stdout: string; stderr: string }> {
		return this.execCapture("tmux", args);
	}

	async paneExists(paneId: string): Promise<boolean> {
		const result = await this.tmux(["display-message", "-p", "-t", paneId, "#{pane_id}"]);
		return result.code === 0 && result.stdout.trim() === paneId;
	}

	async windowExists(windowId: string): Promise<boolean> {
		const result = await this.tmux(["display-message", "-p", "-t", windowId, "#{window_id}"]);
		return result.code === 0 && result.stdout.trim() === windowId;
	}

	async exists(entry: PaneRegistryEntry): Promise<boolean> {
		if (entry.windowId) return this.windowExists(entry.windowId);
		return this.paneExists(entry.paneId);
	}

	async focus(entry: PaneRegistryEntry): Promise<{ code: number; stdout: string; stderr: string }> {
		return entry.windowId ? this.tmux(["select-window", "-t", entry.windowId]) : this.tmux(["select-pane", "-t", entry.paneId]);
	}

	async stop(entry: PaneRegistryEntry): Promise<void> {
		if (entry.windowId) {
			if (await this.windowExists(entry.windowId)) await this.tmux(["kill-window", "-t", entry.windowId]);
			return;
		}
		if (await this.paneExists(entry.paneId)) await this.tmux(["kill-pane", "-t", entry.paneId]);
	}

	async launch(options: PaneLaunchOptions): Promise<PaneLaunchResult> {
		let paneId: string;
		let windowId: string | undefined;
		let primaryPaneId = options.primaryPaneId;
		let layoutGroup = options.layoutGroup;
		if (options.placement === "window") {
			const result = await this.tmux([
				"new-window", "-d", "-P", "-F", "#{window_id}\t#{pane_id}", "-n", options.windowName, "-c", options.cwd, "bash", options.launcherFile,
			]);
			if (result.code !== 0) throw new Error(`Failed to launch tmux window for ${options.agentName}: ${result.stderr || result.stdout}`.trim());
			const parsed = result.stdout.trim().split("\t");
			windowId = parsed[0];
			paneId = parsed[1];
			if (!windowId || !paneId) throw new Error(`Failed to parse tmux window launch output for ${options.agentName}: ${result.stdout}`.trim());
		} else {
			if (!options.getPrimaryPaneId || !options.nextLayoutGroup || !options.groupEntries) throw new Error("tmux split runtime requires layout callbacks");
			primaryPaneId = await options.getPrimaryPaneId();
			layoutGroup = options.nextLayoutGroup();
			const groupEntries = options.groupEntries(layoutGroup);
			const splitHorizontally = groupEntries.length === 0;
			const splitTarget = splitHorizontally ? primaryPaneId : groupEntries[0].paneId;
			const splitPercent = splitHorizontally ? "50" : String(Math.max(10, Math.floor(100 / (groupEntries.length + 1))));
			const result = await this.tmux([
				"split-window", splitHorizontally ? "-h" : "-v", "-d", "-P", "-F", "#{pane_id}", "-p", splitPercent, "-t", splitTarget, "-c", options.cwd, "bash", options.launcherFile,
			]);
			if (result.code !== 0) throw new Error(`Failed to launch tmux pane for ${options.agentName}: ${result.stderr || result.stdout}`.trim());
			paneId = result.stdout.trim();
			await this.tmux(["select-pane", "-t", paneId, "-T", options.windowName]);
			await this.tmux(["set-window-option", "-t", paneId, "pane-border-status", "top"]);
			await this.tmux(["set-window-option", "-t", paneId, "pane-border-format", "#{?pane_active,#[bold],} #T #[default]"]);
		}
		return { paneId, windowId, layoutGroup, primaryPaneId };
	}
}

export class HerdrPaneRuntime implements PaneRuntime {
	readonly kind = "herdr" as const;
	constructor(private readonly execCapture: ExecCaptureFn) {}

	private async herdr(args: string[], options?: { cwd?: string }): Promise<{ code: number; stdout: string; stderr: string }> {
		return this.execCapture("herdr", args, options);
	}

	async available(): Promise<PaneRuntimeAvailability> {
		const inHerdr = process.env.HERDR_ENV === "1" || Boolean(process.env.HERDR_SOCKET_PATH?.trim());
		if (!inHerdr) return { available: false, reason: "Herdr runtime requires HERDR_ENV=1 or HERDR_SOCKET_PATH for a reachable Herdr session" };
		const version = await this.herdr(["--version"]);
		return version.code === 0 ? { available: true } : { available: false, reason: (version.stderr || version.stdout || "herdr CLI unavailable").trim() };
	}

	async exists(entry: PaneRegistryEntry): Promise<boolean> {
		const result = await this.herdr(["pane", "read", entry.paneId, "--source", "recent-unwrapped", "--lines", "1"]);
		return result.code === 0;
	}

	async focus(entry: PaneRegistryEntry): Promise<{ code: number; stdout: string; stderr: string }> {
		return this.herdr(["pane", "focus", entry.paneId]);
	}

	async stop(entry: PaneRegistryEntry): Promise<void> {
		await this.herdr(["pane", "close", entry.paneId]);
	}

	async launch(options: PaneLaunchOptions): Promise<PaneLaunchResult> {
		const workspaceLabel = `pi-agents:${options.agentName}`;
		const currentWorkspaceId = process.env.HERDR_WORKSPACE_ID?.trim();
		let workspaceId = currentWorkspaceId;
		let tabId: string | undefined;
		let paneId: string | undefined;
		if (workspaceId) {
			const tab = await this.herdr(["tab", "create", "--workspace", workspaceId, "--cwd", options.cwd, "--label", options.windowName]);
			if (tab.code !== 0) throw new Error(`Failed to create Herdr agent tab for ${options.agentName}: ${tab.stderr || tab.stdout}`.trim());
			tabId = herdrOutputValue(tab.stdout, [["result", "tab", "tab_id"], ["result", "root_pane", "tab_id"], ["tab", "tab_id"], ["tab_id"]]) || workspaceId;
			paneId = herdrOutputValue(tab.stdout, [["result", "root_pane", "pane_id"], ["root_pane", "pane_id"], ["pane", "pane_id"], ["pane_id"]], false);
		} else {
			const workspace = await this.herdr(["workspace", "create", "--cwd", options.cwd, "--label", workspaceLabel]);
			if (workspace.code !== 0) throw new Error(`Failed to create/reuse Herdr workspace for ${options.agentName}: ${workspace.stderr || workspace.stdout}`.trim());
			workspaceId = herdrOutputValue(workspace.stdout, [["result", "workspace", "workspace_id"], ["result", "root_pane", "workspace_id"], ["workspace", "workspace_id"], ["workspace_id"]]) || workspaceLabel;
			tabId = herdrOutputValue(workspace.stdout, [["result", "tab", "tab_id"], ["result", "root_pane", "tab_id"], ["tab", "tab_id"], ["tab_id"]]) || workspaceId;
			paneId = herdrOutputValue(workspace.stdout, [["result", "root_pane", "pane_id"], ["root_pane", "pane_id"], ["pane", "pane_id"], ["pane_id"]], false);
			if (!paneId) {
				const tab = await this.herdr(["tab", "create", "--workspace", workspaceId, "--cwd", options.cwd, "--label", options.windowName]);
				if (tab.code === 0) {
					tabId = herdrOutputValue(tab.stdout, [["result", "tab", "tab_id"], ["result", "root_pane", "tab_id"], ["tab", "tab_id"], ["tab_id"]]) || workspaceId;
					paneId = herdrOutputValue(tab.stdout, [["result", "root_pane", "pane_id"], ["root_pane", "pane_id"], ["pane", "pane_id"], ["pane_id"]], false);
				}
			}
		}
		if (!paneId) {
			const splitTarget = tabId || workspaceId;
			if (!splitTarget) throw new Error(`Failed to resolve Herdr split target for ${options.agentName}`);
			const pane = await this.herdr(["pane", "split", splitTarget, "--direction", options.placement === "window" ? "down" : "right"]);
			if (pane.code !== 0) throw new Error(`Failed to create Herdr pane for ${options.agentName}: ${pane.stderr || pane.stdout}`.trim());
			paneId = herdrOutputValue(pane.stdout, [["result", "pane", "pane_id"], ["result", "new_pane", "pane_id"], ["pane", "pane_id"], ["new_pane", "pane_id"], ["pane_id"]]) || firstOutputToken(pane.stdout) || pane.stdout.trim();
		}
		if (!paneId) throw new Error(`Failed to parse Herdr pane id for ${options.agentName}`.trim());
		const rename = await this.herdr(["pane", "rename", paneId, options.windowName]);
		if (rename.code !== 0) {
			// Older Herdr builds may not have rename; keep launch best-effort.
		}
		const run = await this.herdr(["pane", "run", paneId, `bash ${shellQuote(options.launcherFile)}`], { cwd: options.cwd });
		if (run.code !== 0) throw new Error(`Failed to run Herdr pane for ${options.agentName}: ${run.stderr || run.stdout}`.trim());
		return { paneId, windowId: tabId };
	}
}

export async function resolvePaneRuntime(selection: PaneRuntimeSelection, execCapture: ExecCaptureFn): Promise<PaneRuntime> {
	const tmuxRuntime = new TmuxPaneRuntime(execCapture);
	const herdrRuntime = new HerdrPaneRuntime(execCapture);
	if (selection === "tmux") return assertRuntimeAvailable(tmuxRuntime, "tmux");
	if (selection === "herdr") return assertRuntimeAvailable(herdrRuntime, "Herdr");
	const herdr = await herdrRuntime.available();
	if (herdr.available) return herdrRuntime;
	const tmux = await tmuxRuntime.available();
	if (tmux.available) return tmuxRuntime;
	throw new Error(`Persistent pane agents need a visible pane runtime. Tried Herdr (${herdr.reason || "unavailable"}) and tmux (${tmux.reason || "unavailable"}). Set persistentPaneRuntime to "herdr" or "tmux", run inside Herdr/tmux, or use a bg agent instead of pane: true.`);
}

async function assertRuntimeAvailable(runtime: PaneRuntime, label: string): Promise<PaneRuntime> {
	const availability = await runtime.available();
	if (!availability.available) throw new Error(`${label} pane runtime unavailable: ${availability.reason || "not available"}`);
	return runtime;
}

function herdrOutputValue(stdout: string, paths: string[][], allowPlain = true): string | undefined {
	const trimmed = stdout.trim();
	if (!trimmed.startsWith("{") && !trimmed.startsWith("[")) return allowPlain ? firstOutputToken(stdout) : undefined;
	try {
		const parsed = JSON.parse(trimmed) as unknown;
		for (const path of paths) {
			const value = valueAtPath(parsed, path);
			if (typeof value === "string" && value.trim() && !value.startsWith("cli:")) return value.trim();
		}
		return undefined;
	} catch {
		// Herdr older builds may print plain ids; fall through to token parsing when the caller expects that entity.
		return allowPlain ? firstOutputToken(stdout) : undefined;
	}
}

function valueAtPath(value: unknown, path: string[]): unknown {
	let current = value;
	for (const segment of path) {
		if (!current || typeof current !== "object" || !(segment in current)) return undefined;
		current = (current as Record<string, unknown>)[segment];
	}
	return current;
}

function firstOutputToken(stdout: string): string | undefined {
	const line = stdout.trim().split(/\r?\n/).find(Boolean);
	const token = line?.trim().split(/\s+/)[0];
	return token && !token.startsWith("cli:") ? token : undefined;
}

function shellQuote(value: string): string {
	return `'${value.replace(/'/g, `'"'"'`)}'`;
}
