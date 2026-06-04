import { createRequire } from "node:module";
import { WorkspaceValidationError } from "./types.ts";

const require = createRequire(import.meta.url);
let runtimeYaml:
	| {
			parse: (content: string) => unknown;
			stringify: (value: unknown) => string;
	  }
	| undefined;
try {
	runtimeYaml = require("yaml") as {
		parse: (content: string) => unknown;
		stringify: (value: unknown) => string;
	};
} catch {
	// pnpm is unavailable in this execution environment. package.json declares the
	// runtime dependency; this fallback keeps focused tests executable until install.
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

function scalar(value: string): unknown {
	const trimmed = value.trim();
	if (trimmed === "" || trimmed === "''" || trimmed === '""') return "";
	if (trimmed === "null") return null;
	if (trimmed === "true") return true;
	if (trimmed === "false") return false;
	if (/^-?\d+(\.\d+)?$/.test(trimmed)) return Number(trimmed);
	return trimmed.replace(/^['"]|['"]$/g, "");
}

function nextContentLine(lines: string[], index: number): string | undefined {
	for (let i = index + 1; i < lines.length; i++) {
		const line = lines[i]!.replace(/\s+#.*$/, "");
		if (line.trim()) return line;
	}
	return undefined;
}

function parseFallback(content: string): unknown {
	const lines = content.split(/\r?\n/);
	const root: Record<string, unknown> = {};
	const stack: Array<{
		indent: number;
		value: Record<string, unknown> | unknown[];
	}> = [{ indent: -1, value: root }];
	for (let i = 0; i < lines.length; i++) {
		const withoutComment = lines[i]!.replace(/\s+#.*$/, "");
		if (!withoutComment.trim()) continue;
		const indent = withoutComment.match(/^ */)?.[0].length ?? 0;
		while (stack.length > 1 && indent <= stack.at(-1)!.indent) stack.pop();
		const parent = stack.at(-1)!.value;
		const line = withoutComment.trim();
		if (line.startsWith("- ")) {
			if (!Array.isArray(parent))
				throw new Error("sequence without array parent");
			const rest = line.slice(2).trim();
			const inline = rest.match(/^([^:]+):(.*)$/);
			if (inline) {
				const item: Record<string, unknown> = {};
				parent.push(item);
				const key = inline[1]!.trim();
				const value = inline[2]!.trim();
				if (value) item[key] = scalar(value);
				else {
					const child = (
						nextContentLine(lines, i)?.trim().startsWith("- ") ? [] : {}
					) as Record<string, unknown> | unknown[];
					item[key] = child;
					stack.push({ indent, value: item });
					stack.push({ indent: indent + 2, value: child });
					continue;
				}
				stack.push({ indent, value: item });
				continue;
			}
			parent.push(scalar(rest));
			continue;
		}
		const match = line.match(/^([^:]+):(.*)$/);
		if (!match) throw new Error(`invalid line: ${line}`);
		if (!isRecord(parent)) throw new Error("mapping under non-object parent");
		const key = match[1]!.trim();
		const rest = match[2]!.trim();
		if (rest) parent[key] = scalar(rest);
		else {
			const child = (
				nextContentLine(lines, i)?.trim().startsWith("- ") ? [] : {}
			) as Record<string, unknown> | unknown[];
			parent[key] = child;
			stack.push({ indent, value: child });
		}
	}
	return root;
}

export function parseYaml(content: string, source = "YAML"): unknown {
	try {
		return runtimeYaml ? runtimeYaml.parse(content) : parseFallback(content);
	} catch (error) {
		throw new WorkspaceValidationError(
			`Malformed YAML in ${source}: ${error instanceof Error ? error.message : String(error)}`,
		);
	}
}

function quote(value: string): string {
	return /^[A-Za-z0-9_./:@~ -]+$/.test(value) && value.trim() === value
		? value
		: JSON.stringify(value);
}

function writeValue(value: unknown, indent: number): string[] {
	if (Array.isArray(value))
		return value.flatMap((entry) => {
			if (isRecord(entry)) {
				const entries = Object.entries(entry);
				const [firstKey, firstValue] = entries[0] ?? ["", ""];
				const first =
					isRecord(firstValue) || Array.isArray(firstValue)
						? `${" ".repeat(indent)}- ${firstKey}:`
						: `${" ".repeat(indent)}- ${firstKey}: ${formatScalar(firstValue)}`;
				const rest = entries
					.slice(1)
					.flatMap(([key, child]) => writeEntry(key, child, indent + 2));
				return [first, ...rest];
			}
			return `${" ".repeat(indent)}- ${formatScalar(entry)}`;
		});
	if (isRecord(value))
		return Object.entries(value).flatMap(([key, entry]) =>
			writeEntry(key, entry, indent),
		);
	return [`${" ".repeat(indent)}${formatScalar(value)}`];
}

function formatScalar(value: unknown): string {
	if (value === null || value === undefined) return "null";
	if (typeof value === "string") return quote(value);
	return String(value);
}

function writeEntry(key: string, entry: unknown, indent: number): string[] {
	if (isRecord(entry) || Array.isArray(entry))
		return [`${" ".repeat(indent)}${key}:`, ...writeValue(entry, indent + 2)];
	return [`${" ".repeat(indent)}${key}: ${formatScalar(entry)}`];
}

export function stringifyYaml(value: unknown): string {
	return runtimeYaml
		? runtimeYaml.stringify(value)
		: `${writeValue(value, 0).join("\n")}\n`;
}

export function yamlRuntimeDependencyLoaded(): boolean {
	return Boolean(runtimeYaml);
}
