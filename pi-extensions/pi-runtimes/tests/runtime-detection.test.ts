import { describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import piRuntimesExtension, {
	deterministicEndpointPort,
	deterministicServicePort,
	detectRuntimes,
	discoverRuntimeRoots,
	servicePortRange,
} from "../extensions/pi-runtimes/index.ts";
import { parsePepitoToml } from "../extensions/pi-runtimes/project-config.ts";

type ExecOptions = { cwd?: string };
type ExecCall = { command: string; args: string[]; cwd: string };
type ComposeConfigByRoot = Record<string, { services: Record<string, { ports?: Array<Record<string, unknown>> }> }>;

async function withTempProject<T>(fn: (root: string) => Promise<T> | T): Promise<T> {
	const root = mkdtempSync(join(tmpdir(), "pi-runtimes-"));
	try {
		return await fn(root);
	} finally {
		rmSync(root, { force: true, recursive: true });
	}
}

function writePepitoConfig(projectRoot: string, key: string, name: string, expose = true): void {
	writeFileSync(
		join(projectRoot, "pepito.toml"),
		[
			"[project]",
			`name = "${name}"`,
			`key = "${key}"`,
			'kind = "backend"',
			"",
			"[runtime]",
			'method = "docker-compose"',
			'compose_files = ["docker-compose.yml"]',
			expose ? "" : undefined,
			expose ? "[runtime.expose.app]" : undefined,
			expose ? 'service = "api"' : undefined,
			expose ? "port = 5000" : undefined,
			expose ? "health = \"/health\"" : undefined,
			"",
		].filter((line): line is string => typeof line === "string").join("\n"),
		"utf8",
	);
}

function fakePi(
	repoRoots: string[],
	servicesByRoot: Record<string, string[]> = {},
	composeConfigByRoot: ComposeConfigByRoot = {},
	existingNetworks: string[] = [],
	failUpRoots: string[] = [],
) {
	const roots = new Set(repoRoots.map((root) => resolve(root)));
	const calls: ExecCall[] = [];
	const sentMessages: any[] = [];
	return {
		calls,
		sentMessages,
		sendMessage: (message: any) => sentMessages.push(message),
		exec: async (command: string, args: string[], options?: ExecOptions) => {
			const cwd = resolve(options?.cwd ?? process.cwd());
			calls.push({ command, args, cwd });
			if (command === "docker" && args[0] === "network" && args[1] === "inspect" && args.includes("--format")) {
				return { exitCode: 0, stdout: "{}\n", stderr: "" };
			}
			if (command === "docker" && args[0] === "network" && args[1] === "inspect") {
				const exists = existingNetworks.includes("*") || existingNetworks.includes(String(args[2]));
				return exists ? { exitCode: 0, stdout: "[]\n", stderr: "" } : { exitCode: 1, stdout: "", stderr: "not found" };
			}
			if (command === "docker" && args[0] === "network" && (args[1] === "create" || args[1] === "rm")) {
				return { exitCode: 0, stdout: `${args[2] ?? "network"}\n`, stderr: "" };
			}
			if (command === "git" && args.join(" ") === "rev-parse --show-toplevel") {
				return roots.has(cwd) ? { exitCode: 0, stdout: `${cwd}\n`, stderr: "" } : { exitCode: 1, stdout: "", stderr: "" };
			}
			if (command === "docker" && args.join(" ") === "compose -f docker-compose.yml config --format json") {
				const config = composeConfigByRoot[cwd];
				return config ? { exitCode: 0, stdout: JSON.stringify(config), stderr: "" } : { exitCode: 1, stdout: "", stderr: "" };
			}
			if (command === "docker" && args.join(" ") === "compose -f docker-compose.yml config --services") {
				return { exitCode: 0, stdout: `${(servicesByRoot[cwd] ?? []).join("\n")}\n`, stderr: "" };
			}
			if (command === "docker" && args[0] === "compose") {
				if (args.includes("up") && failUpRoots.map((root) => resolve(root)).includes(cwd)) {
					return { exitCode: 1, stdout: "", stderr: "compose up failed\n" };
				}
				return { exitCode: 0, stdout: "docker ok\n", stderr: "" };
			}
			return { exitCode: 1, stdout: "", stderr: "" };
		},
	} as any;
}

function composeConfig(services: Record<string, Array<Record<string, unknown>>>): { services: Record<string, { ports?: Array<Record<string, unknown>> }> } {
	return { services: Object.fromEntries(Object.entries(services).map(([service, ports]) => [service, { ports }])) };
}

function installExtension(pi: any) {
	const commands = new Map<string, { handler: (args: string, ctx: any) => Promise<string> }>();
	pi.registerCommand = (name: string, def: any) => commands.set(name, def);
	pi.registerTool = () => undefined;
	piRuntimesExtension(pi);
	return commands;
}

function makeCtx(cwd: string, ui?: Record<string, any>) {
	return { cwd, hasUI: Boolean(ui), ui };
}

describe("pi-runtimes config parsing", () => {
	test("parses expose aliases/protocol and runtime connect entries", () => {
		const config = parsePepitoToml([
			"[project]",
			'name = "grupoindieprof-backend"',
			'key = "grupoindieprof"',
			'kind = "backend"',
			"",
			"[runtime.expose.app]",
			'service = "backend"',
			"port = 5000",
			'protocol = "tcp"',
			'aliases = ["backend-app", "grupoindieprof-backend-app"]',
			"",
			"[runtime.connect.api]",
			'target = "backend.flask"',
			'endpoint = "backend.app"',
			"port = 5000",
			'service = "nuxt"',
			'env = "NUXT_PUBLIC_API_URL"',
			'value = "http://{alias}:{port}"',
			"required = true",
		].join("\n"));

		expect(config.runtime?.expose?.app?.aliases).toEqual(["backend-app", "grupoindieprof-backend-app"]);
		expect(config.runtime?.expose?.app?.protocol).toBe("tcp");
		expect(config.runtime?.connect?.api).toEqual({
			target: "backend.flask",
			endpoint: "backend.app",
			port: 5000,
			service: "nuxt",
			env: "NUXT_PUBLIC_API_URL",
			value: "http://{alias}:{port}",
			required: true,
		});
	});
});

describe("pi-runtimes detection", () => {
	test("detects direct child repos from git roots, not only child pepito.toml files", async () => {
		await withTempProject(async (workspace) => {
			const backend = join(workspace, "backend");
			const frontend = join(workspace, "frontend");
			mkdirSync(backend, { recursive: true });
			mkdirSync(frontend, { recursive: true });
			writeFileSync(join(frontend, "docker-compose.yml"), "services:\n  web:\n    image: nginx\n", "utf8");

			const roots = await discoverRuntimeRoots(fakePi([backend]), workspace);

			expect(roots).toEqual([resolve(backend), resolve(frontend)]);
		});
	});

	test("uses pepito.toml project data and assigns deterministic service ports", async () => {
		await withTempProject(async (workspace) => {
			const backend = join(workspace, "grupoindieprof-backend");
			mkdirSync(backend, { recursive: true });
			writeFileSync(join(backend, "docker-compose.yml"), "services:\n  api:\n    image: backend\n  worker:\n    image: worker\n", "utf8");
			writePepitoConfig(backend, "grupoindieprof", "grupoindieprof-backend");

			const detection = await detectRuntimes(fakePi(
				[backend],
				{ [resolve(backend)]: ["api", "worker"] },
				{ [resolve(backend)]: composeConfig({ api: [{ target: 5000 }], worker: [] }) },
			), backend);
			const runtime = detection.runtimes[0]!;

			expect(detection.cwd).toBe(resolve(backend));
			expect(runtime.projectKey).toBe("grupoindieprof");
			expect(runtime.projectName).toBe("grupoindieprof-backend");
			expect(runtime.projectKind).toBe("backend");
			expect(runtime.servicePorts.api?.host).toBe("127.0.0.1");
			expect(runtime.servicePorts.api?.port).toBe(deterministicEndpointPort(resolve(backend), "api", 5000, "tcp"));
			expect(runtime.servicePorts.worker?.port).toBe(deterministicServicePort(resolve(backend), "worker"));
		});
	});

	test("reads the configured broad port range from project settings", async () => {
		await withTempProject((workspace) => {
			mkdirSync(join(workspace, ".pi"), { recursive: true });
			writeFileSync(
				join(workspace, ".pi", "settings.json"),
				JSON.stringify({
					vstack: {
						extensionManager: {
							config: { "pi-runtimes": { runtimePortRangeStart: 30000, runtimePortRangeEnd: 30999 } },
						},
					},
				}),
				"utf8",
			);

			expect(servicePortRange(workspace)).toEqual({ start: 30000, end: 30999 });
			const port = deterministicServicePort(join(workspace, "repo"), "api", servicePortRange(workspace));
			expect(port).toBeGreaterThanOrEqual(30000);
			expect(port).toBeLessThanOrEqual(30999);
		});
	});
});

describe("pi-runtimes commands", () => {
	test("registers explicit runtime commands", () => {
		const commands = installExtension(fakePi([]));

		expect(Array.from(commands.keys()).sort()).toEqual([
			"runtime",
			"runtime:clean",
			"runtime:detect",
			"runtime:init",
			"runtime:ports",
			"runtime:start",
			"runtime:status",
			"runtime:stop",
		]);
	});

	test("/runtime opens a preview widget and does not dispatch lifecycle args", async () => {
		await withTempProject(async (workspace) => {
			const repo = join(workspace, "app");
			mkdirSync(repo, { recursive: true });
			writeFileSync(join(repo, "docker-compose.yml"), "services:\n  api:\n    image: app\n", "utf8");
			writePepitoConfig(repo, "demo", "demo-app");
			const pi = fakePi([repo], { [resolve(repo)]: ["api"] });
			const commands = installExtension(pi);
			const widgetCalls: Array<{ key: string; lines: string[]; options: Record<string, unknown> }> = [];

			const result = await commands.get("runtime")!.handler("start", makeCtx(repo, {
				setWidget: (key: string, lines: string[], options: Record<string, unknown>) => widgetCalls.push({ key, lines, options }),
				notify: () => undefined,
			}));

			expect(result).toContain("Runtime preview");
			expect(result).toContain("demo/demo-app");
			expect(result).toContain("app=api:5000/tcp -> http://127.0.0.1:");
			expect(widgetCalls[0]?.key).toBe("pi-runtimes-preview");
			expect(widgetCalls[0]?.lines.join("\n")).toContain("Runtime preview");
			expect(pi.calls.some((call: ExecCall) => call.command === "docker" && call.args.includes("up"))).toBe(false);
		});
	});

	test("/runtime emits preview through sendMessage without UI", async () => {
		await withTempProject(async (workspace) => {
			const repo = join(workspace, "app");
			mkdirSync(repo, { recursive: true });
			writeFileSync(join(repo, "docker-compose.yml"), "services:\n  api:\n    image: app\n", "utf8");
			writePepitoConfig(repo, "demo", "demo-app");
			const pi = fakePi([repo], { [resolve(repo)]: ["api"] });
			const commands = installExtension(pi);

			await commands.get("runtime")!.handler("", makeCtx(repo));

			expect(pi.sentMessages).toHaveLength(1);
			expect(pi.sentMessages[0]).toMatchObject({ customType: "pi-runtimes", display: true, details: { kind: "preview" } });
			expect(pi.sentMessages[0].content).toContain("Runtime preview");
			expect(pi.sentMessages[0].content).toContain("app=api:5000/tcp -> http://127.0.0.1:");
		});
	});

	test("runtime:status includes deterministic service ports and emits non-UI output", async () => {
		await withTempProject(async (workspace) => {
			const repo = join(workspace, "app");
			mkdirSync(repo, { recursive: true });
			writeFileSync(join(repo, "docker-compose.yml"), "services:\n  api:\n    image: app\n", "utf8");
			writePepitoConfig(repo, "demo", "demo-app");
			const pi = fakePi([repo], { [resolve(repo)]: ["api"] });
			const commands = installExtension(pi);

			await commands.get("runtime:status")!.handler("", makeCtx(repo));

			expect(pi.sentMessages).toHaveLength(1);
			expect(pi.sentMessages[0].content).toContain("ports: api:5000/tcp=127.0.0.1:");
			expect(pi.sentMessages[0].content).toContain("expose: app=api:5000/tcp -> http://127.0.0.1:");
		});
	});

	test("runtime:ports shows deterministic effective external ports from normalized compose ports", async () => {
		await withTempProject(async (workspace) => {
			const repo = join(workspace, "app");
			mkdirSync(repo, { recursive: true });
			writeFileSync(join(repo, "docker-compose.yml"), "services:\n  api:\n    image: app\n    ports:\n      - \"5050:5000\"\n", "utf8");
			writePepitoConfig(repo, "demo", "demo-app");
			const pi = fakePi([repo], {}, { [resolve(repo)]: composeConfig({ api: [{ target: 5000, published: "5050", protocol: "tcp" }] }) });
			const commands = installExtension(pi);

			await commands.get("runtime:ports")!.handler("", makeCtx(repo));

			const hostPort = deterministicEndpointPort(resolve(repo), "api", 5000, "tcp");
			expect(pi.sentMessages[0].content).toContain(`services: api:5000/tcp=127.0.0.1:${hostPort}`);
			expect(pi.sentMessages[0].content).not.toContain("5050");
		});
	});

	test("runtime:start replaces fixed short compose ports with ports !override", async () => {
		await withTempProject(async (workspace) => {
			const repo = join(workspace, "app");
			mkdirSync(repo, { recursive: true });
			writeFileSync(join(repo, "docker-compose.yml"), "services:\n  api:\n    image: app\n    ports:\n      - \"5050:5000\"\n", "utf8");
			writePepitoConfig(repo, "demo", "demo-app");
			const pi = fakePi([repo], {}, { [resolve(repo)]: composeConfig({ api: [{ target: 5000, published: "5050", protocol: "tcp" }] }) });
			const commands = installExtension(pi);

			const result = await commands.get("runtime:start")!.handler("", makeCtx(repo));
			const override = readFileSync(join(repo, ".pi", "runtime", "docker-compose.pi.generated.yml"), "utf8");
			const hostPort = deterministicEndpointPort(resolve(repo), "api", 5000, "tcp");

			expect(result).toContain(`app: http://127.0.0.1:${hostPort}/health -> api:5000/tcp`);
			expect(override).toContain("container_name: !reset null");
			expect(override).toContain("ports: !override");
			expect(override).toContain("target: 5000");
			expect(override).toContain(`published: \"${hostPort}\"`);
			expect(override).toContain("host_ip: \"127.0.0.1\"");
			expect(override).toContain("protocol: \"tcp\"");
			expect(override).not.toContain("5050:5000");
			expect(pi.calls.some((call: ExecCall) => call.command === "docker" && call.args.includes("up"))).toBe(true);
		});
	});

	test("runtime:start resets container_name for services with and without ports", async () => {
		await withTempProject(async (workspace) => {
			const repo = join(workspace, "app");
			mkdirSync(repo, { recursive: true });
			writeFileSync(
				join(repo, "docker-compose.yml"),
				"services:\n  api:\n    image: app\n    container_name: grupoindieprof.api\n    ports:\n      - \"5050:5000\"\n  db:\n    image: mysql\n    container_name: grupoindieprof.db\n",
				"utf8",
			);
			writePepitoConfig(repo, "demo", "demo-app");
			const pi = fakePi([repo], {}, { [resolve(repo)]: composeConfig({ api: [{ target: 5000, published: "5050" }], db: [] }) });
			const commands = installExtension(pi);

			await commands.get("runtime:start")!.handler("", makeCtx(repo));

			const override = readFileSync(join(repo, ".pi", "runtime", "docker-compose.pi.generated.yml"), "utf8");
			expect(override).toContain('  "api":\n    container_name: !reset null\n');
			expect(override).toContain("ports: !override");
			expect(override).toContain('  "db":\n    container_name: !reset null\n');
			expect(override).not.toContain("grupoindieprof.api");
			expect(override).not.toContain("grupoindieprof.db");
		});
	});

	test("runtime:start wires sibling runtimes through shared network aliases and generated env", async () => {
		await withTempProject(async (workspace) => {
			const backend = join(workspace, "backend");
			const frontend = join(workspace, "frontend");
			mkdirSync(backend, { recursive: true });
			mkdirSync(frontend, { recursive: true });
			writeFileSync(join(backend, "docker-compose.yml"), "services:\n  backend:\n    image: backend\n    ports:\n      - \"5000:5000\"\n", "utf8");
			writeFileSync(join(frontend, "docker-compose.yml"), "services:\n  nuxt:\n    image: frontend\n", "utf8");
			writeFileSync(join(backend, "pepito.toml"), [
				"[project]",
				'name = "grupoindieprof-backend"',
				'key = "grupoindieprof"',
				'kind = "backend"',
				"",
				"[runtime]",
				'method = "docker-compose"',
				'compose_files = ["docker-compose.yml"]',
				"",
				"[runtime.expose.app]",
				'service = "backend"',
				"port = 5000",
				'aliases = ["backend-app", "grupoindieprof-backend-app"]',
			].join("\n"), "utf8");
			writeFileSync(join(frontend, "pepito.toml"), [
				"[project]",
				'name = "grupoindieprof-frontend"',
				'key = "grupoindieprof"',
				'kind = "frontend"',
				"",
				"[runtime]",
				'method = "docker-compose"',
				'compose_files = ["docker-compose.yml"]',
				"",
				"[runtime.connect.api]",
				'endpoint = "backend.app"',
				'service = "nuxt"',
				'env = "NUXT_PUBLIC_API_URL"',
			].join("\n"), "utf8");
			const pi = fakePi([backend, frontend], {}, {
				[resolve(backend)]: composeConfig({ backend: [{ target: 5000 }] }),
				[resolve(frontend)]: composeConfig({ nuxt: [] }),
			});
			const commands = installExtension(pi);

			const result = await commands.get("runtime:start")!.handler("", makeCtx(workspace));
			const backendOverride = readFileSync(join(workspace, ".pi", "runtime", "backend", "docker-compose.pi.generated.yml"), "utf8");
			const frontendOverride = readFileSync(join(workspace, ".pi", "runtime", "frontend", "docker-compose.pi.generated.yml"), "utf8");
			const backendUpIndex = pi.calls.findIndex((call: ExecCall) => call.command === "docker" && call.args.includes("up") && call.cwd === resolve(backend));
			const frontendUpIndex = pi.calls.findIndex((call: ExecCall) => call.command === "docker" && call.args.includes("up") && call.cwd === resolve(frontend));
			const networkCreateIndex = pi.calls.findIndex((call: ExecCall) => call.command === "docker" && call.args[0] === "network" && call.args[1] === "create");

			expect(result).toContain("network: pi-grupoindieprof-runtime-");
			expect(backendOverride).toContain("networks:\n      pi_runtime:");
			expect(backendOverride).toContain("aliases:");
			expect(backendOverride).toContain("backend-app");
			expect(backendOverride).toContain("grupoindieprof-backend-app");
			expect(frontendOverride).toContain("NUXT_PUBLIC_API_URL\": \"http://backend-app:5000\"");
			expect(frontendOverride).toContain("external: true");
			await commands.get("runtime:status")!.handler("", makeCtx(workspace));
			const statusMessage = pi.sentMessages.at(-1).content;
			expect(statusMessage).toContain("network: pi-grupoindieprof-runtime-");
			expect(statusMessage).toContain("aliases: backend=backend-app|grupoindieprof-backend-app");
			expect(statusMessage).toContain("env: api: backend.app:5000 -> nuxt.NUXT_PUBLIC_API_URL=http://backend-app:5000");
			expect(networkCreateIndex).toBeGreaterThanOrEqual(0);
			expect(networkCreateIndex).toBeLessThan(backendUpIndex);
			expect(backendUpIndex).toBeLessThan(frontendUpIndex);
		});
	});

	test("runtime:start waits for provider health endpoint before dependent frontend", async () => {
		await withTempProject(async (workspace) => {
			const backend = join(workspace, "backend");
			const frontend = join(workspace, "frontend");
			mkdirSync(backend, { recursive: true });
			mkdirSync(frontend, { recursive: true });
			writeFileSync(join(backend, "docker-compose.yml"), "services:\n  backend:\n    image: backend\n    ports:\n      - \"5000:5000\"\n", "utf8");
			writeFileSync(join(frontend, "docker-compose.yml"), "services:\n  nuxt:\n    image: frontend\n", "utf8");
			writeFileSync(join(backend, "pepito.toml"), [
				"[project]",
				'name = "grupoindieprof-backend"',
				'key = "grupoindieprof"',
				'kind = "backend"',
				"",
				"[runtime]",
				'method = "docker-compose"',
				'compose_files = ["docker-compose.yml"]',
				"",
				"[runtime.expose.app]",
				'service = "backend"',
				"port = 5000",
				'health = "/health"',
				'aliases = ["backend-app", "grupoindieprof-backend-app"]',
			].join("\n"), "utf8");
			writeFileSync(join(frontend, "pepito.toml"), [
				"[project]",
				'name = "grupoindieprof-frontend"',
				'key = "grupoindieprof"',
				'kind = "frontend"',
				"",
				"[runtime]",
				'method = "docker-compose"',
				'compose_files = ["docker-compose.yml"]',
				"",
				"[runtime.connect.api]",
				'endpoint = "backend.app"',
				'service = "nuxt"',
				'env = "NUXT_PUBLIC_API_URL"',
			].join("\n"), "utf8");
			const events: string[] = [];
			const originalFetch = globalThis.fetch;
			(globalThis as any).fetch = async (input: unknown) => {
				events.push(`fetch:${String(input)}`);
				return { ok: true, status: 200 } as Response;
			};
			const pi = fakePi([backend, frontend], {}, {
				[resolve(backend)]: composeConfig({ backend: [{ target: 5000 }] }),
				[resolve(frontend)]: composeConfig({ nuxt: [] }),
			});
			const originalExec = pi.exec;
			pi.exec = async (command: string, args: string[], options?: ExecOptions) => {
				const result = await originalExec(command, args, options);
				if (command === "docker" && args.includes("up")) events.push(`up:${resolve(options?.cwd ?? "")}`);
				return result;
			};
			const commands = installExtension(pi);

			try {
				const result = await commands.get("runtime:start")!.handler("", makeCtx(workspace));

				expect(result).toContain("readiness: health endpoints ready: app");
				expect(events).toEqual([
					`up:${resolve(backend)}`,
					`fetch:http://127.0.0.1:${deterministicEndpointPort(resolve(backend), "backend", 5000, "tcp")}/health`,
					`up:${resolve(frontend)}`,
				]);
			} finally {
				globalThis.fetch = originalFetch;
			}
		});
	});

	test("runtime:start skips required consumer when provider health readiness times out", async () => {
		await withTempProject(async (workspace) => {
			mkdirSync(join(workspace, ".pi"), { recursive: true });
			writeFileSync(join(workspace, ".pi", "settings.json"), JSON.stringify({ vstack: { extensionManager: { config: { "pi-runtimes": { runtimeReadinessTimeoutMs: 1 } } } } }), "utf8");
			const backend = join(workspace, "backend");
			const frontend = join(workspace, "frontend");
			mkdirSync(backend, { recursive: true });
			mkdirSync(frontend, { recursive: true });
			writeFileSync(join(backend, "docker-compose.yml"), "services:\n  backend:\n    image: backend\n    ports:\n      - \"5000:5000\"\n", "utf8");
			writeFileSync(join(frontend, "docker-compose.yml"), "services:\n  nuxt:\n    image: frontend\n", "utf8");
			writeFileSync(join(backend, "pepito.toml"), [
				"[project]",
				'name = "grupoindieprof-backend"',
				'key = "grupoindieprof"',
				'kind = "backend"',
				"",
				"[runtime]",
				'method = "docker-compose"',
				'compose_files = ["docker-compose.yml"]',
				"",
				"[runtime.expose.app]",
				'service = "backend"',
				"port = 5000",
				'health = "/health"',
			].join("\n"), "utf8");
			writeFileSync(join(frontend, "pepito.toml"), [
				"[project]",
				'name = "grupoindieprof-frontend"',
				'key = "grupoindieprof"',
				'kind = "frontend"',
				"",
				"[runtime]",
				'method = "docker-compose"',
				'compose_files = ["docker-compose.yml"]',
				"",
				"[runtime.connect.api]",
				'endpoint = "backend.app"',
				'service = "nuxt"',
				'env = "NUXT_PUBLIC_API_URL"',
			].join("\n"), "utf8");
			const originalFetch = globalThis.fetch;
			(globalThis as any).fetch = async () => ({ ok: false, status: 503 }) as Response;
			const pi = fakePi([backend, frontend], {}, {
				[resolve(backend)]: composeConfig({ backend: [{ target: 5000 }] }),
				[resolve(frontend)]: composeConfig({ nuxt: [] }),
			});
			const commands = installExtension(pi);

			try {
				const result = await commands.get("runtime:start")!.handler("", makeCtx(workspace));

				expect(result).toContain("grupoindieprof-backend: failed (readiness timeout");
				expect(result).toContain("health endpoints not ready: app");
				expect(result).toContain("grupoindieprof-frontend: skipped; required providers unavailable: backend.app from grupoindieprof-backend failed");
				expect(pi.calls.filter((call: ExecCall) => call.command === "docker" && call.args.includes("up")).map((call: ExecCall) => call.cwd)).toEqual([resolve(backend)]);
			} finally {
				globalThis.fetch = originalFetch;
			}
		});
	});

	test("runtime:start orders multi-hop required provider chain before consumers", async () => {
		await withTempProject(async (workspace) => {
			const database = join(workspace, "database");
			const backend = join(workspace, "backend");
			const frontend = join(workspace, "frontend");
			for (const dir of [database, backend, frontend]) mkdirSync(dir, { recursive: true });
			writeFileSync(join(database, "docker-compose.yml"), "services:\n  db:\n    image: db\n    ports:\n      - \"5432:5432\"\n", "utf8");
			writeFileSync(join(backend, "docker-compose.yml"), "services:\n  api:\n    image: api\n    ports:\n      - \"5000:5000\"\n", "utf8");
			writeFileSync(join(frontend, "docker-compose.yml"), "services:\n  nuxt:\n    image: nuxt\n", "utf8");
			writeFileSync(join(database, "pepito.toml"), [
				"[project]",
				'name = "database"',
				'key = "chain"',
				'kind = "database"',
				"",
				"[runtime]",
				'method = "docker-compose"',
				'compose_files = ["docker-compose.yml"]',
				"",
				"[runtime.expose.app]",
				'service = "db"',
				"port = 5432",
			].join("\n"), "utf8");
			writeFileSync(join(backend, "pepito.toml"), [
				"[project]",
				'name = "z-backend"',
				'key = "chain"',
				'kind = "backend"',
				"",
				"[runtime]",
				'method = "docker-compose"',
				'compose_files = ["docker-compose.yml"]',
				"",
				"[runtime.expose.app]",
				'service = "api"',
				"port = 5000",
				"",
				"[runtime.connect.db]",
				'endpoint = "database.app"',
				'service = "api"',
				'env = "DATABASE_URL"',
			].join("\n"), "utf8");
			writeFileSync(join(frontend, "pepito.toml"), [
				"[project]",
				'name = "a-frontend"',
				'key = "chain"',
				'kind = "frontend"',
				"",
				"[runtime]",
				'method = "docker-compose"',
				'compose_files = ["docker-compose.yml"]',
				"",
				"[runtime.connect.api]",
				'endpoint = "backend.app"',
				'service = "nuxt"',
				'env = "NUXT_PUBLIC_API_URL"',
			].join("\n"), "utf8");
			const pi = fakePi([database, backend, frontend], {}, {
				[resolve(database)]: composeConfig({ db: [{ target: 5432 }] }),
				[resolve(backend)]: composeConfig({ api: [{ target: 5000 }] }),
				[resolve(frontend)]: composeConfig({ nuxt: [] }),
			});
			const commands = installExtension(pi);

			await commands.get("runtime:start")!.handler("", makeCtx(workspace));

			const upCwds = pi.calls.filter((call: ExecCall) => call.command === "docker" && call.args.includes("up")).map((call: ExecCall) => call.cwd);
			expect(upCwds).toEqual([resolve(database), resolve(backend), resolve(frontend)]);
		});
	});

	test("runtime:start reports required dependency cycles and skips affected runtimes", async () => {
		await withTempProject(async (workspace) => {
			const a = join(workspace, "a");
			const b = join(workspace, "b");
			mkdirSync(a, { recursive: true });
			mkdirSync(b, { recursive: true });
			writeFileSync(join(a, "docker-compose.yml"), "services:\n  a:\n    image: a\n    ports:\n      - \"5001:5001\"\n", "utf8");
			writeFileSync(join(b, "docker-compose.yml"), "services:\n  b:\n    image: b\n    ports:\n      - \"5002:5002\"\n", "utf8");
			writeFileSync(join(a, "pepito.toml"), ["[project]", 'name = "a"', 'key = "cycle"', 'kind = "a"', "", "[runtime]", 'method = "docker-compose"', 'compose_files = ["docker-compose.yml"]', "", "[runtime.expose.app]", 'service = "a"', "port = 5001", "", "[runtime.connect.b]", 'endpoint = "b.app"', 'service = "a"', 'env = "B_URL"'].join("\n"), "utf8");
			writeFileSync(join(b, "pepito.toml"), ["[project]", 'name = "b"', 'key = "cycle"', 'kind = "b"', "", "[runtime]", 'method = "docker-compose"', 'compose_files = ["docker-compose.yml"]', "", "[runtime.expose.app]", 'service = "b"', "port = 5002", "", "[runtime.connect.a]", 'endpoint = "a.app"', 'service = "b"', 'env = "A_URL"'].join("\n"), "utf8");
			const pi = fakePi([a, b], {}, {
				[resolve(a)]: composeConfig({ a: [{ target: 5001 }] }),
				[resolve(b)]: composeConfig({ b: [{ target: 5002 }] }),
			});
			const commands = installExtension(pi);

			const result = await commands.get("runtime:start")!.handler("", makeCtx(workspace));

			expect(result).toContain("required dependency cycle detected");
			expect(pi.calls.some((call: ExecCall) => call.command === "docker" && call.args.includes("up"))).toBe(false);
		});
	});

	test("runtime:start resolves service-first target connections with internal port aliases", async () => {
		await withTempProject(async (workspace) => {
			const backend = join(workspace, "backend");
			const frontend = join(workspace, "frontend");
			mkdirSync(backend, { recursive: true });
			mkdirSync(frontend, { recursive: true });
			writeFileSync(join(backend, "docker-compose.yml"), "services:\n  flask:\n    image: backend\n    ports:\n      - \"9999:5000\"\n", "utf8");
			writeFileSync(join(frontend, "docker-compose.yml"), "services:\n  nuxt:\n    image: frontend\n", "utf8");
			writeFileSync(join(backend, "pepito.toml"), [
				"[project]",
				'name = "gru-backend"',
				'key = "gru"',
				'kind = "backend"',
				"",
				"[runtime]",
				'method = "docker-compose"',
				'compose_files = ["docker-compose.yml"]',
			].join("\n"), "utf8");
			writeFileSync(join(frontend, "pepito.toml"), [
				"[project]",
				'name = "gru-frontend"',
				'key = "gru"',
				'kind = "frontend"',
				"",
				"[runtime]",
				'method = "docker-compose"',
				'compose_files = ["docker-compose.yml"]',
				"",
				"[runtime.connect.api]",
				'target = "backend.flask"',
				"port = 5000",
				'service = "nuxt"',
				'env = "NUXT_BACKEND_URL"',
				'value = "http://{alias}:{port}/literal:5678"',
			].join("\n"), "utf8");
			const pi = fakePi([backend, frontend], {}, {
				[resolve(backend)]: composeConfig({ flask: [{ target: 5000, published: "9999" }] }),
				[resolve(frontend)]: composeConfig({ nuxt: [] }),
			});
			const commands = installExtension(pi);

			await commands.get("runtime:start")!.handler("", makeCtx(workspace));
			const backendOverride = readFileSync(join(workspace, ".pi", "runtime", "backend", "docker-compose.pi.generated.yml"), "utf8");
			const frontendOverride = readFileSync(join(workspace, ".pi", "runtime", "frontend", "docker-compose.pi.generated.yml"), "utf8");
			const hostPort = deterministicEndpointPort(resolve(backend), "flask", 5000, "tcp");

			expect(backendOverride).toContain("backend-flask");
			expect(backendOverride).toContain("gru-backend-flask");
			expect(frontendOverride).toContain("NUXT_BACKEND_URL\": \"http://backend-flask:5000/literal:5678\"");
			expect(frontendOverride).not.toContain(String(hostPort));
		});
	});

	test("runtime:start resolves service-first target with literal value port and no port field", async () => {
		await withTempProject(async (workspace) => {
			const backend = join(workspace, "backend");
			const frontend = join(workspace, "frontend");
			mkdirSync(backend, { recursive: true });
			mkdirSync(frontend, { recursive: true });
			writeFileSync(join(backend, "docker-compose.yml"), "services:\n  flask:\n    image: backend\n    ports:\n      - \"5000:5000\"\n      - \"5678:5678\"\n", "utf8");
			writeFileSync(join(frontend, "docker-compose.yml"), "services:\n  nuxt:\n    image: frontend\n", "utf8");
			writeFileSync(join(backend, "pepito.toml"), ["[project]", 'name = "backend"', 'key = "gru"', 'kind = "backend"', "", "[runtime]", 'method = "docker-compose"', 'compose_files = ["docker-compose.yml"]'].join("\n"), "utf8");
			writeFileSync(join(frontend, "pepito.toml"), ["[project]", 'name = "frontend"', 'key = "gru"', 'kind = "frontend"', "", "[runtime]", 'method = "docker-compose"', 'compose_files = ["docker-compose.yml"]', "", "[runtime.connect.api]", 'target = "backend.flask"', 'service = "nuxt"', 'env = "NUXT_BACKEND_URL"', 'value = "http://{alias}:5000/"'].join("\n"), "utf8");
			const pi = fakePi([backend, frontend], {}, {
				[resolve(backend)]: composeConfig({ flask: [{ target: 5000 }, { target: 5678 }] }),
				[resolve(frontend)]: composeConfig({ nuxt: [] }),
			});
			const commands = installExtension(pi);

			await commands.get("runtime:start")!.handler("", makeCtx(workspace));
			const frontendOverride = readFileSync(join(workspace, ".pi", "runtime", "frontend", "docker-compose.pi.generated.yml"), "utf8");

			expect(frontendOverride).toContain("NUXT_BACKEND_URL\": \"http://backend-flask:5000/\"");
		});
	});

	test("runtime:status ignores literal value ports when {port} is absent", async () => {
		await withTempProject(async (workspace) => {
			const backend = join(workspace, "backend");
			const frontend = join(workspace, "frontend");
			mkdirSync(backend, { recursive: true });
			mkdirSync(frontend, { recursive: true });
			writeFileSync(join(backend, "docker-compose.yml"), "services:\n  flask:\n    image: backend\n    ports:\n      - \"5000:5000\"\n      - \"5678:5678\"\n", "utf8");
			writeFileSync(join(frontend, "docker-compose.yml"), "services:\n  nuxt:\n    image: frontend\n", "utf8");
			writeFileSync(join(backend, "pepito.toml"), ["[project]", 'name = "backend"', 'key = "gru"', 'kind = "backend"', "", "[runtime]", 'method = "docker-compose"', 'compose_files = ["docker-compose.yml"]'].join("\n"), "utf8");
			writeFileSync(join(frontend, "pepito.toml"), ["[project]", 'name = "frontend"', 'key = "gru"', 'kind = "frontend"', "", "[runtime]", 'method = "docker-compose"', 'compose_files = ["docker-compose.yml"]', "", "[runtime.connect.one]", 'target = "backend.flask"', 'service = "nuxt"', 'env = "ONE_URL"', 'value = "http://{alias}:5000/"', "", "[runtime.connect.multi]", 'target = "backend.flask"', 'service = "nuxt"', 'env = "MULTI_URL"', 'value = "http://{alias}:5000/ http://{alias}:5678/"'].join("\n"), "utf8");
			const pi = fakePi([backend, frontend], {}, {
				[resolve(backend)]: composeConfig({ flask: [{ target: 5000 }, { target: 5678 }] }),
				[resolve(frontend)]: composeConfig({ nuxt: [] }),
			});
			const commands = installExtension(pi);

			await commands.get("runtime:status")!.handler("", makeCtx(workspace));
			const status = pi.sentMessages.at(-1).content;

			expect(status).toContain("one: backend.flask -> nuxt.ONE_URL=http://backend-flask:5000/");
			expect(status).toContain("multi: backend.flask -> nuxt.MULTI_URL=http://backend-flask:5000/ http://backend-flask:5678/");
			expect(status).not.toContain("unresolved-connections");
		});
	});

	test("runtime:status leaves path userinfo and unrelated host literal ports untouched", async () => {
		await withTempProject(async (workspace) => {
			const backend = join(workspace, "backend");
			const frontend = join(workspace, "frontend");
			mkdirSync(backend, { recursive: true });
			mkdirSync(frontend, { recursive: true });
			writeFileSync(join(backend, "docker-compose.yml"), "services:\n  flask:\n    image: backend\n    ports:\n      - \"5000:5000\"\n      - \"5678:5678\"\n", "utf8");
			writeFileSync(join(frontend, "docker-compose.yml"), "services:\n  nuxt:\n    image: frontend\n", "utf8");
			writeFileSync(join(backend, "pepito.toml"), ["[project]", 'name = "backend"', 'key = "gru"', 'kind = "backend"', "", "[runtime]", 'method = "docker-compose"', 'compose_files = ["docker-compose.yml"]'].join("\n"), "utf8");
			writeFileSync(join(frontend, "pepito.toml"), ["[project]", 'name = "frontend"', 'key = "gru"', 'kind = "frontend"', "", "[runtime]", 'method = "docker-compose"', 'compose_files = ["docker-compose.yml"]', "", "[runtime.connect.path]", 'target = "backend.flask"', 'service = "nuxt"', 'env = "PATH_URL"', 'value = "http://{alias}/literal:5000"', "", "[runtime.connect.userinfo]", 'target = "backend.flask"', 'service = "nuxt"', 'env = "USERINFO_URL"', 'value = "http://user:5000@{alias}/"', "", "[runtime.connect.other]", 'target = "backend.flask"', 'service = "nuxt"', 'env = "OTHER_URL"', 'value = "http://other:5000/"'].join("\n"), "utf8");
			const pi = fakePi([backend, frontend], {}, {
				[resolve(backend)]: composeConfig({ flask: [{ target: 5000 }, { target: 5678 }] }),
				[resolve(frontend)]: composeConfig({ nuxt: [] }),
			});
			const commands = installExtension(pi);

			await commands.get("runtime:status")!.handler("", makeCtx(workspace));
			const status = pi.sentMessages.at(-1).content;

			expect(status).toContain("path: backend.flask -> nuxt.PATH_URL=http://backend-flask/literal:5000");
			expect(status).toContain("userinfo: backend.flask -> nuxt.USERINFO_URL=http://user:5000@backend-flask/");
			expect(status).toContain("other: backend.flask -> nuxt.OTHER_URL=http://other:5000/");
			expect(status).not.toContain("unresolved-connections");
		});
	});

	test("runtime:status reports ambiguous service-first target using original reference", async () => {
		await withTempProject(async (workspace) => {
			const backend = join(workspace, "backend");
			const frontend = join(workspace, "frontend");
			mkdirSync(backend, { recursive: true });
			mkdirSync(frontend, { recursive: true });
			writeFileSync(join(backend, "docker-compose.yml"), "services:\n  flask:\n    image: backend\n    ports:\n      - \"5000:5000\"\n      - \"6000:6000\"\n", "utf8");
			writeFileSync(join(frontend, "docker-compose.yml"), "services:\n  nuxt:\n    image: frontend\n", "utf8");
			writeFileSync(join(backend, "pepito.toml"), ["[project]", 'name = "backend"', 'key = "gru"', 'kind = "backend"', "", "[runtime]", 'method = "docker-compose"', 'compose_files = ["docker-compose.yml"]'].join("\n"), "utf8");
			writeFileSync(join(frontend, "pepito.toml"), ["[project]", 'name = "frontend"', 'key = "gru"', 'kind = "frontend"', "", "[runtime]", 'method = "docker-compose"', 'compose_files = ["docker-compose.yml"]', "", "[runtime.connect.api]", 'target = "backend.flask"', 'service = "nuxt"', 'env = "NUXT_BACKEND_URL"', 'value = "http://{alias}:{port}/"'].join("\n"), "utf8");
			const pi = fakePi([backend, frontend], {}, {
				[resolve(backend)]: composeConfig({ flask: [{ target: 5000 }, { target: 6000 }] }),
				[resolve(frontend)]: composeConfig({ nuxt: [] }),
			});
			const commands = installExtension(pi);

			await commands.get("runtime:status")!.handler("", makeCtx(workspace));

			expect(pi.sentMessages.at(-1).content).toContain("target backend.flask requires port because value uses {port}; specify port");
			expect(pi.sentMessages.at(-1).content).not.toContain("backend-flask not found");
		});
	});

	test("runtime:start blocks required consumer when provider start fails", async () => {
		await withTempProject(async (workspace) => {
			const backend = join(workspace, "backend");
			const frontend = join(workspace, "frontend");
			mkdirSync(backend, { recursive: true });
			mkdirSync(frontend, { recursive: true });
			writeFileSync(join(backend, "docker-compose.yml"), "services:\n  backend:\n    image: backend\n    ports:\n      - \"5000:5000\"\n", "utf8");
			writeFileSync(join(frontend, "docker-compose.yml"), "services:\n  nuxt:\n    image: frontend\n", "utf8");
			writeFileSync(join(backend, "pepito.toml"), [
				"[project]",
				'name = "grupoindieprof-backend"',
				'key = "grupoindieprof"',
				'kind = "backend"',
				"",
				"[runtime]",
				'method = "docker-compose"',
				'compose_files = ["docker-compose.yml"]',
				"",
				"[runtime.expose.app]",
				'service = "backend"',
				"port = 5000",
			].join("\n"), "utf8");
			writeFileSync(join(frontend, "pepito.toml"), [
				"[project]",
				'name = "grupoindieprof-frontend"',
				'key = "grupoindieprof"',
				'kind = "frontend"',
				"",
				"[runtime]",
				'method = "docker-compose"',
				'compose_files = ["docker-compose.yml"]',
				"",
				"[runtime.connect.api]",
				'endpoint = "backend.app"',
				'service = "nuxt"',
				'env = "NUXT_PUBLIC_API_URL"',
				"required = true",
			].join("\n"), "utf8");
			const pi = fakePi([backend, frontend], {}, {
				[resolve(backend)]: composeConfig({ backend: [{ target: 5000 }] }),
				[resolve(frontend)]: composeConfig({ nuxt: [] }),
			}, [], [backend]);
			const commands = installExtension(pi);

			const result = await commands.get("runtime:start")!.handler("", makeCtx(workspace));
			const upCwds = pi.calls.filter((call: ExecCall) => call.command === "docker" && call.args.includes("up")).map((call: ExecCall) => call.cwd);

			expect(upCwds).toEqual([resolve(backend)]);
			expect(result).toContain("grupoindieprof-backend: failed (1)");
			expect(result).toContain("grupoindieprof-frontend: skipped; required providers unavailable: backend.app from grupoindieprof-backend failed (1)");
		});
	});

	test("runtime:start skips network create when shared network already exists", async () => {
		await withTempProject(async (workspace) => {
			const repo = join(workspace, "app");
			mkdirSync(repo, { recursive: true });
			writeFileSync(join(repo, "docker-compose.yml"), "services:\n  api:\n    image: app\n", "utf8");
			writePepitoConfig(repo, "demo", "demo-app", false);
			const pi = fakePi([repo], {}, { [resolve(repo)]: composeConfig({ api: [] }) }, ["*"]);
			const commands = installExtension(pi);

			await commands.get("runtime:start")!.handler("", makeCtx(repo));

			expect(pi.calls.some((call: ExecCall) => call.command === "docker" && call.args[0] === "network" && call.args[1] === "inspect")).toBe(true);
			expect(pi.calls.some((call: ExecCall) => call.command === "docker" && call.args[0] === "network" && call.args[1] === "create")).toBe(false);
		});
	});

	test("runtime:start still starts services with container_name reset when no endpoints exist", async () => {
		await withTempProject(async (workspace) => {
			const repo = join(workspace, "app");
			mkdirSync(repo, { recursive: true });
			writeFileSync(join(repo, "docker-compose.yml"), "services:\n  api:\n    image: app\n    container_name: demo.api\n  db:\n    image: mysql\n    container_name: demo.db\n", "utf8");
			writePepitoConfig(repo, "demo", "demo-app", false);
			const pi = fakePi([repo], {}, { [resolve(repo)]: composeConfig({ api: [], db: [] }) });
			const commands = installExtension(pi);

			const result = await commands.get("runtime:start")!.handler("", makeCtx(repo));
			const override = readFileSync(join(repo, ".pi", "runtime", "docker-compose.pi.generated.yml"), "utf8");

			expect(result).toContain("runtime:start");
			expect(result).toContain("containers: api=");
			expect(override).toContain('  "api":\n    container_name: !reset null\n');
			expect(override).toContain('  "db":\n    container_name: !reset null\n');
			expect(override).not.toContain("ports: !override");
			expect(pi.calls.some((call: ExecCall) => call.command === "docker" && call.args.includes("up"))).toBe(true);
		});
	});

	test("predicted container names are stable per repo path and differ across repo paths", async () => {
		await withTempProject(async (workspace) => {
			const repoA = join(workspace, "app-a");
			const repoB = join(workspace, "app-b");
			mkdirSync(repoA, { recursive: true });
			mkdirSync(repoB, { recursive: true });
			writeFileSync(join(repoA, "docker-compose.yml"), "services:\n  api:\n    image: app\n", "utf8");
			writeFileSync(join(repoB, "docker-compose.yml"), "services:\n  api:\n    image: app\n", "utf8");
			writePepitoConfig(repoA, "demo", "demo-app", false);
			writePepitoConfig(repoB, "demo", "demo-app", false);

			const piA1 = fakePi([repoA], {}, { [resolve(repoA)]: composeConfig({ api: [] }) });
			const piA2 = fakePi([repoA], {}, { [resolve(repoA)]: composeConfig({ api: [] }) });
			const piB = fakePi([repoB], {}, { [resolve(repoB)]: composeConfig({ api: [] }) });
			const resultA1 = await installExtension(piA1).get("runtime:start")!.handler("", makeCtx(repoA));
			const resultA2 = await installExtension(piA2).get("runtime:start")!.handler("", makeCtx(repoA));
			const resultB = await installExtension(piB).get("runtime:start")!.handler("", makeCtx(repoB));
			const containerLineA1 = resultA1.split("\n").find((line) => line.trim().startsWith("containers:"));
			const containerLineA2 = resultA2.split("\n").find((line) => line.trim().startsWith("containers:"));
			const containerLineB = resultB.split("\n").find((line) => line.trim().startsWith("containers:"));

			expect(containerLineA1).toBe(containerLineA2);
			expect(containerLineA1).not.toBe(containerLineB);
		});
	});

	test("runtime:start replaces env default, .env, and missing env host ports from normalized compose targets", async () => {
		const cases = [
			{ name: "env-default", portLine: "${FLASK_EXTERNAL_PORT:-5000}:5000", env: "" },
			{ name: "dot-env", portLine: "${FLASK_EXTERNAL_PORT}:5000", env: "FLASK_EXTERNAL_PORT=9000\n" },
			{ name: "missing-env", portLine: "${FLASK_EXTERNAL_PORT}:5000", env: "" },
		];
		for (const item of cases) {
			await withTempProject(async (workspace) => {
				const repo = join(workspace, item.name);
				mkdirSync(repo, { recursive: true });
				writeFileSync(join(repo, "docker-compose.yml"), `services:\n  api:\n    image: app\n    ports:\n      - "${item.portLine}"\n`, "utf8");
				if (item.env) writeFileSync(join(repo, ".env"), item.env, "utf8");
				writePepitoConfig(repo, "demo", item.name);
				const pi = fakePi([repo], {}, { [resolve(repo)]: composeConfig({ api: [{ target: 5000, protocol: "tcp" }] }) });
				const commands = installExtension(pi);

				await commands.get("runtime:start")!.handler("", makeCtx(repo));

				const override = readFileSync(join(repo, ".pi", "runtime", "docker-compose.pi.generated.yml"), "utf8");
				const hostPort = deterministicEndpointPort(resolve(repo), "api", 5000, "tcp");
				expect(override).toContain("ports: !override");
				expect(override).toContain("target: 5000");
				expect(override).toContain(`published: \"${hostPort}\"`);
			});
		}
	});

	test("runtime:start assigns distinct endpoint ports for multiple ports on one service", async () => {
		await withTempProject(async (workspace) => {
			const repo = join(workspace, "app");
			mkdirSync(repo, { recursive: true });
			writeFileSync(join(repo, "docker-compose.yml"), "services:\n  api:\n    image: app\n    ports:\n      - \"5000:5000\"\n      - \"6000:6000\"\n", "utf8");
			writePepitoConfig(repo, "demo", "demo-app");
			const pi = fakePi([repo], {}, { [resolve(repo)]: composeConfig({ api: [{ target: 5000 }, { target: 6000 }] }) });
			const commands = installExtension(pi);

			await commands.get("runtime:start")!.handler("", makeCtx(repo));

			const override = readFileSync(join(repo, ".pi", "runtime", "docker-compose.pi.generated.yml"), "utf8");
			const port5000 = deterministicEndpointPort(resolve(repo), "api", 5000, "tcp");
			const port6000 = deterministicEndpointPort(resolve(repo), "api", 6000, "tcp");
			expect(port5000).not.toBe(port6000);
			expect(override).toContain(`published: \"${port5000}\"`);
			expect(override).toContain(`published: \"${port6000}\"`);
		});
	});

	test("runtime:start preserves UDP protocol and long-form mode while replacing host bindings", async () => {
		await withTempProject(async (workspace) => {
			const repo = join(workspace, "app");
			mkdirSync(repo, { recursive: true });
			writeFileSync(join(repo, "docker-compose.yml"), "services:\n  api:\n    image: app\n    ports:\n      - target: 8125\n        published: \"8125\"\n        protocol: udp\n        mode: host\n", "utf8");
			writePepitoConfig(repo, "demo", "demo-app");
			const pi = fakePi([repo], {}, { [resolve(repo)]: composeConfig({ api: [{ target: 8125, published: "8125", protocol: "udp", mode: "host" }] }) });
			const commands = installExtension(pi);

			await commands.get("runtime:start")!.handler("", makeCtx(repo));

			const override = readFileSync(join(repo, ".pi", "runtime", "docker-compose.pi.generated.yml"), "utf8");
			const hostPort = deterministicEndpointPort(resolve(repo), "api", 8125, "udp");
			expect(override).toContain("target: 8125");
			expect(override).toContain(`published: \"${hostPort}\"`);
			expect(override).toContain("protocol: \"udp\"");
			expect(override).toContain("mode: \"host\"");
		});
	});

	test("runtime:clean requires the exact --force flag without an interactive confirmation API", async () => {
		await withTempProject(async (workspace) => {
			const repo = join(workspace, "app");
			mkdirSync(repo, { recursive: true });
			writeFileSync(join(repo, "docker-compose.yml"), "services:\n  api:\n    image: app\n", "utf8");
			writePepitoConfig(repo, "demo", "demo-app");

			for (const args of ["", "force", "confirm", "--confirm", "--force now"]) {
				const pi = fakePi([repo], { [resolve(repo)]: ["api"] });
				const commands = installExtension(pi);

				const result = await commands.get("runtime:clean")!.handler(args, makeCtx(repo));

				expect(result).toContain("requires --force");
				expect(pi.calls.some((call: ExecCall) => call.command === "docker" && call.args.includes("down"))).toBe(false);
			}
		});
	});
});
