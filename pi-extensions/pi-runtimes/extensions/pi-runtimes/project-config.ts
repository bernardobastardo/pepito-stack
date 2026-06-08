import { access, readFile, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";

export interface PepitoProjectConfig {
	path?: string;
	project?: { name?: string; key?: string; kind?: string; description?: string };
	runtime?: {
		method?: string;
		composeFiles?: string[];
		expose?: Record<string, { service?: string; port?: number; health?: string; aliases?: string[]; protocol?: string }>;
		connect?: Record<string, { target?: string; endpoint?: string; port?: number; service?: string; services?: string[]; env?: string; value?: string; required?: boolean }>;
		commands?: Record<string, string[]>;
	};
	workspace?: { defaultBranch?: string; urgentBranch?: string; branchPrefix?: string };
	jira?: { projectKey?: string };
}

function stringValue(raw: string | undefined): string | undefined {
	if (!raw) return undefined;
	const trimmed = raw.trim();
	const quoted = trimmed.match(/^"([\s\S]*)"$/)?.[1] ?? trimmed.match(/^'([\s\S]*)'$/)?.[1];
	return quoted ?? trimmed;
}

function parseArray(raw: string | undefined): string[] | undefined {
	if (!raw) return undefined;
	const trimmed = raw.trim();
	if (!trimmed.startsWith("[") || !trimmed.endsWith("]")) return undefined;
	return trimmed
		.slice(1, -1)
		.split(",")
		.map((part) => stringValue(part))
		.filter((part): part is string => Boolean(part));
}

function parseNumber(raw: string | undefined): number | undefined {
	if (!raw) return undefined;
	const value = Number(raw.trim());
	return Number.isFinite(value) ? value : undefined;
}

function parseBoolean(raw: string | undefined): boolean | undefined {
	if (!raw) return undefined;
	const value = raw.trim().toLowerCase();
	if (value === "true") return true;
	if (value === "false") return false;
	return undefined;
}

export function parsePepitoToml(content: string, configPath?: string): PepitoProjectConfig {
	const config: PepitoProjectConfig = { path: configPath };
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
			config.project ??= {};
			if (key === "name") config.project.name = stringValue(raw);
			else if (key === "key") config.project.key = stringValue(raw);
			else if (key === "kind") config.project.kind = stringValue(raw);
			else if (key === "description") config.project.description = stringValue(raw);
		} else if (section === "runtime") {
			config.runtime ??= {};
			if (key === "method") config.runtime.method = stringValue(raw);
			else if (key === "compose_files") config.runtime.composeFiles = parseArray(raw);
		} else if (section.startsWith("runtime.expose.")) {
			config.runtime ??= {};
			config.runtime.expose ??= {};
			const name = section.slice("runtime.expose.".length);
			const target = (config.runtime.expose[name] ??= {});
			if (key === "service") target.service = stringValue(raw);
			else if (key === "port") target.port = parseNumber(raw);
			else if (key === "health") target.health = stringValue(raw);
			else if (key === "aliases") target.aliases = parseArray(raw);
			else if (key === "protocol") target.protocol = stringValue(raw);
		} else if (section.startsWith("runtime.connect.")) {
			config.runtime ??= {};
			config.runtime.connect ??= {};
			const name = section.slice("runtime.connect.".length);
			const target = (config.runtime.connect[name] ??= {});
			if (key === "target") target.target = stringValue(raw);
			else if (key === "endpoint") target.endpoint = stringValue(raw);
			else if (key === "port") target.port = parseNumber(raw);
			else if (key === "service") target.service = stringValue(raw);
			else if (key === "services") target.services = parseArray(raw);
			else if (key === "env") target.env = stringValue(raw);
			else if (key === "value") target.value = stringValue(raw);
			else if (key === "required") target.required = parseBoolean(raw);
		} else if (section === "runtime.commands") {
			config.runtime ??= {};
			config.runtime.commands ??= {};
			const values = parseArray(raw);
			if (values) config.runtime.commands[key] = values;
		} else if (section === "workspace") {
			config.workspace ??= {};
			if (key === "default_branch") config.workspace.defaultBranch = stringValue(raw);
			else if (key === "urgent_branch") config.workspace.urgentBranch = stringValue(raw);
			else if (key === "branch_prefix") config.workspace.branchPrefix = stringValue(raw);
		} else if (section === "jira") {
			config.jira ??= {};
			if (key === "project_key") config.jira.projectKey = stringValue(raw);
		}
	}
	return config;
}

async function exists(path: string): Promise<boolean> {
	try {
		await access(path);
		return true;
	} catch {
		return false;
	}
}

export async function loadPepitoConfig(projectRoot: string): Promise<PepitoProjectConfig | undefined> {
	const configPath = join(projectRoot, "pepito.toml");
	if (!(await exists(configPath))) return undefined;
	return parsePepitoToml(await readFile(configPath, "utf8"), configPath);
}

function quote(value: string): string {
	return JSON.stringify(value);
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
	const lines = [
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
	].filter((line): line is string => typeof line === "string");
	return `${lines.join("\n")}\n`;
}

export async function initPepitoConfig(options: {
	projectRoot: string;
	name?: string;
	key?: string;
	kind?: string;
	runtimeMethod?: string;
	composeFiles?: string[];
	defaultBranch?: string;
	jiraProjectKey?: string;
	force?: boolean;
}): Promise<{ path: string; created: boolean; content: string }> {
	const configPath = join(options.projectRoot, "pepito.toml");
	if ((await exists(configPath)) && !options.force) {
		return { path: configPath, created: false, content: await readFile(configPath, "utf8") };
	}
	const name = options.name || basename(options.projectRoot);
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
