import { createHash } from "node:crypto";
import path from "node:path";
import { MAX_TASK_REF_LENGTH, WorkspaceValidationError } from "./types.ts";

const COMBINING = /\p{M}/gu;
const CONTROL = /[\u0000-\u001f\u007f-\u009f]/;

function fold(value: string): string {
	return value.normalize("NFKD").replace(COMBINING, "");
}

function collapseHyphens(value: string): string {
	return value.replace(/-+/g, "-").replace(/^[.-]+|[.-]+$/g, "");
}

export function normalizeProjectKey(input: string): string {
	if (CONTROL.test(input))
		throw new WorkspaceValidationError(
			"Project key contains control characters",
		);
	const key = collapseHyphens(
		fold(input.trim())
			.toUpperCase()
			.replace(/[^A-Z0-9]+/g, "-"),
	);
	if (!key)
		throw new WorkspaceValidationError(
			"Project key normalizes to an empty value",
		);
	return key;
}

function normalizeSlug(input: string): string {
	if (CONTROL.test(input))
		throw new WorkspaceValidationError(
			"Task reference contains control characters",
		);
	return collapseHyphens(
		fold(input.trim())
			.toLowerCase()
			.replace(/[^a-z0-9._-]+/g, "-"),
	);
}

function validateSafeRef(ref: string, slug: string): void {
	if (!slug)
		throw new WorkspaceValidationError(
			"Task reference normalizes to an empty slug",
		);
	if (ref.length > MAX_TASK_REF_LENGTH)
		throw new WorkspaceValidationError(
			`Task reference exceeds ${MAX_TASK_REF_LENGTH} characters`,
		);
	if (slug === "." || slug === ".." || slug.split("-").includes(".."))
		throw new WorkspaceValidationError(
			"Task reference contains an unsafe path segment",
		);
	if (ref.includes("..") || ref.includes("@{"))
		throw new WorkspaceValidationError(
			"Task reference contains an unsafe git ref sequence",
		);
	if (/[\\/~:?*[\]^]/.test(ref))
		throw new WorkspaceValidationError(
			"Task reference contains unsafe git/path characters",
		);
	if (ref.endsWith(".lock"))
		throw new WorkspaceValidationError("Task reference cannot end in .lock");
}

export function normalizeTaskRef(
	projectKey: string,
	taskOrRef: string,
): string {
	const project = normalizeProjectKey(projectKey);
	const raw = taskOrRef.trim();
	if (!raw)
		throw new WorkspaceValidationError("Task title/reference is required");
	if (CONTROL.test(raw))
		throw new WorkspaceValidationError(
			"Task reference contains control characters",
		);
	const folded = fold(raw);
	const prefixPattern = new RegExp(
		`^${project.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}[\\s_-]+`,
		"i",
	);
	const suffixInput = prefixPattern.test(folded)
		? folded.replace(prefixPattern, "")
		: raw;
	const slug = normalizeSlug(suffixInput);
	const ref = `${project}-${slug}`;
	validateSafeRef(ref, slug);
	return ref;
}

export function safeRepoSlug(input: string): string {
	const slug = normalizeSlug(input.replace(/[\\/]+/g, "--"));
	return slug || "repo";
}

function hash8(value: string): string {
	return createHash("sha256").update(value).digest("hex").slice(0, 8);
}

export function repoSlugForPath(
	rootRealpath: string,
	repoRealpath: string,
): string {
	let relative = path.relative(rootRealpath, repoRealpath);
	if (!relative || relative.startsWith(".."))
		relative = path.basename(repoRealpath);
	const segments = relative
		.split(path.sep)
		.map((segment) => safeRepoSlug(segment))
		.filter(Boolean);
	return segments.join("--") || "repo";
}

export function repoSlugsForPaths(
	entries: Array<{ rootRealpath: string; repoRealpath: string }>,
): Map<string, string> {
	const initial = entries.map((entry) => ({
		...entry,
		slug: repoSlugForPath(entry.rootRealpath, entry.repoRealpath),
	}));
	const counts = new Map<string, number>();
	for (const entry of initial)
		counts.set(entry.slug, (counts.get(entry.slug) ?? 0) + 1);
	return new Map(
		initial.map((entry) => [
			entry.repoRealpath,
			counts.get(entry.slug)! > 1
				? `${entry.slug}--${hash8(entry.repoRealpath)}`
				: entry.slug,
		]),
	);
}

export function tmuxSessionName(taskRef: string): string {
	const base = safeRepoSlug(taskRef).slice(0, 72);
	return `pepito-${base}`.slice(0, 80).replace(/-+$/g, "");
}
