import type { Theme } from "@earendil-works/pi-coding-agent";
import { visibleWidth } from "@earendil-works/pi-tui";
import type { MiniDashboardFactory } from "../shared/stacked-widget.ts";
import {
	sortWorkspaceDashboardItems,
	type WorkspaceDashboardItem,
	type WorkspaceDashboardState,
} from "./dashboard-state.ts";

interface RenderOptions {
	state: WorkspaceDashboardState;
	width: number;
	maxItems: number;
	showEmpty: boolean;
	shortcutHint?: string;
	browseHint?: string;
	refreshHint?: string;
	theme?: Theme;
	now?: Date;
	ascii?: boolean;
}

function fit(line: string, width: number): string {
	const safeWidth = Math.max(1, width);
	if (visibleWidth(line) <= safeWidth) return line;
	if (safeWidth === 1) return "…";
	let output = "";
	for (const char of line) {
		if (visibleWidth(`${output}${char}…`) > safeWidth) break;
		output += char;
	}
	return `${output}…`;
}

function padVisible(line: string, width: number): string {
	const fitted = fit(line, width);
	return `${fitted}${" ".repeat(Math.max(0, width - visibleWidth(fitted)))}`;
}

function color(
	theme: Theme | undefined,
	role: "accent" | "borderAccent" | "error" | "muted" | "success" | "warning",
	text: string,
): string {
	return theme?.fg ? theme.fg(role, text) : text;
}

function joinMuted(
	theme: Theme | undefined,
	parts: Array<string | undefined>,
): string {
	return parts.filter(Boolean).join(color(theme, "muted", " · "));
}

function frame(
	lines: string[],
	width: number,
	ascii: boolean,
	theme: Theme | undefined,
): string[] {
	const safeWidth = Math.max(12, width);
	const innerWidth = Math.max(1, safeWidth - 4);
	const border = (text: string) => color(theme, "borderAccent", text);
	const top = ascii
		? `${border("+")}${border("-".repeat(safeWidth - 2))}${border("+")}`
		: `${border("╭")}${border("─".repeat(safeWidth - 2))}${border("╮")}`;
	const bottom = ascii
		? `${border("+")}${border("-".repeat(safeWidth - 2))}${border("+")}`
		: `${border("╰")}${border("─".repeat(safeWidth - 2))}${border("╯")}`;
	return [
		top,
		...lines.map((line) => {
			const body = padVisible(line, innerWidth);
			return ascii
				? `${border("|")} ${body} ${border("|")}`
				: `${border("│")} ${body} ${border("│")}`;
		}),
		bottom,
	].map((line) => fit(line, safeWidth));
}

function rowLimit(
	mode: WorkspaceDashboardState["mode"],
	maxItems: number,
): number {
	if (mode === "compact") return 1;
	if (mode === "normal") return Math.min(3, maxItems);
	return maxItems;
}

function statusLabel(item: WorkspaceDashboardItem): string {
	if (item.workspaceStatus === "rolled-back") return "rolled back";
	if (item.workspaceStatus === "failed" || item.launchState === "failed")
		return "failed";
	if (item.launchState === "running") return "running";
	if (item.launchState === "missing") return "missing";
	if (item.launchState === "unverified") return "unverified";
	if (item.launchState === "manual-fallback") return "manual";
	if (item.launchState === "unavailable") return "unavailable";
	return "ready";
}

function statusRole(
	item: WorkspaceDashboardItem,
): "error" | "success" | "warning" {
	const label = statusLabel(item);
	if (label === "failed" || label === "rolled back") return "error";
	if (label === "ready") return "success";
	return "warning";
}

function statusIcon(
	item: WorkspaceDashboardItem,
	ascii: boolean,
	theme: Theme | undefined,
): string {
	const label = statusLabel(item);
	const icon = ascii
		? label === "running"
			? ">"
			: label === "ready"
				? "*"
				: label === "failed" || label === "rolled back"
					? "!"
					: "?"
		: label === "running"
			? "▶"
			: label === "ready"
				? "✓"
				: label === "failed" || label === "rolled back"
					? "✗"
					: "!";
	return color(theme, statusRole(item), icon);
}

function styledStatusLabel(
	item: WorkspaceDashboardItem,
	theme: Theme | undefined,
): string {
	return color(theme, statusRole(item), statusLabel(item));
}

function promptLabel(
	item: WorkspaceDashboardItem,
	theme: Theme | undefined,
): string | undefined {
	const status = item.latestPrompt?.status;
	if (!status || status === "none") return undefined;
	if (status === "sent") return color(theme, "success", "prompt sent");
	if (status === "waiting-confirmation")
		return color(theme, "warning", "prompt waiting");
	if (status === "manual-action-required")
		return color(theme, "warning", "prompt manual");
	if (status === "failed") return color(theme, "error", "prompt failed");
	return color(theme, "warning", `prompt ${status}`);
}

function staleCount(items: WorkspaceDashboardItem[]): number {
	return items.filter((item) => {
		const prompt = item.latestPrompt?.status;
		return (
			item.launchState === "missing" ||
			item.launchState === "unverified" ||
			item.launchState === "manual-fallback" ||
			item.launchState === "unavailable" ||
			prompt === "waiting-confirmation" ||
			prompt === "manual-action-required" ||
			prompt === "failed"
		);
	}).length;
}

function freshness(refreshedAt: string | undefined, now: Date): string {
	if (!refreshedAt) return "not refreshed";
	const refreshed = new Date(refreshedAt).getTime();
	if (!Number.isFinite(refreshed)) return "not refreshed";
	const ageSeconds = Math.max(
		0,
		Math.floor((now.getTime() - refreshed) / 1000),
	);
	if (ageSeconds < 60) return "refreshed now";
	const ageMinutes = Math.floor(ageSeconds / 60);
	if (ageMinutes < 60) return `refreshed ${ageMinutes}m ago`;
	return `refreshed ${Math.floor(ageMinutes / 60)}h ago`;
}

function branch(
	index: number,
	count: number,
	ascii: boolean,
	theme: Theme | undefined,
): string {
	const last = index === count - 1;
	const value = ascii ? (last ? "`--" : "|--") : last ? "└─" : "├─";
	return color(theme, "muted", value);
}

function rowLine(
	item: WorkspaceDashboardItem,
	index: number,
	shownCount: number,
	ascii: boolean,
	theme: Theme | undefined,
): string {
	const parts = [
		`${branch(index, shownCount, ascii, theme)} ${statusIcon(item, ascii, theme)} ${color(theme, "accent", item.taskRef)}`,
		color(theme, "muted", item.projectKey),
		color(
			theme,
			"muted",
			`${item.repoCount} repo${item.repoCount === 1 ? "" : "s"}`,
		),
		styledStatusLabel(item, theme),
	];
	const prompt = promptLabel(item, theme);
	if (prompt) parts.push(prompt);
	return joinMuted(theme, parts);
}

function detailLine(
	item: WorkspaceDashboardItem,
	ascii: boolean,
	theme: Theme | undefined,
): string {
	const prefix = color(theme, "muted", ascii ? "   " : "│ ");
	const parts = [item.taskWorkspacePath];
	if (item.tmuxSessionName) parts.push(`tmux ${item.tmuxSessionName}`);
	if (item.missingWorktreeCount)
		parts.push(`missing ${item.missingWorktreeCount}`);
	if (item.diagnostics.length)
		parts.push(`diagnostics ${item.diagnostics.length}`);
	return `${prefix}${color(theme, "muted", parts.join(" · "))}`;
}

export function renderWorkspaceDashboardWidgetLines(
	options: RenderOptions,
): string[] {
	if (!options.state.visible) return [];
	const ascii = Boolean(options.ascii);
	const theme = options.theme;
	const width = Math.max(12, options.width);
	const items = sortWorkspaceDashboardItems(
		Object.values(options.state.snapshot.items),
	);
	if (items.length === 0 && !options.showEmpty) return [];

	const running = items.filter((item) => item.launchState === "running").length;
	const attention = items.filter((item) => item.attention !== "ok").length;
	const stale = staleCount(items);
	const now = options.now ?? new Date();
	const header = [
		color(theme, "accent", "Workspaces"),
		color(theme, "muted", freshness(options.state.snapshot.refreshedAt, now)),
		color(theme, "muted", `known ${items.length}`),
		color(theme, running > 0 ? "warning" : "muted", `running ${running}`),
		color(theme, attention > 0 ? "warning" : "muted", `attention ${attention}`),
		color(theme, stale > 0 ? "warning" : "muted", `stale ${stale}`),
	]
		.filter(Boolean)
		.join(" · ");

	const body: string[] = [header];
	if (items.length === 0) {
		body.push(color(theme, "muted", "no workspaces yet"));
	} else {
		const limit = Math.max(1, rowLimit(options.state.mode, options.maxItems));
		const shown = items.slice(0, limit);
		for (const [index, item] of shown.entries()) {
			body.push(rowLine(item, index, shown.length, ascii, theme));
			if (options.state.mode === "expanded")
				body.push(detailLine(item, ascii, theme));
		}
		const remaining = items.length - shown.length;
		if (remaining > 0) body.push(color(theme, "muted", `+${remaining} more`));
	}

	const diagnostics =
		options.state.snapshot.skipped.length ||
		options.state.snapshot.diagnostics.length
			? color(
					theme,
					"warning",
					`skipped ${options.state.snapshot.skipped.length} · diagnostics ${options.state.snapshot.diagnostics.length}`,
				)
			: undefined;
	if (diagnostics) body.push(diagnostics);
	const hints = [
		options.shortcutHint ?? "/workspace:toggle",
		options.browseHint ?? "/workspace:browse",
		options.refreshHint ?? "/workspace:refresh",
	].filter(Boolean);
	body.push(color(theme, "muted", hints.join(" · ")));

	return frame(body, width, ascii, theme);
}

export function createWorkspaceDashboardWidget(options: {
	state: WorkspaceDashboardState;
	maxItems: number;
	showEmpty: boolean;
	shortcutHint?: string;
	browseHint?: string;
	refreshHint?: string;
	now?: () => Date;
	ascii?: boolean;
}): MiniDashboardFactory {
	return (_tui, theme) => ({
		invalidate() {},
		render(width: number): string[] {
			return renderWorkspaceDashboardWidgetLines({
				state: options.state,
				width,
				maxItems: options.maxItems,
				showEmpty: options.showEmpty,
				shortcutHint: options.shortcutHint,
				browseHint: options.browseHint,
				refreshHint: options.refreshHint,
				now: options.now?.(),
				ascii: options.ascii,
				theme,
			});
		},
	});
}
