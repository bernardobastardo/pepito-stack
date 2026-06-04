import * as fsp from "node:fs/promises";
import * as path from "node:path";
import { repoSlugsForPaths, normalizeProjectKey } from "./names.ts";
import { loadRepoConfig } from "./repo-config.ts";
import {
	type CommandExecutor,
	type DiscoveredRepo,
	WorkspaceValidationError,
} from "./types.ts";

const IGNORED = new Set([
	".git",
	"node_modules",
	".pnpm-store",
	".yarn",
	".cache",
	"dist",
	"build",
	"coverage",
	"vendor",
]);

async function exists(target: string): Promise<boolean> {
	try {
		await fsp.access(target);
		return true;
	} catch {
		return false;
	}
}
async function isDir(target: string): Promise<boolean> {
	try {
		return (await fsp.stat(target)).isDirectory();
	} catch {
		return false;
	}
}

async function gitTopLevel(
	dir: string,
	exec?: CommandExecutor,
): Promise<string | undefined> {
	if (!exec)
		return (await exists(path.join(dir, ".git")))
			? await fsp.realpath(dir)
			: undefined;
	const result = await exec("git", ["-C", dir, "rev-parse", "--show-toplevel"]);
	if (result.exitCode !== 0) return undefined;
	try {
		return await fsp.realpath(result.stdout.trim());
	} catch {
		return undefined;
	}
}

export async function discoverPepitoRepos(options: {
	projectRoots: string[];
	projectKey: string;
	maxDepth?: number;
	exec?: CommandExecutor;
}): Promise<DiscoveredRepo[]> {
	const projectKey = normalizeProjectKey(options.projectKey);
	const maxDepth = options.maxDepth ?? 6;
	const roots: string[] = [];
	for (const root of options.projectRoots) {
		if (!(await isDir(root)))
			throw new WorkspaceValidationError(`Invalid project root: ${root}`);
		const real = await fsp.realpath(root);
		if (!roots.includes(real)) roots.push(real);
	}
	for (const root of roots)
		for (const other of roots) {
			if (
				root !== other &&
				other.startsWith(`${root}${path.sep}`) &&
				!(await exists(path.join(other, ".git")))
			)
				throw new WorkspaceValidationError(
					`Ambiguous project root nesting: ${other}`,
				);
		}
	const candidates: Array<{
		rootRealpath: string;
		repoRealpath: string;
		sourcePath: string;
	}> = [];
	for (const root of roots) {
		const queue: Array<{ dir: string; depth: number; insideRepo?: string }> = [
			{ dir: root, depth: 0 },
		];
		while (queue.length > 0) {
			const current = queue.shift()!;
			const topLevel = await gitTopLevel(current.dir, options.exec);
			if (topLevel && topLevel === (await fsp.realpath(current.dir))) {
				if (
					current.insideRepo &&
					!roots.includes(await fsp.realpath(current.dir))
				)
					throw new WorkspaceValidationError(
						`Nested git repository is ambiguous: ${current.dir}`,
					);
				candidates.push({
					rootRealpath: root,
					repoRealpath: topLevel,
					sourcePath: current.dir,
				});
				// still scan below for nested repo ambiguity, but not too deep
				current.insideRepo = current.dir;
			}
			if (current.depth >= maxDepth) continue;
			let entries;
			try {
				entries = await fsp.readdir(current.dir, { withFileTypes: true });
			} catch {
				continue;
			}
			for (const entry of entries) {
				if (!entry.isDirectory()) continue;
				if (IGNORED.has(entry.name)) continue;
				if (entry.name.startsWith(".") && entry.name !== ".pepito") continue;
				queue.push({
					dir: path.join(current.dir, entry.name),
					depth: current.depth + 1,
					insideRepo: current.insideRepo,
				});
			}
		}
	}
	const slugs = repoSlugsForPaths(candidates);
	const repos: DiscoveredRepo[] = [];
	for (const candidate of candidates) {
		if (
			!(await exists(
				path.join(candidate.repoRealpath, ".pepito", "config-ai.yaml"),
			))
		)
			continue;
		const config = await loadRepoConfig(candidate.repoRealpath);
		if (config.projectKey !== projectKey) continue;
		repos.push({
			...config,
			sourcePath: candidate.sourcePath,
			sourceRealpath: candidate.repoRealpath,
			rootRealpath: candidate.rootRealpath,
			repoId: slugs.get(candidate.repoRealpath)!,
		});
	}
	if (repos.length === 0)
		throw new WorkspaceValidationError(
			`No matching repos found for project ${projectKey}`,
		);
	return repos.sort((a, b) => a.repoId.localeCompare(b.repoId));
}
