import {
	type WorkspaceService,
	type WorkspaceToolParams,
	validateWorkspaceToolParams,
} from "./tools.ts";

function tokenize(input: string): string[] {
	return (
		input
			.match(/(?:"[^"]*"|'[^']*'|\S+)/g)
			?.map((part) => part.replace(/^['"]|['"]$/g, "")) ?? []
	);
}

export function parsePepitoWorkspaceCommand(
	input: string,
): WorkspaceToolParams {
	const tokens = tokenize(input);
	const action = tokens.shift();
	if (!action)
		throw new Error("Usage: /pepito-workspace init|create|list|status|open ...");
	const params: WorkspaceToolParams = { action };
	const positional: string[] = [];
	for (let i = 0; i < tokens.length; i++) {
		const token = tokens[i]!;
		if (!token.startsWith("--")) {
			positional.push(token);
			continue;
		}
		if (token === "--confirm") {
			params.confirm = true;
			continue;
		}
		if (token === "--prompt") {
			const rest = tokens.slice(i + 1);
			const knownFlags = new Set([
				"--tmux",
				"--no-tmux",
				"--launch-pi",
				"--no-launch-pi",
				"--require-launch",
				"--require-prompt-delivery",
				"--urgent",
				"--base",
				"--no-reuse",
				"--dry-run",
			]);
			if (rest.some((part) => knownFlags.has(part)))
				throw new Error("--prompt must be the final flag");
			const prompt = rest.join(" ");
			if (action === "create") params.initialPrompt = prompt;
			else params.prompt = prompt;
			break;
		}
		if (token === "--urgent") params.urgent = true;
		else if (token === "--tmux") {
			if (params.tmux === false)
				throw new Error("Conflicting --tmux/--no-tmux flags");
			params.tmux = true;
		} else if (token === "--no-tmux") {
			if (params.tmux === true)
				throw new Error("Conflicting --tmux/--no-tmux flags");
			params.tmux = false;
		} else if (token === "--launch-pi") {
			if (params.launchPi === false)
				throw new Error("Conflicting --launch-pi/--no-launch-pi flags");
			params.launchPi = true;
		} else if (token === "--no-launch-pi") {
			if (params.launchPi === true)
				throw new Error("Conflicting --launch-pi/--no-launch-pi flags");
			params.launchPi = false;
		} else if (token === "--require-launch") params.requireLaunch = true;
		else if (token === "--require-prompt-delivery")
			params.requirePromptDelivery = true;
		else if (token === "--no-reuse") params.reuse = false;
		else if (token === "--dry-run") params.dryRun = true;
		else if (token === "--base") {
			const value = tokens[++i];
			if (!value) throw new Error("--base requires a value");
			params.baseBranch = value;
		} else throw new Error(`Unknown flag ${token}`);
	}
	if (action === "init") {
		params.projectKey = positional[0];
		if (positional[1]) params.repo = positional[1];
	} else if (action === "create") {
		params.projectKey = positional.shift();
		params.task = positional.join(" ");
	} else if (action === "send") {
		params.taskRef = positional[0];
	} else if (action === "list" || action === "browse")
		params.projectKey = positional[0];
	else if (action === "status" || action === "inspect" || action === "clean")
		params.taskRef = positional[0];
	else if (action === "open") {
		params.taskRef = positional[0];
		params.repo = positional[1];
	}
	return validateWorkspaceToolParams(params);
}

export async function runPepitoWorkspaceCommand(
	input: string,
	service: WorkspaceService,
): Promise<string> {
	const result = await service(parsePepitoWorkspaceCommand(input) as any);
	return result.summary;
}
