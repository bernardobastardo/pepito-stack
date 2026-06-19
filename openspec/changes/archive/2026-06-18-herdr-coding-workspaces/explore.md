# Explore: herdr-coding-workspaces

## Scope

Explore whether `hermes-plugins/hermes-pi-workspaces` can become `hermes-coding-workspaces`, use Herdr as the only reliable communication intermediary, and support selectable AI harnesses such as Claude Code, Pi, OpenCode, Codex, and other Herdr-detected agents.

## Context found

- Init selected change id `herdr-coding-workspaces` and created `openspec/config.yaml` plus `openspec/changes/herdr-coding-workspaces/init.md`.
- The current plugin is still Pi-named and Pi-shaped:
  - `hermes-plugins/hermes-pi-workspaces/plugin.yaml` declares `name: hermes-pi-workspaces` and `pi_workspace_*` tools.
  - `hermes-plugins/hermes-pi-workspaces/dashboard/manifest.json` declares `name: hermes-pi-workspaces`, label `Pi Workspaces`, tab path `/pi-workspaces`.
  - `hermes-plugins/hermes-pi-workspaces/config.py` persists under `vstack.extensionManager.config["hermes-pi-workspaces"]` and only allows `runtimeSelection` values `auto`, `tmux`, and `herdr`.
  - `hermes-plugins/hermes-pi-workspaces/schemas.py` describes prompt delivery to a workspace Pi session through `pi-bridge` and exposes `piBin` / `piCommand` rather than a generic harness selector.
  - `hermes-plugins/hermes-pi-workspaces/verify_plugin.py` asserts old plugin names, route names, dashboard registration strings, tool names, and config keys.
- Current launch supports Herdr but only as a visible runtime option:
  - `hermes-plugins/hermes-pi-workspaces/workspace_manager.py` chooses Herdr only when `runtimeSelection` is `auto`/`herdr`, Herdr env/socket is present, and the `herdr` CLI exists; otherwise it falls back to tmux.
  - `launch_herdr()` uses `herdr workspace create`, `herdr tab create`, `herdr pane split`, and `herdr pane run` to launch `piBin`.
- Current communication is not Herdr-owned:
  - `hermes-plugins/hermes-pi-workspaces/transports.py` sends through `pi-bridge list --json` and `pi-bridge request --pid`, then optionally uses degraded tmux `send-keys`.
  - `hermes-plugins/hermes-pi-workspaces/controls.py` routes `send`, `follow-up`, and `steer` through `TransportRouter`, which is Pi bridge first.
  - `hermes-plugins/hermes-pi-workspaces/runtime_state.py` treats tmux and Pi bridge evidence as live-state inputs.
- Catalog wiring is light but rename-sensitive:
  - Root `README.md` lists `hermes-plugins/hermes-pi-workspaces` as the current Hermes workspace package.
  - `AGENTS.md` instructs this repo to treat `hermes-plugins/hermes-pi-workspaces` as the current workspace package until superseded.
  - `scripts/verify-vstack-migration.mjs` validates Pi extension inventory, but does not currently enumerate Hermes plugin names.

## Herdr capability evidence

Research source: https://herdr.dev/docs/

- Socket/API surface: https://herdr.dev/docs/socket-api/ says Herdr exposes a local socket API for scripts and agents, with shared control surface across CLI wrappers, raw socket API, and plugin APIs.
- Controllable objects: https://herdr.dev/docs/socket-api/ lists workspace, tab, pane, agent, event, integration, and plugin methods, including `workspace.create`, `pane.send_text`, `pane.send_keys`, `pane.read`, `pane.report_agent`, `agent.list`, `agent.get`, `agent.read`, `agent.send`, `agent.start`, `events.subscribe`, and `events.wait`.
- CLI automation: https://herdr.dev/docs/cli-reference/ documents `herdr workspace create`, `herdr pane run`, `herdr pane send-text`, `herdr agent start`, `herdr agent send`, `herdr agent wait`, `herdr agent read`, and JSON-capable commands.
- Managed panes: https://herdr.dev/docs/socket-api/ states Herdr injects `HERDR_SOCKET_PATH`, `HERDR_ENV=1`, `HERDR_WORKSPACE_ID`, `HERDR_TAB_ID`, and `HERDR_PANE_ID` into managed pane processes.
- Harness breadth: https://herdr.dev/docs/quick-start/ says agents such as `claude`, `codex`, `pi`, `opencode`, or any other supported agent can run in panes and be detected automatically.
- Supported agents: https://herdr.dev/docs/agents/ lists Pi, Hermes Agent, OpenCode, Claude Code, Codex, Cursor Agent CLI, Amp, Grok CLI, Antigravity CLI, Kiro CLI, plus less-tested Gemini CLI and Cline; unsupported agents still run as terminal processes but may lack rich state.
- Native restore/state: https://herdr.dev/docs/session-state/ lists native session restore commands for Pi, Claude Code, Codex, Cursor Agent CLI, OpenCode, Kilo Code, Hermes Agent, and others when integrations report session references.

## Feasible architecture direction

- Rename package identity from `hermes-pi-workspaces` to `hermes-coding-workspaces` across plugin metadata, dashboard manifest/routes, config key, docs, tests, and install instructions.
- Keep Hermes as owner of repo discovery, worktree/branch creation, workspace metadata, history, results, dashboard projection, cleanup, and config validation.
- Replace Pi-specific runtime fields with generic harness fields, for example a normalized `harness` selector plus command/argv configuration. Preserve Pi aliases during a migration window only if proposal/spec approves backward compatibility.
- Make Herdr the required runtime and communication intermediary. Remove tmux fallback and Pi bridge transport from the reliable control path. If Herdr is unavailable, return an explicit unavailable/manual result rather than falling back to tmux or pi-bridge.
- Launch selected harnesses through Herdr agent/pane APIs. Prefer `agent.start` / `agent.send` where the docs support agent-aware behavior; use pane-level APIs only for lower-level lifecycle operations or unsupported agents.
- Store Herdr workspace/tab/pane/agent identifiers in metadata so follow-up controls can target Herdr directly.
- Rebuild dashboard state from durable metadata plus Herdr agent/pane APIs, not tmux and Pi bridge probes.
- Rename public toolset/tool names only after proposal/spec decides compatibility strategy. A clean target would use `coding_workspace_*`; a compatibility target would register old `pi_workspace_*` aliases with deprecation diagnostics.

## Risks and unknowns

- Herdr API transport choice remains open: docs recommend CLI wrappers for most automation but user request says use Herdr's own API for communication. Proposal must decide whether Herdr CLI wrappers count as the API intermediary or whether raw socket JSON is required for `send`/state.
- Harness prompt semantics differ. `agent.send` may work across detected agents, but steering, aborting, and result extraction may not be uniform for Claude Code, Pi, OpenCode, Codex, and unsupported agents.
- Result protocol is currently Pi-specific (`.pepito/result.json`). A generic result contract needs approval or must remain best-effort/read-only.
- Rename blast radius is broad: plugin dir/name, Python package strings, dashboard routes/bundle, config keys, tool names, README, validation assertions, and historical metadata/config migration.
- Dashboard route/config rename can break installed Hermes dashboards until plugin discovery cache is refreshed and users migrate config keys.
- Existing tests assert old names and Pi bridge behavior heavily; implementation will need broad test updates, not a local rename only.
- Repository policy says keep root assets in vstack-native locations and do not mutate `/home/bernat/personal/pepito-agent`; no need to touch `pepito-agent` for this change.

## Next decisions for proposal

1. Should old `hermes-pi-workspaces` install/config/tool names remain as compatibility aliases, and for how long?
2. Does "Use Herdr's own API" require raw socket JSON for communication, or are Herdr CLI wrappers acceptable because they use the same Herdr API/server?
3. What is the generic harness schema: enum of known harnesses, command templates, or both?
4. What generic completion/result contract replaces Pi's `.pepito/result.json`, if any?
5. Should `stop`, `abort`, `attach`, and `steer` be exposed only when Herdr reports capability for the selected agent?

## Non-goals for this phase

- No implementation.
- No migration edits beyond this SDD explore artifact.
- No validation commands were run because the phase changed only OpenSpec notes.
