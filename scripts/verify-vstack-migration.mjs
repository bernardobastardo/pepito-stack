#!/usr/bin/env node
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import {
	dirname,
	extname,
	join,
	normalize,
	relative,
	resolve,
} from "node:path";

const root = resolve(new URL("..", import.meta.url).pathname);
const errors = [];

function fail(message) {
	errors.push(message);
}

function listFiles(dir) {
	if (!existsSync(dir)) return [];
	const out = [];
	for (const entry of readdirSync(dir)) {
		const full = join(dir, entry);
		const stat = statSync(full);
		if (stat.isDirectory()) out.push(...listFiles(full));
		else out.push(full);
	}
	return out;
}

function rel(path) {
	return relative(root, path).replaceAll("\\", "/");
}

function assertJson(path, expectedExtensions) {
	let parsed;
	try {
		parsed = JSON.parse(readFileSync(path, "utf8"));
	} catch (error) {
		fail(`${rel(path)} is not valid JSON: ${error.message}`);
		return;
	}
	if (expectedExtensions) {
		const actual = parsed?.pi?.extensions;
		if (JSON.stringify(actual) !== JSON.stringify(expectedExtensions)) {
			fail(`${rel(path)} pi.extensions mismatch: ${JSON.stringify(actual)}`);
		}
	}
	return parsed;
}

function assertExtraThemePack() {
	const extraDir = join(root, "extras/catppuccin-nvim-mocha");
	const manifestPath = join(extraDir, "extra.toml");
	const themePath = join(extraDir, "pi/themes/catppuccin-nvim-mocha.json");
	if (!existsSync(manifestPath)) {
		fail("extras/catppuccin-nvim-mocha/extra.toml is missing");
		return;
	}
	if (!existsSync(themePath)) {
		fail("extras/catppuccin-nvim-mocha/pi/themes/catppuccin-nvim-mocha.json is missing");
		return;
	}
	const manifest = readFileSync(manifestPath, "utf8");
	for (const expected of [
		'name = "catppuccin-nvim-mocha"',
		'kind = "theme-pack"',
		'default-theme = "catppuccin-nvim-mocha"',
		'targets = ["pi"]',
		'theme-name = "catppuccin-nvim-mocha"',
		'theme-file = "pi/themes/catppuccin-nvim-mocha.json"',
	]) {
		if (!manifest.includes(expected)) fail(`extra.toml missing ${expected}`);
	}
	const theme = assertJson(themePath);
	if (theme?.name !== "catppuccin-nvim-mocha") {
		fail(`Pi theme JSON name mismatch: ${JSON.stringify(theme?.name)}`);
	}
}

function resolveImport(fromFile, specifier) {
	const base = resolve(dirname(fromFile), specifier);
	const candidates = extname(base)
		? [base]
		: [
				base,
				`${base}.ts`,
				`${base}.js`,
				join(base, "index.ts"),
				join(base, "index.js"),
			];
	return candidates.find((candidate) => existsSync(candidate));
}

function checkRelativeImports(packageDir) {
	const tsFiles = listFiles(packageDir).filter((file) => file.endsWith(".ts"));
	const importPattern =
		/(?:import|export)\s+(?:type\s+)?(?:[^"']*?\s+from\s+)?["']([^"']+)["']/g;
	for (const file of tsFiles) {
		const raw = readFileSync(file, "utf8");
		for (const match of raw.matchAll(importPattern)) {
			const specifier = match[1];
			if (!specifier.startsWith(".")) continue;
			const target = resolveImport(file, specifier);
			if (!target) {
				fail(`${rel(file)} imports missing relative module ${specifier}`);
				continue;
			}
			const packageRoot = resolve(packageDir);
			const normalized = normalize(target);
			if (!normalized.startsWith(packageRoot)) {
				fail(`${rel(file)} imports outside package: ${specifier} -> ${target}`);
			}
		}
	}
}

const vstackToml = join(root, "vstack.toml");
if (!readFileSync(vstackToml, "utf8").includes("is_source_catalog = true")) {
	fail("vstack.toml must include is_source_catalog = true");
}

const packagesDir = join(root, "pi-extensions");
const packages = existsSync(packagesDir)
	? readdirSync(packagesDir)
			.filter((entry) => statSync(join(packagesDir, entry)).isDirectory())
			.sort()
	: [];
if (packages.join(",") !== "pepito-agents-tmux,pepito-workspaces") {
	fail(
		`expected exactly pepito-agents-tmux and pepito-workspaces packages, found: ${packages.join(",")}`,
	);
}

const agentFiles = listFiles(join(root, "agents")).filter((file) =>
	file.endsWith(".md"),
);
if (agentFiles.length !== 11)
	fail(`expected 11 root agents, found ${agentFiles.length}`);
const assetAgentFiles = listFiles(
	join(root, "pi-extensions/pepito-agents-tmux/assets/agents"),
).filter((file) => file.endsWith(".md"));
if (assetAgentFiles.length !== agentFiles.length) {
	fail(
		`expected tmux package asset agents to match root agent count (${agentFiles.length}), found ${assetAgentFiles.length}`,
	);
}

const skillDirs = existsSync(join(root, "skills"))
	? readdirSync(join(root, "skills"))
			.filter((entry) => statSync(join(root, "skills", entry)).isDirectory())
			.sort()
	: [];
if (skillDirs.length !== 8)
	fail(`expected 8 skills, found ${skillDirs.length}`);

const extraDirs = existsSync(join(root, "extras"))
	? readdirSync(join(root, "extras"))
			.filter((entry) => statSync(join(root, "extras", entry)).isDirectory())
			.sort()
	: [];
if (extraDirs.join(",") !== "catppuccin-nvim-mocha") {
	fail(
		`expected exactly catppuccin-nvim-mocha extra, found: ${extraDirs.join(",")}`,
	);
}
assertExtraThemePack();

const tmuxPkg = assertJson(
	join(root, "pi-extensions/pepito-agents-tmux/package.json"),
	["./extensions/pepito-agents-tmux/index.ts"],
);
const workspacesPkg = assertJson(
	join(root, "pi-extensions/pepito-workspaces/package.json"),
	["./extensions/pepito-workspaces/index.ts"],
);
if (tmuxPkg?.name !== "pepito-agents-tmux")
	fail("tmux package name must be pepito-agents-tmux");
if (workspacesPkg?.name !== "pepito-workspaces")
	fail("workspaces package name must be pepito-workspaces");
if (!workspacesPkg?.dependencies?.yaml)
	fail("pepito-workspaces must declare yaml dependency");

for (const forbidden of [
	"pi-extensions/pepito-agents-tmux/extensions/pepito-ai.ts",
	"pi-extensions/pepito-agents-tmux/extensions/sdd-init.ts",
	"pi-extensions/pepito-workspaces/extensions/pepito-ai.ts",
	"pi-extensions/pepito-workspaces/extensions/sdd-init.ts",
	"pi-extensions/pepito-workspaces/bin/pi-workspace.js",
	"pi-extensions/pepito-agents-tmux/bin/pi-workspace.js",
]) {
	if (existsSync(join(root, forbidden)))
		fail(`forbidden file exists: ${forbidden}`);
}

const allPackageFiles = listFiles(packagesDir).map(rel);
for (const file of allPackageFiles) {
	if (file.includes("/__tests__/"))
		fail(`runtime package includes test file: ${file}`);
	if (
		/extensions\/optional\/(agent-team|agent-team-tmux|pi-pi|system-select|team-visualizations|themeMap|tilldone)\.ts$/.test(
			file,
		)
	) {
		fail(`forbidden optional extension copied: ${file}`);
	}
}

for (const required of [
	"pi-extensions/pepito-agents-tmux/extensions/optional/tmux-subagents.ts",
	"pi-extensions/pepito-agents-tmux/extensions/shared/stacked-widget.ts",
	"pi-extensions/pepito-workspaces/extensions/shared/stacked-widget.ts",
]) {
	if (!existsSync(join(root, required)))
		fail(`required support file missing: ${required}`);
}

checkRelativeImports(join(root, "pi-extensions/pepito-agents-tmux"));
checkRelativeImports(join(root, "pi-extensions/pepito-workspaces"));

if (errors.length) {
	console.error(errors.map((error) => `- ${error}`).join("\n"));
	process.exit(1);
}

console.log("vstack migration inventory OK");
