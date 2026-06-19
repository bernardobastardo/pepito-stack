# Proposal: Herdr-first Hermes coding workspaces

Change id: `herdr-coding-workspaces`

## Intent

Rename the current `hermes-pi-workspaces` Hermes plugin to `hermes-coding-workspaces` and make Herdr the required communication broker for workspace launch, prompt delivery, runtime inspection, and agent state. The workspace integration should stop treating Pi as the only agent runtime and should support configured coding harnesses such as Claude Code, Pi, OpenCode, Codex, and other command-line harnesses that Herdr can run or detect.

## Exploration basis

- Current package: `hermes-plugins/hermes-pi-workspaces`.
- Current plugin identity is hardcoded in `plugin.yaml`, `dashboard/manifest.json`, `config.py`, dashboard bundle routes, verification tests, and docs.
- Current launch path selects Herdr only when `runtimeSelection` allows it and Herdr environment/CLI are present, otherwise it falls back to tmux. Evidence: `workspace_manager.py` has `launch_runtime`, `launch_tmux`, and `launch_herdr`.
- Current communication path is Pi-specific: `transports.py` routes through `pi-bridge` first and only uses degraded tmux fallback after bridge failure.
- Current runtime projection is Pi/tmux/bridge-shaped. Evidence: `runtime_state.py` uses tmux liveness, bridge state, and Pi session state language.
- Herdr docs describe a local socket API plus CLI wrappers that can create/list/control workspaces, tabs, panes, agents, events, pane reads, waits, and worktrees. The docs say the socket transport is newline-delimited JSON over a Unix socket on Unix and a named pipe on Windows, with `HERDR_SOCKET_PATH`, `HERDR_ENV=1`, `HERDR_WORKSPACE_ID`, `HERDR_TAB_ID`, and `HERDR_PANE_ID` injected into managed pane processes.
- The previously queued `sdd-explore` artifact was not available in the pane outbox during this phase, so this proposal is based on the direct code and Herdr-doc exploration above.

## Goals

- Rename the package/integration from `hermes-pi-workspaces` to `hermes-coding-workspaces` across Hermes plugin identity, dashboard identity, config keys, docs, and verification expectations.
- Make Herdr the required runtime communication intermediary for workspace sessions. Prompt/control/status flows should use Herdr APIs or Herdr CLI wrappers instead of `pi-bridge` or tmux send-key fallback.
- Keep Hermes-owned workspace orchestration for configured repos/workspaces unless later design proves Herdr worktree APIs should replace a specific existing operation.
- Support choosing a coding harness per workspace create/control request or from configuration. Harness selection should be command-driven and not hardcoded to Pi.
- Preserve current workspace capabilities where applicable: create/list/state/send/follow-up/steer/history/result/stop/clean/dashboard, renamed only where necessary for neutral coding-workspace terminology.
- Provide migration compatibility for existing `hermes-pi-workspaces` settings, tool callers, dashboard routes, and workspace metadata for a defined migration window.

## Non-goals

- No implementation in this phase.
- No mutation of `/home/bernat/personal/pepito-agent`.
- No reintroduction of Hermes Kanban Tasks or unrelated task-orchestrator compatibility.
- No new Pi extension packages beyond the approved catalog set.
- No custom non-Herdr communication broker, REST service, or WebSocket layer.
- No guarantee that every arbitrary harness has rich semantic state beyond what Herdr can detect or what that harness integration reports.
- No deletion of legacy workspace metadata or user settings during migration.

## Scope

In scope:

- Package rename: directory, plugin manifest, dashboard manifest/routes, README/docs, verification tests, and catalog references.
- Public API naming review: introduce canonical neutral names such as `coding_workspace_*` or equivalent while preserving deprecated `pi_workspace_*` aliases if compatibility requires it.
- Configuration schema update: replace Pi-specific keys such as `piBin`, `launchPiDefault`, `runtimeSelection`, `tmuxEnabled`, and `bridge` semantics with Herdr/harness-oriented settings.
- Harness selection model: configured harness id, label, command, args, env, optional detection expectations, and defaults.
- Herdr communication adapter: launch panes, send input/prompts, read panes, wait/subscribe to agent state, inspect agent/session metadata, and stop/close through Herdr.
- Dashboard terminology and state model: coding workspaces, selected harness, Herdr workspace/tab/pane ids, Herdr agent status, and compatibility/deprecation diagnostics.
- Tests/docs update for the renamed plugin and Herdr-only communication assumptions.

Out of scope:

- Implementing native integrations inside Claude Code, OpenCode, Pi, Codex, or other harnesses.
- Changing the broader vstack source catalog structure outside this package and references needed for the rename.
- Archiving or removing historical metadata files beyond compatibility-safe migration handling.

## Affected areas

- `hermes-plugins/hermes-pi-workspaces/**` package contents and likely directory name.
- Repository docs: root `README.md`, package README, validation docs.
- Catalog guardrails and inventory verification if they currently name the old package.
- Hermes dashboard plugin manifest, bundle, backend API routes, and route names.
- Config read/write/validation and legacy alias diagnostics.
- Runtime launch/control/state modules: `workspace_manager.py`, `transports.py`, `runtime_state.py`, dashboard model/actions, and verify suite.
- Existing callers that use `pi_workspace_*` tools or `vstack.extensionManager.config["hermes-pi-workspaces"]`.

## Herdr API assumptions to verify

- The installed Herdr version exposes stable CLI wrappers or raw socket methods for the required operations: workspace create/list/get/focus/close, tab create/list, pane split/run/read/send_input/send_text/close, agent list/get/read/send/start, events subscribe/wait, and agent status waits.
- Herdr socket resolution works in non-interactive Hermes plugin execution using `HERDR_SOCKET_PATH`, `HERDR_SESSION`, or default session sockets.
- Herdr-managed panes reliably receive `HERDR_SOCKET_PATH`, `HERDR_ENV=1`, `HERDR_WORKSPACE_ID`, `HERDR_TAB_ID`, and `HERDR_PANE_ID`.
- Herdr can launch arbitrary harness commands with cwd/env and can surface enough identity/state for supported agents. Docs list Pi, OpenCode, Claude Code, Codex, and others, but state authority differs by agent.
- Herdr `agent.send` or pane input methods provide safe prompt delivery semantics for all selected harnesses, including multiline prompts and follow-up controls.
- Herdr `pane.read`, `events.subscribe`, and wait helpers are sufficient to replace Pi bridge state and tmux cwd/liveness checks.
- Herdr plugin APIs are early and manifest-only; if this package uses Herdr plugin packaging later, `min_herdr_version`, manifest shape, registry behavior, and lack of managed storage API must be accepted.
- Windows named-pipe support is not required unless this package claims Windows support; if claimed, raw socket clients must handle named pipes or use CLI wrappers.

## Success criteria

- `hermes-coding-workspaces` is the canonical package/plugin identity in the repo, dashboard, config storage, docs, and verification tests.
- Workspace create can select a configured harness command instead of always launching `pi`.
- Herdr is the only runtime communication path used for launch, prompt/control delivery, pane reads, and agent/status inspection.
- `pi-bridge` and tmux send-key fallback are no longer required for normal send/follow-up/steer flows.
- Existing `hermes-pi-workspaces` config and `pi_workspace_*` callers either continue through documented compatibility aliases or fail with explicit migration diagnostics, not silent breakage.
- Dashboard displays coding-workspace terminology, selected harness, Herdr runtime ids, and Herdr-derived state.
- Verification covers renamed identity, config migration, Herdr-only launch/control behavior with fakes, harness selection, and catalog inventory.

## Risks

- Herdr API/version stability may require a minimum Herdr version or adapter layer.
- Herdr-only behavior makes Herdr availability a hard dependency and removes the current tmux fallback safety net.
- State richness varies by harness. Some agents may only expose session detection, not authoritative semantic state.
- The current codebase has many Pi-specific names and assumptions, so a complete rename may be broad and reviewer-heavy.
- Existing users and dashboard bookmarks may depend on old route names, config keys, and tool names.
- Raw socket handling across platforms is more complex than CLI wrapper use.
- If Herdr worktree APIs replace existing git worktree logic, branch/worktree ownership boundaries need extra design review.

## Migration and rename strategy

- Introduce `hermes-coding-workspaces` as the canonical package directory and plugin name.
- Update canonical config storage to `vstack.extensionManager.config["hermes-coding-workspaces"]`.
- Read legacy `hermes-pi-workspaces` config during a migration window and emit deprecation diagnostics when mapped.
- Preserve or alias `pi_workspace_*` tool names during migration if Hermes callers rely on them; add neutral canonical tool names for new callers if supported by Hermes plugin loading.
- Keep reading existing `.pepito-workspace.yaml` metadata and history files. Decide in design whether new metadata remains at the legacy path for compatibility or moves to a neutral path with read-through support.
- Update dashboard route/plugin names with redirects or compatibility routes when feasible.
- Update docs/install commands from `hermes-pi-workspaces` to `hermes-coding-workspaces` and document the migration window.
- Keep rollback practical by avoiding destructive cleanup and preserving old settings/metadata until explicit cleanup is requested.

## Rollback and compatibility considerations

- Rollback should be possible by restoring the previous package directory/name and old config key because this change should not delete legacy settings or metadata.
- Compatibility reads should prefer the new config key when both old and new keys exist, while reporting duplicate-source diagnostics.
- Existing workspaces should remain listable/readable even if created under the old package identity.
- If Herdr is unavailable, the new behavior should fail clearly with required-Herdr diagnostics rather than silently launching tmux.
- Destructive actions such as stop/clean must remain explicit and should not be triggered by migration.

## Open questions

- Should Hermes keep owning git worktree creation, or should the design migrate selected operations to Herdr `worktree.*` APIs?
- What exact canonical tool prefix should replace `pi_workspace_*`, and how long should aliases remain?
- Should new workspace metadata keep `.pepito-workspace.yaml` for compatibility, or use a new neutral metadata filename with legacy read-through?
- Which Herdr version should be the minimum supported version for the required socket/CLI methods?
- Should prompt delivery use `agent.send`, `pane.send_input`, `pane.send_text`, or a wrapper selected per harness?
