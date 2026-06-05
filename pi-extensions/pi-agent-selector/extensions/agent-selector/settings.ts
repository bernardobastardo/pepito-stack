import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import type { AgentScope } from "./discovery.js";

const CONFIG_IDS = ["@vanillagreen/pi-agent-selector", "pi-agent-selector"];

function expandHome(input: string): string {
  if (input === "~") return os.homedir();
  if (input.startsWith("~/")) return path.join(os.homedir(), input.slice(2));
  return input;
}

function piUserDir(): string {
  return path.resolve(expandHome(process.env.PI_CODING_AGENT_DIR?.trim() || "~/.pi/agent"));
}

function projectSettingsPath(cwd: string): string {
  let current = path.resolve(cwd);
  while (true) {
    const candidate = path.join(current, ".pi", "settings.json");
    if (fs.existsSync(candidate)) return candidate;
    if (fs.existsSync(path.join(current, ".pi")) || fs.existsSync(path.join(current, ".git")) || fs.existsSync(path.join(current, ".vstack-lock.json"))) {
      return candidate;
    }
    const parent = path.dirname(current);
    if (parent === current) return path.join(path.resolve(cwd), ".pi", "settings.json");
    current = parent;
  }
}

function settingsPaths(cwd = process.cwd()): string[] {
  return [path.join(piUserDir(), "settings.json"), projectSettingsPath(cwd)];
}

function readConfig(cwd?: string): Record<string, unknown> {
  const merged: Record<string, unknown> = {};
  for (const settingsPath of settingsPaths(cwd)) {
    if (!fs.existsSync(settingsPath)) continue;
    try {
      const parsed = JSON.parse(fs.readFileSync(settingsPath, "utf8"));
      const config = parsed?.vstack?.extensionManager?.config;
      for (const id of CONFIG_IDS) {
        const packageConfig = config?.[id];
        if (packageConfig && typeof packageConfig === "object" && !Array.isArray(packageConfig)) {
          Object.assign(merged, packageConfig);
        }
      }
    } catch {
      // Ignore malformed optional manager config.
    }
  }
  return merged;
}

function settingString(key: string, fallback: string, cwd?: string): string {
  const value = readConfig(cwd)[key];
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : fallback;
}

function settingBoolean(key: string, fallback: boolean, cwd?: string): boolean {
  const value = readConfig(cwd)[key];
  return typeof value === "boolean" ? value : fallback;
}

function settingNumber(key: string, fallback: number, cwd?: string): number {
  const value = readConfig(cwd)[key];
  const parsed = typeof value === "number" ? value : typeof value === "string" ? Number(value) : Number.NaN;
  return Number.isFinite(parsed) ? parsed : fallback;
}

export function selectorEnabled(cwd?: string): boolean {
  return settingBoolean("selectorEnabled", true, cwd);
}

export function selectorTrigger(cwd?: string): string {
  const value = settingString("trigger", "@", cwd);
  return value.trim() || "@";
}

export function selectorScope(cwd?: string): AgentScope {
  const value = settingString("scope", "both", cwd).toLowerCase();
  if (value === "project" || value === "user") return value;
  return "both";
}

export function defaultAgentName(cwd?: string): string | undefined {
  const value = settingString("defaultAgent", "", cwd).trim();
  return value.length > 0 ? value : undefined;
}

export function maxSuggestions(cwd?: string): number {
  return Math.max(1, Math.floor(settingNumber("maxSuggestions", 20, cwd)));
}
