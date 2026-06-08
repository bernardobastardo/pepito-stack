import { browseWorkspaces, inspectWorkspace } from "./browser.ts";
import { discoverPepitoRepos } from "./discovery.ts";
import {
	latestPrompt,
	listWorkspaces,
	resolveWorkspaceMetadata,
	statusWorkspace,
	updateWorkspaceLaunchMetadata,
} from "./metadata.ts";
import { normalizeProjectKey, normalizeTaskRef } from "./names.ts";
import { initRepoConfig } from "./repo-config.ts";
import { createWorkspacePlan } from "./planner.ts";
import {
	defaultSettingsPaths,
	loadWorkspaceSettings,
	resolveWorkspacePaths,
} from "./settings.ts";
import {
	cleanWorkspaceRuntime,
	openWorkspaceFallbacks,
	prepareWorkspaceTmux,
	verifyWorkspaceRuntime,
} from "./tmux.ts";
import { createWorkspaceTransaction } from "./transaction.ts";
import type { WorkspaceService } from "./tools.ts";
import type { CommandExecutor, WorkspaceSettings } from "./types.ts";
import {
	refreshWorkspaceDashboard,
	summarizeDashboardSnapshot,
	type WorkspaceDashboardSnapshot,
} from "./dashboard-state.ts";
import { WorkspaceLaunchHandoffError } from "./pi-launch.ts";

export interface CreateWorkspaceServiceOptions {
	cwd: string | (() => string);
	exec: CommandExecutor;
	loadSettings?: typeof loadWorkspaceSettings;
	onDashboardSnapshot?: (snapshot: WorkspaceDashboardSnapshot) => void;
	afterMutation?: (settings: WorkspaceSettings) => Promise<void> | void;
}

function currentCwd(cwd: string | (() => string)): string {
	return typeof cwd === "function" ? cwd() : cwd;
}

async function gitRootOrCwd(exec: CommandExecutor, cwd: string): Promise<string> {
	const result = await exec("git", ["rev-parse", "--show-toplevel"], { cwd, timeoutMs: 5000 });
	return result.exitCode === 0 && result.stdout.trim() ? result.stdout.trim() : cwd;
}

async function detectComposeFile(exec: CommandExecutor, cwd: string): Promise<string | undefined> {
	const result = await exec(
		"sh",
		[
			"-lc",
			"for f in compose.yml compose.yaml docker-compose.yml docker-compose.yaml; do test -f \"$f\" && { printf '%s' \"$f\"; exit 0; }; done; exit 1",
		],
		{ cwd, timeoutMs: 5000 },
	);
	return result.exitCode === 0 && result.stdout.trim() ? result.stdout.trim() : undefined;
}

export function createWorkspaceService(
	options: CreateWorkspaceServiceOptions,
): WorkspaceService {
	const loadSettings = options.loadSettings ?? loadWorkspaceSettings;
	const settingsFor = (requireProjectRoots: boolean) =>
		loadSettings({
			settingsPaths: defaultSettingsPaths(currentCwd(options.cwd)),
			requireProjectRoots,
		});
	const afterMutation = async (settings: WorkspaceSettings) => {
		if (!settings.workspaceDashboardEnabled) return;
		await options.afterMutation?.(settings);
	};
	return async (params) => {
		if (params.action === "init") {
			const repoPath = await gitRootOrCwd(options.exec, currentCwd(options.cwd));
			const composeFile = await detectComposeFile(options.exec, repoPath);
			const initialized = await initRepoConfig({
				repoPath,
				key: params.projectKey,
				name: params.repo,
				runtimeMethod: composeFile ? "docker-compose" : "auto",
				composeFiles: composeFile ? [composeFile] : undefined,
			});
			return {
				summary: initialized.created ? `created ${initialized.path}` : `${initialized.path} already exists`,
				details: { action: "init", ...initialized },
			};
		}
		const settings = await settingsFor(params.action === "create");
		if (!settings.enabled)
			return {
				summary: "pepito-workspaces is disabled.",
				details: { action: params.action },
			};
		if (
			params.action === "refresh" ||
			params.action === "toggle" ||
			params.action === "browse" ||
			params.action === "inspect"
		) {
			const snapshot = await refreshWorkspaceDashboard({
				workspaceRoot: settings.workspaceRoot,
				settings,
				exec: options.exec,
				projectKey: params.projectKey,
			});
			options.onDashboardSnapshot?.(snapshot);
			if (params.action === "browse") return browseWorkspaces({ snapshot });
			if (params.action === "inspect")
				return inspectWorkspace({ taskRef: params.taskRef!, snapshot });
			return {
				summary:
					params.action === "toggle"
						? `Dashboard UI toggle is command-oriented. ${summarizeDashboardSnapshot(snapshot)}`
						: summarizeDashboardSnapshot(snapshot),
				details: { action: params.action, snapshot },
			};
		}
		if (params.action === "list") {
			const entries = await listWorkspaces(
				settings.workspaceRoot,
				params.projectKey,
			);
			await afterMutation(settings);
			return {
				summary: entries.length
					? entries
							.map(
								(entry) =>
									`${entry.taskRef} ${entry.status} ${entry.taskWorkspacePath}`,
							)
							.join("\n")
					: "No pepito workspaces found.",
				details: { action: "list", entries },
			};
		}
		if (params.action === "clean") {
			const resolved = await resolveWorkspaceMetadata(
				settings.workspaceRoot,
				params.taskRef!,
			);
			const cleaned = await cleanWorkspaceRuntime({
				metadata: resolved.metadata,
				exec: options.exec,
				confirm: params.confirm === true,
			});
			await afterMutation(settings);
			return {
				summary: [
					`clean ${resolved.metadata.taskRef}: removed ${cleaned.removedWorkspacePath}`,
					cleaned.killedTmux ? "tmux: killed" : "tmux: not-killed",
					...cleaned.diagnostics,
				].join("\n"),
				details: {
					action: "clean",
					taskRef: resolved.metadata.taskRef,
					...cleaned,
				},
			};
		}
		if (params.action === "status") {
			const resolved = await resolveWorkspaceMetadata(
				settings.workspaceRoot,
				params.taskRef!,
			);
			const taskRef = resolved.metadata.taskRef;
			const status = await statusWorkspace(settings.workspaceRoot, taskRef);
			const launch = status.metadata.tmux?.launch;
			const prompt = latestPrompt(status.metadata);
			const launchLine = launch
				? `\nlaunch: ${launch.status} ${launch.cwd} ${launch.tmuxSessionName ?? ""}`
				: "\nlaunch: not-recorded";
			const promptLine = prompt
				? `\nprompt: ${prompt.status} ${prompt.id}`
				: "";
			const verification = await verifyWorkspaceRuntime({
				metadata: status.metadata,
				exec: options.exec,
				bridgeTimeoutMs: settings.workspaceBridgeDiscoveryTimeoutMs,
				maxOutputBytes: settings.maxCommandOutputBytes,
				settings,
			});
			await afterMutation(settings);
			const verificationLine = `\nverification: tmux=${verification.tmux} cwd=${verification.cwd} pi=${verification.piProcess} session=${verification.sessionFile} bridge=${verification.bridge} prompt=${verification.latestPrompt}`;
			return {
				summary: `${taskRef}: ${status.metadata.status}\n${status.repos.map((repo) => `${repo.repoId}: ${repo.worktreeExists ? "present" : "missing"}`).join("\n")}${launchLine}${promptLine}${verificationLine}`,
				details: {
					action: "status",
					launch,
					latestPrompt: prompt,
					verification,
					...status,
				},
			};
		}
		if (params.action === "open" || params.action === "send") {
			const taskRef = params.taskRef!;
			let { metadata } = await resolveWorkspaceMetadata(
				settings.workspaceRoot,
				taskRef,
			);
			const prompt = params.prompt;
			if (params.action === "send" && !prompt?.trim())
				throw new Error("send requires prompt");
			const tmuxRequested =
				params.action === "send" ||
				Boolean(prompt) ||
				(params.tmux ?? settings.tmuxEnabled);
			if (tmuxRequested) {
				const launchPi = params.launchPi ?? true;
				if (!launchPi && (params.action === "send" || Boolean(prompt)))
					throw new Error(
						`${params.action} prompt delivery requires Pi launch`,
					);
				let tmux;
				try {
					tmux = await prepareWorkspaceTmux({
						enabled: true,
						launchPi,
						taskRef,
						taskWorkspacePath: metadata.taskWorkspacePath,
						exec: options.exec,
						prompt,
						promptKind: params.action === "send" ? "follow-up" : "initial",
						requireLaunch: params.requireLaunch,
						requirePromptDelivery: params.requirePromptDelivery,
						settings,
					});
				} catch (error) {
					if (error instanceof WorkspaceLaunchHandoffError) {
						await updateWorkspaceLaunchMetadata(
							metadata.taskWorkspacePath,
							error.tmux,
						);
					}
					throw error;
				}
				metadata = await updateWorkspaceLaunchMetadata(
					metadata.taskWorkspacePath,
					tmux,
				);
				const verification = await verifyWorkspaceRuntime({
					metadata,
					exec: options.exec,
					bridgeTimeoutMs: settings.workspaceBridgeDiscoveryTimeoutMs,
					maxOutputBytes: settings.maxCommandOutputBytes,
					settings,
				});
				await afterMutation(settings);
				return {
					summary: [
						`${params.action} ${taskRef}: ${tmux.launch?.status ?? "tmux"}`,
						`verification: tmux=${verification.tmux} cwd=${verification.cwd} bridge=${verification.bridge} prompt=${verification.latestPrompt}`,
						...tmux.fallbackCommands,
					].join("\n"),
					details: {
						action: params.action,
						taskRef,
						launch: tmux.launch,
						latestPrompt: latestPrompt(metadata),
						verification,
						fallbackCommands: tmux.fallbackCommands,
					},
				};
			}
			const commands = openWorkspaceFallbacks(metadata, params.repo);
			await afterMutation(settings);
			return {
				summary: commands.join("\n"),
				details: { action: "open", taskRef, fallbackCommands: commands },
			};
		}
		const projectKey = normalizeProjectKey(params.projectKey!);
		const taskRef = params.taskRef
			? normalizeTaskRef(projectKey, params.taskRef)
			: normalizeTaskRef(projectKey, params.task!);
		const paths = await resolveWorkspacePaths(settings, taskRef);
		const repos = await discoverPepitoRepos({
			projectRoots: paths.projectRootRealpaths,
			projectKey,
			maxDepth: settings.maxDiscoveryDepth,
			exec: options.exec,
		});
		const plan = await createWorkspacePlan({
			projectKey,
			taskRef,
			workspaceRoot: paths.workspaceRootRealpath,
			taskWorkspacePath: paths.taskWorkspacePath,
			repos,
			urgent: params.urgent,
			explicitBaseBranch: params.baseBranch,
			reuseExisting: params.reuse ?? settings.reuseExisting,
			dryRun: Boolean(params.dryRun),
			exec: options.exec,
			commandTimeoutMs: settings.commandTimeoutMs,
			maxCommandOutputBytes: settings.maxCommandOutputBytes,
		});
		const prompt = params.initialPrompt ?? params.prompt;
		if (prompt && params.tmux === false)
			throw new Error("prompt delivery requires workspace tmux launch");
		const tmuxRequested = params.tmux ?? (Boolean(prompt) || settings.tmuxEnabled);
		const launchPi = params.launchPi ?? tmuxRequested;
		const result = await createWorkspaceTransaction(plan, options.exec);
		if (tmuxRequested && !plan.dryRun) {
			try {
				const tmux = await prepareWorkspaceTmux({
					enabled: true,
					launchPi,
					taskRef,
					taskWorkspacePath: plan.taskWorkspacePath,
					exec: options.exec,
					prompt,
					promptKind: "initial",
					requireLaunch: params.requireLaunch,
					requirePromptDelivery: params.requirePromptDelivery,
					settings,
				});
				await updateWorkspaceLaunchMetadata(plan.taskWorkspacePath, tmux);
				(result.details as Record<string, unknown>).fallbackCommands =
					tmux.fallbackCommands;
				(result.details as Record<string, unknown>).launch = tmux.launch;
				(result.details as Record<string, unknown>).latestPrompt =
					tmux.prompts?.at(-1);
			} catch (error) {
				if (error instanceof WorkspaceLaunchHandoffError) {
					await updateWorkspaceLaunchMetadata(
						plan.taskWorkspacePath,
						error.tmux,
					);
					throw error;
				}
				throw error;
			}
		}
		await afterMutation(settings);
		return {
			summary: result.summary,
			details: { action: "create", ...result.details },
		};
	};
}
