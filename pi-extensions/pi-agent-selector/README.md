# Pi Agent Selector

Standalone Pi package for selecting local agent personas from the editor with Tab autocomplete.

This package is independent from `pi-agents-tmux`. It only discovers agent markdown files and injects the selected agent prompt into the main Pi session. It does not create subagents, panes, tmux windows, dashboards, or `/agents` commands.

## Usage

- Type `@` in the editor and press Tab to autocomplete discovered agents.
- Send `@agent-name do the task` to apply that agent for one turn.
- Send `@agent-name` by itself to make that agent the active persona for later turns.
- Run `/agent` to open a selector.
- Run `/agent default` to select the configured default agent.
- Run `/agent clear` to clear the active persona.
- Run `/agent list` to list discovered agents.
- Start Pi with `pi --agent <name>` to select an agent for that session. Use `pi --agent none` to suppress the configured default for that session.

## Discovery

Agents are discovered from:

- `~/.claude/agents/*.md`
- `~/.pi/agent/agents/*.md`
- nearest project-local `.claude/agents/*.md`
- nearest project-local `.pi/agents/*.md`

When names collide, project agents override user agents, Pi user agents override Claude user agents, and project `.pi/agents` overrides project `.claude/agents`.

## Settings

The vstack extension manager exposes:

- `selectorEnabled` — enable or disable the extension.
- `trigger` — autocomplete prefix, default `@`.
- `scope` — `both`, `project`, or `user`.
- `defaultAgent` — agent selected automatically when Pi starts. Empty means no default.
- `maxSuggestions` — maximum autocomplete results.

Settings are read from `vstack.extensionManager.config["@vanillagreen/pi-agent-selector"]`. The unscoped key `pi-agent-selector` is also accepted for manual configs.
