import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { getAgentDir, parseFrontmatter } from "@earendil-works/pi-coding-agent";

export type AgentScope = "user" | "project" | "both";

export interface AgentConfig {
  name: string;
  description: string;
  color?: string;
  model?: string;
  effort?: string;
  systemPrompt: string;
  source: "user" | "project";
  filePath: string;
}

export interface AgentDiscoveryResult {
  agents: AgentConfig[];
  projectAgentsDir: string | null;
}

function asString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : undefined;
}

function normalizeModel(model: unknown): string | undefined {
  if (typeof model !== "string" || model.trim().length === 0) return undefined;
  const trimmed = model.trim();
  if (trimmed === "sonnet") return "claude-sonnet-4-5";
  if (trimmed.startsWith("opus")) return "claude-opus-4-5";
  if (trimmed === "haiku") return "claude-haiku-4-5";
  return trimmed;
}

function normalizeReasoningEffort(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const normalized = value.trim().toLowerCase();
  return ["off", "minimal", "low", "medium", "high", "xhigh", "max"].includes(normalized)
    ? normalized
    : undefined;
}

function effortFromModelId(model: string | undefined): string | undefined {
  const trimmed = model?.trim();
  if (!trimmed) return undefined;
  const colon = trimmed.lastIndexOf(":");
  if (colon < 0) return undefined;
  return normalizeReasoningEffort(trimmed.slice(colon + 1));
}

function isDirectory(candidate: string): boolean {
  try {
    return fs.statSync(candidate).isDirectory();
  } catch {
    return false;
  }
}

function loadAgentsFromDir(dir: string, source: "user" | "project"): AgentConfig[] {
  if (!fs.existsSync(dir)) return [];

  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }

  const agents: AgentConfig[] = [];
  for (const entry of entries) {
    if (!entry.name.endsWith(".md")) continue;
    if (!entry.isFile() && !entry.isSymbolicLink()) continue;

    const filePath = path.join(dir, entry.name);
    let content: string;
    try {
      content = fs.readFileSync(filePath, "utf8");
    } catch {
      continue;
    }

    const { frontmatter, body } = parseFrontmatter<Record<string, unknown>>(content);
    const name = asString(frontmatter.name);
    const description = asString(frontmatter.description);
    if (!name || !description) continue;

    const model = normalizeModel(frontmatter.model);
    const effort =
      normalizeReasoningEffort(frontmatter["model-reasoning-effort"] ?? frontmatter.modelReasoningEffort ?? frontmatter.effort) ??
      effortFromModelId(model);

    agents.push({
      name,
      description,
      color: asString(frontmatter.color),
      model,
      effort,
      systemPrompt: body,
      source,
      filePath,
    });
  }

  return agents;
}

function homeAgentRoot(): string {
  return path.resolve(process.env.HOME || os.homedir());
}

function userAgentDirs(): string[] {
  return [path.join(homeAgentRoot(), ".claude", "agents"), path.join(getAgentDir(), "agents")];
}

function findNearestProjectAgentDirs(cwd: string): string[] {
  let currentDir = path.resolve(cwd);
  const homeDir = homeAgentRoot();
  while (true) {
    if (currentDir === homeDir) return [];

    const claudeDir = path.join(currentDir, ".claude", "agents");
    const piDir = path.join(currentDir, ".pi", "agents");
    const dirs = [claudeDir, piDir].filter(isDirectory);
    if (dirs.length > 0) return dirs;

    const parentDir = path.dirname(currentDir);
    if (parentDir === currentDir) return [];
    currentDir = parentDir;
  }
}

export function discoverAgents(cwd: string, scope: AgentScope): AgentDiscoveryResult {
  const projectAgentDirs = findNearestProjectAgentDirs(cwd);

  const userAgents = scope === "project" ? [] : userAgentDirs().flatMap((dir) => loadAgentsFromDir(dir, "user"));
  const projectAgents = scope === "user" ? [] : projectAgentDirs.flatMap((dir) => loadAgentsFromDir(dir, "project"));
  const agentMap = new Map<string, AgentConfig>();

  if (scope === "both") {
    for (const agent of userAgents) agentMap.set(agent.name, agent);
    for (const agent of projectAgents) agentMap.set(agent.name, agent);
  } else if (scope === "user") {
    for (const agent of userAgents) agentMap.set(agent.name, agent);
  } else {
    for (const agent of projectAgents) agentMap.set(agent.name, agent);
  }

  return {
    agents: Array.from(agentMap.values()).sort((a, b) => a.name.localeCompare(b.name)),
    projectAgentsDir: projectAgentDirs.length > 0 ? projectAgentDirs.join(", ") : null,
  };
}
