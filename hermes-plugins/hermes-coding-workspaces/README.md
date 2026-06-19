# hermes-coding-workspaces

Hermes plugin for Herdr-backed coding workspaces. Hermes owns repository discovery, branch/worktree creation, durable workspace metadata, dashboard projection, and control tools. Herdr owns visible runtime launch, prompt/follow-up/steer delivery, pane/workspace stop, and runtime evidence for the selected coding harness.

## Runtime model

```text
Hermes plugin
  -> accept one required project_key (plus optional prompt/harness)
  -> discover matching git repositories from configured projectRoots
  -> generate a sequential PROJECTKEY-<token>-0001-style task id internally (default token: L)
  -> create/reuse task branch + git worktree
  -> write .pepito-workspace.yaml metadata and inline prompt history
  -> ask Herdr to create workspace/tab/pane
  -> launch the selected harness command in the Herdr pane
  -> launch visible harness; pass Pi initial prompt via argv; use configured protocol/terminal controls
  -> rebuild dashboard state from metadata, result/history artifacts, and Herdr evidence
  -> expose create/list/state/send/follow-up/steer/history/result/stop/clean/dashboard tools
```

Herdr is the required communication intermediary. The normal control path does not use `pi-bridge`, `pi-session-bridge`, tmux send-keys, or prompt-file side channels. If Herdr or the recorded Herdr pane is unavailable, tools return explicit unavailable/manual diagnostics.

Pi remains a selectable harness, not the workspace owner. Claude Code, OpenCode, Codex, Pi, or a configured custom command can be selected through the shared harness configuration.

## Tools

Canonical toolset: `coding_workspaces`

- `coding_workspace_config_get`
- `coding_workspace_config_set`
- `coding_workspace_config_validate`
- `coding_workspace_create`
- `coding_workspace_list`
- `coding_workspace_state`
- `coding_workspace_send`
- `coding_workspace_steer`
- `coding_workspace_follow_up`
- `coding_workspace_abort`
- `coding_workspace_history`
- `coding_workspace_result`
- `coding_workspace_stop`
- `coding_workspace_clean`
- `coding_workspace_dashboard_list`
- `coding_workspace_dashboard_detail`
- `coding_workspace_dashboard_refresh`
- `coding_workspace_dashboard_capabilities`
- `coding_workspace_dashboard_action`

Legacy compatibility toolset: `pi_workspaces`. The previous `pi_workspace_*` names remain registered as aliases during the migration window and call the same handlers.

## Workspace ownership boundary

Owned by this Hermes plugin:

- project/repo discovery from configured `project_roots`/`projectRoots` and `pepito.toml`;
- compatibility explicit repo path handling via `repos`; normal callers do not pass repo/cwd;
- workspace root resolution from config;
- task id generation/prefixing as `<PROJECTKEY>-<token>-0001` and upward; the default middle token is `L`;
- git branch and worktree creation/reuse;
- `.pepito-workspace.yaml` metadata plus `.pepito/history.jsonl` and `.pepito/result.json` inspection;
- selected harness configuration and launch requests;
- read-only dashboard projections and action capability maps.

Owned by Herdr:

- visible workspace/tab/pane creation;
- selected harness process launch;
- initial prompt delivery for Pi through launch argv (`pi "prompt"`) so the normal TUI opens in Herdr; protocol transports such as `pi-rpc`/`jsonl-rpc` remain opt-in for future non-TUI integrations;
- recorded Herdr workspace/tab/pane identifiers used by stop, attach guidance, and dashboard status.

Not owned by Pi anymore:

- workspace directory creation;
- branch/worktree creation;
- authoritative workspace metadata;
- prompt transport.

## Create examples

Normal caller input is intentionally small: `project_key` is required; `name`, `prompt`, and `harness` are optional. Repos, cwd, workspace root, Herdr details, and defaults come from config.

Auto-generated task id (`PEPITO-L-0001` by default):

```json
{
  "project_key": "pepito",
  "name": "Fix sync",
  "prompt": "Implement the task."
}
```

Set `taskIdMiddleToken` in plugin options to change the middle token, for example `PROJECTKEY-M-0001`.

A custom harness command can still be selected explicitly:

```json
{
  "project_key": "pepito",
  "harness": {
    "id": "my-agent",
    "label": "My Agent",
    "argv": ["my-agent", "--interactive"]
  }
}
```

## Metadata

Metadata is written as JSON-compatible YAML at:

```text
<workspaceRoot>/<taskRef>/.pepito-workspace.yaml
```

Prompt text is stored inline in metadata/history for normal tool sends. `name` is the short human label for lists and dashboard views; `prompt` stays the long description/instruction. The delivery record uses `deliveryMethod: "herdr"` when Herdr accepts the prompt. Explicit `.pepito/prompts/*.md` files are reserved for debug/audit callers and are not the default prompt transport.

A harness may write a result artifact at:

```text
<workspaceRoot>/<taskRef>/.pepito/result.json
```

The result contract remains best-effort across generic harnesses; dashboard state is rebuilt from durable metadata, history/result artifacts, and Herdr evidence.

## Configuration

Slash/tool input and dashboard settings resolve through the shared `WorkspaceConfig` schema in `config.py`. Precedence is deterministic:

```text
explicit slash/tool args > dashboard_settings > nearest project .pi/settings.json > user settings.json > defaults
```

The plugin reads settings from:

- `$PI_CODING_AGENT_DIR/settings.json` (default `~/.pi/agent/settings.json`);
- nearest project `.pi/settings.json` when project scope/cwd is selected;
- `vstack.extensionManager.config["hermes-coding-workspaces"]` as the canonical vstack package key.

New writes preserve unrelated settings and persist canonical values under:

```text
vstack.extensionManager.config["hermes-coding-workspaces"]
```

Important fields:

- `workspaceRoot`, `projectRoots`, `enabled`, `reuseExisting`, `taskIdMiddleToken`, `maxDiscoveryDepth`, `commandTimeoutMs`;
- `harness`: built-in id (`pi`, `claude-code`, `opencode`, `codex`) or object with `id`, `label`, `command`/`argv`, and optional `env`; global config chooses the default, project `pepito.toml` can override it, and omitted values fall back to Pi;
- `harnesses`: custom harness map keyed by harness id;
- `launchHarnessDefault`: default `true`; set `false` to create/open without starting a harness;
- `herdr.enabled`, `herdr.bin`, `herdr.require`, `herdr.focus`, `herdr.split`;
- `dashboard.enabled`, `dashboard.showInactive`, `dashboard.refreshRuntime`, `dashboard.maxItems`;
- `compatibility.readLegacyMetadata`, `compatibility.deprecationWarnings`, `compatibility.compatibilityWindow`.

Compatibility aliases such as `workspace_root`, `project_roots`, `launch_pi`, `pi_bin`, `piCommand`, `tmux`, `tmuxEnabled`, `runtimeSelection`, `workspaceBridgeEnabled`, `workspaceBridgeDiscoveryTimeoutMs`, `allow_tmux_fallback`, and related historical names remain recognized during migration and produce source diagnostics. Historical `workspaceBridgeBin` / `bridge.bin` values are ignored and pruned on save.

## Runtime controls

Initial prompts for the built-in Pi harness are appended to the launch argv (`pi "..."`) so the regular interactive TUI opens in Herdr and starts processing immediately. Opt-in protocol transports such as `pi-rpc`/`jsonl-rpc` remain available for future non-TUI integrations; generic terminal harnesses retain Herdr pane delivery. There is no automatic `pi-bridge` or tmux send-keys fallback. Missing Herdr evidence returns diagnostics such as "Herdr send target is not recorded for this workspace".

`abort` is intentionally separate from `stop`. Semantic abort is unavailable for generic harnesses until Herdr or the selected harness reports a safe capability. `stop` is destructive and closes the recorded Herdr pane/workspace when ids are available.

## Dashboard model and actions

Dashboard projections are read-only and rebuildable from `.pepito-workspace.yaml`, `.pepito/history.jsonl`, `.pepito/result.json`, Herdr runtime ids/status, and legacy compatibility evidence. They are not persisted as authoritative state.

Dashboard item states include `active`, `inactive`, `running`, `thinking`, `waiting`, `error`, and `unknown`. Each item includes the short workspace `name`, `taskRef`, selected harness identity, Herdr pane/workspace ids when recorded, Herdr transport status, `stateReason`, diagnostics, degraded markers, `refreshedAt`, and action availability for `send`, `follow-up`, `steer`, `abort`, `stop`, `attach`, `open`, `clean`, `inspect`, and `refresh`.

The Hermes web dashboard discovers the plugin through `dashboard/manifest.json`. The bundle at `dashboard/dist/index.js` registers the `hermes-coding-workspaces` tab and calls backend routes mounted from `dashboard/plugin_api.py` under `/api/plugins/hermes-coding-workspaces/`.

## Migration and rollback

Hermes reads compatible legacy `hermes-pi-workspaces` settings and old `.pepito-workspace.yaml` records during the migration window and emits deprecation diagnostics. New writes use `hermes-coding-workspaces` and canonical field names. Rollback remains compatibility-oriented: historical metadata remains readable, and destructive cleanup runs only when `clean(confirm=true)` is explicitly requested.

## Install

For a durable local install, copy the plugin into the active Hermes profile and enable it:

```bash
src=/path/to/hermes-coding-workspaces
dst=~/.hermes/plugins/hermes-coding-workspaces
mkdir -p ~/.hermes/plugins
cp -a "$src" "$dst"
hermes plugins enable hermes-coding-workspaces
```

For development, a symlink also works:

```bash
mkdir -p ~/.hermes/plugins
ln -s /path/to/hermes-coding-workspaces ~/.hermes/plugins/hermes-coding-workspaces
hermes plugins enable hermes-coding-workspaces
```

Restart Hermes or start a fresh session after enabling so the `coding_workspaces` toolset and legacy `pi_workspaces` aliases are loaded. Restart `hermes dashboard` or call authenticated `/api/dashboard/plugins/rescan` so the dashboard discovers `dashboard/manifest.json`.

## Verification

Run from the repository root:

```bash
python -m compileall -q hermes-plugins/hermes-coding-workspaces
python hermes-plugins/hermes-coding-workspaces/verify_plugin.py
node scripts/verify-vstack-migration.mjs
```

`verify_plugin.py` simulates Hermes package loading, tool registration, dashboard manifest/API/bundle behavior, config validation and persistence, legacy setting reads, workspace lifecycle operations, Herdr harness launch/prompt behavior, no silent `pi-bridge`/tmux communication fallback, dashboard projections, and legacy metadata compatibility.

Additional manual validation evidence is in `docs/validation.md`.
