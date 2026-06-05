import { DynamicBorder, type ExtensionAPI, type ExtensionCommandContext, type ExtensionContext } from "@earendil-works/pi-coding-agent";
import {
  Container,
  type AutocompleteItem,
  type AutocompleteProvider,
  type AutocompleteSuggestions,
  fuzzyFilter,
  type SelectItem,
  SelectList,
  Text,
} from "@earendil-works/pi-tui";
import { discoverAgents, type AgentConfig } from "./discovery.js";
import { defaultAgentName, maxSuggestions, selectorEnabled, selectorScope, selectorTrigger } from "./settings.js";

const STATE_ENTRY_TYPE = "agent-selector-state";

type AgentStateEntry = { name?: string };

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function agentDescription(agent: AgentConfig): string {
  const parts = [agent.source, agent.model ?? "default"];
  if (agent.effort) parts.push(`thinking:${agent.effort}`);
  parts.push(agent.description);
  return parts.join(" · ");
}

function findAgent(cwd: string, name: string): AgentConfig | undefined {
  return discoverAgents(cwd, selectorScope(cwd)).agents.find((agent) => agent.name === name);
}

function formatAgentList(agents: AgentConfig[]): string {
  if (agents.length === 0) return "No agents found.";
  return agents.map((agent) => `- ${agent.name} (${agent.source}): ${agent.description}`).join("\n");
}

function buildAgentInstruction(agent: AgentConfig): string {
  return [
    "Pi agent selector is active for this turn.",
    `Selected agent: ${agent.name}`,
    `Description: ${agent.description}`,
    `Source: ${agent.source}`,
    agent.model ? `Preferred model metadata: ${agent.model}` : undefined,
    agent.effort ? `Preferred reasoning effort metadata: ${agent.effort}` : undefined,
    "Adopt the selected agent's role, behavior, and operating instructions for the response. This extension injects a persona into the main Pi session; it does not spawn a subagent or tmux pane.",
    "",
    "Selected agent prompt:",
    agent.systemPrompt.trim(),
  ]
    .filter((line): line is string => typeof line === "string")
    .join("\n");
}

function extractAutocompleteToken(textBeforeCursor: string, trigger: string): string | undefined {
  const escaped = escapeRegExp(trigger);
  const match = textBeforeCursor.match(new RegExp(`(?:^|\\s)${escaped}([A-Za-z0-9_.-]*)$`));
  return match?.[1];
}

function extractLeadingAgent(text: string, trigger: string): { name: string; rest: string } | undefined {
  const escaped = escapeRegExp(trigger);
  const match = text.match(new RegExp(`^\\s*${escaped}([A-Za-z0-9_.-]+)(?:\\s+|$)([\\s\\S]*)$`));
  if (!match?.[1]) return undefined;
  return { name: match[1], rest: match[2] ?? "" };
}

function filterAgentItems(agents: AgentConfig[], query: string, trigger: string, limit: number): AutocompleteItem[] {
  const normalized = query.toLowerCase();
  const matchingAgents = normalized
    ? fuzzyFilter(agents, normalized, (agent) => `${agent.name} ${agent.description} ${agent.source}`)
    : agents;

  return matchingAgents.slice(0, limit).map((agent) => ({
    value: `${trigger}${agent.name} `,
    label: `${trigger}${agent.name}`,
    description: agentDescription(agent),
  }));
}

function createAgentAutocompleteProvider(current: AutocompleteProvider, cwd: string): AutocompleteProvider {
  return {
    async getSuggestions(lines, cursorLine, cursorCol, options): Promise<AutocompleteSuggestions | null> {
      const trigger = selectorTrigger(cwd);
      const line = lines[cursorLine] ?? "";
      const beforeCursor = line.slice(0, cursorCol);
      const token = extractAutocompleteToken(beforeCursor, trigger);
      if (token === undefined) {
        return current.getSuggestions(lines, cursorLine, cursorCol, options);
      }

      const agents = discoverAgents(cwd, selectorScope(cwd)).agents;
      const items = filterAgentItems(agents, token, trigger, maxSuggestions(cwd));
      if (options.signal.aborted || items.length === 0) {
        return current.getSuggestions(lines, cursorLine, cursorCol, options);
      }

      return {
        prefix: `${trigger}${token}`,
        items,
      };
    },

    applyCompletion(lines, cursorLine, cursorCol, item, prefix) {
      return current.applyCompletion(lines, cursorLine, cursorCol, item, prefix);
    },

    shouldTriggerFileCompletion(lines, cursorLine, cursorCol) {
      const trigger = selectorTrigger(cwd);
      const line = lines[cursorLine] ?? "";
      const beforeCursor = line.slice(0, cursorCol);
      if (extractAutocompleteToken(beforeCursor, trigger) !== undefined) return false;
      return current.shouldTriggerFileCompletion?.(lines, cursorLine, cursorCol) ?? true;
    },
  };
}

async function showAgentSelector(ctx: ExtensionCommandContext, agents: AgentConfig[]): Promise<string | null | undefined> {
  const items: SelectItem[] = [
    ...agents.map((agent) => ({
      value: agent.name,
      label: agent.name,
      description: agentDescription(agent),
    })),
    { value: "(clear)", label: "(clear)", description: "Clear active agent persona" },
  ];

  return ctx.ui.custom<string | null>((tui, theme, _keybindings, done) => {
    const container = new Container();
    container.addChild(new DynamicBorder((str: string) => theme.fg("accent", str)));
    container.addChild(new Text(theme.fg("accent", theme.bold("Select Agent")), 1, 0));

    const selectList = new SelectList(items, Math.min(items.length, 12), {
      selectedPrefix: (text: string) => theme.fg("accent", text),
      selectedText: (text: string) => theme.fg("accent", text),
      description: (text: string) => theme.fg("muted", text),
      scrollInfo: (text: string) => theme.fg("dim", text),
      noMatch: (text: string) => theme.fg("warning", text),
    });
    selectList.onSelect = (item) => done(item.value);
    selectList.onCancel = () => done(null);
    container.addChild(selectList);
    container.addChild(new Text(theme.fg("dim", "↑↓ navigate • enter select • esc cancel"), 1, 0));
    container.addChild(new DynamicBorder((str: string) => theme.fg("accent", str)));

    return {
      render(width: number) {
        return container.render(width);
      },
      invalidate() {
        container.invalidate();
      },
      handleInput(data: string) {
        selectList.handleInput(data);
        tui.requestRender();
      },
    };
  });
}

export default function agentSelectorExtension(pi: ExtensionAPI): void {
  let activeAgentName: string | undefined;
  let pendingAgentName: string | undefined;
  let currentCwd = process.cwd();

  const updateStatus = (ctx: ExtensionContext | ExtensionCommandContext) => {
    const name = pendingAgentName ?? activeAgentName;
    ctx.ui.setStatus("agent-selector", name ? ctx.ui.theme.fg("accent", `agent:${name}`) : undefined);
  };

  const persistState = () => {
    pi.appendEntry(STATE_ENTRY_TYPE, { name: activeAgentName } satisfies AgentStateEntry);
  };

  const setActiveAgent = (ctx: ExtensionContext | ExtensionCommandContext, name: string | undefined) => {
    activeAgentName = name;
    persistState();
    updateStatus(ctx);
  };

  const applyCommandSelection = async (ctx: ExtensionCommandContext, name: string) => {
    if (name === "clear" || name === "(clear)" || name === "none") {
      setActiveAgent(ctx, undefined);
      ctx.ui.notify("Agent selector cleared", "info");
      return;
    }

    const requestedName = name === "default" ? defaultAgentName(ctx.cwd) : name;
    if (!requestedName) {
      ctx.ui.notify("No default agent configured", "warning");
      return;
    }

    const agent = findAgent(ctx.cwd, requestedName);
    if (!agent) {
      const available = discoverAgents(ctx.cwd, selectorScope(ctx.cwd)).agents.map((candidate) => candidate.name).join(", ") || "none";
      ctx.ui.notify(`Unknown agent "${requestedName}". Available: ${available}`, "error");
      return;
    }

    setActiveAgent(ctx, agent.name);
    ctx.ui.notify(`Agent "${agent.name}" selected`, "info");
  };

  const agentArgumentCompletions = (prefix: string): AutocompleteItem[] | null => {
    const query = prefix.trimStart().toLowerCase();
    const agents = discoverAgents(currentCwd, selectorScope(currentCwd)).agents;
    const commandItems: AutocompleteItem[] = [
      { value: "clear", label: "clear", description: "Clear active agent persona" },
      { value: "default", label: "default", description: "Select the configured default agent persona" },
      { value: "list", label: "list", description: "List discovered agents" },
    ];
    const agentItems = filterAgentItems(agents, query, "", maxSuggestions(currentCwd)).map((item) => ({
      ...item,
      value: item.value.trim(),
      label: item.label.trim(),
    }));
    const items = [...commandItems, ...agentItems].filter((item) => !query || item.value.toLowerCase().startsWith(query));
    return items.length > 0 ? items.slice(0, maxSuggestions(currentCwd)) : null;
  };

  pi.registerFlag("agent", {
    description: "Start Pi with the selected agent persona from the agent selector package.",
    type: "string",
  });

  pi.registerCommand("agent", {
    description: "Select the main-session agent persona.",
    getArgumentCompletions: agentArgumentCompletions,
    handler: async (args, ctx) => {
      currentCwd = ctx.cwd;
      const arg = args.trim();
      const agents = discoverAgents(ctx.cwd, selectorScope(ctx.cwd)).agents;

      if (arg === "list") {
        pi.sendMessage({
          customType: "agent-selector",
          content: [`# Agent selector`, "", formatAgentList(agents)].join("\n"),
          details: { count: agents.length, activeAgentName },
          display: true,
        });
        return;
      }

      if (arg) {
        await applyCommandSelection(ctx, arg);
        return;
      }

      if (ctx.mode === "tui") {
        const selected = await showAgentSelector(ctx, agents);
        if (selected) await applyCommandSelection(ctx, selected);
        return;
      }

      pi.sendMessage({
        customType: "agent-selector",
        content: [`# Agent selector`, "", formatAgentList(agents), "", "Use `/agent <name>` or `/agent clear`."].join("\n"),
        details: { count: agents.length, activeAgentName },
        display: true,
      });
    },
  });

  pi.on("session_start", (_event, ctx) => {
    currentCwd = ctx.cwd;
    if (!selectorEnabled(ctx.cwd)) return;

    const entries = ctx.sessionManager.getEntries();
    const stateEntry = entries
      .filter((entry: { type: string; customType?: string }) => entry.type === "custom" && entry.customType === STATE_ENTRY_TYPE)
      .pop() as { data?: AgentStateEntry } | undefined;
    const hasStateEntry = stateEntry !== undefined;
    const agentFlag = pi.getFlag("agent");
    const flagName = typeof agentFlag === "string" ? agentFlag.trim() : undefined;
    const persistedName = hasStateEntry && typeof stateEntry?.data?.name === "string" ? stateEntry.data.name : undefined;
    const suppressDefault = Boolean(flagName && ["clear", "none"].includes(flagName.toLowerCase()));
    const startupName = suppressDefault ? undefined : flagName || persistedName || defaultAgentName(ctx.cwd);

    if (startupName) {
      const agent = findAgent(ctx.cwd, startupName);
      if (agent) {
        activeAgentName = agent.name;
      } else {
        activeAgentName = undefined;
        ctx.ui.notify(`Agent selector startup agent "${startupName}" was not found`, "warning");
      }
    } else {
      activeAgentName = undefined;
    }

    ctx.ui.addAutocompleteProvider((current) => createAgentAutocompleteProvider(current, ctx.cwd));
    updateStatus(ctx);
  });

  pi.on("input", async (event, ctx) => {
    if (!selectorEnabled(ctx.cwd) || event.source === "extension") return { action: "continue" as const };
    if (event.text.trimStart().startsWith("/")) return { action: "continue" as const };

    const leading = extractLeadingAgent(event.text, selectorTrigger(ctx.cwd));
    if (!leading) return { action: "continue" as const };

    const agent = findAgent(ctx.cwd, leading.name);
    if (!agent) {
      ctx.ui.notify(`Unknown agent "${leading.name}"`, "warning");
      return { action: "continue" as const };
    }

    const rest = leading.rest.trimStart();
    if (!rest) {
      setActiveAgent(ctx, agent.name);
      ctx.ui.notify(`Agent "${agent.name}" selected`, "info");
      return { action: "handled" as const };
    }

    pendingAgentName = agent.name;
    updateStatus(ctx);
    return { action: "transform" as const, text: rest };
  });

  pi.on("before_agent_start", async (event, ctx) => {
    if (!selectorEnabled(ctx.cwd)) return;
    const selectedName = pendingAgentName ?? activeAgentName;
    if (!selectedName) return;

    const agent = findAgent(ctx.cwd, selectedName);
    if (!agent) {
      ctx.ui.notify(`Selected agent "${selectedName}" no longer exists`, "warning");
      return;
    }

    return {
      systemPrompt: `${event.systemPrompt}\n\n${buildAgentInstruction(agent)}`,
    };
  });

  pi.on("agent_end", async (_event, ctx) => {
    if (pendingAgentName) {
      pendingAgentName = undefined;
      updateStatus(ctx);
    }
  });
}
