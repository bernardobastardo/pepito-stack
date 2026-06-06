export type WorkspaceAction =
	| "init"
	| "create"
	| "list"
	| "status"
	| "open"
	| "send"
	| "toggle"
	| "refresh"
	| "browse"
	| "inspect"
	| "clean";
export interface WorkspaceToolParams {
	action?: string;
	projectKey?: string;
	task?: string;
	taskRef?: string;
	urgent?: boolean;
	baseBranch?: string;
	reuse?: boolean;
	tmux?: boolean;
	dryRun?: boolean;
	repo?: string;
	launchPi?: boolean;
	initialPrompt?: string;
	prompt?: string;
	requireLaunch?: boolean;
	requirePromptDelivery?: boolean;
	confirm?: boolean;
}
export type WorkspaceService = (
	params: Required<Pick<WorkspaceToolParams, "action">> &
		Omit<WorkspaceToolParams, "action">,
) => Promise<{ summary: string; details: Record<string, unknown> }>;

const ACTIONS = new Set([
	"init",
	"create",
	"list",
	"status",
	"open",
	"send",
	"toggle",
	"refresh",
	"browse",
	"inspect",
	"clean",
]);

export function validateWorkspaceToolParams(
	params: WorkspaceToolParams,
): Required<Pick<WorkspaceToolParams, "action">> &
	Omit<WorkspaceToolParams, "action"> {
	if (!params.action || !ACTIONS.has(params.action))
		throw new Error(
			`Unsupported pepito_workspace action: ${params.action ?? "missing"}`,
		);
	if (
		params.action === "create" &&
		(!params.projectKey || (!params.task && !params.taskRef))
	)
		throw new Error("create requires projectKey and task or taskRef");
	if (
		(params.action === "status" ||
			params.action === "open" ||
			params.action === "send" ||
			params.action === "inspect" ||
			params.action === "clean") &&
		!params.taskRef
	)
		throw new Error(`${params.action} requires taskRef`);
	if (params.action === "send" && !params.prompt?.trim())
		throw new Error("send requires prompt");
	if (params.action === "clean" && params.confirm !== true)
		throw new Error("clean requires confirm");
	if ((params.prompt || params.initialPrompt) && params.launchPi === false)
		throw new Error("prompt requires Pi launch");
	return params as Required<Pick<WorkspaceToolParams, "action">> &
		Omit<WorkspaceToolParams, "action">;
}

export async function runPepitoWorkspaceTool(
	params: WorkspaceToolParams,
	service: WorkspaceService,
): Promise<{
	content: Array<{ type: "text"; text: string }>;
	details: Record<string, unknown>;
}> {
	const validated = validateWorkspaceToolParams(params);
	const {
		requireLaunch: _requireLaunch,
		requirePromptDelivery: _requirePromptDelivery,
		...safeParams
	} = validated;
	const result = await service(
		safeParams as Required<Pick<WorkspaceToolParams, "action">> &
			Omit<WorkspaceToolParams, "action">,
	);
	return {
		content: [{ type: "text", text: result.summary }],
		details: result.details,
	};
}

export const PepitoWorkspaceToolParameters = {
	type: "object",
	properties: {
		action: {
			type: "string",
			enum: [
				"init",
				"create",
				"list",
				"status",
				"open",
				"send",
				"toggle",
				"refresh",
				"browse",
				"inspect",
				"clean",
			],
		},
		projectKey: { type: "string" },
		task: { type: "string" },
		taskRef: { type: "string" },
		urgent: { type: "boolean" },
		baseBranch: { type: "string" },
		reuse: { type: "boolean" },
		tmux: { type: "boolean" },
		dryRun: { type: "boolean" },
		repo: { type: "string" },
		launchPi: { type: "boolean" },
		initialPrompt: { type: "string" },
		prompt: { type: "string" },
		confirm: { type: "boolean" },
	},
	required: ["action"],
};
