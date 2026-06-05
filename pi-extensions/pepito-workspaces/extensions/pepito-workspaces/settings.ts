import * as fs from "node:fs";
import * as fsp from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import {
	CONFIG_ID,
	DEFAULT_WORKSPACE_ROOT,
	MANAGER_CONFIG_ID,
	PACKAGE_CONFIG_ID,
	type WorkspaceSettings,
	WorkspaceValidationError,
} from "./types.ts";

export function expandHome(input: string, homeDir = os.homedir()): string {
	if (input === "~") return homeDir;
	if (input.startsWith("~/")) return path.join(homeDir, input.slice(2));
	return input;
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

function normalizeRoots(
	value: unknown,
	homeDir: string,
	required = true,
): string[] {
	const raw =
		typeof value === "string" ? [value] : Array.isArray(value) ? value : [];
	const roots = raw
		.filter(
			(entry): entry is string =>
				typeof entry === "string" && entry.trim().length > 0,
		)
		.map((entry) => path.resolve(expandHome(entry.trim(), homeDir)));
	if (roots.length === 0 && required)
		throw new WorkspaceValidationError(
			"projectRoots must contain at least one configured directory",
		);
	return roots;
}

function bool(value: unknown, fallback: boolean): boolean {
	return typeof value === "boolean" ? value : fallback;
}
function num(value: unknown, fallback: number): number {
	const parsed =
		typeof value === "number"
			? value
			: typeof value === "string"
				? Number(value)
				: Number.NaN;
	return Number.isFinite(parsed) ? parsed : fallback;
}
function str(value: unknown, fallback: string): string {
	return typeof value === "string" && value.trim() ? value.trim() : fallback;
}
function mode(
	value: unknown,
): WorkspaceSettings["workspaceDashboardDefaultMode"] {
	return value === "normal" || value === "expanded" ? value : "compact";
}

function refreshIntervalMs(value: unknown): number {
	const parsed = Math.floor(num(value, 0));
	if (parsed <= 0) return 0;
	return Math.min(600000, Math.max(30000, parsed));
}

function readSettingsFile(settingsPath: string): Record<string, unknown> {
	try {
		const parsed = JSON.parse(fs.readFileSync(settingsPath, "utf8"));
		const config = parsed?.vstack?.extensionManager?.config;
		const merged: Record<string, unknown> = {};
		for (const id of [MANAGER_CONFIG_ID, CONFIG_ID, PACKAGE_CONFIG_ID])
			if (isRecord(config?.[id])) Object.assign(merged, config[id]);
		return merged;
	} catch {
		return {};
	}
}

export async function loadWorkspaceSettings(
	options: {
		raw?: Record<string, unknown>;
		settingsPaths?: string[];
		homeDir?: string;
		requireProjectRoots?: boolean;
	} = {},
): Promise<WorkspaceSettings> {
	const homeDir = options.homeDir ?? os.homedir();
	const merged: Record<string, unknown> = {};
	for (const settingsPath of options.settingsPaths ?? [])
		Object.assign(merged, readSettingsFile(settingsPath));
	Object.assign(merged, options.raw ?? {});
	if (merged.transactional === false)
		throw new WorkspaceValidationError(
			"Partial workspace mode is not supported yet",
		);
	const workspaceRoot = path.resolve(
		expandHome(str(merged.workspaceRoot, DEFAULT_WORKSPACE_ROOT), homeDir),
	);
	const settings: WorkspaceSettings = {
		enabled: bool(merged.workspacesEnabled, bool(merged.enabled, true)),
		workspaceRoot,
		projectRoots: normalizeRoots(
			merged.projectRoots,
			homeDir,
			options.requireProjectRoots ?? true,
		),
		reuseExisting: bool(merged.reuseExisting, true),
		transactional: true,
		tmuxEnabled: bool(merged.tmuxEnabled, false),
		tmuxOpen: bool(merged.tmuxOpen, false),
		commandTimeoutMs: Math.max(
			1000,
			Math.floor(num(merged.commandTimeoutMs, 30000)),
		),
		maxDiscoveryDepth: Math.max(
			1,
			Math.floor(num(merged.maxDiscoveryDepth, 6)),
		),
		maxCommandOutputBytes: Math.max(
			512,
			Math.floor(num(merged.maxCommandOutputBytes, 8192)),
		),
		workspaceDashboardEnabled: bool(merged.workspaceDashboardEnabled, true),
		workspaceDashboardDefaultMode: mode(merged.workspaceDashboardDefaultMode),
		workspaceDashboardAutoShow: bool(merged.workspaceDashboardAutoShow, false),
		workspaceDashboardShortcut: str(merged.workspaceDashboardShortcut, "none"),
		workspaceDashboardMaxItems: Math.min(
			20,
			Math.max(1, Math.floor(num(merged.workspaceDashboardMaxItems, 5))),
		),
		workspaceDashboardRefreshTmux: bool(
			merged.workspaceDashboardRefreshTmux,
			true,
		),
		workspaceDashboardShowEmpty: bool(
			merged.workspaceDashboardShowEmpty,
			false,
		),
		workspaceDashboardRefreshIntervalMs: refreshIntervalMs(
			merged.workspaceDashboardRefreshIntervalMs,
		),
		workspaceBridgeEnabled: bool(merged.workspaceBridgeEnabled, true),
		workspaceBridgeDiscoveryTimeoutMs: Math.min(
			30000,
			Math.max(
				0,
				Math.floor(num(merged.workspaceBridgeDiscoveryTimeoutMs, 5000)),
			),
		),
		workspaceBridgeExtension: str(merged.workspaceBridgeExtension, ""),
		workspaceBridgeBin: str(merged.workspaceBridgeBin, ""),
	};
	return settings;
}

export function piUserDir(): string {
	return path.resolve(
		expandHome(process.env.PI_CODING_AGENT_DIR?.trim() || "~/.pi/agent"),
	);
}

export function projectSettingsPath(cwd: string): string {
	let current = path.resolve(cwd);
	while (true) {
		const candidate = path.join(current, ".pi", "settings.json");
		if (fs.existsSync(candidate)) return candidate;
		if (
			fs.existsSync(path.join(current, ".git")) ||
			fs.existsSync(path.join(current, ".pi"))
		)
			return candidate;
		const parent = path.dirname(current);
		if (parent === current)
			return path.join(path.resolve(cwd), ".pi", "settings.json");
		current = parent;
	}
}

export function defaultSettingsPaths(cwd = process.cwd()): string[] {
	return [path.join(piUserDir(), "settings.json"), projectSettingsPath(cwd)];
}

export async function resolveWorkspacePaths(
	settings: WorkspaceSettings,
	taskRef: string,
): Promise<{
	workspaceRootRealpath: string;
	taskWorkspacePath: string;
	projectRootRealpaths: string[];
}> {
	await fsp.mkdir(settings.workspaceRoot, { recursive: true });
	const workspaceRootRealpath = await fsp.realpath(settings.workspaceRoot);
	const taskWorkspacePath = path.resolve(workspaceRootRealpath, taskRef);
	const relativeTask = path.relative(workspaceRootRealpath, taskWorkspacePath);
	if (relativeTask.startsWith("..") || path.isAbsolute(relativeTask))
		throw new WorkspaceValidationError("Task workspace escapes workspaceRoot");
	const projectRootRealpaths: string[] = [];
	for (const root of settings.projectRoots) {
		let stat;
		try {
			stat = await fsp.stat(root);
		} catch {
			throw new WorkspaceValidationError(`Invalid projectRoots entry: ${root}`);
		}
		if (!stat.isDirectory())
			throw new WorkspaceValidationError(
				`Invalid projectRoots entry is not a directory: ${root}`,
			);
		const real = await fsp.realpath(root);
		if (!projectRootRealpaths.includes(real)) projectRootRealpaths.push(real);
	}
	return { workspaceRootRealpath, taskWorkspacePath, projectRootRealpaths };
}
