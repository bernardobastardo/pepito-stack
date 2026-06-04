import type { Theme } from "@earendil-works/pi-coding-agent";
import {
	Key,
	matchesKey,
	truncateToWidth,
	visibleWidth,
	type Component,
} from "@earendil-works/pi-tui";
import {
	formatWorkspaceInspectText,
	sortWorkspaceDashboardItems,
	type WorkspaceDashboardItem,
	type WorkspaceDashboardSnapshot,
} from "./dashboard-state.ts";
import { inspectWorkspaceTmuxSession } from "./tmux.ts";
import type { WorkspaceService } from "./tools.ts";
import type { CommandExecutor } from "./types.ts";

export interface WorkspaceBrowserContext {
	hasUI?: boolean;
	ui?: {
		custom?: (...args: any[]) => unknown | Promise<unknown>;
		notify?: (...args: any[]) => unknown;
		select?: (...args: any[]) => unknown | Promise<unknown>;
	};
}

export type WorkspaceBrowserActionId =
	| "inspect"
	| "open"
	| "attach"
	| "status"
	| "fallback"
	| "clean";

export interface WorkspaceBrowserAction {
	id: WorkspaceBrowserActionId;
	label: string;
	destructive: boolean;
}

const SAFE_ACTIONS: WorkspaceBrowserAction[] = [
	{ id: "inspect", label: "Inspect", destructive: false },
	{ id: "open", label: "Open/reopen", destructive: false },
	{ id: "attach", label: "Attach", destructive: false },
	{ id: "status", label: "Status", destructive: false },
	{ id: "fallback", label: "Fallback commands", destructive: false },
	{ id: "clean", label: "Clean workspace", destructive: true },
];

function color(
	theme: Theme,
	role:
		| "accent"
		| "borderAccent"
		| "error"
		| "muted"
		| "selectedBg"
		| "success"
		| "warning",
	text: string,
): string {
	if (role === "selectedBg") return theme.bg?.("selectedBg", text) ?? text;
	return theme.fg?.(role, text) ?? text;
}

function pad(text: string, width: number): string {
	const clipped = truncateToWidth(text, Math.max(1, width), "…");
	return `${clipped}${" ".repeat(Math.max(0, width - visibleWidth(clipped)))}`;
}

class WorkspaceBrowserPopup implements Component {
	private selected = 0;
	private action = 0;
	private readonly model: ReturnType<typeof createWorkspaceBrowserModel>;
	private readonly theme: Theme;
	private readonly done: (
		value: { action: WorkspaceBrowserActionId; taskRef: string } | null,
	) => void;
	constructor(
		model: ReturnType<typeof createWorkspaceBrowserModel>,
		theme: Theme,
		done: (
			value: { action: WorkspaceBrowserActionId; taskRef: string } | null,
		) => void,
	) {
		this.model = model;
		this.theme = theme;
		this.done = done;
	}
	invalidate(): void {}
	handleInput(data: string): void {
		if (matchesKey(data, Key.escape)) return this.done(null);
		if (matchesKey(data, Key.up))
			this.selected = Math.max(0, this.selected - 1);
		else if (matchesKey(data, Key.down))
			this.selected = Math.min(this.model.items.length - 1, this.selected + 1);
		else if (matchesKey(data, Key.left))
			this.action = Math.max(0, this.action - 1);
		else if (matchesKey(data, Key.right))
			this.action = Math.min(SAFE_ACTIONS.length - 1, this.action + 1);
		else if (matchesKey(data, Key.enter)) {
			const item = this.model.items[this.selected];
			if (item)
				this.done({
					taskRef: item.taskRef,
					action: SAFE_ACTIONS[this.action]!.id,
				});
		}
	}
	render(width: number): string[] {
		const safeWidth = Math.max(40, width);
		const border = (text: string) => color(this.theme, "borderAccent", text);
		const inner = Math.max(1, safeWidth - 4);
		const top = `${border("╭")}${border("─".repeat(safeWidth - 2))}${border("╮")}`;
		const bottom = `${border("╰")}${border("─".repeat(safeWidth - 2))}${border("╯")}`;
		const body = [
			`${color(this.theme, "accent", this.theme.bold?.("Pepito Workspaces") ?? "Pepito Workspaces")} ${color(this.theme, "muted", "↑↓ task • ←→ action • enter run • esc close")}`,
			...this.model.items.map((item, index) => {
				const action = SAFE_ACTIONS[this.action]!;
				const selected = index === this.selected;
				const stateRole =
					item.attention === "failed"
						? "error"
						: item.attention === "ok"
							? "success"
							: "warning";
				const actionRole = action.destructive ? "error" : "accent";
				const line = [
					selected
						? color(this.theme, "accent", "›")
						: color(this.theme, "muted", " "),
					color(this.theme, stateRole, item.taskRef),
					color(
						this.theme,
						"muted",
						`${item.workspaceStatus}/${item.launchState}`,
					),
					color(this.theme, actionRole, `[${action.label}]`),
					color(this.theme, "muted", item.taskWorkspacePath),
				].join(" ");
				return selected ? color(this.theme, "selectedBg", line) : line;
			}),
		];
		if (this.model.items.length === 0)
			body.push(color(this.theme, "muted", "No pepito workspaces found."));
		return [
			top,
			...body.map(
				(line) => `${border("│")} ${pad(line, inner)} ${border("│")}`,
			),
			bottom,
		].map((line) => truncateToWidth(line, safeWidth, ""));
	}
}

function requireItem(snapshot: WorkspaceDashboardSnapshot, taskRef: string) {
	const item = snapshot.items[taskRef];
	if (!item) throw new Error(`Workspace ${taskRef} not found`);
	return item;
}

function inspectModel(item: WorkspaceDashboardItem) {
	return {
		kind: "pepito-workspace-inspect",
		item,
		text: formatWorkspaceInspectText(item),
		actions: SAFE_ACTIONS,
	};
}

export function createWorkspaceBrowserModel(
	snapshot: WorkspaceDashboardSnapshot,
) {
	const items = sortWorkspaceDashboardItems(Object.values(snapshot.items)).map(
		(item) => ({
			...item,
			actions: SAFE_ACTIONS,
		}),
	);
	return {
		kind: "pepito-workspace-browser",
		items,
		actions: SAFE_ACTIONS,
		select: (taskRef: string) => inspectModel(requireItem(snapshot, taskRef)),
	};
}

export async function runWorkspaceBrowserAction(options: {
	action: Exclude<WorkspaceBrowserActionId, "inspect">;
	taskRef: string;
	snapshot: WorkspaceDashboardSnapshot;
	service?: WorkspaceService;
	exec?: CommandExecutor;
	confirm?: boolean;
}): Promise<{ summary: string; details: Record<string, unknown> }> {
	const item = requireItem(options.snapshot, options.taskRef);
	if (options.action === "open") {
		if (options.service)
			return options.service({
				action: "open",
				taskRef: item.taskRef,
				tmux: true,
			});
		return {
			summary: item.fallbackCommands.join("\n"),
			details: {
				action: "open",
				taskRef: item.taskRef,
				fallbackCommands: item.fallbackCommands,
			},
		};
	}
	if (options.action === "clean") {
		if (!options.service) throw new Error("clean requires workspace service");
		return options.service({
			action: "clean",
			taskRef: item.taskRef,
			confirm: options.confirm === true,
		});
	}
	if (options.action === "status") {
		if (options.service)
			return options.service({ action: "status", taskRef: item.taskRef });
		return {
			summary: formatWorkspaceInspectText(item),
			details: { action: "status", item },
		};
	}
	if (options.action === "fallback")
		return {
			summary: item.fallbackCommands.join("\n"),
			details: {
				action: "fallback",
				taskRef: item.taskRef,
				fallbackCommands: item.fallbackCommands,
			},
		};
	if (!item.tmuxSessionName)
		return {
			summary: "No recorded tmux session.\n" + item.fallbackCommands.join("\n"),
			details: {
				action: "attach",
				attached: false,
				fallbackCommands: item.fallbackCommands,
				diagnostics: ["no recorded tmux session"],
			},
		};
	if (!options.exec)
		return {
			summary: [
				`Attach requires a local tmux check before automatic attach.`,
				`tmux attach -t ${item.tmuxSessionName}`,
			].join("\n"),
			details: {
				action: "attach",
				attached: false,
				fallbackCommands: [`tmux attach -t ${item.tmuxSessionName}`],
				diagnostics: ["tmux verification unavailable"],
			},
		};
	const inspected = await inspectWorkspaceTmuxSession({
		sessionName: item.tmuxSessionName,
		expectedCwd: item.taskWorkspacePath,
		exec: options.exec,
	});
	const fallbackCommands = [`tmux attach -t ${item.tmuxSessionName}`];
	const diagnostics = inspected.exists
		? inspected.verified
			? [
					"tmux session verified; attach from a terminal with the fallback command",
				]
			: [`tmux session is unverified: ${inspected.reason ?? "unknown"}`]
		: ["tmux session is missing"];
	return {
		summary: [
			`Attach fallback for ${item.tmuxSessionName}`,
			...diagnostics,
			...fallbackCommands,
		].join("\n"),
		details: {
			action: "attach",
			attached: false,
			fallbackCommands,
			diagnostics,
		},
	};
}

export async function browseWorkspaces(options: {
	ctx?: WorkspaceBrowserContext;
	snapshot: WorkspaceDashboardSnapshot;
	service?: WorkspaceService;
	exec?: CommandExecutor;
}): Promise<{ summary: string; details: Record<string, unknown> }> {
	const uiModel = createWorkspaceBrowserModel(options.snapshot);
	if (options.ctx?.hasUI && options.ctx.ui?.custom) {
		const selected = (await options.ctx.ui.custom(
			(
				_tui: unknown,
				theme: Theme,
				_keybindings: unknown,
				done: (
					value: { action: WorkspaceBrowserActionId; taskRef: string } | null,
				) => void,
			) => new WorkspaceBrowserPopup(uiModel, theme, done),
			{ overlay: true, overlayOptions: { width: "80%", maxHeight: "80%" } },
		)) as
			| { action: WorkspaceBrowserActionId; taskRef: string }
			| null
			| undefined;
		if (selected === null)
			return {
				summary: "",
				details: { action: "browse", cancelled: true, suppressChatLog: true },
			};
		if (selected?.action && selected.action !== "inspect") {
			let confirm = false;
			if (selected.action === "clean") {
				const answer = await options.ctx.ui?.select?.(
					`Clean workspace ${selected.taskRef}? This removes the workspace/worktrees but keeps git branches.`,
					["Clean workspace", "Cancel"],
				);
				if (answer !== "Clean workspace")
					return {
						summary: "Workspace clean cancelled.",
						details: {
							action: "clean",
							cancelled: true,
							suppressChatLog: true,
						},
					};
				confirm = true;
			}
			const result = await runWorkspaceBrowserAction({
				action: selected.action,
				taskRef: selected.taskRef,
				snapshot: options.snapshot,
				service: options.service,
				exec: options.exec,
				confirm,
			});
			return {
				...result,
				details: { ...result.details, suppressChatLog: true },
			};
		}
	}
	const lines = uiModel.items.length
		? uiModel.items.flatMap((item) => [
				`${item.taskRef} ${item.workspaceStatus}/${item.launchState} ${item.taskWorkspacePath}`,
				`  /pepito-workspace inspect ${item.taskRef}`,
				`  /pepito-workspace open ${item.taskRef} --tmux`,
				...item.fallbackCommands.map((command) => `  ${command}`),
			])
		: ["No pepito workspaces found."];
	return {
		summary: lines.join("\n"),
		details: { action: "browse", items: uiModel.items, uiModel },
	};
}

export async function inspectWorkspace(options: {
	ctx?: WorkspaceBrowserContext;
	taskRef: string;
	snapshot: WorkspaceDashboardSnapshot;
}): Promise<{ summary: string; details: Record<string, unknown> }> {
	const item = requireItem(options.snapshot, options.taskRef);
	const uiModel = inspectModel(item);
	if (options.ctx?.hasUI)
		options.ctx.ui?.notify?.(
			"Workspace inspect UI component is not available yet; returning text fallback.",
			"info",
		);
	return {
		summary: uiModel.text,
		details: { action: "inspect", item, uiModel },
	};
}
