# hermes-pi-workspaces

Hermes plugin that owns Pi/vstack task workspace creation, runtime control, dashboard projection, and migration compatibility natively in Hermes.

This version replaces the old assumption that a Pi-side `pi-workspace` CLI or Pi workspace extension owns workspaces. Pi can still be launched as the agent runtime, but Hermes owns the control plane:

```text
Hermes plugin
  -> discover / select git repos
  -> create/reuse task branch + git worktree
  -> write workspace metadata and inline prompt records
  -> open Herdr or tmux and launch the Pi command (`pi` by default) unless explicitly disabled
  -> wait for pi-session-bridge registration and use the standard pi-bridge runtime tool for prompt delivery
  -> expose explicit degraded/manual fallback when bridge is unavailable
  -> rebuild dashboard state from durable metadata plus runtime probes
  -> expose state/send/steer/abort/history/result/stop/clean/dashboard tools
```

## Tools

Toolset: `pi_workspaces`

- `pi_workspace_config_get`
- `pi_workspace_config_set`
- `pi_workspace_config_validate`
- `pi_workspace_create`
- `pi_workspace_create_for_kanban`
- `pi_workspace_list`
- `pi_workspace_state`
- `pi_workspace_send`
- `pi_workspace_steer`
- `pi_workspace_follow_up`
- `pi_workspace_abort`
- `pi_workspace_history`
- `pi_workspace_result`
- `pi_workspace_stop`
- `pi_workspace_clean`
- `pi_workspace_dashboard_list`
- `pi_workspace_dashboard_detail`
- `pi_workspace_dashboard_refresh`
- `pi_workspace_dashboard_capabilities`
- `pi_workspace_dashboard_action`

## Workspace ownership boundary

Owned by this Hermes plugin:

- project/repo discovery from configured `project_roots`/`projectRoots` and `pepito.toml`
- internal `pepito.toml` parsing and deterministic project matching without AI skill steps
- explicit repo path handling via `repos`
- workspace root resolution
- task id / branch naming, using Hermes Kanban ids unchanged (`t_eef5f6f7`, etc.)
- git branch creation/reuse
- git worktree creation/reuse
- `.pepito-workspace.yaml` metadata
- inline prompt records in workspace metadata/history, with explicit `.pepito/prompts/` files only for debug/audit callers
- visible runtime session creation/reuse/stop, enabled by default with `runtimeSelection: auto` (Herdr when `HERDR_ENV=1`/`HERDR_SOCKET_PATH`, otherwise tmux)
- Pi command launch inside the created workspace by default (`pi` unless `piBin`/`piCommand` changes it); `pi-bridge` is only a control client after the Pi session registers through `pi-session-bridge`

Not owned by Pi anymore:

- creating/managing workspace directories
- creating branches/worktrees
- authoritative metadata for workspaces
- mapping Hermes Kanban task ids to workspace ids

Pi remains the runtime process that can be launched inside the Hermes-created workspace. The current workspace package is `hermes-pi-workspaces`; the legacy Pi workspace extension package is absent. Historical metadata and field aliases remain recognized for migration evidence during the migration window. Legacy AI skills such as `pi-hermes-vstack-integration` are not part of this workspace launch path; callers should invoke `pi_workspace_create`/`pi_workspace_create_for_kanban` with parameters and let the tool perform discovery, branch/worktree setup, tmux creation, and Pi launch.

## Create examples

Explicit repo:

```json
{
  "task_id": "t_eef5f6f7",
  "repos": ["/home/bernat/personal/pepito-stack"],
  "workspace_root": "~/pepito/workspaces",
  "prompt": "Implementa la tarea..."
}
```

Discovery by project key:

```json
{
  "task_id": "t_eef5f6f7",
  "project_key": "pepito",
  "project_roots": ["/home/bernat/personal"],
  "prompt": "Implementa la tarea..."
}
```

Hermes Kanban lane:

```text
Kanban task assigned to a Pi-backed Hermes profile
  -> profile calls pi_workspace_create_for_kanban(...)
  -> plugin uses HERMES_KANBAN_TASK as the workspace id
  -> plugin creates branch/worktree/metadata
  -> plugin optionally launches Pi in tmux
  -> profile polls state/result/history and completes or blocks the Kanban task
```

Do not change Hermes Kanban task ids; use the Hermes id as the workspace id.

## Metadata

Metadata is written as JSON-compatible YAML at:

```text
<workspace_root>/<task_id>/.pepito-workspace.yaml
```

Prompt text is stored inline in metadata/history for normal tool sends and is delivered through `pi-bridge` after the Pi session registers through `pi-session-bridge`. Explicit `.pepito/prompts/*.md` artifacts are reserved for debug/audit callers and are not the default prompt transport.

A Pi agent may write a result for `pi_workspace_result` at:

```text
<workspace_root>/<task_id>/.pepito/result.json
```

## Configuration

Slash/tool input and dashboard settings resolve through the shared `WorkspaceConfig` schema in `config.py`. Precedence is deterministic:

```text
explicit slash/tool args > dashboard_settings > nearest project .pi/settings.json > user settings.json > defaults
```

The plugin reads Pi/vstack-style settings from:

- `$PI_CODING_AGENT_DIR/settings.json` (default `~/.pi/agent/settings.json`)
- nearest project `.pi/settings.json`

Dashboard and slash-compatible config tools expose the same schema:

- `pi_workspace_config_get` returns effective config, source diagnostics, target settings path, and storage format.
- `pi_workspace_config_validate` validates a payload without persisting it.
- `pi_workspace_config_set` persists canonical settings to user scope or nearest project `.pi/settings.json` with `scope="project"` and `cwd`.

Vstack package config reads and writes use the current package key. Writes preserve unrelated settings and persist canonical values under:

```text
vstack.extensionManager.config["hermes-pi-workspaces"]
```

Config diagnostics list the source key for each accepted setting. `compatibility: false` means the setting already used the current Hermes schema; `compatibility: true` means a legacy field alias was mapped into that schema. Obsolete package keys are ignored and should be removed from local settings to avoid stale dashboard state.

Example project-scoped discovery config:

```json
{
  "scope": "project",
  "cwd": "/home/bernat/personal/pepito-stack",
  "config": {
    "workspaceRoot": "~/pepito/workspaces",
    "projectRoots": ["/home/bernat/personal"],
    "maxDiscoveryDepth": 4,
    "dashboard": { "enabled": true, "showInactive": true, "refreshRuntime": true, "maxItems": 50 },
    "bridge": { "enabled": true, "discoveryTimeoutMs": 2000 },
    "fallback": { "enabled": true, "allowTmuxSendKeys": false, "requireVerifiedCwd": true }
  }
}
```

Repo discovery scans `projectRoots` up to `maxDiscoveryDepth`, looks for git repositories with `pepito.toml`, and parses each file inside the tool. Create operations match `projectKey`/`project_key` case-insensitively against `[project].key`. If no key match exists, create operations fall back to case-insensitive `[project].name` matching. Ambiguous name fallback returns a clear validation error instead of picking a repository arbitrarily.

Canonical keys:

- `workspaceRoot`: default `~/pepito/workspaces`
- `projectRoots`: roots for repo discovery
- `reuseExisting`: default `true`
- `tmuxEnabled`: default `true`; set `false` to opt out when Pi launch is also false/omitted
- `runtimeSelection`: `auto` (default), `tmux`, or `herdr`; `auto` prefers Herdr when `HERDR_ENV=1` or `HERDR_SOCKET_PATH` is set, otherwise tmux when available
- `launchPiDefault`: default `true`; set `false` to create/open without launching Pi
- `piBin`: Pi launcher command executed in tmux with `exec`; default `pi`
- `commandTimeoutMs`: default `120000`
- `maxDiscoveryDepth`: default `6`
- `dashboard.enabled`, `dashboard.showInactive`, `dashboard.refreshRuntime`, etc.
- `bridge.enabled`, `bridge.discoveryTimeoutMs`, `bridge.requireAckForInteractiveControls`; `pi-bridge` is a runtime dependency, not a workspace/user config value
- `fallback.enabled`, `fallback.allowTmuxSendKeys`, `fallback.requireVerifiedCwd`, `fallback.labelDegradedControls`
- `compatibility.readLegacyMetadata`, `compatibility.deprecationWarnings`, `compatibility.compatibilityWindow`

Compatibility aliases such as `workspace_root`, `project_roots`, `reuse`, `tmux`, `launch_pi`, `pi_bin`, `piCommand`, `timeout`, `allow_tmux_fallback`, `workspaceBridgeEnabled`, `workspaceBridgeDiscoveryTimeoutMs`, `workspaceDashboardEnabled`, `workspaceDashboardMaxItems`, `workspaceDashboardRefreshTmux`, and related historical field names remain recognized inside the current package key or direct tool arguments and produce source diagnostics. `PI_BIN` is an environment fallback for `piBin`, not a persisted config key. Historical `workspaceBridgeBin` / `bridge.bin` values are ignored and pruned on save because the bridge client is a runtime dependency.

## Runtime control and fallback semantics

Initial prompts and interactive controls (`send`, `follow-up`, `steer`) use the standard `pi-bridge` runtime tool after the default tmux launch starts the Pi command and the running Pi session appears in the `pi-session-bridge` registry/socket. Hermes resolves `pi-bridge` from the runtime environment, polls `pi-bridge list --json`, targets the matching session by `--pid`, and sends inline JSON with `pi-bridge request --pid <pid> -`; prompts are not sent as `@file` arguments. If the runtime tool or session is unavailable, Hermes records an unavailable bridge outcome and falls back to manual/degraded handling instead of asking for bridge path configuration.

If bridge delivery is unavailable, Hermes only uses degraded tmux fallback when `fallback.enabled=true`, `fallback.allowTmuxSendKeys=true`, and the tmux pane cwd is verified when `fallback.requireVerifiedCwd=true`. Otherwise Hermes returns `manual-action-required`; manual fallback never claims bridge acknowledgement and does not make `.md` prompt files by default.

`abort` is intentionally separate from `stop`. Semantic abort is unavailable until bridge/Pi exposes abort support. `stop` may kill the recorded tmux session and remains a destructive session action.

## Dashboard model and actions

Dashboard projections are read-only and rebuildable from `.pepito-workspace.yaml`, `.pepito/history.jsonl`, `.pepito/result.json`, tmux liveness/cwd evidence, and optional `.pepito/bridge-state.json` evidence. They are not persisted as authoritative state.

Dashboard item states include `active`, `inactive`, `running`, `thinking`, `waiting`, `error`, and `unknown`. Each item includes `stateReason`, diagnostics, degraded markers, `refreshedAt`, and action availability for `send`, `follow-up`, `steer`, `abort`, `stop`, `attach`, `open`, `clean`, `inspect`, and `refresh`.

The Hermes web dashboard discovers the plugin through `dashboard/manifest.json`. The bundle at `dashboard/dist/index.js` registers the `hermes-pi-workspaces` tab and calls backend routes mounted from `dashboard/plugin_api.py` under `/api/plugins/hermes-pi-workspaces/`. Those routes delegate to the existing `dashboard_api.py` and `config_tools.py` services.

The visible tab shows:

- effective config summary: `workspaceRoot`, `projectRoots`, `maxDiscoveryDepth`, bridge flags, fallback flags, target settings path, and selected save scope;
- workspace list and state counts for active/inactive/running/thinking/waiting/error/unknown projections, honoring `dashboard.maxItems` and `dashboard.showInactive` from the same selected scope/cwd used for config display and actions;
- global refresh plus per-workspace controls rendered from each item's action capability map, including disabled unavailable actions such as `abort` with reasons and degraded markers;
- prompt input for capability-advertised send/follow-up/steer actions;
- explicit user/project config save scope with project `cwd` input; validate/save are blocked until a user deliberately selects a scope, and project scope requires `cwd`;
- config-edit option sections are collapsed by default and expand on demand.

## Migration and rollback

Hermes reads compatible legacy `.pepito-workspace.yaml` records during the migration window and emits deprecation diagnostics. New create/control operations write Hermes-owned metadata and history. Rollback is compatibility-oriented: historical metadata remains readable, but the current package is `hermes-pi-workspaces` and Hermes will not delete legacy files unless `clean(confirm=true)` is explicitly requested.

## Install

For a durable local install, copy the plugin into the active Hermes profile and enable it:

```bash
src=/home/bernat/.hermes/kanban/workspaces/t_eef5f6f7/hermes-pi-workspaces
dst=~/.hermes/plugins/hermes-pi-workspaces
mkdir -p ~/.hermes/plugins
cp -a "$src" "$dst"
hermes plugins enable hermes-pi-workspaces
```

For development, a symlink also works, but do not symlink from an ephemeral Kanban scratch workspace if you plan to archive/GC the task:

```bash
mkdir -p ~/.hermes/plugins
ln -s /path/to/hermes-pi-workspaces ~/.hermes/plugins/hermes-pi-workspaces
hermes plugins enable hermes-pi-workspaces
```

Restart Hermes or start a fresh session after enabling so the `pi_workspaces` toolset is loaded. Restart `hermes dashboard` or call authenticated `/api/dashboard/plugins/rescan` so the dashboard discovers `dashboard/manifest.json`; the running dashboard caches plugin discovery. Verify with:

```bash
hermes plugins list --plain --no-bundled
hermes tools list | grep pi_workspaces
curl -s http://127.0.0.1:9119/api/dashboard/plugins | grep hermes-pi-workspaces
```

## Verification

Run from the repository root:

```bash
python -m compileall -q hermes-plugins/hermes-pi-workspaces
(cd hermes-plugins/hermes-pi-workspaces && python verify_plugin.py)
node scripts/verify-vstack-migration.mjs
```

`verify_plugin.py` simulates Hermes package loading, registers the tools against a fake context, creates a temporary git repo, creates Hermes-owned workspaces/worktrees, checks legacy `task_id` payload compatibility, state/history/dashboard/control behavior, malformed bridge-state handling, inline bridge prompt delivery, optional task-orchestrator adapter loading when that package is present, and the Kanban task-id path.

Additional manual validation evidence and the ownership-boundary checklist are in `docs/validation.md`.
