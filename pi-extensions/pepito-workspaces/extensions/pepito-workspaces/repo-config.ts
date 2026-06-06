import { access, readFile, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { normalizeProjectKey } from "./names.ts";
import { type RepoConfig, WorkspaceValidationError } from "./types.ts";
import { parseYaml } from "./yaml.ts";

function isRecord(value: unknown): value is Record<string, unknown> {
	return Boolean(value && typeof value === "object" && !Array.isArray(value));
}
function stringField(value: unknown): string | undefined {
	return typeof value === "string" && value.trim() ? value.trim() : undefined;
}
async function exists(target: string): Promise<boolean> {
	try {
		await access(target);
		return true;
	} catch {
		return false;
	}
}
function tomlString(raw: string | undefined): string | undefined {
	if (!raw) return undefined;
	const trimmed = raw.trim();
	return trimmed.match(/^"([\s\S]*)"$/)?.[1] ?? trimmed.match(/^'([\s\S]*)'$/)?.[1] ?? trimmed;
}
function tomlArray(raw: string | undefined): string[] | undefined {
	if (!raw) return undefined;
	const trimmed = raw.trim();
	if (!trimmed.startsWith("[") || !trimmed.endsWith("]")) return undefined;
	return trimmed
		.slice(1, -1)
		.split(",")
		.map((part) => tomlString(part))
		.filter((part): part is string => Boolean(part));
}
function quote(value: string): string {
	return JSON.stringify(value);
}

export interface PepitoManifest {
	project?: { name?: string; key?: string; kind?: string; description?: string };
	runtime?: { method?: string; composeFiles?: string[] };
	workspace?: { defaultBranch?: string; urgentBranch?: string; branchPrefix?: string };
	jira?: { projectKey?: string };
}

export function parsePepitoToml(content: string): PepitoManifest {
	const manifest: PepitoManifest = {};
	let section = "";
	for (const sourceLine of content.split(/\r?\n/)) {
		const line = sourceLine.replace(/\s+#.*$/, "").trim();
		if (!line) continue;
		const sectionMatch = line.match(/^\[([^\]]+)\]$/);
		if (sectionMatch) {
			section = sectionMatch[1]!.trim();
			continue;
		}
		const assignment = line.match(/^([A-Za-z0-9_.-]+)\s*=\s*([\s\S]+)$/);
		if (!assignment) continue;
		const key = assignment[1]!;
		const raw = assignment[2]!;
		if (section === "project") {
			manifest.project ??= {};
			if (key === "name") manifest.project.name = tomlString(raw);
			else if (key === "key") manifest.project.key = tomlString(raw);
			else if (key === "kind") manifest.project.kind = tomlString(raw);
			else if (key === "description") manifest.project.description = tomlString(raw);
		} else if (section === "runtime") {
			manifest.runtime ??= {};
			if (key === "method") manifest.runtime.method = tomlString(raw);
			else if (key === "compose_files") manifest.runtime.composeFiles = tomlArray(raw);
		} else if (section === "workspace") {
			manifest.workspace ??= {};
			if (key === "default_branch") manifest.workspace.defaultBranch = tomlString(raw);
			else if (key === "urgent_branch") manifest.workspace.urgentBranch = tomlString(raw);
			else if (key === "branch_prefix") manifest.workspace.branchPrefix = tomlString(raw);
		} else if (section === "jira") {
			manifest.jira ??= {};
			if (key === "project_key") manifest.jira.projectKey = tomlString(raw);
		}
	}
	return manifest;
}

async function loadPepitoTomlRepoConfig(repoPath: string): Promise<RepoConfig | undefined> {
	const configPath = join(repoPath, "pepito.toml");
	if (!(await exists(configPath))) return undefined;
	let manifest: PepitoManifest;
	try {
		manifest = parsePepitoToml(await readFile(configPath, "utf8"));
	} catch (error) {
		throw new WorkspaceValidationError(`${configPath}: ${error instanceof Error ? error.message : String(error)}`);
	}
	const key = manifest.project?.key;
	if (!key) throw new WorkspaceValidationError(`${configPath}: missing project.key`);
	return {
		projectKey: normalizeProjectKey(key),
		projectName: manifest.project?.name,
		branches: {
			default: manifest.workspace?.defaultBranch,
			urgent: manifest.workspace?.urgentBranch,
		},
		configPath,
	};
}

async function loadLegacyRepoConfig(repoPath: string): Promise<RepoConfig> {
	const configPath = join(repoPath, ".pepito", "config-ai.yaml");
	let parsed: unknown;
	try {
		parsed = parseYaml(await readFile(configPath, "utf8"), configPath);
	} catch (error) {
		if (error instanceof WorkspaceValidationError) throw error;
		throw new WorkspaceValidationError(
			`Cannot read repo config ${configPath}: ${error instanceof Error ? error.message : String(error)}`,
		);
	}
	if (!isRecord(parsed) || !isRecord(parsed.project))
		throw new WorkspaceValidationError(`${configPath}: missing project.key`);
	const key = stringField(parsed.project.key);
	if (!key)
		throw new WorkspaceValidationError(`${configPath}: missing project.key`);
	const branches = isRecord(parsed.branches) ? parsed.branches : {};
	return {
		projectKey: normalizeProjectKey(key),
		projectName: stringField(parsed.project.name),
		branches: {
			default: stringField(branches.default),
			urgent: stringField(branches.urgent),
		},
		configPath,
		legacyConfigPath: configPath,
	};
}

export async function hasRepoConfig(repoPath: string): Promise<boolean> {
	return (await exists(join(repoPath, "pepito.toml"))) || (await exists(join(repoPath, ".pepito", "config-ai.yaml")));
}

export async function loadRepoConfig(repoPath: string): Promise<RepoConfig> {
	return (await loadPepitoTomlRepoConfig(repoPath)) ?? (await loadLegacyRepoConfig(repoPath));
}

export function buildMinimalPepitoToml(options: {
	name: string;
	key: string;
	kind?: string;
	runtimeMethod?: string;
	composeFiles?: string[];
	defaultBranch?: string;
	jiraProjectKey?: string;
}): string {
	return [
		"[project]",
		`name = ${quote(options.name)}`,
		`key = ${quote(options.key)}`,
		options.kind ? `kind = ${quote(options.kind)}` : undefined,
		"",
		"[runtime]",
		`method = ${quote(options.runtimeMethod ?? "auto")}`,
		options.composeFiles?.length ? `compose_files = [${options.composeFiles.map(quote).join(", ")}]` : undefined,
		"",
		"[workspace]",
		`default_branch = ${quote(options.defaultBranch ?? "main")}`,
		"branch_prefix = \"task/\"",
		options.jiraProjectKey ? "" : undefined,
		options.jiraProjectKey ? "[jira]" : undefined,
		options.jiraProjectKey ? `project_key = ${quote(options.jiraProjectKey)}` : undefined,
	]
		.filter((line): line is string => typeof line === "string")
		.join("\n") + "\n";
}

export async function initRepoConfig(options: {
	repoPath: string;
	name?: string;
	key?: string;
	kind?: string;
	runtimeMethod?: string;
	composeFiles?: string[];
	defaultBranch?: string;
	jiraProjectKey?: string;
	force?: boolean;
}): Promise<{ path: string; created: boolean; content: string }> {
	const configPath = join(options.repoPath, "pepito.toml");
	if ((await exists(configPath)) && !options.force) {
		return { path: configPath, created: false, content: await readFile(configPath, "utf8") };
	}
	const name = options.name || basename(options.repoPath);
	const key = options.key || name.replace(/-(backend|frontend|api|web|app)$/i, "");
	const content = buildMinimalPepitoToml({
		name,
		key,
		kind: options.kind,
		runtimeMethod: options.runtimeMethod,
		composeFiles: options.composeFiles,
		defaultBranch: options.defaultBranch,
		jiraProjectKey: options.jiraProjectKey,
	});
	await writeFile(configPath, content, "utf8");
	return { path: configPath, created: true, content };
}

export function resolveBaseBranch(
	config: RepoConfig,
	options: { urgent?: boolean; explicitBaseBranch?: string },
): string {
	if (options.explicitBaseBranch?.trim())
		return options.explicitBaseBranch.trim();
	const key = options.urgent ? "urgent" : "default";
	const branch = config.branches[key];
	if (!branch)
		throw new WorkspaceValidationError(
			`${config.configPath}: missing workspace.${key === "default" ? "default_branch" : "urgent_branch"}`,
		);
	return branch;
}
