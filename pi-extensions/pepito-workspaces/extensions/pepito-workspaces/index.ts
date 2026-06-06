import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { browseWorkspaces, inspectWorkspace } from "./browser.ts";
import { parsePepitoWorkspaceCommand } from "./commands.ts";
import { createWorkspaceService } from "./service.ts";
import { defaultSettingsPaths, loadWorkspaceSettings } from "./settings.ts";
import {
	refreshWorkspaceDashboard,
	summarizeDashboardSnapshot,
	type WorkspaceDashboardState,
} from "./dashboard-state.ts";
import { createWorkspaceDashboardWidget } from "./dashboard-render.ts";
import {
	MINI_DASHBOARD_RANK,
	setMiniDashboardWidget,
} from "../shared/stacked-widget.ts";
import {
	autoShowWorkspaceDashboardOnce,
	cycleWorkspaceDashboard,
} from "./dashboard-visibility.ts";
import {
	PepitoWorkspaceToolParameters,
	runPepitoWorkspaceTool,
	type WorkspaceService,
} from "./tools.ts";

function textResult(text: string, details: Record<string, unknown> = {}) {
	return { content: [{ type: "text" as const, text }], details };
}

export default function (pi: ExtensionAPI) {
	const dashboardState: WorkspaceDashboardState = {
		visible: false,
		mode: "compact",
		snapshot: { workspaceRoot: "", items: {}, skipped: [], diagnostics: [] },
	};
	const exec = async (
		command: string,
		args: string[],
		options?: { timeoutMs?: number; signal?: AbortSignal },
	) => {
		const result = (await pi.exec(command, args, {
			timeout: options?.timeoutMs,
			signal: options?.signal,
		} as any)) as unknown as {
			exitCode?: number;
			code?: number;
			stdout?: string;
			stderr?: string;
		};
		return {
			exitCode:
				typeof result.exitCode === "number"
					? result.exitCode
					: (result.code ?? 0),
			stdout: String(result.stdout ?? ""),
			stderr: String(result.stderr ?? ""),
		};
	};
	async function refreshDashboard(
		settings: Awaited<ReturnType<typeof loadWorkspaceSettings>>,
	) {
		dashboardState.snapshot = await refreshWorkspaceDashboard({
			workspaceRoot: settings.workspaceRoot,
			settings,
			exec,
			projectKey: undefined,
		});
		return dashboardState.snapshot;
	}
	async function refreshDashboardQuiet(
		settings: Awaited<ReturnType<typeof loadWorkspaceSettings>>,
	) {
		if (!settings.workspaceDashboardEnabled) return;
		try {
			await refreshDashboard(settings);
		} catch {
			// Dashboard refresh is never authoritative and must not break workspace operations.
		}
	}
	async function refreshAndSyncDashboardQuiet(
		ctx: any,
		settings: Awaited<ReturnType<typeof loadWorkspaceSettings>>,
	) {
		if (!settings.workspaceDashboardEnabled) return;
		if (!dashboardState.visible && !settings.workspaceDashboardAutoShow) return;
		try {
			await refreshDashboard(settings);
			if (settings.workspaceDashboardAutoShow)
				autoShowWorkspaceDashboardOnce(
					dashboardState,
					settings.workspaceDashboardDefaultMode,
					true,
				);
			syncWidget(ctx, settings);
		} catch {
			// UI freshness must not fail the primary workspace operation.
		}
	}
	function syncWidget(
		ctx: any,
		settings: Awaited<ReturnType<typeof loadWorkspaceSettings>>,
	) {
		if (!ctx?.hasUI || !ctx.ui?.setWidget) return;
		const factory =
			settings.workspaceDashboardEnabled && dashboardState.visible
				? createWorkspaceDashboardWidget({
						state: dashboardState,
						maxItems: settings.workspaceDashboardMaxItems,
						showEmpty: settings.workspaceDashboardShowEmpty,
						shortcutHint:
							settings.workspaceDashboardShortcut !== "none"
								? settings.workspaceDashboardShortcut
								: "/workspace:toggle",
					})
				: undefined;
		setMiniDashboardWidget(
			ctx,
			"pepito-workspaces-dashboard",
			MINI_DASHBOARD_RANK.WORKSPACES,
			factory,
			{ placement: "aboveEditor" },
		);
	}
	async function maybeAutoShowDashboard(ctx: any) {
		const settings = await loadWorkspaceSettings({
			settingsPaths: defaultSettingsPaths(process.cwd()),
			requireProjectRoots: false,
		});
		if (
			!settings.workspaceDashboardEnabled ||
			!settings.workspaceDashboardAutoShow
		)
			return;
		await refreshDashboard(settings);
		autoShowWorkspaceDashboardOnce(
			dashboardState,
			settings.workspaceDashboardDefaultMode,
			true,
		);
		syncWidget(ctx, settings);
	}
	const service: WorkspaceService = createWorkspaceService({
		cwd: () => process.cwd(),
		exec,
		onDashboardSnapshot: (snapshot) => {
			dashboardState.snapshot = snapshot;
		},
		afterMutation: refreshDashboardQuiet,
	});
	const workspaceCommandHandler = async (args: string, ctx: any) => {
		const parsed = parsePepitoWorkspaceCommand(args);
		if (parsed.action === "toggle") {
			const settings = await loadWorkspaceSettings({
				settingsPaths: defaultSettingsPaths(process.cwd()),
				requireProjectRoots: false,
			});
			if (!settings.workspaceDashboardEnabled)
				return "Workspace dashboard is disabled.";
			const snapshot = await refreshDashboard(settings);
			if (!ctx?.hasUI)
				return `Dashboard UI unavailable. ${summarizeDashboardSnapshot(snapshot)}`;
			cycleWorkspaceDashboard(dashboardState);
			syncWidget(ctx, settings);
			return `Workspace dashboard ${dashboardState.visible ? dashboardState.mode : "hidden"}. ${summarizeDashboardSnapshot(snapshot)}`;
		}
		if (parsed.action === "refresh") {
			const settings = await loadWorkspaceSettings({
				settingsPaths: defaultSettingsPaths(process.cwd()),
				requireProjectRoots: false,
			});
			const snapshot = await refreshDashboard(settings);
			syncWidget(ctx, settings);
			await maybeAutoShowDashboard(ctx);
			return summarizeDashboardSnapshot(snapshot);
		}
		if (parsed.action === "browse" || parsed.action === "inspect") {
			const settings = await loadWorkspaceSettings({
				settingsPaths: defaultSettingsPaths(process.cwd()),
				requireProjectRoots: false,
			});
			const snapshot = await refreshWorkspaceDashboard({
				workspaceRoot: settings.workspaceRoot,
				settings,
				exec,
				projectKey: parsed.projectKey,
			});
			dashboardState.snapshot = snapshot;
			const result =
				parsed.action === "browse"
					? await browseWorkspaces({ ctx, snapshot, service, exec })
					: await inspectWorkspace({
							ctx,
							taskRef: parsed.taskRef!,
							snapshot,
						});
			await maybeAutoShowDashboard(ctx);
			if (result.details.suppressChatLog) return undefined;
			ctx.ui?.notify?.(result.summary, "info");
			return result.summary;
		}
		if (parsed.action === "clean" && parsed.confirm !== true && ctx?.hasUI) {
			const answer = await ctx.ui?.select?.(
				`Clean workspace ${parsed.taskRef}? This removes the workspace/worktrees but keeps git branches.`,
				["Clean workspace", "Cancel"],
			);
			if (answer !== "Clean workspace") return "Workspace clean cancelled.";
			parsed.confirm = true;
		}
		const result = await service(parsed as any);
		const settings = await loadWorkspaceSettings({
			settingsPaths: defaultSettingsPaths(process.cwd()),
			requireProjectRoots: false,
		});
		await refreshAndSyncDashboardQuiet(ctx, settings);
		ctx.ui?.notify?.(result.summary, "info");
		return result.summary;
	};
	void loadWorkspaceSettings({
		settingsPaths: defaultSettingsPaths(process.cwd()),
		requireProjectRoots: false,
	})
		.then((settings) => {
			const shortcut = settings.workspaceDashboardShortcut;
			if (!shortcut || shortcut === "none") return;
			const registerShortcut = (pi as any).registerShortcut;
			if (typeof registerShortcut !== "function") return;
			try {
				registerShortcut.call(pi, shortcut, {
					description: "Toggle the Pepito workspaces dashboard",
					handler: async (ctx: any) => workspaceCommandHandler("toggle", ctx),
				});
			} catch {
				// Shortcut conflicts must not disable slash-command dashboard controls.
			}
		})
		.catch(() => {
			// Settings load failures must not prevent command registration.
		});

	pi.registerCommand("pepito-workspace", {
		description:
			"Create, list, status, open, send, toggle, refresh, browse, and inspect Pepito git worktree workspaces.",
		handler: workspaceCommandHandler,
	} as any);
	pi.registerCommand("workspace", {
		description:
			"Browse Pepito workspaces, or pass a pepito-workspace subcommand.",
		handler: async (args: string, ctx: any) =>
			workspaceCommandHandler(args?.trim() ? args : "browse", ctx),
	} as any);
	pi.registerCommand("workspace:show", {
		description: "Browse Pepito workspaces.",
		handler: async (args: string, ctx: any) =>
			workspaceCommandHandler(args?.trim() ? `browse ${args}` : "browse", ctx),
	} as any);
	pi.registerCommand("workspace:init", {
		description: "Create a minimal pepito.toml for the current project.",
		handler: async (args: string, ctx: any) =>
			workspaceCommandHandler(args?.trim() ? `init ${args}` : "init", ctx),
	} as any);
	pi.registerCommand("workspace:browse", {
		description: "Browse Pepito workspaces.",
		handler: async (args: string, ctx: any) =>
			workspaceCommandHandler(args?.trim() ? `browse ${args}` : "browse", ctx),
	} as any);
	pi.registerCommand("workspace:toggle", {
		description: "Toggle the Pepito workspaces dashboard.",
		handler: async (_args: string, ctx: any) =>
			workspaceCommandHandler("toggle", ctx),
	} as any);
	pi.registerCommand("workspace:refresh", {
		description: "Refresh the Pepito workspaces dashboard.",
		handler: async (_args: string, ctx: any) =>
			workspaceCommandHandler("refresh", ctx),
	} as any);
	pi.registerCommand("workspace:inspect", {
		description: "Inspect a Pepito workspace.",
		handler: async (args: string, ctx: any) =>
			workspaceCommandHandler(`inspect ${args}`, ctx),
	} as any);
	pi.registerCommand("workspace:open", {
		description: "Open or reopen a Pepito workspace.",
		handler: async (args: string, ctx: any) =>
			workspaceCommandHandler(`open ${args}`, ctx),
	} as any);
	pi.registerCommand("workspace:send", {
		description:
			"Send a prompt to a Pepito workspace via current safe handoff.",
		handler: async (args: string, ctx: any) => {
			const [taskRef, ...promptParts] = String(args ?? "")
				.trim()
				.split(/\s+/);
			return workspaceCommandHandler(
				`send ${taskRef ?? ""} --prompt ${promptParts.join(" ")}`,
				ctx,
			);
		},
	} as any);
	pi.registerCommand("workspace:clean", {
		description:
			"Clean a Pepito workspace after confirmation without deleting git branches.",
		handler: async (args: string, ctx: any) =>
			workspaceCommandHandler(`clean ${args}`, ctx),
	} as any);
	pi.registerTool({
		name: "pepito_workspace",
		label: "Pepito Workspace",
		description: "Create, list, status, and open Pepito worktree workspaces.",
		parameters: PepitoWorkspaceToolParameters,
		execute: async (_id: string, params: any) =>
			runPepitoWorkspaceTool(params, service).catch((error) => ({
				...textResult(error instanceof Error ? error.message : String(error)),
				isError: true,
			})),
	} as any);
}
