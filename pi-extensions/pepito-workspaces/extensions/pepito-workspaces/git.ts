import {
	type CommandExecutor,
	type ExecResult,
	type WorktreeInfo,
	WorkspaceGitError,
} from "./types.ts";

export function boundedOutput(value: string, maxBytes: number): string {
	const bytes = Buffer.from(value);
	if (bytes.length <= maxBytes) return value;
	return `${bytes.subarray(0, Math.max(0, maxBytes)).toString()}…`;
}

export function parseWorktreeList(output: string): WorktreeInfo[] {
	const entries: WorktreeInfo[] = [];
	let current: WorktreeInfo | undefined;
	for (const line of output.split(/\r?\n/)) {
		if (!line.trim()) {
			if (current) entries.push(current);
			current = undefined;
			continue;
		}
		const [key, ...rest] = line.split(" ");
		const value = rest.join(" ");
		if (key === "worktree") current = { path: value };
		else if (current && key === "branch")
			current.branch = value.replace(/^refs\/heads\//, "");
		else if (current && key === "bare") current.bare = true;
		else if (current && key === "detached") current.detached = true;
	}
	if (current) entries.push(current);
	return entries;
}

export async function runGit(
	exec: CommandExecutor,
	repoPath: string,
	args: string[],
	options: {
		timeoutMs?: number;
		maxOutputBytes?: number;
		allowFailure?: boolean;
	} = {},
): Promise<ExecResult> {
	const fullArgs = ["-C", repoPath, ...args];
	const result = await exec("git", fullArgs, { timeoutMs: options.timeoutMs });
	if (result.exitCode !== 0 && !options.allowFailure) {
		throw new WorkspaceGitError(
			`git ${fullArgs.join(" ")} failed (${result.exitCode}): ${boundedOutput(`${result.stdout}\n${result.stderr}`.trim(), options.maxOutputBytes ?? 8192)}`,
		);
	}
	return result;
}
