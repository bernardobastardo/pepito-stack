import type { WorkspaceDashboardDisplayMode } from "./types.ts";
import type { WorkspaceDashboardState } from "./dashboard-state.ts";

function validMode(value: unknown): value is WorkspaceDashboardDisplayMode {
	return value === "compact" || value === "normal" || value === "expanded";
}

export function normalizeWorkspaceDashboardVisibility(
	state: WorkspaceDashboardState,
	fallback: WorkspaceDashboardDisplayMode = "compact",
): void {
	const normalized = validMode(fallback) ? fallback : "compact";
	if (!validMode(state.mode) || !state.visible) state.mode = normalized;
	state.lastVisibleMode ??= normalized;
}

export function cycleWorkspaceDashboard(state: WorkspaceDashboardState): void {
	normalizeWorkspaceDashboardVisibility(state);
	if (!state.visible) {
		state.visible = true;
		state.mode = state.lastVisibleMode ?? state.mode ?? "compact";
		state.hiddenByUser = false;
		return;
	}
	if (state.mode === "compact") state.mode = "normal";
	else if (state.mode === "normal") state.mode = "expanded";
	else {
		state.visible = false;
		state.hiddenByUser = true;
	}
	if (state.visible && state.mode !== "expanded")
		state.lastVisibleMode = state.mode;
}

export function userHideWorkspaceDashboard(
	state: WorkspaceDashboardState,
): void {
	state.visible = false;
	state.hiddenByUser = true;
}

export function autoShowWorkspaceDashboardOnce(
	state: WorkspaceDashboardState,
	fallback: WorkspaceDashboardDisplayMode = "compact",
	enabled = false,
): void {
	if (!enabled || state.autoShownThisSession || state.hiddenByUser) return;
	state.visible = true;
	state.mode = fallback;
	state.lastVisibleMode = fallback;
	state.autoShownThisSession = true;
}
