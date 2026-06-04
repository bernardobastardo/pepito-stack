import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { normalizeProjectKey } from "./names.ts";
import { type RepoConfig, WorkspaceValidationError } from "./types.ts";
import { parseYaml } from "./yaml.ts";

function isRecord(value: unknown): value is Record<string, unknown> {
	return Boolean(value && typeof value === "object" && !Array.isArray(value));
}
function stringField(value: unknown): string | undefined {
	return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

export async function loadRepoConfig(repoPath: string): Promise<RepoConfig> {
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
		branches: {
			default: stringField(branches.default),
			urgent: stringField(branches.urgent),
		},
		configPath,
	};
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
			`${config.configPath}: missing branches.${key}`,
		);
	return branch;
}
