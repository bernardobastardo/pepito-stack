export const CONFIG_ID = "@pepito/pepito-workspaces";
export const PACKAGE_CONFIG_ID = "pepito-workspaces";
export const MANAGER_CONFIG_ID = "pepito-agent";
export const DEFAULT_WORKSPACE_ROOT = "~/pepito/workspaces";
export const METADATA_FILE = ".pepito-workspace.yaml";
export const METADATA_KIND = "pepito-workspace";
export const METADATA_SCHEMA_VERSION = 1;
export const MAX_TASK_REF_LENGTH = 96;

export class WorkspaceValidationError extends Error {
	override name = "WorkspaceValidationError";
}
export class WorkspaceConflictError extends Error {
	override name = "WorkspaceConflictError";
}
export class WorkspaceGitError extends Error {
	override name = "WorkspaceGitError";
}
export class WorkspaceRollbackError extends Error {
	override name = "WorkspaceRollbackError";
}

export interface CommandExecutorOptions {
	cwd?: string;
	timeoutMs?: number;
	signal?: AbortSignal;
}
export interface ExecResult {
	exitCode: number;
	stdout: string;
	stderr: string;
}
export type CommandExecutor = (
	command: string,
	args: string[],
	options?: CommandExecutorOptions,
) => Promise<ExecResult>;

export type WorkspaceDashboardDisplayMode = "compact" | "normal" | "expanded";

export interface WorkspaceSettings {
	enabled: boolean;
	workspaceRoot: string;
	projectRoots: string[];
	reuseExisting: boolean;
	transactional: boolean;
	tmuxEnabled: boolean;
	tmuxOpen: boolean;
	commandTimeoutMs: number;
	maxDiscoveryDepth: number;
	maxCommandOutputBytes: number;
	workspaceDashboardEnabled: boolean;
	workspaceDashboardDefaultMode: WorkspaceDashboardDisplayMode;
	workspaceDashboardAutoShow: boolean;
	workspaceDashboardShortcut: string;
	workspaceDashboardMaxItems: number;
	workspaceDashboardRefreshTmux: boolean;
	workspaceDashboardShowEmpty: boolean;
	workspaceDashboardRefreshIntervalMs: number;
	workspaceBridgeEnabled: boolean;
	workspaceBridgeDiscoveryTimeoutMs: number;
	workspaceBridgeExtension: string;
	workspaceBridgeBin: string;
}

export interface RepoConfig {
	projectKey: string;
	projectName?: string;
	branches: { default?: string; urgent?: string };
	configPath: string;
	legacyConfigPath?: string;
}

export interface DiscoveredRepo extends RepoConfig {
	sourcePath: string;
	sourceRealpath: string;
	rootRealpath: string;
	repoId: string;
}

export interface WorktreeInfo {
	path: string;
	branch?: string;
	bare?: boolean;
	detached?: boolean;
}

export interface RepoPlan extends DiscoveredRepo {
	worktreePath: string;
	branch: string;
	baseBranch: string;
	baseCommit: string;
	branchExists: boolean;
	worktreeExists: boolean;
	branchAction: "create" | "reuse";
	worktreeAction: "create" | "reuse";
}

export interface WorkspacePlan {
	projectKey: string;
	taskRef: string;
	workspaceRoot: string;
	taskWorkspacePath: string;
	branchBaseKind: "default" | "urgent" | "explicit";
	requestedBaseBranch?: string;
	reuseExisting: boolean;
	dryRun: boolean;
	repos: RepoPlan[];
}

export interface WorkspaceMetadataRepo {
	repoId: string;
	projectKey: string;
	sourcePath: string;
	sourceRealpath: string;
	worktreePath: string;
	branch: string;
	baseBranch: string;
	baseRef?: string;
	baseCommit?: string;
	status:
		| "planned"
		| "created"
		| "reused"
		| "skipped"
		| "failed"
		| "rolled-back";
	branchCreated?: boolean;
	worktreeCreated?: boolean;
	rollback?: {
		removeWorktree?: boolean;
		deleteBranch?: boolean;
		completed?: boolean;
	};
	diagnostics?: string[];
}

export type WorkspacePromptDeliveryState =
	| "sent"
	| "waiting-confirmation"
	| "manual-action-required"
	| "failed"
	| "none";
export type WorkspacePromptDeliveryMethod =
	| "bridge"
	| "initial-cli"
	| "artifact"
	| "manual";

export interface WorkspaceBridgeMetadata {
	extensionPath?: string | null;
	binPath?: string | null;
	pid?: string | null;
	socket?: string | null;
	sessionFile?: string | null;
	status?: "live" | "missing" | "stale" | "unavailable" | "unknown";
	discoveredAt?: string;
	diagnostics?: string[];
}

export interface WorkspaceRuntimeVerification {
	tmux: "alive" | "missing" | "unavailable" | "unverified";
	cwd: "verified" | "mismatch" | "uninspectable" | "unknown";
	piProcess: "running" | "not-pi" | "exited" | "unknown";
	sessionFile: "present" | "missing" | "empty" | "unknown";
	bridge: "live" | "missing" | "stale" | "unavailable" | "unknown";
	latestPrompt: WorkspacePromptDeliveryState;
	sessionName?: string;
	sessionFilePath?: string;
	bridgePid?: string;
	bridgeSocket?: string;
	panePid?: string;
	actualCwd?: string;
	diagnostics: string[];
	fallbackCommands: string[];
}

export interface WorkspacePiLaunchMetadata {
	enabled: boolean;
	requested: boolean;
	status:
		| "not-requested"
		| "launched"
		| "reused"
		| "unverified"
		| "unavailable"
		| "failed";
	launchPi: boolean;
	cwd: string;
	tmuxSessionName?: string | null;
	tmuxCreated?: boolean;
	sessionFile?: string | null;
	launcherFile?: string | null;
	bridgeExtension?: string | null;
	bridgeAvailable?: boolean;
	bridgeBin?: string | null;
	bridgePid?: string | null;
	bridgeSocket?: string | null;
	bridge?: WorkspaceBridgeMetadata;
	panePid?: string | null;
	actualCwd?: string | null;
	startedAt?: string;
	updatedAt: string;
	diagnostics?: string[];
	fallbackCommands: string[];
}

export interface WorkspacePromptMetadata {
	id: string;
	kind: "initial" | "follow-up";
	status:
		| WorkspacePromptDeliveryState
		| "written"
		| "queued"
		| "queued-unconfirmed"
		| "delivered"
		| "manual-fallback";
	deliveryState?: WorkspacePromptDeliveryState;
	deliveryMethod?: WorkspacePromptDeliveryMethod;
	promptArtifact: string;
	createdAt: string;
	sentAt?: string;
	acceptedAt?: string;
	deliveredAt?: string;
	bridgeCommand?: string;
	bridgeArgs?: string[];
	bridgePid?: string;
	bridgeSocket?: string;
	diagnostics?: string[];
	fallbackCommands: string[];
}

export interface WorkspaceTmuxMetadata {
	enabled: boolean;
	available: boolean;
	sessionName?: string | null;
	created?: boolean;
	launchPi?: boolean;
	fallbackCommands: string[];
	launch?: WorkspacePiLaunchMetadata;
	prompts?: WorkspacePromptMetadata[];
}

export interface WorkspaceMetadata {
	schemaVersion: 1;
	kind: "pepito-workspace";
	taskRef: string;
	projectKey: string;
	status: "draft" | "ready" | "failed" | "rolled-back";
	workspaceRoot: string;
	taskWorkspacePath: string;
	createdAt: string;
	updatedAt: string;
	branchBaseKind: "default" | "urgent" | "explicit";
	requestedBaseBranch?: string | null;
	operation: { id: string; dryRun: boolean; reuseExisting: boolean };
	repos: WorkspaceMetadataRepo[];
	tmux?: WorkspaceTmuxMetadata;
}
