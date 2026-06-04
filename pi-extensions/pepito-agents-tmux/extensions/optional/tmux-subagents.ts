import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const PACKAGE_ROOT = dirname(dirname(dirname(fileURLToPath(import.meta.url))));

export const TMUX_SUBAGENT_TOOLS = [
	"subagent",
	"get_subagent_result",
	"wait_for_subagent_idle",
	"steer_subagent",
	"stop_subagent",
];

export const SDD_AGENT_NAMES = [
	"sdd-init",
	"sdd-explore",
	"sdd-proposal",
	"sdd-spec",
	"sdd-design",
	"sdd-tasks",
	"sdd-apply",
	"sdd-verify",
	"sdd-sync",
	"sdd-archive",
];

export interface AgentSummary {
	name: string;
	description: string;
	pane: boolean;
	file: string;
}

export function displayName(name: string): string {
	return name
		.split("-")
		.map((word) => word.charAt(0).toUpperCase() + word.slice(1))
		.join(" ");
}

export function parseTeamsYaml(raw: string): Record<string, string[]> {
	const teams: Record<string, string[]> = {};
	let current: string | null = null;
	for (const line of raw.split("\n")) {
		const teamMatch = line.match(/^(\S[^:]*):$/);
		if (teamMatch) {
			current = teamMatch[1].trim();
			teams[current] = [];
			continue;
		}
		const itemMatch = line.match(/^\s+-\s+(.+)$/);
		if (itemMatch && current) {
			teams[current].push(itemMatch[1].trim());
		}
	}
	return teams;
}

export function discoverAgents(cwd: string): AgentSummary[] {
	const dirs = [
		join(cwd, "agents"),
		join(cwd, ".claude", "agents"),
		join(cwd, ".pi", "agents"),
		join(homedir(), ".pi", "agent", "agents"),
		join(PACKAGE_ROOT, "assets", "agents"),
	];
	const seen = new Set<string>();
	const agents: AgentSummary[] = [];

	for (const dir of dirs) {
		if (!existsSync(dir)) continue;
		try {
			for (const file of readdirSync(dir)) {
				if (!file.endsWith(".md")) continue;
				const fullPath = resolve(dir, file);
				const parsed = parseAgentSummary(fullPath);
				if (parsed && !seen.has(parsed.name.toLowerCase())) {
					seen.add(parsed.name.toLowerCase());
					agents.push(parsed);
				}
			}
		} catch {}
	}

	return agents;
}

export function loadTeams(cwd: string, agents: AgentSummary[]): Record<string, string[]> {
	const teamsPath = join(cwd, ".pi", "agents", "teams.yaml");
	if (existsSync(teamsPath)) {
		try {
			return parseTeamsYaml(readFileSync(teamsPath, "utf-8"));
		} catch {}
	}
	const available = new Set(agents.map((agent) => agent.name));
	return { sdd: SDD_AGENT_NAMES.filter((name) => available.has(name)) };
}

export interface SyncPackageAssetsResult {
	agents: { copied: number; skipped: number; dir: string };
}

export function syncPackageAssetsForTmux(cwd: string): SyncPackageAssetsResult {
	const sourceDir = join(PACKAGE_ROOT, "assets", "agents");
	const targetDir = join(cwd, ".pi", "agents");
	mkdirSync(targetDir, { recursive: true });

	let agentsCopied = 0;
	let agentsSkipped = 0;
	for (const file of readdirSync(sourceDir)) {
		if (!file.endsWith(".md")) continue;
		const source = join(sourceDir, file);
		const target = join(targetDir, file);
		if (existsSync(target)) {
			agentsSkipped++;
			continue;
		}
		writeFileSync(target, ensurePaneTrue(readFileSync(source, "utf-8")));
		agentsCopied++;
	}

	return {
		agents: { copied: agentsCopied, skipped: agentsSkipped, dir: targetDir },
	};
}

export function syncPackageAgentsForTmux(cwd: string): { copied: number; skipped: number; dir: string } {
	return syncPackageAssetsForTmux(cwd).agents;
}

function parseAgentSummary(file: string): AgentSummary | null {
	try {
		const raw = readFileSync(file, "utf-8");
		const match = raw.match(/^---\n([\s\S]*?)\n---/);
		if (!match) return null;
		const frontmatter: Record<string, string> = {};
		for (const line of match[1].split("\n")) {
			const idx = line.indexOf(":");
			if (idx > 0) frontmatter[line.slice(0, idx).trim()] = line.slice(idx + 1).trim();
		}
		if (!frontmatter.name) return null;
		return {
			name: frontmatter.name,
			description: frontmatter.description || "",
			pane: frontmatter.pane === "true",
			file,
		};
	} catch {
		return null;
	}
}

function ensurePaneTrue(raw: string): string {
	const match = raw.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
	if (!match) return raw;
	let frontmatter = match[1];
	// @pepito/pepito-agents-tmux still reads pane: true for visible tmux windows/tabs.
	if (frontmatter.match(/^pane:/m)) {
		frontmatter = frontmatter.replace(/^pane:\s*.*$/m, "pane: true");
	} else {
		frontmatter += "\npane: true";
	}
	return `---\n${frontmatter}\n---\n${match[2]}`;
}

function stripQuotes(value: string): string {
	if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
		return value.slice(1, -1);
	}
	return value;
}
