# Tasks: Herdr-first `hermes-coding-workspaces`

## Review Workload Forecast

| Field | Value |
|-------|-------|
| Estimated changed lines | 1,500-2,500 additions + deletions |
| 400-line budget risk | High |
| Oversized change risk | Yes |
| Suggested split | Work unit 1: package/API rename with compatibility → Work unit 2: Herdr transport and harness launch → Work unit 3: dashboard/status/docs migration |
| Delivery strategy | ask-to-reduce-scope |
| Apply scope note | User approved sequential apply by work unit. This step 0 reconciles SDD artifacts only; implementation remains split into the approved work units. |

Decision needed before apply: Yes
Oversized change risk: Yes
400-line budget risk: High

## Inputs and Assumptions

- SDD artifact reconciliation found `openspec/config.yaml`, proposal, spec, and design artifacts present under the canonical change id after step 0. The task split remains based on the user request, current package code, existing validation docs, and recovered design evidence.
- Current package path is `hermes-plugins/hermes-pi-workspaces`; target package path is `hermes-plugins/hermes-coding-workspaces`.
- Current automated validation entry points are `python -m compileall -q ...`, `python .../verify_plugin.py`, and `node scripts/verify-vstack-migration.mjs`.
- Herdr API details must be verified against `https://herdr.dev/docs/` and the installed `herdr` CLI/socket behavior before GREEN implementation.

## Work Unit 1: Rename package, tool identity, and settings compatibility

Goal: Make `hermes-coding-workspaces` the canonical Hermes plugin identity while preserving migration reads for existing `hermes-pi-workspaces` settings/metadata.

Rollback boundary: Revert directory move and identity/key changes; old `hermes-pi-workspaces` package remains intact.

1. RED: Update rename expectations in `hermes-plugins/hermes-pi-workspaces/verify_plugin.py` before code changes.
   - Assert plugin and dashboard manifest canonical name `hermes-coding-workspaces`.
   - Assert dashboard API route base `/api/plugins/hermes-coding-workspaces`.
   - Assert canonical config storage key `hermes-coding-workspaces` while legacy `hermes-pi-workspaces` remains readable.
   - Validation: `python hermes-plugins/hermes-pi-workspaces/verify_plugin.py` fails for expected rename assertions.

2. GREEN: Rename and rewire package identity.
   - Move `hermes-plugins/hermes-pi-workspaces/` to `hermes-plugins/hermes-coding-workspaces/`.
   - Update `hermes-plugins/hermes-coding-workspaces/plugin.yaml`.
   - Update `hermes-plugins/hermes-coding-workspaces/dashboard/manifest.json`.
   - Update package strings in `__init__.py`, `config.py`, `config_tools.py`, `schemas.py`, `tools.py`, `dashboard/plugin_api.py`, and `dashboard/dist/index.js`.
   - Update root references in `README.md` and `AGENTS.md` only where they name the current workspace package.

3. GREEN: Preserve migration compatibility.
   - In `hermes-plugins/hermes-coding-workspaces/config.py`, keep `hermes-pi-workspaces` as a legacy read key and write only the new canonical key.
   - In `hermes-plugins/hermes-coding-workspaces/compatibility.py`, keep old metadata reads diagnostic-only.
   - In `verify_plugin.py`, add fixtures that read old-key settings and persist new-key settings.

4. TRIANGULATE: Validate package rename behavior.
   - Run `python -m compileall -q hermes-plugins/hermes-coding-workspaces`.
   - Run `python hermes-plugins/hermes-coding-workspaces/verify_plugin.py`.
   - Run `node scripts/verify-vstack-migration.mjs`.
   - Run `grep -R "hermes-pi-workspaces\|pi_workspaces" README.md AGENTS.md hermes-plugins/hermes-coding-workspaces` and confirm only intentional compatibility references remain.

## Work Unit 2: Replace Pi bridge/tmux communication with Herdr transport and harness launch

Goal: Route workspace launch/control through Herdr as the reliable communication intermediary and support configurable coding harness commands such as Pi, Claude Code, and OpenCode.

Rollback boundary: Revert Herdr transport/config changes while keeping the package rename from Work Unit 1 if desired.

5. RED: Add failing Herdr/harness tests in `hermes-plugins/hermes-coding-workspaces/verify_plugin.py`.
   - Cover config validation for canonical harness selection/presets and custom harness command.
   - Cover Herdr session creation/reuse with recorded session/pane identifiers.
   - Cover initial prompt, send, follow-up, and steer delivery through Herdr only.
   - Cover Herdr unavailable/error outcomes with explicit diagnostics and no silent tmux or `pi-bridge` fallback.

6. DISCOVERY: Verify Herdr API contract before implementation.
   - Concrete targets: `https://herdr.dev/docs/`, `herdr --help`, Herdr socket path/environment docs, and installed CLI subcommands for sessions/panes/input/state.
   - Record exact commands/API fields used in `hermes-plugins/hermes-coding-workspaces/docs/validation.md`.

7. GREEN: Add Herdr adapter and harness config.
   - Add `hermes-plugins/hermes-coding-workspaces/herdr_client.py` or equivalent adapter module.
   - Update `config.py` with canonical Herdr settings and harness selection schema.
   - Update `schemas.py` so create/open/config payloads accept harness configuration without Pi-specific naming as canonical fields.
   - Retain Pi-specific fields such as `piBin` only as compatibility aliases when required.

8. GREEN: Update workspace launch/control lifecycle.
   - Update `workspace_manager.py` so create/open uses Herdr to create/reuse the visible session/pane and starts the selected harness command in the workspace cwd.
   - Update `transports.py` so prompt/control delivery uses Herdr session/pane identifiers, not `pi-bridge` or tmux send-keys.
   - Update `controls.py` so send/follow-up/steer/open/stop report Herdr-backed outcomes and clear unsupported-action reasons.
   - Update metadata written in `.pepito-workspace.yaml` to include Herdr session evidence and selected harness identity.

9. TRIANGULATE: Validate Herdr and harness behavior.
   - Run `python -m compileall -q hermes-plugins/hermes-coding-workspaces`.
   - Run `python hermes-plugins/hermes-coding-workspaces/verify_plugin.py`.
   - If Herdr is installed locally, run one manual create/open with `launch` disabled or a harmless harness command and record output in `docs/validation.md`.

## Work Unit 3: Dashboard, runtime state, docs, and migration validation

Goal: Make dashboard/status/docs consistently describe Herdr-backed coding workspaces, not Pi/tmux workspaces.

Rollback boundary: Revert dashboard/docs/runtime projection changes while retaining backend transport work if tests remain green.

10. RED: Extend dashboard and runtime assertions in `verify_plugin.py`.
    - Assert dashboard copy names `Coding Workspaces` or approved equivalent.
    - Assert action capability maps expose Herdr transport status and harness identity.
    - Assert route paths, manifest fields, and Node VM smoke tests use `hermes-coding-workspaces`.
    - Assert old `hermes-pi-workspaces` dashboard route/name is not canonical.

11. GREEN: Update runtime projection and dashboard backend.
    - Update `runtime_state.py` to inspect Herdr session/pane evidence and map states to `active`, `running`, `thinking`, `waiting`, `error`, and `unknown`.
    - Update `dashboard_model.py` and `dashboard_api.py` to surface Herdr/harness fields, diagnostics, and action availability.
    - Update `dashboard/plugin_api.py`, `dashboard/manifest.json`, and `dashboard/dist/index.js` for route/name/copy changes.

12. GREEN: Migrate documentation and install instructions.
    - Rewrite `hermes-plugins/hermes-coding-workspaces/README.md` around Herdr-owned communication and harness selection.
    - Rewrite `hermes-plugins/hermes-coding-workspaces/docs/validation.md` with automated and manual Herdr validation.
    - Update root `README.md` package inventory.
    - Avoid adding forbidden Pi extension wrappers or mutating `/home/bernat/personal/pepito-agent`.

13. REFACTOR: Remove stale Pi/tmux/bridge canonical paths only after tests pass.
    - Remove or demote obsolete `bridge` and `tmux` canonical config from `config.py`, `schemas.py`, `transports.py`, and docs.
    - Keep compatibility readers/tests for old metadata/settings during the migration window.
    - Keep destructive cleanup behavior explicit and confirmed.

14. FINAL VALIDATION: Run full repository checks.
    - `python -m compileall -q hermes-plugins/hermes-coding-workspaces`
    - `python hermes-plugins/hermes-coding-workspaces/verify_plugin.py`
    - `node scripts/verify-vstack-migration.mjs`
    - `git status --short`
    - Optional live smoke when Herdr is available: enable plugin, list tools, create a temporary workspace with a harmless harness command, send a prompt through Herdr, inspect dashboard plugin route.

## Risks and Decision Points

- High review burden: rename, config migration, transport semantics, dashboard bundle, tests, and docs span many files and likely exceed 400 changed lines.
- Herdr API uncertainty: implementation must not proceed until exact local socket/CLI contract is verified.
- Backward compatibility: old settings key and metadata reads must remain diagnostic/migration paths, but new writes should use `hermes-coding-workspaces` only.
- Tool naming decision: confirm whether public Hermes tool names should become canonical `coding_workspace_*` with `pi_workspace_*` compatibility aliases, or whether tool names stay unchanged for API stability.
- Dashboard bundle risk: `dashboard/dist/index.js` appears checked in; if generated from a missing source, direct edits increase maintenance risk.
