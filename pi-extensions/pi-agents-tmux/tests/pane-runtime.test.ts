import { afterEach, describe, expect, test } from "bun:test";
import { HerdrPaneRuntime, resolvePaneRuntime, type ExecCaptureFn } from "../extensions/subagent/pane-runtime.js";

const savedEnv = {
	HERDR_ENV: process.env.HERDR_ENV,
	HERDR_SOCKET_PATH: process.env.HERDR_SOCKET_PATH,
	HERDR_WORKSPACE_ID: process.env.HERDR_WORKSPACE_ID,
	TMUX: process.env.TMUX,
};

afterEach(() => {
	restoreEnv();
});

function restoreEnv(): void {
	for (const [key, value] of Object.entries(savedEnv)) {
		if (value === undefined) delete process.env[key];
		else process.env[key] = value;
	}
}

function fakeCapture(handler: (command: string, args: string[]) => { code?: number; stdout?: string; stderr?: string }): ExecCaptureFn {
	return async (command, args) => {
		const result = handler(command, args);
		return { code: result.code ?? 0, stdout: result.stdout ?? "", stderr: result.stderr ?? "" };
	};
}

describe("pane runtime selection", () => {
	test("auto prefers Herdr when running in Herdr", async () => {
		process.env.HERDR_ENV = "1";
		delete process.env.TMUX;
		const runtime = await resolvePaneRuntime("auto", fakeCapture((command) => ({ code: command === "herdr" ? 0 : 1 })));
		expect(runtime.kind).toBe("herdr");
	});

	test("auto falls back to tmux when Herdr is not active", async () => {
		delete process.env.HERDR_ENV;
		delete process.env.HERDR_SOCKET_PATH;
		process.env.TMUX = "/tmp/tmux-1000/default,1,0";
		const runtime = await resolvePaneRuntime("auto", fakeCapture((command, args) => {
			if (command === "tmux" && args[0] === "display-message") return { stdout: "session\n" };
			return { code: 1, stderr: "missing" };
		}));
		expect(runtime.kind).toBe("tmux");
	});

	test("auto errors clearly when no visible runtime exists", async () => {
		delete process.env.HERDR_ENV;
		delete process.env.HERDR_SOCKET_PATH;
		delete process.env.TMUX;
		expect(resolvePaneRuntime("auto", fakeCapture(() => ({ code: 1, stderr: "missing" })))).rejects.toThrow(/Persistent pane agents need a visible pane runtime/);
	});
});

describe("Herdr pane runtime", () => {
	test("launch creates an agent tab in the current workspace and runs launcher", async () => {
		process.env.HERDR_ENV = "1";
		process.env.HERDR_WORKSPACE_ID = "w5";
		const calls: Array<{ command: string; args: string[] }> = [];
		const runtime = new HerdrPaneRuntime(fakeCapture((command, args) => {
			calls.push({ command, args });
			if (args[0] === "tab") {
				return { stdout: JSON.stringify({ id: "cli:tab:create", result: { tab: { tab_id: "w5:t3" }, root_pane: { pane_id: "w5:p4", tab_id: "w5:t3" } } }) };
			}
			return { stdout: "ok\n" };
		}));
		const launched = await runtime.launch({
			agentName: "reviewer",
			cwd: "/repo",
			launcherFile: "/tmp/launch.sh",
			placement: "split",
			windowName: "agent:reviewer",
			registry: {},
		});
		expect(launched.paneId).toBe("w5:p4");
		expect(calls.map((call) => [call.command, ...call.args].join(" "))).toEqual([
			"herdr tab create --workspace w5 --cwd /repo --label agent:reviewer",
			"herdr pane rename w5:p4 agent:reviewer",
			"herdr pane run w5:p4 bash '/tmp/launch.sh'",
		]);
	});

	test("launch splits the tab when current workspace tab output lacks a root pane", async () => {
		process.env.HERDR_ENV = "1";
		process.env.HERDR_WORKSPACE_ID = "w5";
		const calls: Array<{ command: string; args: string[] }> = [];
		const runtime = new HerdrPaneRuntime(fakeCapture((command, args) => {
			calls.push({ command, args });
			if (args[0] === "tab") return { stdout: "w5:t3\n" };
			if (args[0] === "pane" && args[1] === "split") {
				return { stdout: JSON.stringify({ id: "cli:pane:split", result: { pane: { pane_id: "w5:p4" } } }) };
			}
			return { stdout: "ok\n" };
		}));
		const launched = await runtime.launch({
			agentName: "reviewer",
			cwd: "/repo",
			launcherFile: "/tmp/launch.sh",
			placement: "split",
			windowName: "agent:reviewer",
			registry: {},
		});
		expect(launched.paneId).toBe("w5:p4");
		expect(calls.map((call) => [call.command, ...call.args].join(" "))).toEqual([
			"herdr tab create --workspace w5 --cwd /repo --label agent:reviewer",
			"herdr pane split w5:t3 --direction right",
			"herdr pane rename w5:p4 agent:reviewer",
			"herdr pane run w5:p4 bash '/tmp/launch.sh'",
		]);
	});

	test("launch falls back to a new workspace when current workspace is unavailable", async () => {
		process.env.HERDR_ENV = "1";
		delete process.env.HERDR_WORKSPACE_ID;
		const calls: Array<{ command: string; args: string[] }> = [];
		const runtime = new HerdrPaneRuntime(fakeCapture((command, args) => {
			calls.push({ command, args });
			if (args[0] === "workspace") {
				return { stdout: JSON.stringify({ id: "cli:workspace:create", result: { workspace: { workspace_id: "w1" }, root_pane: { pane_id: "w1:p1", tab_id: "w1:t1" } } }) };
			}
			return { stdout: "ok\n" };
		}));
		const launched = await runtime.launch({
			agentName: "reviewer",
			cwd: "/repo",
			launcherFile: "/tmp/launch.sh",
			placement: "split",
			windowName: "agent:reviewer",
			registry: {},
		});
		expect(launched.paneId).toBe("w1:p1");
		expect(calls.map((call) => [call.command, ...call.args].join(" "))).toEqual([
			"herdr workspace create --cwd /repo --label pi-agents:reviewer",
			"herdr pane rename w1:p1 agent:reviewer",
			"herdr pane run w1:p1 bash '/tmp/launch.sh'",
		]);
	});
});
