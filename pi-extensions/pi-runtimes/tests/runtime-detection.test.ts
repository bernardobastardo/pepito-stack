import { describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import {
	deterministicServicePort,
	detectRuntimes,
	discoverRuntimeRoots,
	servicePortRange,
} from "../extensions/pi-runtimes/index.ts";

type ExecOptions = { cwd?: string };

async function withTempProject<T>(fn: (root: string) => Promise<T> | T): Promise<T> {
	const root = mkdtempSync(join(tmpdir(), "pi-runtimes-"));
	try {
		return await fn(root);
	} finally {
		rmSync(root, { force: true, recursive: true });
	}
}

function writePepitoConfig(projectRoot: string, key: string, name: string): void {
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
			"",
			"[runtime.expose.app]",
			'service = "api"',
			"port = 5000",
			"health = \"/health\"",
			"",
		].join("\n"),
		"utf8",
	);
}

function fakePi(repoRoots: string[], servicesByRoot: Record<string, string[]> = {}) {
	const roots = new Set(repoRoots.map((root) => resolve(root)));
	return {
		exec: async (command: string, args: string[], options?: ExecOptions) => {
			const cwd = resolve(options?.cwd ?? process.cwd());
			if (command === "git" && args.join(" ") === "rev-parse --show-toplevel") {
				return roots.has(cwd) ? { exitCode: 0, stdout: `${cwd}\n`, stderr: "" } : { exitCode: 1, stdout: "", stderr: "" };
			}
			if (command === "docker" && args.join(" ") === "compose -f docker-compose.yml config --services") {
				return { exitCode: 0, stdout: `${(servicesByRoot[cwd] ?? []).join("\n")}\n`, stderr: "" };
			}
			return { exitCode: 1, stdout: "", stderr: "" };
		},
	} as any;
}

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

			const detection = await detectRuntimes(fakePi([backend], { [resolve(backend)]: ["api", "worker"] }), backend);
			const runtime = detection.runtimes[0]!;

			expect(detection.cwd).toBe(resolve(backend));
			expect(runtime.projectKey).toBe("grupoindieprof");
			expect(runtime.projectName).toBe("grupoindieprof-backend");
			expect(runtime.projectKind).toBe("backend");
			expect(runtime.servicePorts.api?.host).toBe("127.0.0.1");
			expect(runtime.servicePorts.api?.port).toBe(deterministicServicePort(resolve(backend), "api"));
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
