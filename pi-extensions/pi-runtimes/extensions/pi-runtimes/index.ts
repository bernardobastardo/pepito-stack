import { createHash } from "node:crypto";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { initPepitoConfig, loadPepitoConfig } from "./project-config.ts";

const CONFIG_IDS = ["@vanillagreen/pi-runtimes", "pi-runtimes"];
const DEFAULT_PORT_RANGE_START = 20000;
const DEFAULT_PORT_RANGE_END = 60999;
const HOST_BIND_ADDRESS = "127.0.0.1";

export interface ServicePortRange {
	start: number;
	end: number;
}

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
		if (fs.existsSync(path.join(current, ".pi")) || fs.existsSync(path.join(current, ".git"))) return candidate;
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

function settingBoolean(key: string, fallback: boolean, cwd?: string): boolean {
	const value = readConfig(cwd)[key];
	return typeof value === "boolean" ? value : fallback;
}

function settingNumber(key: string, fallback: number, cwd?: string): number {
	const value = readConfig(cwd)[key];
	return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function runtimesEnabled(cwd?: string): boolean {
	return settingBoolean("runtimesEnabled", true, cwd);
}

function normalizePortRange(range: ServicePortRange): ServicePortRange {
	const start = Math.trunc(range.start);
	const end = Math.trunc(range.end);
	if (Number.isSafeInteger(start) && Number.isSafeInteger(end) && start > 0 && end >= start && end <= 65535) {
		return { start, end };
	}
	return { start: DEFAULT_PORT_RANGE_START, end: DEFAULT_PORT_RANGE_END };
}

export function servicePortRange(cwd?: string): ServicePortRange {
	return normalizePortRange({
		start: settingNumber("runtimePortRangeStart", DEFAULT_PORT_RANGE_START, cwd),
		end: settingNumber("runtimePortRangeEnd", DEFAULT_PORT_RANGE_END, cwd),
	});
}

export function deterministicServicePort(
	projectRoot: string,
	serviceName: string,
	range: ServicePortRange = { start: DEFAULT_PORT_RANGE_START, end: DEFAULT_PORT_RANGE_END },
): number {
	const normalized = normalizePortRange(range);
	const span = normalized.end - normalized.start + 1;
	const input = `${path.resolve(projectRoot)}\0${serviceName}`;
	const value = Number.parseInt(createHash("sha256").update(input).digest("hex").slice(0, 8), 16);
	return normalized.start + (value % span);
}

export function deterministicServicePorts(
	projectRoot: string,
	serviceNames: string[],
	range: ServicePortRange = { start: DEFAULT_PORT_RANGE_START, end: DEFAULT_PORT_RANGE_END },
): Record<string, { host: string; port: number }> {
	const normalized = normalizePortRange(range);
	const span = normalized.end - normalized.start + 1;
	const used = new Set<number>();
	const ports: Record<string, { host: string; port: number }> = {};
	for (const serviceName of Array.from(new Set(serviceNames.filter(Boolean))).sort()) {
		const base = deterministicServicePort(projectRoot, serviceName, normalized);
		let port = base;
		let attempts = 0;
		while (used.has(port) && attempts < span) {
			attempts += 1;
			port = normalized.start + ((base - normalized.start + attempts) % span);
		}
		used.add(port);
		ports[serviceName] = { host: HOST_BIND_ADDRESS, port };
	}
	return ports;
}

function textResult(text: string, details: Record<string, unknown> = {}) {
	return { content: [{ type: "text" as const, text }], details };
}

function tokenize(input: string): string[] {
	return input.match(/(?:"[^"]*"|'[^']*'|\S+)/g)?.map((part) => part.replace(/^['"]|['"]$/g, "")) ?? [];
}

async function exec(
	pi: ExtensionAPI,
	command: string,
	args: string[],
	options?: { cwd?: string; timeoutMs?: number; signal?: AbortSignal },
) {
	const result = (await pi.exec(command, args, {
		cwd: options?.cwd,
		timeout: options?.timeoutMs,
		signal: options?.signal,
	} as any)) as unknown as {
		exitCode?: number;
		code?: number;
		stdout?: string;
		stderr?: string;
	};
	return {
		exitCode: typeof result.exitCode === "number" ? result.exitCode : (result.code ?? 0),
		stdout: String(result.stdout ?? ""),
		stderr: String(result.stderr ?? ""),
	};
}

async function gitRoot(pi: ExtensionAPI, cwd: string) {
	const root = await exec(pi, "git", ["rev-parse", "--show-toplevel"], { cwd, timeoutMs: 5000 });
	return root.exitCode === 0 && root.stdout.trim() ? path.resolve(root.stdout.trim()) : undefined;
}

function hasRuntimeMarker(dir: string): boolean {
	return ["pepito.toml", "compose.yml", "compose.yaml", "docker-compose.yml", "docker-compose.yaml"].some((name) =>
		fs.existsSync(path.join(dir, name)),
	);
}

function directChildDirs(cwd: string): string[] {
	try {
		return fs
			.readdirSync(cwd, { withFileTypes: true })
			.filter((entry) => entry.isDirectory())
			.sort((a, b) => a.name.localeCompare(b.name))
			.map((entry) => path.join(cwd, entry.name));
	} catch {
		return [];
	}
}

function pushUnique(paths: string[], value: string): void {
	const resolved = path.resolve(value);
	if (!paths.includes(resolved)) paths.push(resolved);
}

export async function discoverRuntimeRoots(pi: ExtensionAPI, cwd: string): Promise<string[]> {
	const resolvedCwd = path.resolve(cwd);
	const cwdGitRoot = await gitRoot(pi, resolvedCwd);
	if (cwdGitRoot && cwdGitRoot !== resolvedCwd) return [cwdGitRoot];

	const roots: string[] = [];
	if (cwdGitRoot || hasRuntimeMarker(resolvedCwd)) pushUnique(roots, cwdGitRoot ?? resolvedCwd);

	for (const childDir of directChildDirs(resolvedCwd)) {
		const childGitRoot = await gitRoot(pi, childDir);
		if (childGitRoot && childGitRoot === path.resolve(childDir)) {
			pushUnique(roots, childGitRoot);
			continue;
		}
		if (!cwdGitRoot && hasRuntimeMarker(childDir)) pushUnique(roots, childDir);
	}

	return roots;
}

async function detectComposeFile(pi: ExtensionAPI, projectRoot: string, configured?: string[]) {
	if (configured?.length) return configured[0];
	const compose = await exec(
		pi,
		"sh",
		[
			"-lc",
			"for f in compose.yml compose.yaml docker-compose.yml docker-compose.yaml; do test -f \"$f\" && { printf '%s' \"$f\"; exit 0; }; done; exit 1",
		],
		{ cwd: projectRoot, timeoutMs: 5000 },
	);
	return compose.exitCode === 0 && compose.stdout.trim() ? compose.stdout.trim() : undefined;
}

export async function detectRuntimeRoot(pi: ExtensionAPI, projectRoot: string, range?: ServicePortRange) {
	const resolvedProjectRoot = path.resolve(projectRoot);
	const config = await loadPepitoConfig(resolvedProjectRoot);
	const composeFile = await detectComposeFile(pi, resolvedProjectRoot, config?.runtime?.composeFiles);
	const method = config?.runtime?.method === "docker-compose" || composeFile ? "docker-compose" : (config?.runtime?.method ?? "unknown");
	let services: string[] = [];
	if (composeFile) {
		const serviceResult = await exec(pi, "docker", ["compose", "-f", composeFile, "config", "--services"], {
			cwd: resolvedProjectRoot,
			timeoutMs: 15000,
		});
		if (serviceResult.exitCode === 0) {
			services = serviceResult.stdout
				.split(/\r?\n/)
				.map((line) => line.trim())
				.filter(Boolean);
		}
	}
	const expose = config?.runtime?.expose ?? {};
	const exposedServices = Object.values(expose)
		.map((value) => value.service)
		.filter((service): service is string => Boolean(service));
	const servicePorts = deterministicServicePorts(resolvedProjectRoot, services.concat(exposedServices), range);
	return {
		projectRoot: resolvedProjectRoot,
		project: config?.project,
		projectKey: config?.project?.key,
		projectName: config?.project?.name,
		projectKind: config?.project?.kind,
		runtimeConfigPath: config?.path,
		type: method,
		composeFile,
		expose,
		commands: config?.runtime?.commands ?? {},
		services,
		servicePorts,
	};
}

export async function detectRuntimes(pi: ExtensionAPI, cwd: string) {
	const resolvedCwd = path.resolve(cwd);
	const roots = await discoverRuntimeRoots(pi, resolvedCwd);
	const range = servicePortRange(resolvedCwd);
	const runtimes = await Promise.all(roots.map((root) => detectRuntimeRoot(pi, root, range)));
	return { cwd: resolvedCwd, mode: runtimes.length > 1 ? "workspace" : "repo", portRange: range, runtimes };
}

function formatRuntime(detection: Awaited<ReturnType<typeof detectRuntimeRoot>>) {
	const expose = Object.entries(detection.expose).map(([name, value]) => {
		const hostPort = value.service ? detection.servicePorts[value.service]?.port : undefined;
		const target = `${value.service ?? "?"}:${value.port ?? "?"}`;
		return hostPort ? `${name}=${target} -> ${HOST_BIND_ADDRESS}:${hostPort}` : `${name}=${target}`;
	});
	const servicePorts = Object.entries(detection.servicePorts).map(([service, binding]) =>
		`${service}=${binding.host}:${binding.port}`,
	);
	return [
		`root: ${detection.projectRoot}`,
		detection.runtimeConfigPath ? `config: ${detection.runtimeConfigPath}` : "config: inferred",
		detection.projectKey ? `project: ${detection.projectKey}/${detection.projectName ?? "unnamed"}` : undefined,
		`type: ${detection.type}`,
		detection.composeFile ? `compose: ${detection.composeFile}` : undefined,
		detection.services.length ? `services: ${detection.services.join(", ")}` : "services: none detected",
		servicePorts.length ? `ports: ${servicePorts.join(", ")}` : undefined,
		expose.length ? `expose: ${expose.join(", ")}` : undefined,
	]
		.filter((line): line is string => typeof line === "string")
		.join("\n");
}

function formatDetections(detection: Awaited<ReturnType<typeof detectRuntimes>>) {
	if (!detection.runtimes.length) return `cwd: ${detection.cwd}\nruntimes: none detected`;
	return [
		`cwd: ${detection.cwd}`,
		`mode: ${detection.mode}`,
		`port-range: ${detection.portRange.start}-${detection.portRange.end}`,
		`runtimes: ${detection.runtimes.length}`,
		"",
	]
		.concat(detection.runtimes.map((runtime, index) => [`[${index + 1}]`, formatRuntime(runtime)].join("\n")))
		.join("\n");
}

async function inferDefaultBranch(pi: ExtensionAPI, projectRoot: string) {
	const result = await exec(pi, "git", ["symbolic-ref", "refs/remotes/origin/HEAD", "--short"], { cwd: projectRoot, timeoutMs: 5000 });
	if (result.exitCode === 0 && result.stdout.trim().includes("/")) return result.stdout.trim().split("/").slice(1).join("/");
	return "main";
}

async function initRuntimeRoots(pi: ExtensionAPI, cwd: string, options: { key?: string; name?: string }) {
	const roots = await discoverRuntimeRoots(pi, cwd);
	const initialized = [];
	for (const projectRoot of roots) {
		const composeFile = await detectComposeFile(pi, projectRoot);
		initialized.push(await initPepitoConfig({
			projectRoot,
			key: options.key,
			name: roots.length === 1 ? options.name : undefined,
			runtimeMethod: composeFile ? "docker-compose" : "auto",
			composeFiles: composeFile ? [composeFile] : undefined,
			defaultBranch: await inferDefaultBranch(pi, projectRoot),
		}));
	}
	return initialized;
}

function formatInit(results: Awaited<ReturnType<typeof initRuntimeRoots>>) {
	if (!results.length) return "no runtime repos detected";
	return results.map((item) => (item.created ? `created ${item.path}` : `${item.path} already exists`)).join("\n");
}

export default function piRuntimesExtension(pi: ExtensionAPI): void {
	if (!runtimesEnabled(process.cwd())) return;

	async function runtimeCommandHandler(args: string, ctx: any) {
		const tokens = tokenize(args);
		const subcommand = tokens.shift() || "detect";
		const cwd = ctx.cwd ?? process.cwd();

		if (subcommand === "init") {
			const initialized = await initRuntimeRoots(pi, cwd, { key: tokens[0], name: tokens[1] });
			ctx.ui?.notify?.(formatInit(initialized), initialized.some((item) => item.created) ? "info" : "warning");
			return;
		}

		const detection = await detectRuntimes(pi, cwd);
		if (subcommand === "detect" || subcommand === "status") {
			ctx.ui?.notify?.(formatDetections(detection), "info");
			return;
		}

		ctx.ui?.notify?.(`pi-runtimes implements init/detect/status in this base. Planned command: ${subcommand}`, "warning");
	}

	pi.registerCommand("runtime", {
		description: "Detect and manage the current workspace or repo runtimes.",
		handler: runtimeCommandHandler,
	} as any);

	pi.registerCommand("runtime:detect", {
		description: "Detect runtimes in the current workspace or repo.",
		handler: async (_args: string, ctx: any) => runtimeCommandHandler("detect", ctx),
	} as any);

	pi.registerCommand("runtime:init", {
		description: "Create minimal pepito.toml files for detected runtime repos.",
		handler: async (args: string, ctx: any) => runtimeCommandHandler(`init ${args ?? ""}`, ctx),
	} as any);

	pi.registerTool({
		name: "pi_runtime_detect",
		description: "Detect runtimes for the current repo or workspace directory.",
		parameters: {
			type: "object",
			properties: {
				cwd: {
					type: "string",
					description: "Directory to detect from. If it contains multiple repos, all direct runtime repos are detected.",
				},
			},
			additionalProperties: false,
		},
		execute: async (
			_toolCallId: string,
			params: { cwd?: string },
			_signal: AbortSignal,
			_onUpdate: unknown,
			ctx: any,
		) => {
			const detection = await detectRuntimes(pi, params.cwd || ctx?.cwd || process.cwd());
			return textResult(formatDetections(detection), detection as unknown as Record<string, unknown>);
		},
	} as any);

	pi.registerTool({
		name: "pi_runtime_init",
		description: "Create minimal pepito.toml files for detected runtime repos.",
		parameters: {
			type: "object",
			properties: {
				cwd: { type: "string" },
				key: { type: "string" },
				name: { type: "string", description: "Only used when one repo is detected." },
			},
			additionalProperties: false,
		},
		execute: async (
			_toolCallId: string,
			params: { cwd?: string; key?: string; name?: string },
			_signal: AbortSignal,
			_onUpdate: unknown,
			ctx: any,
		) => {
			const initialized = await initRuntimeRoots(pi, params.cwd || ctx?.cwd || process.cwd(), {
				key: params.key,
				name: params.name,
			});
			return textResult(formatInit(initialized), { initialized });
		},
	} as any);
}
