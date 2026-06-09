import { createHash } from "node:crypto";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { initPepitoConfig, loadPepitoConfig } from "./project-config.ts";

const CONFIG_IDS = ["@vanillagreen/pi-runtimes", "pi-runtimes"];
const DEFAULT_PORT_RANGE_START = 20000;
const DEFAULT_PORT_RANGE_END = 60999;
const DEFAULT_READINESS_TIMEOUT_MS = 60000;
const READINESS_POLL_INTERVAL_MS = 1000;
const READINESS_PROBE_TIMEOUT_MS = 3000;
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

function runtimeReadinessTimeoutMs(cwd?: string): number {
	const value = Math.trunc(settingNumber("runtimeReadinessTimeoutMs", DEFAULT_READINESS_TIMEOUT_MS, cwd));
	return Number.isSafeInteger(value) && value >= 0 ? value : DEFAULT_READINESS_TIMEOUT_MS;
}

export function deterministicServicePort(
	projectRoot: string,
	serviceName: string,
	range: ServicePortRange = { start: DEFAULT_PORT_RANGE_START, end: DEFAULT_PORT_RANGE_END },
): number {
	return deterministicEndpointPort(projectRoot, serviceName, 0, "tcp", range);
}

export function deterministicEndpointPort(
	projectRoot: string,
	serviceName: string,
	targetPort: number,
	protocol = "tcp",
	range: ServicePortRange = { start: DEFAULT_PORT_RANGE_START, end: DEFAULT_PORT_RANGE_END },
): number {
	const normalized = normalizePortRange(range);
	const span = normalized.end - normalized.start + 1;
	const input = `${path.resolve(projectRoot)}\0${serviceName}\0${String(targetPort)}\0${protocol || "tcp"}`;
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

export interface RuntimePortEndpoint {
	key: string;
	service: string;
	targetPort: number;
	protocol: string;
	mode?: string;
	names: string[];
	health?: string;
	aliases: string[];
	source: "compose" | "expose" | "compose+expose";
}

export interface RuntimePortBinding extends RuntimePortEndpoint {
	host: string;
	hostPort: number;
}

type UnsupportedRuntimePort = { service: string; reason: string };

type ComposeConfigDetection = {
	services: string[];
	endpoints: RuntimePortEndpoint[];
	unsupportedPorts: UnsupportedRuntimePort[];
};

function endpointKey(service: string, targetPort: number, protocol = "tcp"): string {
	return `${service}\0${targetPort}\0${protocol || "tcp"}`;
}

function parsePositivePort(value: unknown): number | undefined {
	if (typeof value === "string" && value.includes("-")) return undefined;
	const port = typeof value === "number" ? value : Number.parseInt(String(value ?? ""), 10);
	return Number.isInteger(port) && port > 0 && port <= 65535 ? port : undefined;
}

function normalizedProtocol(value: unknown): string {
	return String(value || "tcp").toLowerCase();
}

function parseComposePort(service: string, raw: any): RuntimePortEndpoint | UnsupportedRuntimePort {
	const targetPort = parsePositivePort(raw?.target);
	if (!targetPort) return { service, reason: `unsupported port target ${JSON.stringify(raw?.target)}` };
	const protocol = normalizedProtocol(raw?.protocol);
	return {
		key: endpointKey(service, targetPort, protocol),
		service,
		targetPort,
		protocol,
		mode: typeof raw?.mode === "string" && raw.mode ? raw.mode : undefined,
		names: [],
		aliases: [],
		source: "compose",
	};
}

function mergeEndpoint(endpoints: Map<string, RuntimePortEndpoint>, endpoint: RuntimePortEndpoint): void {
	const existing = endpoints.get(endpoint.key);
	if (!existing) {
		endpoints.set(endpoint.key, endpoint);
		return;
	}
	existing.names = Array.from(new Set(existing.names.concat(endpoint.names))).sort();
	existing.aliases = Array.from(new Set(existing.aliases.concat(endpoint.aliases))).sort();
	if (!existing.health && endpoint.health) existing.health = endpoint.health;
	if (!existing.mode && endpoint.mode) existing.mode = endpoint.mode;
	existing.source = existing.source === endpoint.source ? existing.source : "compose+expose";
}

async function detectComposeConfig(pi: ExtensionAPI, projectRoot: string, composeFile: string): Promise<ComposeConfigDetection | undefined> {
	const result = await exec(pi, "docker", ["compose", "-f", composeFile, "config", "--format", "json"], {
		cwd: projectRoot,
		timeoutMs: 15000,
	});
	if (result.exitCode !== 0 || !result.stdout.trim()) return undefined;
	try {
		const parsed = JSON.parse(result.stdout);
		const servicesObject = parsed?.services && typeof parsed.services === "object" ? parsed.services : {};
		const services = Object.keys(servicesObject).sort();
		const endpoints = new Map<string, RuntimePortEndpoint>();
		const unsupportedPorts: UnsupportedRuntimePort[] = [];
		for (const service of services) {
			const ports = Array.isArray(servicesObject[service]?.ports) ? servicesObject[service].ports : [];
			for (const rawPort of ports) {
				const parsedPort = parseComposePort(service, rawPort);
				if ("reason" in parsedPort) unsupportedPorts.push(parsedPort);
				else mergeEndpoint(endpoints, parsedPort);
			}
		}
		return { services, endpoints: Array.from(endpoints.values()), unsupportedPorts };
	} catch {
		return undefined;
	}
}

function mergeExposeEndpoints(
	composeEndpoints: RuntimePortEndpoint[],
	expose: Record<string, { service?: string; port?: number; health?: string; aliases?: string[]; protocol?: string }>,
): RuntimePortEndpoint[] {
	const endpoints = new Map<string, RuntimePortEndpoint>();
	for (const endpoint of composeEndpoints) mergeEndpoint(endpoints, endpoint);
	for (const [name, value] of Object.entries(expose)) {
		if (!value.service || !value.port) continue;
		const targetPort = parsePositivePort(value.port);
		if (!targetPort) continue;
		const protocol = normalizedProtocol(value.protocol);
		mergeEndpoint(endpoints, {
			key: endpointKey(value.service, targetPort, protocol),
			service: value.service,
			targetPort,
			protocol,
			names: [name],
			aliases: value.aliases ?? [],
			health: value.health,
			source: "expose",
		});
	}
	return Array.from(endpoints.values()).sort((a, b) => a.key.localeCompare(b.key));
}

export function deterministicEndpointPorts(
	projectRoot: string,
	endpoints: RuntimePortEndpoint[],
	range: ServicePortRange = { start: DEFAULT_PORT_RANGE_START, end: DEFAULT_PORT_RANGE_END },
): Record<string, RuntimePortBinding> {
	const normalized = normalizePortRange(range);
	const span = normalized.end - normalized.start + 1;
	const used = new Set<number>();
	const bindings: Record<string, RuntimePortBinding> = {};
	for (const endpoint of endpoints.slice().sort((a, b) => a.key.localeCompare(b.key))) {
		const base = deterministicEndpointPort(projectRoot, endpoint.service, endpoint.targetPort, endpoint.protocol, normalized);
		let port = base;
		let attempts = 0;
		while (used.has(port) && attempts < span) {
			attempts += 1;
			port = normalized.start + ((base - normalized.start + attempts) % span);
		}
		used.add(port);
		bindings[endpoint.key] = { ...endpoint, host: HOST_BIND_ADDRESS, hostPort: port };
	}
	return bindings;
}

function firstServicePorts(bindings: RuntimePortBinding[]): Record<string, { host: string; port: number }> {
	const servicePorts: Record<string, { host: string; port: number }> = {};
	for (const binding of bindings.slice().sort((a, b) => a.key.localeCompare(b.key))) {
		servicePorts[binding.service] ??= { host: binding.host, port: binding.hostPort };
	}
	return servicePorts;
}

export async function detectRuntimeRoot(pi: ExtensionAPI, projectRoot: string, range?: ServicePortRange) {
	const resolvedProjectRoot = path.resolve(projectRoot);
	const config = await loadPepitoConfig(resolvedProjectRoot);
	const composeFile = await detectComposeFile(pi, resolvedProjectRoot, config?.runtime?.composeFiles);
	const method = config?.runtime?.method === "docker-compose" || composeFile ? "docker-compose" : (config?.runtime?.method ?? "unknown");
	let services: string[] = [];
	let composeEndpoints: RuntimePortEndpoint[] = [];
	let unsupportedPorts: UnsupportedRuntimePort[] = [];
	if (composeFile) {
		const composeConfig = await detectComposeConfig(pi, resolvedProjectRoot, composeFile);
		if (composeConfig) {
			services = composeConfig.services;
			composeEndpoints = composeConfig.endpoints;
			unsupportedPorts = composeConfig.unsupportedPorts;
		} else {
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
	}
	const expose = config?.runtime?.expose ?? {};
	const endpoints = mergeExposeEndpoints(composeEndpoints, expose);
	const endpointBindingsByKey = deterministicEndpointPorts(resolvedProjectRoot, endpoints, range);
	const portBindings = Object.values(endpointBindingsByKey).sort((a, b) => a.key.localeCompare(b.key));
	const exposedServices = Object.values(expose)
		.map((value) => value.service)
		.filter((service): service is string => Boolean(service));
	const servicePorts = portBindings.length
		? firstServicePorts(portBindings)
		: deterministicServicePorts(resolvedProjectRoot, services.concat(exposedServices), range);
	if (portBindings.length) {
		const fallbackServicePorts = deterministicServicePorts(resolvedProjectRoot, services.concat(exposedServices), range);
		for (const [service, binding] of Object.entries(fallbackServicePorts)) servicePorts[service] ??= binding;
	}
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
		connect: config?.runtime?.connect ?? {},
		services,
		endpoints,
		portBindings,
		unsupportedPorts,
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

type RuntimeRootDetection = Awaited<ReturnType<typeof detectRuntimeRoot>>;
type RuntimeDetection = Awaited<ReturnType<typeof detectRuntimes>>;

type RuntimeConnectionPlan = {
	name: string;
	service: string;
	env: string;
	value: string;
	endpoint: string;
	providerRoot: string;
	providerName: string;
	targetPort?: number;
	required: boolean;
};

type ConnectionTargetBinding = Omit<RuntimePortBinding, "targetPort" | "hostPort"> & {
	targetPort?: number;
	hostPort?: number;
};

type EndpointRegistryEntry = {
	key: string;
	runtime: RuntimeRootDetection;
	binding: ConnectionTargetBinding;
	aliases: string[];
};

type RuntimeNetworkContext = {
	name: string;
	registry: Map<string, EndpointRegistryEntry>;
	aliasCollisions: string[];
	connectionsByRoot: Map<string, RuntimeConnectionPlan[]>;
	unresolvedConnectionsByRoot: Map<string, string[]>;
	aliasesByRootService: Map<string, Map<string, string[]>>;
};

type ComposeRuntimePlan = {
	runtime: RuntimeRootDetection;
	composeProject: string;
	stateDir: string;
	overridePath: string;
	services: string[];
	bindings: RuntimePortBinding[];
	networkName: string;
	aliasesByService: Map<string, string[]>;
	environmentByService: Map<string, Record<string, string>>;
	connections: RuntimeConnectionPlan[];
	unresolvedConnections: string[];
};

function exposedEndpointUrl(endpoint: RuntimePortBinding): string {
	return `http://${endpoint.host}:${endpoint.hostPort}${endpoint.health ?? ""}`;
}

function runtimeDisplayName(runtime: RuntimeRootDetection): string {
	return runtime.projectName ?? path.basename(runtime.projectRoot);
}

function formatServicePorts(runtime: RuntimeRootDetection): string[] {
	if (runtime.portBindings.length) {
		return runtime.portBindings.map((binding) =>
			`${binding.service}:${binding.targetPort}/${binding.protocol}=${binding.host}:${binding.hostPort}`,
		);
	}
	return Object.entries(runtime.servicePorts).map(([service, binding]) => `${service}=${binding.host}:${binding.port}`);
}

function formatExposedEndpoints(runtime: RuntimeRootDetection): string[] {
	return runtime.portBindings
		.filter((binding) => binding.names.length > 0)
		.map((binding) =>
			`${binding.names.join("+")}=${binding.service}:${binding.targetPort}/${binding.protocol} -> http://${binding.host}:${binding.hostPort}${binding.health ?? ""}`,
		)
		.sort();
}

function formatUnsupportedPorts(runtime: RuntimeRootDetection): string[] {
	return runtime.unsupportedPorts.map((port) => `${port.service}: ${port.reason}`);
}

function formatRuntimeNetwork(runtime: RuntimeRootDetection, detection: RuntimeDetection): string[] {
	const network = buildNetworkContext(detection);
	const plan = composePlan(detection, runtime, network);
	const aliases = Array.from(plan.aliasesByService.entries()).map(([service, values]) => `${service}=${values.join("|")}`);
	const envs = plan.connections.map((connection) => {
		const endpoint = connection.targetPort ? `${connection.endpoint}:${connection.targetPort}` : connection.endpoint;
		return `${connection.name}: ${endpoint} -> ${connection.service}.${connection.env}=${connection.value}`;
	});
	const containers = predictedContainerNames(plan);
	return [
		`network: ${network.name}`,
		aliases.length ? `aliases: ${aliases.join(", ")}` : undefined,
		envs.length ? `env: ${envs.join(", ")}` : undefined,
		containers.length ? `containers: ${containers.join(", ")}` : undefined,
		plan.unresolvedConnections.length ? `unresolved-connections: ${plan.unresolvedConnections.join(", ")}` : undefined,
	].filter((line): line is string => typeof line === "string");
}

function formatRuntime(detection: RuntimeRootDetection, allDetection?: RuntimeDetection) {
	const servicePorts = formatServicePorts(detection);
	const expose = formatExposedEndpoints(detection);
	const unsupported = formatUnsupportedPorts(detection);
	return [
		`root: ${detection.projectRoot}`,
		detection.runtimeConfigPath ? `config: ${detection.runtimeConfigPath}` : "config: inferred",
		detection.projectKey ? `project: ${detection.projectKey}/${detection.projectName ?? "unnamed"}` : undefined,
		`type: ${detection.type}`,
		detection.composeFile ? `compose: ${detection.composeFile}` : undefined,
		detection.services.length ? `services: ${detection.services.join(", ")}` : "services: none detected",
		...(allDetection ? formatRuntimeNetwork(detection, allDetection) : []),
		servicePorts.length ? `ports: ${servicePorts.join(", ")}` : undefined,
		expose.length ? `expose: ${expose.join(", ")}` : undefined,
		unsupported.length ? `unsupported-ports: ${unsupported.join(", ")}` : undefined,
	]
		.filter((line): line is string => typeof line === "string")
		.join("\n");
}

export function formatRuntimeStatus(detection: RuntimeDetection) {
	if (!detection.runtimes.length) return `cwd: ${detection.cwd}\nruntimes: none detected`;
	return [
		`cwd: ${detection.cwd}`,
		`mode: ${detection.mode}`,
		`port-range: ${detection.portRange.start}-${detection.portRange.end}`,
		`runtimes: ${detection.runtimes.length}`,
		"",
	]
		.concat(detection.runtimes.map((runtime, index) => [`[${index + 1}]`, formatRuntime(runtime, detection)].join("\n")))
		.join("\n");
}

function formatRuntimePreview(detection: RuntimeDetection) {
	return [`Runtime preview`, formatRuntimeStatus(detection)].join("\n");
}

export function formatRuntimePorts(detection: RuntimeDetection) {
	if (!detection.runtimes.length) return `cwd: ${detection.cwd}\nruntime ports: none detected`;
	const lines = [`cwd: ${detection.cwd}`, `mode: ${detection.mode}`, `runtime ports:`];
	for (const runtime of detection.runtimes) {
		lines.push(`- ${runtimeDisplayName(runtime)} (${runtime.projectRoot})`);
		const exposed = formatExposedEndpoints(runtime);
		const servicePorts = formatServicePorts(runtime);
		lines.push(exposed.length ? `  exposed: ${exposed.join(", ")}` : "  exposed: none configured");
		lines.push(servicePorts.length ? `  services: ${servicePorts.join(", ")}` : "  services: none detected");
	}
	return lines.join("\n");
}

function slug(input: string): string {
	const value = input.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
	return value || "runtime";
}

function shortHash(input: string): string {
	return createHash("sha256").update(input).digest("hex").slice(0, 10);
}

function runtimeStateDir(detection: RuntimeDetection, runtime: RuntimeRootDetection): string {
	if (detection.mode === "workspace") return path.join(detection.cwd, ".pi", "runtime", path.basename(runtime.projectRoot));
	return path.join(runtime.projectRoot, ".pi", "runtime");
}

function composeProjectName(detection: RuntimeDetection, runtime: RuntimeRootDetection): string {
	const repoSlug = slug(runtimeDisplayName(runtime));
	const prefix = detection.mode === "workspace" ? `${slug(path.basename(detection.cwd))}-${repoSlug}` : repoSlug;
	return `pi-${prefix}-${shortHash(runtime.projectRoot)}`;
}

function sharedNetworkName(detection: RuntimeDetection): string {
	const projectKey = detection.runtimes.find((runtime) => runtime.projectKey)?.projectKey ?? path.basename(detection.cwd);
	const groupRoot = detection.mode === "workspace" ? detection.cwd : (detection.runtimes[0]?.projectRoot ?? detection.cwd);
	return `pi-${slug(projectKey)}-runtime-${shortHash(`${projectKey}\0${path.resolve(groupRoot)}`)}`;
}

function providerRole(runtime: RuntimeRootDetection): string {
	return slug(runtime.projectKind ?? runtime.projectName ?? path.basename(runtime.projectRoot));
}

function endpointAliases(runtime: RuntimeRootDetection, binding: RuntimePortBinding): string[] {
	if (binding.aliases.length) return binding.aliases.map(slug);
	const endpoint = slug(binding.names[0] ?? binding.service);
	const role = providerRole(runtime);
	return Array.from(new Set([`${role}-${endpoint}`, runtime.projectKey ? `${slug(runtime.projectKey)}-${role}-${endpoint}` : undefined].filter((value): value is string => Boolean(value))));
}

function serviceTargetAliases(runtime: RuntimeRootDetection, service: string): string[] {
	const role = providerRole(runtime);
	const serviceSlug = slug(service);
	return Array.from(new Set([`${role}-${serviceSlug}`, runtime.projectKey ? `${slug(runtime.projectKey)}-${role}-${serviceSlug}` : undefined].filter((value): value is string => Boolean(value))));
}

function endpointReference(runtime: RuntimeRootDetection, binding: RuntimePortBinding): string[] {
	const names = binding.names.length ? binding.names : [binding.service];
	const role = providerRole(runtime);
	return names.flatMap((name) => [`${role}.${name}`, `${slug(runtime.projectName ?? path.basename(runtime.projectRoot))}.${name}`]);
}

function connectionValueNeedsPort(template: string | undefined): boolean {
	return !template || template.includes("{port}");
}

function renderConnectionValue(template: string | undefined, entry: EndpointRegistryEntry): string {
	const alias = entry.aliases[0] ?? entry.binding.service;
	const replacements: Record<string, string> = {
		alias,
		port: entry.binding.targetPort === undefined ? "" : String(entry.binding.targetPort),
		service: entry.binding.service,
		endpoint: entry.binding.names[0] ?? entry.binding.service,
		projectKey: entry.runtime.projectKey ?? "",
		provider: providerRole(entry.runtime),
	};
	return (template || "http://{alias}:{port}").replace(/\{(alias|port|service|endpoint|projectKey|provider)\}/g, (_match, key) => replacements[key] ?? "");
}

function findProviderRuntime(detection: RuntimeDetection, providerRef: string): RuntimeRootDetection | undefined {
	const ref = slug(providerRef);
	return detection.runtimes.find((runtime) => providerRole(runtime) === ref)
		?? detection.runtimes.find((runtime) => slug(runtime.projectName ?? path.basename(runtime.projectRoot)) === ref);
}

function resolveTargetConnection(
	detection: RuntimeDetection,
	target: string,
	port: number | undefined,
	valueTemplate?: string,
): EndpointRegistryEntry | string {
	const [providerRef, serviceName, extra] = target.split(".");
	if (!providerRef || !serviceName || extra) return `invalid target ${target}; expected provider.service`;
	const provider = findProviderRuntime(detection, providerRef);
	if (!provider) return `unresolved target ${target}; provider ${providerRef} not found`;
	if (!provider.services.includes(serviceName)) return `unresolved target ${target}; service ${serviceName} not found in ${runtimeDisplayName(provider)}`;
	const candidates = provider.portBindings.filter((binding) => binding.service === serviceName);
	const candidatePorts = Array.from(new Set(candidates.map((binding) => binding.targetPort))).sort((a, b) => a - b);
	const targetPort = port ?? (candidatePorts.length === 1 ? candidatePorts[0] : undefined);
	if (connectionValueNeedsPort(valueTemplate) && targetPort === undefined) {
		return `target ${target} requires port because value uses {port}; specify port`;
	}
	const protocol = candidates.find((binding) => binding.targetPort === targetPort)?.protocol ?? "tcp";
	const aliases = serviceTargetAliases(provider, serviceName);
	return {
		key: target,
		runtime: provider,
		aliases,
		binding: {
			key: targetPort === undefined ? `${serviceName}\0service-target\0${protocol}` : endpointKey(serviceName, targetPort, protocol),
			service: serviceName,
			targetPort,
			protocol,
			names: [serviceName],
			aliases,
			source: "expose",
			host: HOST_BIND_ADDRESS,
			hostPort: targetPort === undefined ? undefined : deterministicEndpointPort(provider.projectRoot, serviceName, targetPort, protocol),
		},
	};
}

function buildNetworkContext(detection: RuntimeDetection): RuntimeNetworkContext {
	const registry = new Map<string, EndpointRegistryEntry>();
	const aliases = new Map<string, string>();
	const aliasCollisions: string[] = [];
	const aliasesByRootService = new Map<string, Map<string, string[]>>();
	const addAliases = (runtime: RuntimeRootDetection, service: string, values: string[]) => {
		const byService = aliasesByRootService.get(runtime.projectRoot) ?? new Map<string, string[]>();
		byService.set(service, Array.from(new Set((byService.get(service) ?? []).concat(values))).sort());
		aliasesByRootService.set(runtime.projectRoot, byService);
		for (const alias of values) {
			const existing = aliases.get(alias);
			if (existing && existing !== runtime.projectRoot) aliasCollisions.push(alias);
			else aliases.set(alias, runtime.projectRoot);
		}
	};
	for (const runtime of detection.runtimes) {
		for (const binding of runtime.portBindings.filter((item) => item.names.length > 0)) {
			const entry: EndpointRegistryEntry = { key: "", runtime, binding, aliases: endpointAliases(runtime, binding) };
			addAliases(runtime, binding.service, entry.aliases);
			for (const ref of endpointReference(runtime, binding)) {
				registry.set(ref, { ...entry, key: ref });
			}
		}
	}
	const connectionsByRoot = new Map<string, RuntimeConnectionPlan[]>();
	const unresolvedConnectionsByRoot = new Map<string, string[]>();
	for (const runtime of detection.runtimes) {
		for (const [name, connect] of Object.entries(runtime.connect)) {
			if (!connect.env) continue;
			const reference = connect.target ?? connect.endpoint;
			if (!reference) continue;
			const resolved = connect.target ? resolveTargetConnection(detection, connect.target, connect.port, connect.value) : registry.get(connect.endpoint!);
			if (!resolved || typeof resolved === "string") {
				if (connect.required !== false) {
					const list = unresolvedConnectionsByRoot.get(runtime.projectRoot) ?? [];
					list.push(`${name}: ${typeof resolved === "string" ? resolved : `unresolved endpoint ${reference}`}`);
					unresolvedConnectionsByRoot.set(runtime.projectRoot, list);
				}
				continue;
			}
			addAliases(resolved.runtime, resolved.binding.service, resolved.aliases);
			const services = connect.services?.length ? connect.services : connect.service ? [connect.service] : runtime.services;
			const list = connectionsByRoot.get(runtime.projectRoot) ?? [];
			for (const service of services) {
				list.push({
					name,
					service,
					env: connect.env,
					value: renderConnectionValue(connect.value, resolved),
					endpoint: reference,
					providerRoot: resolved.runtime.projectRoot,
					providerName: runtimeDisplayName(resolved.runtime),
					targetPort: resolved.binding.targetPort,
					required: connect.required !== false,
				});
			}
			connectionsByRoot.set(runtime.projectRoot, list);
		}
	}
	return { name: sharedNetworkName(detection), registry, aliasCollisions, connectionsByRoot, unresolvedConnectionsByRoot, aliasesByRootService };
}

function composePlan(detection: RuntimeDetection, runtime: RuntimeRootDetection, network: RuntimeNetworkContext): ComposeRuntimePlan {
	const stateDir = runtimeStateDir(detection, runtime);
	const services = Array.from(new Set(runtime.services.concat(runtime.portBindings.map((binding) => binding.service)))).sort();
	const aliasesByService = new Map<string, string[]>();
	for (const [service, values] of network.aliasesByRootService.get(runtime.projectRoot) ?? []) aliasesByService.set(service, values);
	const connections = network.connectionsByRoot.get(runtime.projectRoot) ?? [];
	const environmentByService = new Map<string, Record<string, string>>();
	for (const connection of connections) {
		const env = environmentByService.get(connection.service) ?? {};
		env[connection.env] = connection.value;
		environmentByService.set(connection.service, env);
	}
	return {
		runtime,
		composeProject: composeProjectName(detection, runtime),
		stateDir,
		overridePath: path.join(stateDir, "docker-compose.pi.generated.yml"),
		services,
		bindings: runtime.portBindings,
		networkName: network.name,
		aliasesByService,
		environmentByService,
		connections,
		unresolvedConnections: network.unresolvedConnectionsByRoot.get(runtime.projectRoot) ?? [],
	};
}

function yamlScalar(value: string): string {
	return JSON.stringify(value);
}

function buildComposeOverride(plan: ComposeRuntimePlan): string {
	const byService = new Map<string, RuntimePortBinding[]>();
	for (const binding of plan.bindings) {
		const list = byService.get(binding.service) ?? [];
		list.push(binding);
		byService.set(binding.service, list);
	}
	const services = Array.from(new Set(plan.services.concat(Array.from(byService.keys()), Array.from(plan.environmentByService.keys())))).sort();
	const lines = ["services:"];
	for (const service of services) {
		const bindings = byService.get(service) ?? [];
		const aliases = plan.aliasesByService.get(service) ?? [];
		const environment = plan.environmentByService.get(service) ?? {};
		lines.push(`  ${yamlScalar(service)}:`, "    container_name: !reset null");
		if (Object.keys(environment).length) {
			lines.push("    environment:");
			for (const [key, value] of Object.entries(environment).sort(([a], [b]) => a.localeCompare(b))) {
				lines.push(`      ${yamlScalar(key)}: ${yamlScalar(value)}`);
			}
		}
		lines.push("    networks:", "      pi_runtime:");
		if (aliases.length) {
			lines.push("        aliases:");
			for (const alias of aliases) lines.push(`          - ${yamlScalar(alias)}`);
		}
		if (bindings.length) {
			lines.push("    ports: !override");
			for (const binding of bindings.sort((a, b) => a.key.localeCompare(b.key))) {
				lines.push("      - target: " + binding.targetPort);
				lines.push(`        published: ${yamlScalar(String(binding.hostPort))}`);
				lines.push(`        host_ip: ${yamlScalar(binding.host)}`);
				lines.push(`        protocol: ${yamlScalar(binding.protocol || "tcp")}`);
				if (binding.mode) lines.push(`        mode: ${yamlScalar(binding.mode)}`);
			}
		}
	}
	lines.push("networks:", "  pi_runtime:", `    name: ${yamlScalar(plan.networkName)}`, "    external: true");
	return `${lines.join("\n")}\n`;
}

async function writeComposeOverride(plan: ComposeRuntimePlan): Promise<void> {
	fs.mkdirSync(plan.stateDir, { recursive: true });
	fs.writeFileSync(plan.overridePath, buildComposeOverride(plan), "utf8");
}

function composeArgs(plan: ComposeRuntimePlan, action: string[]): string[] {
	return ["compose", "-p", plan.composeProject, "-f", plan.runtime.composeFile!, "-f", plan.overridePath, ...action];
}

function predictedContainerNames(plan: ComposeRuntimePlan): string[] {
	return plan.services.map((service) => `${service}=${plan.composeProject}-${service}-1`);
}

async function ensureRuntimeNetwork(pi: ExtensionAPI, networkName: string): Promise<string> {
	const inspect = await exec(pi, "docker", ["network", "inspect", networkName], { timeoutMs: 15000 });
	if (inspect.exitCode === 0) return `network: ${networkName} exists`;
	const created = await exec(pi, "docker", ["network", "create", networkName], { timeoutMs: 15000 });
	return created.exitCode === 0 ? `network: ${networkName} created` : `network: ${networkName} create failed (${created.exitCode}) ${created.stderr.trim()}`;
}

type ReadinessProbeResult = { ok: boolean; reason: string; final?: boolean };
type ReadinessWaitResult = { ok: boolean; reason: string };

function sleep(ms: number): Promise<void> {
	return new Promise((resolve) => setTimeout(resolve, Math.max(0, ms)));
}

function healthEndpointUrl(binding: RuntimePortBinding): string {
	const health = binding.health ?? "";
	if (/^https?:\/\//i.test(health)) return health;
	return `http://${binding.host}:${binding.hostPort}${health.startsWith("/") ? health : `/${health}`}`;
}

async function waitForReadiness(
	timeoutMs: number,
	probe: (remainingMs: number) => Promise<ReadinessProbeResult>,
): Promise<ReadinessWaitResult> {
	const started = Date.now();
	const deadline = started + timeoutMs;
	let last: ReadinessProbeResult | undefined;
	while (true) {
		last = await probe(Math.max(0, deadline - Date.now()));
		if (last.ok) return { ok: true, reason: last.reason };
		if (last.final) return { ok: false, reason: last.reason };
		const remaining = deadline - Date.now();
		if (remaining <= 0) break;
		await sleep(Math.min(READINESS_POLL_INTERVAL_MS, remaining));
	}
	return { ok: false, reason: `readiness timeout after ${Date.now() - started}ms; ${last?.reason ?? "no readiness probe completed"}` };
}

async function fetchHealth(url: string, timeoutMs: number): Promise<{ ok: boolean; detail: string }> {
	const controller = new AbortController();
	const timeout = setTimeout(() => controller.abort(), Math.max(1, timeoutMs));
	try {
		const response = await fetch(url, { signal: controller.signal });
		return { ok: response.ok, detail: `${url} status ${response.status}` };
	} catch (error) {
		return { ok: false, detail: `${url} ${error instanceof Error ? error.message : String(error)}` };
	} finally {
		clearTimeout(timeout);
	}
}

async function waitForHttpReadiness(bindings: RuntimePortBinding[], timeoutMs: number): Promise<ReadinessWaitResult> {
	return waitForReadiness(timeoutMs, async (remainingMs) => {
		const probeTimeout = Math.min(READINESS_PROBE_TIMEOUT_MS, Math.max(1, remainingMs || READINESS_PROBE_TIMEOUT_MS));
		const results = await Promise.all(bindings.map(async (binding) => ({ binding, result: await fetchHealth(healthEndpointUrl(binding), probeTimeout) })));
		const failed = results.filter((item) => !item.result.ok);
		if (!failed.length) {
			return { ok: true, reason: `readiness: health endpoints ready: ${results.map((item) => item.binding.names.join("+") || item.binding.service).join(", ")}` };
		}
		return { ok: false, reason: `health endpoints not ready: ${failed.map((item) => `${item.binding.names.join("+") || item.binding.service} ${item.result.detail}`).join(", ")}` };
	});
}

async function inspectContainerHealth(pi: ExtensionAPI, containerName: string): Promise<string> {
	const result = await exec(pi, "docker", ["inspect", containerName, "--format", "{{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}"], { timeoutMs: 15000 });
	if (result.exitCode !== 0) return "none";
	return result.stdout.trim() || "none";
}

async function waitForDockerHealth(pi: ExtensionAPI, plan: ComposeRuntimePlan, timeoutMs: number): Promise<ReadinessWaitResult> {
	if (!plan.services.length) return { ok: true, reason: "readiness: no compose services to inspect" };
	return waitForReadiness(timeoutMs, async () => {
		const statuses = await Promise.all(plan.services.map(async (service) => ({ service, status: await inspectContainerHealth(pi, `${plan.composeProject}-${service}-1`) })));
		const configured = statuses.filter((item) => item.status !== "none");
		if (!configured.length) return { ok: true, reason: "readiness: no Docker health checks configured" };
		const unhealthy = configured.filter((item) => item.status === "unhealthy");
		if (unhealthy.length) return { ok: false, final: true, reason: `readiness failed: Docker health unhealthy: ${unhealthy.map((item) => `${item.service}=${item.status}`).join(", ")}` };
		const pending = configured.filter((item) => item.status !== "healthy");
		if (!pending.length) return { ok: true, reason: `readiness: Docker health ready: ${configured.map((item) => item.service).join(", ")}` };
		return { ok: false, reason: `Docker health not ready: ${pending.map((item) => `${item.service}=${item.status}`).join(", ")}` };
	});
}

async function waitForProviderReadiness(pi: ExtensionAPI, plan: ComposeRuntimePlan, timeoutMs: number): Promise<ReadinessWaitResult> {
	const healthBindings = plan.bindings.filter((binding) => binding.health && (binding.protocol || "tcp") === "tcp");
	if (healthBindings.length) return waitForHttpReadiness(healthBindings, timeoutMs);
	return waitForDockerHealth(pi, plan, timeoutMs);
}

function requiredConsumerConnections(runtime: RuntimeRootDetection, network: RuntimeNetworkContext): RuntimeConnectionPlan[] {
	const connections: RuntimeConnectionPlan[] = [];
	for (const [consumerRoot, values] of network.connectionsByRoot.entries()) {
		if (consumerRoot === runtime.projectRoot) continue;
		connections.push(...values.filter((connection) => connection.required && connection.providerRoot === runtime.projectRoot));
	}
	return connections;
}

function orderedRuntimes(
	detection: RuntimeDetection,
	network: RuntimeNetworkContext,
): { ordered: RuntimeRootDetection[]; cycleRoots: Set<string> } {
	const runtimes = detection.runtimes.slice().sort((a, b) => runtimeDisplayName(a).localeCompare(runtimeDisplayName(b)));
	const byRoot = new Map(runtimes.map((runtime) => [runtime.projectRoot, runtime]));
	const incoming = new Map(runtimes.map((runtime) => [runtime.projectRoot, new Set<string>()]));
	const outgoing = new Map(runtimes.map((runtime) => [runtime.projectRoot, new Set<string>()]));
	for (const runtime of runtimes) {
		for (const connection of network.connectionsByRoot.get(runtime.projectRoot) ?? []) {
			if (!connection.required || connection.providerRoot === runtime.projectRoot || !byRoot.has(connection.providerRoot)) continue;
			incoming.get(runtime.projectRoot)?.add(connection.providerRoot);
			outgoing.get(connection.providerRoot)?.add(runtime.projectRoot);
		}
	}
	const ready = runtimes.filter((runtime) => (incoming.get(runtime.projectRoot)?.size ?? 0) === 0);
	const ordered: RuntimeRootDetection[] = [];
	while (ready.length) {
		ready.sort((a, b) => runtimeDisplayName(a).localeCompare(runtimeDisplayName(b)));
		const runtime = ready.shift()!;
		ordered.push(runtime);
		for (const consumerRoot of outgoing.get(runtime.projectRoot) ?? []) {
			const deps = incoming.get(consumerRoot);
			deps?.delete(runtime.projectRoot);
			if (deps?.size === 0) ready.push(byRoot.get(consumerRoot)!);
		}
	}
	const orderedRoots = new Set(ordered.map((runtime) => runtime.projectRoot));
	const cycleRoots = new Set(runtimes.filter((runtime) => !orderedRoots.has(runtime.projectRoot)).map((runtime) => runtime.projectRoot));
	return { ordered: ordered.concat(runtimes.filter((runtime) => cycleRoots.has(runtime.projectRoot))), cycleRoots };
}

async function runComposeLifecycle(pi: ExtensionAPI, detection: RuntimeDetection, action: "start" | "stop" | "clean") {
	if (!detection.runtimes.length) return `${action}: no runtimes detected`;
	const network = buildNetworkContext(detection);
	const startResults = new Map<string, { ok: boolean; reason: string }>();
	const readinessTimeout = runtimeReadinessTimeoutMs(detection.cwd);
	const lines = [`runtime:${action}`, `network: ${network.name}`];
	if (network.aliasCollisions.length) lines.push(`alias-collisions: ${Array.from(new Set(network.aliasCollisions)).join(", ")}`);
	if (action === "start") lines.push(await ensureRuntimeNetwork(pi, network.name));
	const ordering = orderedRuntimes(detection, network);
	for (const runtime of ordering.ordered) {
		const label = runtimeDisplayName(runtime);
		if (action === "start" && ordering.cycleRoots.has(runtime.projectRoot)) {
			const reason = "required dependency cycle detected";
			lines.push(`${label}: skipped; ${reason}`);
			startResults.set(runtime.projectRoot, { ok: false, reason });
			continue;
		}
		if (runtime.type !== "docker-compose" || !runtime.composeFile) {
			const reason = `unsupported runtime type ${runtime.type}`;
			lines.push(`${label}: ${reason}`);
			startResults.set(runtime.projectRoot, { ok: false, reason });
			continue;
		}
		if (runtime.unsupportedPorts.length) {
			const reason = `unsupported compose ports: ${formatUnsupportedPorts(runtime).join(", ")}`;
			lines.push(`${label}: skipped; ${reason}`);
			startResults.set(runtime.projectRoot, { ok: false, reason });
			continue;
		}
		const plan = composePlan(detection, runtime, network);
		if (plan.unresolvedConnections.length && action === "start") {
			const reason = `unresolved required connections: ${plan.unresolvedConnections.join(", ")}`;
			lines.push(`${label}: skipped; ${reason}`);
			startResults.set(runtime.projectRoot, { ok: false, reason });
			continue;
		}
		if (action === "start") {
			const blocked = plan.connections.filter((connection) => connection.required && connection.providerRoot !== runtime.projectRoot).map((connection) => {
				const provider = startResults.get(connection.providerRoot);
				return provider?.ok ? undefined : `${connection.endpoint} from ${connection.providerName} ${provider ? provider.reason : "not started"}`;
			}).filter((item): item is string => Boolean(item));
			if (blocked.length) {
				const reason = `required providers unavailable: ${blocked.join(", ")}`;
				lines.push(`${label}: skipped; ${reason}`);
				startResults.set(runtime.projectRoot, { ok: false, reason });
				continue;
			}
		}
		if (!plan.bindings.length && !plan.services.length) {
			const reason = "no compose services, compose ports, or complete runtime.expose endpoints detected";
			lines.push(`${label}: skipped; ${reason}`);
			startResults.set(runtime.projectRoot, { ok: false, reason });
			continue;
		}
		await writeComposeOverride(plan);
		const actionArgs = action === "start" ? ["up", "-d"] : ["down", "--remove-orphans", ...(action === "clean" ? ["--volumes"] : [])];
		const result = await exec(pi, "docker", composeArgs(plan, actionArgs), { cwd: runtime.projectRoot, timeoutMs: 120000 });
		let ok = result.exitCode === 0;
		let summary = ok ? "ok" : `failed (${result.exitCode})`;
		const readiness = action === "start" && ok && requiredConsumerConnections(runtime, network).length
			? await waitForProviderReadiness(pi, plan, readinessTimeout)
			: undefined;
		if (readiness && !readiness.ok) {
			ok = false;
			summary = `failed (${readiness.reason})`;
		}
		startResults.set(runtime.projectRoot, { ok, reason: summary });
		lines.push(`${label}: ${summary}; project=${plan.composeProject}; state=${plan.stateDir}`);
		const containers = predictedContainerNames(plan);
		if (containers.length) lines.push(`  containers: ${containers.join(", ")}`);
		if (readiness) lines.push(`  ${readiness.reason}`);
		if (action === "start") {
			for (const binding of plan.bindings) lines.push(`  ${binding.names.join("+") || binding.service}: ${exposedEndpointUrl(binding)} -> ${binding.service}:${binding.targetPort}/${binding.protocol}`);
		}
		if (result.stderr.trim()) lines.push(`  stderr: ${result.stderr.trim()}`);
		if (result.stdout.trim()) lines.push(`  stdout: ${result.stdout.trim()}`);
		if (action === "clean" && result.exitCode === 0) fs.rmSync(plan.stateDir, { recursive: true, force: true });
	}
	if (action === "clean") {
		const inspect = await exec(pi, "docker", ["network", "inspect", network.name, "--format", "{{json .Containers}}"], { timeoutMs: 15000 });
		if (inspect.exitCode === 0 && ["null", "{}", ""].includes(inspect.stdout.trim())) {
			const removed = await exec(pi, "docker", ["network", "rm", network.name], { timeoutMs: 15000 });
			lines.push(removed.exitCode === 0 ? `network: ${network.name} removed` : `network: ${network.name} remove failed (${removed.exitCode})`);
		} else if (inspect.exitCode === 0) {
			lines.push(`network: ${network.name} left intact; attached containers remain`);
		}
	}
	return lines.join("\n");
}

async function confirmClean(ctx: any, args: string): Promise<boolean | string> {
	const tokens = tokenize(args);
	if (tokens.length === 1 && tokens[0] === "--force") return true;
	const message = "Clean runtime containers, volumes, orphans, and generated .pi/runtime state?";
	if (ctx?.hasUI && typeof ctx.ui?.confirm === "function") return (await ctx.ui.confirm(message)) === true ? true : "runtime clean cancelled";
	if (ctx?.hasUI && typeof ctx.ui?.select === "function") {
		const answer = await ctx.ui.select(message, ["Clean runtime", "Cancel"]);
		return answer === "Clean runtime" ? true : "runtime clean cancelled";
	}
	return "runtime clean requires --force when interactive confirmation is unavailable";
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

	async function detectForCtx(ctx: any): Promise<RuntimeDetection> {
		return detectRuntimes(pi, ctx?.cwd ?? process.cwd());
	}

	function notify(ctx: any, text: string, level: "info" | "warning" = "info") {
		ctx?.ui?.notify?.(text, level);
	}

	function emitCommandOutput(ctx: any, text: string, details: Record<string, unknown> = {}) {
		if (ctx?.hasUI) return;
		if (typeof (pi as any).sendMessage === "function") {
			(pi as any).sendMessage({ customType: "pi-runtimes", content: text, details, display: true });
		}
	}

	async function previewCommandHandler(_args: string, ctx: any) {
		const detection = await detectForCtx(ctx);
		const preview = formatRuntimePreview(detection);
		if (ctx?.hasUI && typeof ctx.ui?.setWidget === "function") {
			ctx.ui.setWidget("pi-runtimes-preview", preview.split("\n"), { placement: "aboveEditor" });
			notify(ctx, "Runtime preview refreshed.", "info");
		} else {
			emitCommandOutput(ctx, preview, { kind: "preview" });
		}
		return preview;
	}

	async function statusCommandHandler(_args: string, ctx: any) {
		const text = formatRuntimeStatus(await detectForCtx(ctx));
		notify(ctx, text, "info");
		emitCommandOutput(ctx, text, { kind: "status" });
		return text;
	}

	async function portsCommandHandler(_args: string, ctx: any) {
		const text = formatRuntimePorts(await detectForCtx(ctx));
		notify(ctx, text, "info");
		emitCommandOutput(ctx, text, { kind: "ports" });
		return text;
	}

	async function initCommandHandler(args: string, ctx: any) {
		const tokens = tokenize(args ?? "");
		const initialized = await initRuntimeRoots(pi, ctx?.cwd ?? process.cwd(), { key: tokens[0], name: tokens[1] });
		const text = formatInit(initialized);
		notify(ctx, text, initialized.some((item) => item.created) ? "info" : "warning");
		emitCommandOutput(ctx, text, { kind: "init", initialized });
		return text;
	}

	async function lifecycleCommandHandler(action: "start" | "stop" | "clean", args: string, ctx: any) {
		if (action === "clean") {
			const confirmed = await confirmClean(ctx, args ?? "");
			if (confirmed !== true) {
				notify(ctx, confirmed, "warning");
				emitCommandOutput(ctx, confirmed, { kind: action });
				return confirmed;
			}
		}
		const text = await runComposeLifecycle(pi, await detectForCtx(ctx), action);
		notify(ctx, text, text.includes("failed") || text.includes("unsupported") || text.includes("skipped") ? "warning" : "info");
		emitCommandOutput(ctx, text, { kind: action });
		return text;
	}

	pi.registerCommand("runtime", {
		description: "Open or refresh a read-only preview of current workspace or repo runtimes.",
		handler: previewCommandHandler,
	} as any);

	pi.registerCommand("runtime:detect", {
		description: "Detect runtimes in the current workspace or repo.",
		handler: statusCommandHandler,
	} as any);

	pi.registerCommand("runtime:status", {
		description: "Show runtime status, deterministic service ports, and exposed endpoints.",
		handler: statusCommandHandler,
	} as any);

	pi.registerCommand("runtime:ports", {
		description: "Print exposed runtime URLs and deterministic service ports for copying.",
		handler: portsCommandHandler,
	} as any);

	pi.registerCommand("runtime:start", {
		description: "Start detected docker-compose runtimes with deterministic localhost bindings for configured exposed endpoints.",
		handler: async (args: string, ctx: any) => lifecycleCommandHandler("start", args, ctx),
	} as any);

	pi.registerCommand("runtime:stop", {
		description: "Stop detected docker-compose runtimes while keeping generated state and volumes.",
		handler: async (args: string, ctx: any) => lifecycleCommandHandler("stop", args, ctx),
	} as any);

	pi.registerCommand("runtime:clean", {
		description: "Clean detected docker-compose runtimes, volumes, orphans, and generated runtime state after confirmation.",
		handler: async (args: string, ctx: any) => lifecycleCommandHandler("clean", args, ctx),
	} as any);

	pi.registerCommand("runtime:init", {
		description: "Create minimal pepito.toml files for detected runtime repos.",
		handler: initCommandHandler,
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
			return textResult(formatRuntimeStatus(detection), detection as unknown as Record<string, unknown>);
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
