# Validation notes

These notes cover `hermes-coding-workspaces` after the Herdr-first migration.

## Environment checks

```bash
/home/bernat/.local/bin/hermes plugins list --plain --no-bundled
# enabled      user     0.2.0    hermes-coding-workspaces

/home/bernat/.local/bin/hermes tools list | grep coding_workspaces
# ✓ enabled  coding_workspaces  🔌 Coding Workspaces

/home/bernat/.local/bin/hermes tools list | grep pi_workspaces
# Legacy compatibility aliases remain callable during migration.
```

## Herdr contract discovery

Work Unit 2 verified the Herdr contract from https://herdr.dev/docs/ and the installed `herdr --help` output.

Supported command/API surface used by this plugin:

- `herdr workspace list`, `herdr workspace get <workspace_id>`, `herdr tab list --workspace WORKSPACE_ID`, `herdr tab get <tab_id>`, `herdr pane list --workspace WORKSPACE_ID`, and `herdr pane get <pane_id>` are read-only reuse/verification commands.
- `herdr workspace create --cwd PATH --label TEXT [--env KEY=VALUE] [--focus|--no-focus]` creates the Herdr workspace only after recorded metadata and same-label workspaces are not reusable.
- `herdr tab create --workspace WORKSPACE_ID --cwd PATH --label TEXT [--env KEY=VALUE] [--focus|--no-focus]` creates a tab only when no matching tab is discoverable.
- `herdr agent start <name> --cwd PATH [--workspace ID] [--tab ID] [--split right|down] [--env KEY=VALUE] [--focus|--no-focus] -- <argv...>` starts the selected harness command through Herdr's verified agent-start mechanism.
- Harness settings select launch and delivery behavior. Built-in Pi uses terminal mode with `initialPromptMode=argv`, so the initial prompt is passed as `pi "..."` and the visible TUI opens in Herdr; protocol transports such as `pi-rpc`/`jsonl-rpc` are opt-in.
- `herdr pane close PANE_ID` and `herdr workspace close WORKSPACE_ID` are used for stop behavior when recorded ids are present.

Herdr documentation also describes raw socket methods including `workspace.create`, `pane.send_text`, `pane.send_keys`, `pane.read`, `agent.start`, and `agent.send`, and states that managed panes receive `HERDR_SOCKET_PATH`, `HERDR_ENV=1`, `HERDR_WORKSPACE_ID`, `HERDR_TAB_ID`, and `HERDR_PANE_ID`. This implementation avoids Pi TUI key submission for the initial prompt by passing it as a launch argument. Generic terminal harnesses remain pluggable, and protocol transports remain opt-in through `harness.protocol`.

## Automated smoke test

Run from the repository root:

```bash
python -m compileall -q hermes-plugins/hermes-coding-workspaces
python hermes-plugins/hermes-coding-workspaces/verify_plugin.py
node scripts/verify-vstack-migration.mjs
```

Successful `verify_plugin.py` validation is indicated by a zero exit code and the final JSON result. Dashboard API error-probe tracebacks and `*_herdr_harness_prompt: ok` marker lines may appear before the final JSON as intentional smoke-test coverage.

`verify_plugin.py` verifies:

- canonical plugin, manifest, route, and dashboard bundle identity as `hermes-coding-workspaces` / Coding Workspaces;
- canonical `coding_workspace_*` tools and legacy `pi_workspace_*` aliases;
- config get/validate/set persistence under `vstack.extensionManager.config["hermes-coding-workspaces"]`;
- legacy `hermes-pi-workspaces` setting reads with compatibility diagnostics;
- harness selection for built-ins and custom commands;
- Herdr metadata verification, same-label workspace discovery, workspace/tab/pane reuse, `agent start` harness launch, Pi argv initial prompt delivery, optional protocol delivery, and terminal fallback delivery with fakes;
- repeated create/open calls do not duplicate Herdr workspaces/tabs/panes when valid evidence is present, and runtime/status/dashboard polling remains read-only;
- explicit unavailable diagnostics when Herdr or recorded pane evidence is missing;
- absence of silent `pi-bridge` or tmux send-keys communication fallback in the canonical router;
- dashboard copy, capability maps, Herdr transport status, selected harness identity, and sanitized config saves;
- legacy metadata compatibility.

## Manual Herdr status smoke

Read-only local smoke:

```bash
herdr status server
herdr --version
```

Expected evidence on this workstation during the urgent duplicate-workspace bugfix was Herdr `0.7.0`, protocol `14`, compatible `yes`, and socket `/home/bernat/.config/herdr/herdr.sock`. Read-only `herdr workspace list` also showed duplicate `pepito-deterministic-case` workspaces `w6`, `w7`, and `w8` from the prior regression.

Do not create persistent live workspaces for routine validation unless the task explicitly asks for a live manual smoke. If the user elects to manually remove only the known duplicate regression workspaces, verified cleanup commands are:

```bash
herdr workspace close w6
herdr workspace close w7
herdr workspace close w8
```

## Manual Hermes tool validation

Use the generic workspace creation tool for live validation when live workspaces are acceptable:

1. `coding_workspace_create(project_key="gru", prompt="...", harness="opencode")`
2. `coding_workspace_state(taskRef="GRU-L-0001", workspaceRoot=...)`  # default middle token is L
3. `coding_workspace_list(workspaceRoot=...)`
4. `coding_workspace_follow_up(taskRef="GRU-L-0001", prompt=...)`
5. `coding_workspace_history(taskRef="GRU-L-0001", workspaceRoot=...)`

The previous `pi_workspace_*` names remain valid compatibility aliases for the same handlers. Set `taskIdMiddleToken` in plugin settings to change the middle token in generated task refs; the default remains `L`.

Expected generic state:

```text
taskRef: GRU-L-0001
metadata: .pepito-workspace.yaml kind=pepito-workspace
branch: same as taskRef
worktree: <workspaceRoot>/<taskRef>/<repo_id>
worktreeExists: true
herdr.runtime: herdr
herdr.paneId: recorded when launch succeeds
harness.id: selected harness id
prompt deliveryMethod: herdr
```

## Ownership boundary verified

The plugin creates and manages:

- workspace directory under the configured `workspaceRoot`;
- git branch named with generated/prefixed `taskRef` (`<PROJECTKEY>-<token>-0001` and upward; default middle token is `L`);
- git worktree under `<workspaceRoot>/<taskRef>/<repo_id>`;
- `.pepito-workspace.yaml` metadata;
- inline prompt records in metadata/history;
- selected harness launch through Herdr workspace/tab/pane commands;
- runtime snapshots from durable metadata plus Herdr launch evidence;
- prompt/control outcomes through the configured harness behavior: Pi initial prompts via argv by default, optional JSONL RPC when `harness.protocol=pi-rpc`, otherwise terminal delivery on the recorded agent pane;
- explicit unavailable diagnostics when Herdr or the recorded Herdr pane is unavailable;
- dashboard plugin manifest/API/bundle registration and route list;
- read-only dashboard projections, selected harness display, Herdr transport status, capability-map-rendered action availability, and dashboard `maxItems`/`showInactive` settings.

No Pi-side `pi-workspace` CLI is involved in workspace creation. Pi remains only a selectable harness that may be launched inside the Hermes-created worktree. The legacy Pi workspace extension is no longer present in this catalog.

## Dashboard plugin diagnostics

Read-only dashboard diagnostics used during validation:

```bash
hermes dashboard --status
# Confirms whether a dashboard process is running.

curl -s http://127.0.0.1:9119/api/dashboard/plugins
# Public plugin list. If `hermes-coding-workspaces` is absent after adding `dashboard/manifest.json`, restart `hermes dashboard` or call authenticated `/api/dashboard/plugins/rescan` from an active dashboard session.
```

The rescan endpoint requires dashboard session auth and returns HTTP 401 when called without the session token. This is expected for an unauthenticated shell probe.
