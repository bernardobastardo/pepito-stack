#!/usr/bin/env node
import { mkdtempSync, rmSync } from "node:fs";
import { existsSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const tmp = mkdtempSync(join(tmpdir(), "pepito-task-git-manager-"));
const home = join(tmp, "home");
const xdg = join(tmp, "xdg");
const skills = [
  "twg",
  "twg-jira",
  "twg-confluence",
  "twg-engineering-work",
  "twg-context-discovery",
  "twg-status-rollups",
  "twg-operational-health",
];
const env = {
  ...process.env,
  HOME: home,
  XDG_CONFIG_HOME: xdg,
};
const errors = [];

function run(command, args) {
  const result = spawnSync(command, args, {
    cwd: root,
    env,
    encoding: "utf8",
  });
  if (result.status !== 0) {
    throw new Error(
      `${command} ${args.join(" ")} failed with exit ${result.status}\n${result.stdout}${result.stderr}`,
    );
  }
  return result;
}

function fail(message) {
  errors.push(message);
}

try {
  run("vstack", [
    "add",
    "-g",
    root,
    "--harness",
    "pi",
    "--copy",
    "-y",
    "--agent",
    "task-git-manager",
    "--skill",
    skills.join(","),
  ]);

  const agentPath = join(home, ".pi/agent/agents/task-git-manager.md");
  if (!existsSync(agentPath)) {
    fail(`missing installed agent: ${agentPath}`);
  }

  for (const skill of skills) {
    const skillDir = join(home, ".pi/agent/skills", skill);
    if (!existsSync(join(skillDir, "SKILL.md"))) {
      fail(`missing installed skill: ${skill}/SKILL.md`);
    }
    const referencesDir = join(skillDir, "references");
    if (
      existsSync(join(root, "skills", skill, "references")) &&
      (!existsSync(referencesDir) || !readdirSync(referencesDir).some((entry) => entry.endsWith(".md")))
    ) {
      fail(`missing installed references for skill: ${skill}`);
    }
    if (existsSync(join(skillDir, ".twg-install.json"))) {
      fail(`unexpected local TWG metadata installed for skill: ${skill}`);
    }
  }

  if (errors.length) {
    console.error(errors.map((error) => `- ${error}`).join("\n"));
    process.exit(1);
  }

  console.log("Task Git Manager TWG Pi install OK");
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
