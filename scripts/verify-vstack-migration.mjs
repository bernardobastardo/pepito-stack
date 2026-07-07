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
		fail(
			"extras/catppuccin-nvim-mocha/pi/themes/catppuccin-nvim-mocha.json is missing",
		);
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
	const ext = extname(base);
	const candidates = ext
		? [base, ...(ext === ".js" ? [`${base.slice(0, -3)}.ts`] : [])]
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
	const tsFiles = listFiles(packageDir).filter((file) => file.endsWith(".ts") && !rel(file).includes("/tests/") && !rel(file).includes("/__tests__/"));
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

if (!existsSync(join(root, "scripts/verify-task-git-manager-install.mjs")))
	fail("scripts/verify-task-git-manager-install.mjs is missing");

const packagesDir = join(root, "pi-extensions");
const packages = existsSync(packagesDir)
	? readdirSync(packagesDir)
			.filter((entry) => statSync(join(packagesDir, entry)).isDirectory())
			.sort()
	: [];
if (packages.join(",") !== "pi-agent-selector,pi-agents-tmux,pi-runtimes") {
	fail(
		`expected exactly pi-agent-selector, pi-agents-tmux, and pi-runtimes packages, found: ${packages.join(",")}`,
	);
}

const agentFiles = listFiles(join(root, "agents")).filter((file) =>
	file.endsWith(".md"),
);
if (agentFiles.length !== 20)
	fail(`expected 20 root agents, found ${agentFiles.length}`);
const removedQaAlias = `pepito-validate-${"endtoend"}.md`;
if (existsSync(join(root, "agents", removedQaAlias)))
	fail(`removed QA/E2E validator must not exist: agents/${removedQaAlias}`);
if (existsSync(join(root, "agents", "pepito-validate.md")))
	fail("removed general validator must not exist: agents/pepito-validate.md");
if (!existsSync(join(root, "agents/orchestrator.md")))
	fail("root agents must include parent-only orchestrator.md");
if (!existsSync(join(root, "agents/task-git-manager.md")))
	fail("root agents must include task-git-manager.md");
for (const requiredPepitoAgent of [
	"pepito.md",
	"pepito-prepare.md",
	"pepito-apply.md",
	"pepito-validate-tests.md",
	"pepito-validate-coherence.md",
	"pepito-validate-security.md",
	"pepito-validate-qa.md",
]) {
	if (!existsSync(join(root, "agents", requiredPepitoAgent)))
		fail(`root agents must include ${requiredPepitoAgent}`);
}
const skillDirs = existsSync(join(root, "skills"))
	? readdirSync(join(root, "skills"))
			.filter((entry) => statSync(join(root, "skills", entry)).isDirectory())
			.sort()
	: [];
if (skillDirs.length !== 15)
	fail(`expected 15 skills, found ${skillDirs.length}`);
for (const requiredTwgSkill of [
	"twg",
	"twg-jira",
	"twg-confluence",
	"twg-engineering-work",
	"twg-context-discovery",
	"twg-status-rollups",
	"twg-operational-health",
]) {
	if (!existsSync(join(root, "skills", requiredTwgSkill, "SKILL.md")))
		fail(`skills must include ${requiredTwgSkill}/SKILL.md`);
	if (existsSync(join(root, "skills", requiredTwgSkill, ".twg-install.json")))
		fail(`local TWG install metadata copied: skills/${requiredTwgSkill}/.twg-install.json`);
}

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
	join(root, "pi-extensions/pi-agents-tmux/package.json"),
	["./extensions/subagent/index.ts"],
);
const selectorPkg = assertJson(
	join(root, "pi-extensions/pi-agent-selector/package.json"),
	["./extensions/agent-selector/index.ts"],
);
const runtimesPkg = assertJson(
	join(root, "pi-extensions/pi-runtimes/package.json"),
	["./extensions/pi-runtimes/index.ts"],
);
if (tmuxPkg?.name !== "@vanillagreen/pi-agents-tmux")
	fail("tmux package name must be @vanillagreen/pi-agents-tmux");
if (selectorPkg?.name !== "@vanillagreen/pi-agent-selector")
	fail("selector package name must be @vanillagreen/pi-agent-selector");
if (runtimesPkg?.name !== "pi-runtimes")
	fail("runtimes package name must be pi-runtimes");
for (const forbidden of [
	"pi-extensions/pi-agents-tmux/extensions/pepito-ai.ts",
	"pi-extensions/pi-agents-tmux/extensions/sdd-init.ts",
	"pi-extensions/pi-agents-tmux/bin/pi-workspace.js",
]) {
	if (existsSync(join(root, forbidden)))
		fail(`forbidden file exists: ${forbidden}`);
}

const allPackageFiles = listFiles(packagesDir).map(rel);
for (const file of allPackageFiles) {
	if (
		/extensions\/optional\/(agent-team|agent-team-tmux|pi-pi|system-select|team-visualizations|themeMap|tilldone)\.ts$/.test(
			file,
		)
	) {
		fail(`forbidden optional extension copied: ${file}`);
	}
}

for (const required of [
	"pi-extensions/pi-agents-tmux/extensions/subagent/index.ts",
	"pi-extensions/pi-agent-selector/extensions/agent-selector/index.ts",
	"pi-extensions/pi-runtimes/extensions/pi-runtimes/index.ts",
]) {
	if (!existsSync(join(root, required)))
		fail(`required support file missing: ${required}`);
}

checkRelativeImports(join(root, "pi-extensions/pi-agents-tmux"));
checkRelativeImports(join(root, "pi-extensions/pi-agent-selector"));
checkRelativeImports(join(root, "pi-extensions/pi-runtimes"));

if (errors.length) {
	console.error(errors.map((error) => `- ${error}`).join("\n"));
	process.exit(1);
}

console.log("vstack migration inventory OK");
