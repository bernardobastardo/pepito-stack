# Apply Progress: hermes-workspaces

## Workload / Work-Unit Boundary

- Scope decision: full Work Units 1-4 applied in one pass after explicit user size exception: "tranqui bro, aplicalo de golpe aunque tardes mil años".
- Commits/pushes: out of scope; none performed.
- Repository guardrail: did not mutate `/home/bernat/personal/pepito-agent`.
- Strict TDD: `openspec/config.yaml` is absent, so no strict TDD runner was declared. RED/GREEN/TRIANGULATE/REFACTOR structure was followed pragmatically by expanding `verify_plugin.py` coverage and implementing to pass it.

## Completed Tasks

### WU1 Shared Config, Metadata, and History Foundation

- Added `config.py` with `WorkspaceConfig`, nested dashboard/bridge/fallback/compatibility settings, defaults, validation, legacy key mapping, source diagnostics, and precedence support.
- Updated `workspace_manager.py` settings loading to delegate to `config.py` while preserving legacy settings return shape.
- Added durable `.pepito/` history/control/result path helpers and prompt/history recording.
- Added idempotent create replay for existing compatible workspace metadata.
- Updated schemas/tools to use canonical field names while preserving compatibility aliases.
- Updated README boundary/config docs.

### WU2 Runtime State, Transport, and Control Semantics

- Added `runtime_state.py` snapshot builder for workspace/session/task states from metadata, tmux evidence, bridge-state artifact, result artifacts, prompts, and history.
- Added `transports.py` with bridge-first delivery, degraded tmux fallback, and manual/artifact fallback outcomes.
- Added `controls.py` for send/follow-up/steer/abort/stop/attach/open/clean capability/action handling.
- Kept semantic abort unavailable without bridge abort support; stop remains separate and destructive.
- Updated workspace state/prompt/stop/history/result paths to use new services/evidence.

### WU3 Dashboard Projection and Action API

- Added `dashboard_model.py` for active/inactive/running/thinking/waiting/error/unknown projections, reasons, degraded markers, diagnostics, refreshedAt, and actions.
- Added `dashboard_api.py` for list/detail/refresh/capabilities/action handling through Hermes-owned services.
- Added dashboard tools while preserving existing public tool names.
- Documented dashboard state/action/degraded semantics.

### WU4 Task-Orchestrator Integration and Migration Documentation

- Added `compatibility.py` with legacy metadata/settings readers and deprecation diagnostics.
- Updated `hermes-task-orchestrator` Pi workspace provider to call Hermes workspace APIs instead of unavailable-provider stubs.
- Updated Pi executor to launch/attach through Hermes runtime helpers and return normalized running/blocked status with diagnostics instead of unavailable-executor stubs when possible.
- Extended task-orchestrator contracts with metadata/degraded/manual diagnostics fields.
- Updated Hermes plugin docs, validation notes, task-orchestrator README, and root README for Hermes ownership and Pi extension reference/deprecation compatibility.
- Evaluated vstack catalog touch; `vstack.toml` did not need changes.

## TDD Cycle Evidence

| Cycle | RED evidence | GREEN evidence | TRIANGULATE evidence | REFACTOR evidence |
| --- | --- | --- | --- | --- |
| WU1 | Added verification assertions for config precedence, legacy diagnostics, invalid roots, timeout normalization, idempotent replay, and history artifacts in `verify_plugin.py`. | Implemented `config.py`, settings delegation, artifact helpers, and idempotent existing metadata reuse. | Added legacy settings/project/user/dashboard/explicit precedence and invalid root/timeout cases. | Moved config parsing out of `workspace_manager.py`; retained compatibility wrapper. |
| WU2 | Added verification assertions for bridge send, manual fallback, cwd-mismatch fallback refusal, unsupported abort, and runtime snapshot states. | Implemented runtime snapshot, transport router, bridge/manual/tmux outcomes, and control service. | Covered bridge success, disabled bridge manual fallback, fallback cwd mismatch, and abort unavailable. | Kept tmux evidence as liveness/cwd only; task truth derives from bridge/result/prompt evidence. |
| WU3 | Added verification assertions for dashboard list/detail/capabilities/action and unavailable abort reason. | Implemented dashboard model/API and tool registrations. | Covered mixed active/inactive-compatible state through created and legacy metadata records. | Kept projections read-only and rebuilt from snapshot data. |
| WU4 | Added verification assertions that task-orchestrator provider/executor no longer return unavailable stubs. | Implemented provider/executor adapters and compatibility reader. | Covered provider create/reuse and executor running/blocked normalized outcomes. | Kept orchestrator integration behind provider/executor seams. |

## Files Changed

- `README.md`
- `hermes-plugins/hermes-pi-workspaces/README.md`
- `hermes-plugins/hermes-pi-workspaces/__init__.py`
- `hermes-plugins/hermes-pi-workspaces/compatibility.py`
- `hermes-plugins/hermes-pi-workspaces/config.py`
- `hermes-plugins/hermes-pi-workspaces/controls.py`
- `hermes-plugins/hermes-pi-workspaces/dashboard_api.py`
- `hermes-plugins/hermes-pi-workspaces/dashboard_model.py`
- `hermes-plugins/hermes-pi-workspaces/docs/validation.md`
- `hermes-plugins/hermes-pi-workspaces/runtime_state.py`
- `hermes-plugins/hermes-pi-workspaces/schemas.py`
- `hermes-plugins/hermes-pi-workspaces/tools.py`
- `hermes-plugins/hermes-pi-workspaces/transports.py`
- `hermes-plugins/hermes-pi-workspaces/verify_plugin.py`
- `hermes-plugins/hermes-pi-workspaces/workspace_manager.py`
- `hermes-plugins/hermes-task-orchestrator/README.md`
- `hermes-plugins/hermes-task-orchestrator/contracts.py`
- `hermes-plugins/hermes-task-orchestrator/executors/pi.py`
- `hermes-plugins/hermes-task-orchestrator/workspace_providers/pi_workspaces.py`
- `openspec/changes/hermes-workspaces/tasks.md`
- `openspec/changes/hermes-workspaces/apply-progress.md`

## Validation Commands Run

| Command | Result |
| --- | --- |
| `python -m compileall -q hermes-plugins/hermes-pi-workspaces hermes-plugins/hermes-task-orchestrator` | Passed |
| `cd hermes-plugins/hermes-pi-workspaces && python verify_plugin.py` | Passed; reported `native_workspace_verification: ok` |
| `node scripts/verify-vstack-migration.mjs` | Passed; `vstack migration inventory OK` |

## Deviations From Design

- Real pi-bridge command schema remains uncertain. The implementation calls a conservative `pi-bridge send --workspace <taskRef> --prompt-file <artifact> --kind <kind>` shape when a bridge binary is configured, and otherwise reports unavailable/manual outcomes. No unverified bridge success is fabricated.
- Semantic abort remains unavailable because bridge/Pi abort support is not confirmed. `stop` is still a distinct destructive session action.
- Dashboard bridge state can also be supplied by `.pepito/bridge-state.json` as portable test/evidence input until live bridge discovery semantics are confirmed.
- Task-orchestrator provider uses configured/default Hermes workspace config; the task-orchestrator public schema was not expanded with every workspace config field in this pass.

## Remaining Tasks / Risks

- Fresh review required before any commit/push.
- Confirm real pi-bridge CLI/event/abort schema before enabling stronger bridge state and semantic abort support.
- Review exact dashboard tool names/contract with Hermes UI integration expectations.
- Review task-orchestrator default workspaceRoot/config propagation for production profiles.
- Tmux fallback remains intentionally degraded and gated; reviewers should verify it does not claim bridge acknowledgement.

## Review-Fix Apply: sdd-apply-1781106415418-a9417df4b2e1a3c0

### Scope

- Fixed fresh-review blockers only; no commit or push performed.
- Preserved existing OpenSpec artifacts and did not mutate `/home/bernat/personal/pepito-agent`.

### Fixes Completed

- Mapped historical Pi workspace settings (`workspaceBridgeEnabled`, `workspaceBridgeBin`, `workspaceBridgeDiscoveryTimeoutMs`, `workspaceDashboardMaxItems`, and related dashboard keys) into the nested Hermes schema with compatibility diagnostics.
- Fixed command timeout source handling so canonical `commandTimeoutMs=1000` stays 1000 ms while legacy `timeout=5` maps to 5000 ms.
- Surfaced invalid settings-file parse/shape errors through config diagnostics.
- Added tmux cwd inspection diagnostics and stopped classifying uninspectable cwd as active.
- Fixed reused tmux prompt delivery so failed `tmux send-keys` records `manual-action-required` diagnostics instead of `sent`.
- Fixed task-orchestrator provider/executor prompt propagation so description/body/title-only tasks launch with the prepared prompt artifact/text.
- Made current runtime snapshot session state authoritative for executor `running`; stale/unknown/error no longer becomes running from historical launch status.
- Removed unknown bridge state from bridge-capable dashboard/control availability and removed unconditional send availability shortcut.
- Added bridge exception diagnostics with command and timeout context.
- Expanded `verify_plugin.py` coverage for dashboard/task-state matrix, historical settings, invalid settings diagnostics, timeout handling, tmux cwd failure, reused send failure, orchestrator failure/reuse/degraded cases, and stale runtime blocking.
- Updated validation docs to use repo-relative commands covering new modules.

### Validation Commands Run

| Command | Result |
| --- | --- |
| `python -m py_compile hermes-plugins/hermes-pi-workspaces/config.py hermes-plugins/hermes-pi-workspaces/runtime_state.py hermes-plugins/hermes-pi-workspaces/transports.py hermes-plugins/hermes-pi-workspaces/controls.py hermes-plugins/hermes-pi-workspaces/workspace_manager.py hermes-plugins/hermes-pi-workspaces/verify_plugin.py hermes-plugins/hermes-task-orchestrator/executors/pi.py hermes-plugins/hermes-task-orchestrator/workspace_providers/pi_workspaces.py` | Passed |
| `cd hermes-plugins/hermes-pi-workspaces && python verify_plugin.py` | Passed; `native_workspace_verification: ok` |
| `python -m compileall -q hermes-plugins/hermes-pi-workspaces hermes-plugins/hermes-task-orchestrator` | Passed |
| `node scripts/verify-vstack-migration.mjs` | Passed; `vstack migration inventory OK` |

### Remaining Risks

- Real pi-bridge CLI/event/abort schema remains unconfirmed.
- Another fresh review is required before commit/push because blockers were fixed in a large dirty implementation.

## Second Review-Fix Apply: sdd-apply-1781107182925-268f4b9e982b2cd8

### Scope

- Fixed latest fresh-review blockers only; no commit or push performed.
- Preserved OpenSpec artifacts and did not mutate `/home/bernat/personal/pepito-agent`.

### Fixes Completed

- Relaxed tool JSON schemas so legacy `task_id` payloads are not rejected before handlers can validate aliases. Added verification for `task_id` state/history/dashboard action calls.
- Fixed orchestrator reuse of promptless workspaces by writing a prepared prompt artifact/history record when a reused workspace has no prompt records.
- Added regression coverage for reused promptless workspace launch with description-only prepared instructions.
- Hardened malformed `.pepito/bridge-state.json` handling so parse errors, non-object JSON, and missing status produce unknown/degraded diagnostics rather than live/healthy bridge state.
- Added `aborted` result-derived task state and dashboard projection coverage; aborted maps to the current error-safe terminal dashboard state.
- Added deterministic no-tmux/stale-runtime orchestrator assertions for blocked status, `manual_action_required=true`, degraded flags, and diagnostics; tightened generic launch status assertions.
- Updated `hermes-pi-workspaces` README and validation docs so verification commands are repo-root executable and cover both Hermes plugins plus vstack migration inventory.

### Validation Commands Run

| Command | Result |
| --- | --- |
| `python -m compileall -q hermes-plugins/hermes-pi-workspaces hermes-plugins/hermes-task-orchestrator` | Passed |
| `cd hermes-plugins/hermes-pi-workspaces && python verify_plugin.py` | Passed; `native_workspace_verification: ok` |
| `node scripts/verify-vstack-migration.mjs` | Passed; `vstack migration inventory OK` |

### Remaining Risks

- Real pi-bridge CLI/event/abort schema remains unconfirmed.
- Another fresh review is required before commit/push because this remains a large dirty implementation with multiple review-fix passes.

## Third Review-Fix Apply: sdd-apply-1781107908551-9ebf06cf3fc97f4a

### Scope

- Fixed latest third-pass fresh-review blockers only; no commit or push performed.
- Preserved OpenSpec artifacts and did not mutate `/home/bernat/personal/pepito-agent`.

### Fixes Completed

- Fixed canonical `projectKey` filtering in `pi_workspace_list` while preserving legacy `project_key` filtering.
- Allowed title-only task-orchestrator requests so provider/executor title fallback can prepare launch instructions.
- Stopped treating unverified tmux cwd evidence (`cwdStatus=unknown`) as active/running unless bridge separately verifies the session.
- Added diagnostics for tmux cwd resolution failures and marks those probes uninspectable.
- Tightened stale-runtime orchestrator verification to assert `blocked`, `manual_action_required=true`, `degraded=true`, and diagnostics.
- Added verification for canonical and legacy project filtering, title-only orchestrator validation, and unverified tmux evidence not becoming active/running.

### Validation Commands Run

| Command | Result |
| --- | --- |
| `python -m compileall -q hermes-plugins/hermes-pi-workspaces hermes-plugins/hermes-task-orchestrator` | Passed |
| `cd hermes-plugins/hermes-pi-workspaces && python verify_plugin.py` | Passed; `native_workspace_verification: ok` |
| `node scripts/verify-vstack-migration.mjs` | Passed; `vstack migration inventory OK` |

### Remaining Risks

- Real pi-bridge CLI/event/abort schema remains unconfirmed.
- Another fresh review is recommended before commit/push because this remains a large dirty implementation with multiple review-fix passes.

## Fourth Review-Fix Apply: sdd-apply-1781108461263-b61073c336889ffc

### Scope

- Fixed latest fourth-pass fresh-review blockers only; no commit or push performed.
- Preserved OpenSpec artifacts and did not mutate `/home/bernat/personal/pepito-agent`.

### Fixes Completed

- Stopped trusting `bridge.taskState` unless bridge status is `live` or otherwise verified.
- Added bridge diagnostics when a non-live bridge artifact carries `taskState`, and kept such snapshots degraded.
- Added regression coverage for unknown/stale/unavailable bridge statuses with running/thinking task states so dashboard never reports healthy running/thinking from unverified bridge evidence.
- Added dashboard action dispatch coverage for refresh, send, follow-up, steer, abort, attach, open, and clean, including prompt validation, legacy `task_id` wrapper mapping, payload forwarding, and `clean(confirm=true)` plumbing.

### Validation Commands Run

| Command | Result |
| --- | --- |
| `python -m compileall -q hermes-plugins/hermes-pi-workspaces hermes-plugins/hermes-task-orchestrator` | Passed |
| `cd hermes-plugins/hermes-pi-workspaces && python verify_plugin.py` | Passed; `native_workspace_verification: ok` |
| `node scripts/verify-vstack-migration.mjs` | Passed; `vstack migration inventory OK` |

### Remaining Risks

- Real pi-bridge CLI/event/abort schema remains unconfirmed.
- Another fresh review is recommended before commit/push because this remains a large dirty implementation with multiple review-fix passes.

## Fifth Review-Fix Apply: sdd-apply-1781108942226-2a9918b7f43de5c7

### Scope

- Fixed latest fifth-pass error-review blockers only; no commit or push performed.
- Preserved OpenSpec artifacts and did not mutate `/home/bernat/personal/pepito-agent`.

### Fixes Completed

- Stopped treating non-live/non-verified bridge `taskState=waiting` as a confident waiting state.
- Any bridge `taskState` from non-live/non-verified bridge status now resolves to unknown, except stale remains error-safe failed.
- Marked any bridge status other than `live` or `verified` as degraded, including arbitrary statuses such as `offline`.
- Added regression coverage for `unknown`, `stale`, `unavailable`, and `offline` bridge statuses with running/thinking/waiting task states, verifying dashboard does not show healthy running/thinking/waiting and diagnostics/degraded flags are present.

### Validation Commands Run

| Command | Result |
| --- | --- |
| `python -m compileall -q hermes-plugins/hermes-pi-workspaces hermes-plugins/hermes-task-orchestrator` | Passed |
| `cd hermes-plugins/hermes-pi-workspaces && python verify_plugin.py` | Passed; `native_workspace_verification: ok` |
| `node scripts/verify-vstack-migration.mjs` | Passed; `vstack migration inventory OK` |

### Remaining Risks

- Real pi-bridge CLI/event/abort schema remains unconfirmed.
- Another fresh review is recommended before commit/push because this remains a large dirty implementation with multiple review-fix passes.

## Sixth Review-Fix Apply: sdd-apply-1781109250820-2272a038be65cfba

### Scope

- Fixed latest sixth-pass error-review blocker only; no commit or push performed.
- Preserved OpenSpec artifacts and did not mutate `/home/bernat/personal/pepito-agent`.

### Fixes Completed

- Normalized bridge-state diagnostics to a list before appending bridge task-state diagnostics.
- Preserved invalid non-list bridge diagnostics values in a diagnostic entry instead of crashing.
- Added regression coverage for `.pepito/bridge-state.json` with `{"status":"offline","taskState":"waiting","diagnostics":"bad"}` so the snapshot remains degraded/unverified with diagnostics and never renders a confident waiting state.

### Validation Commands Run

| Command | Result |
| --- | --- |
| `python -m compileall -q hermes-plugins/hermes-pi-workspaces hermes-plugins/hermes-task-orchestrator` | Passed |
| `cd hermes-plugins/hermes-pi-workspaces && python verify_plugin.py` | Passed; `native_workspace_verification: ok` |
| `node scripts/verify-vstack-migration.mjs` | Passed; `vstack migration inventory OK` |
| `git diff --check` | Passed |

### Remaining Risks

- Real pi-bridge CLI/event/abort schema remains unconfirmed.
- Another fresh review is recommended before commit/push because this remains a large dirty implementation with multiple review-fix passes.

## Follow-up Apply: sdd-apply-1781111337296-7623da27600fa0ba

### Scope

- Implemented the missing Hermes Pi Workspaces dashboard/slash-compatible configuration surface.
- Preserved existing dirty Hermes workspaces implementation and OpenSpec artifacts; no commit or push performed.
- Did not mutate `/home/bernat/personal/pepito-agent`.

### Fixes Completed

- Added config persistence helpers for get/validate/set behavior using the shared `WorkspaceConfig` schema.
- Persisted canonical settings under `vstack.extensionManager.config["hermes-pi-workspaces"]` while preserving unrelated settings and JSON structure.
- Added `pi_workspace_config_get`, `pi_workspace_config_set`, and `pi_workspace_config_validate` tools and schemas for slash/dashboard-compatible configuration.
- Exposed effective config and config diagnostics through dashboard list/detail payloads.
- Updated `plugin.yaml` so `provides_tools` matches all registered tools, including dashboard and config tools.
- Updated README and validation docs with project/user scope configuration, `projectRoots`, `workspaceRoot`, `maxDiscoveryDepth`, dashboard/bridge/fallback settings, and repo discovery via `pepito.toml` `[project].key`.
- Added verification for config get/validate/set, invalid roots, user/project scoped persistence, preservation of unrelated settings, plugin.yaml/tool registration parity, and dashboard config exposure.

### Validation Commands Run

| Command | Result |
| --- | --- |
| `python -m compileall -q hermes-plugins/hermes-pi-workspaces hermes-plugins/hermes-task-orchestrator` | Passed |
| `cd hermes-plugins/hermes-pi-workspaces && python verify_plugin.py` | Passed; `native_workspace_verification: ok` |
| `node scripts/verify-vstack-migration.mjs` | Passed; `vstack migration inventory OK` |
| `git diff --check` | Passed |

### Remaining Risks

- Real pi-bridge CLI/event/abort schema remains unconfirmed.
- Fresh review is recommended before commit/push, focused on config persistence scope, schema/tool parity, dashboard config exposure, and preservation of unrelated settings.

## Config Surface Review-Fix Apply: sdd-apply-1781112084584-18c6cec70ac28312

### Scope

- Fixed fresh-review blockers for the Hermes Pi Workspaces config surface only; no commit or push performed.
- Preserved existing dirty Hermes workspaces implementation and OpenSpec artifacts.
- Did not mutate `/home/bernat/personal/pepito-agent`.

### Fixes Completed

- Changed `config_set` persistence to write only caller-provided normalized fields and merge them into the target scope's existing `hermes-pi-workspaces` settings.
- Prevented partial user/project writes from serializing unrelated scope/default/current-cwd values into the target settings document.
- Kept missing stored `projectRoots` viewable/repairable through `config_get`, dashboard/list paths, and diagnostics while preserving strict root validation for `config_validate` and discovery/create flows.
- Rejected malformed config payloads such as non-object `config`, string `dashboard`, array `bridge`, and non-object `fallback`.
- Added atomic JSON settings writes through temp-file plus `os.replace`, with regression coverage that failed replace preserves the original file.
- Expanded verification for partial user/project updates preserving existing workspaceRoot/projectRoots/bridge/dashboard/fallback values and unrelated plugin settings.

### Validation Commands Run

| Command | Result |
| --- | --- |
| `python -m compileall -q hermes-plugins/hermes-pi-workspaces hermes-plugins/hermes-task-orchestrator` | Passed |
| `cd hermes-plugins/hermes-pi-workspaces && python verify_plugin.py` | Passed; `native_workspace_verification: ok` |
| `node scripts/verify-vstack-migration.mjs` | Passed; `vstack migration inventory OK` |
| `git diff --check` | Passed |

### Remaining Risks

- Real pi-bridge CLI/event/abort schema remains unconfirmed.
- Fresh review is needed before commit/push, focused on partial config persistence, missing projectRoots repair behavior, malformed payload rejection, and atomic settings writes.

## Config Surface Second Review-Fix Apply: sdd-apply-1781112650741-a07c3767e1351cc4

### Scope

- Fixed latest config-surface fresh-review blockers only; no commit or push performed.
- Preserved existing dirty Hermes workspaces implementation and OpenSpec artifacts.
- Did not mutate `/home/bernat/personal/pepito-agent`.

### Fixes Completed

- Fixed legacy nested settings preservation by normalizing each plugin config alias independently, then deep-merging canonical fields with canonical key precedence at leaf level.
- Added diagnostics for non-object plugin config aliases and malformed persisted nested sections (`dashboard`, `bridge`, `fallback`, `compatibility`) while falling back to defaults for get/list repair paths.
- Added list response `configDiagnostics` so missing `projectRoots` repair diagnostics are visible through `pi_workspace_list`.
- Expanded tests for legacy nested settings plus partial canonical nested writes, unrelated top-level/plugin settings preservation for user and project partial writes, malformed persisted plugin/nested settings diagnostics, and full config surface assertions through config_get and dashboard list/detail.

### Validation Commands Run

| Command | Result |
| --- | --- |
| `python -m compileall -q hermes-plugins/hermes-pi-workspaces hermes-plugins/hermes-task-orchestrator` | Passed |
| `cd hermes-plugins/hermes-pi-workspaces && python verify_plugin.py` | Passed; `native_workspace_verification: ok` |
| `node scripts/verify-vstack-migration.mjs` | Passed; `vstack migration inventory OK` |
| `git diff --check` | Passed |

### Remaining Risks

- Real pi-bridge CLI/event/abort schema remains unconfirmed.
- Fresh review is needed before commit/push, focused on alias deep-merge semantics, persisted malformed-shape diagnostics, list/dashboard config diagnostics, and config surface coverage.

## Config Surface Test Review-Fix Apply: sdd-apply-1781113309330-25e35d8198ca6cf5

### Scope

- Test-only fix for latest config-surface test-review blockers; no functional changes were needed.
- Preserved existing dirty Hermes implementation and OpenSpec artifacts.
- Did not mutate `/home/bernat/personal/pepito-agent`.

### Test Coverage Strengthened

- Re-asserted unrelated user settings survive after partial user `pi_workspace_config_set`, including top-level settings and unrelated plugin config.
- Extended dashboard detail assertions to cover the full config surface: `workspaceRoot`, `projectRoots`, `maxDiscoveryDepth`, `bridge`, `fallback`, and `dashboard`.
- Added regression coverage for legacy alias-mapped nested keys (`workspaceDashboardEnabled`, `allow_tmux_fallback`, `workspaceBridgeEnabled`) combined with partial canonical nested writes, verifying legacy leaf preservation and canonical leaf overrides.

### Validation Commands Run

| Command | Result |
| --- | --- |
| `python -m compileall -q hermes-plugins/hermes-pi-workspaces hermes-plugins/hermes-task-orchestrator` | Passed |
| `cd hermes-plugins/hermes-pi-workspaces && python verify_plugin.py` | Passed; `native_workspace_verification: ok` |
| `node scripts/verify-vstack-migration.mjs` | Passed; `vstack migration inventory OK` |
| `git diff --check` | Passed |

### Remaining Risks

- Real pi-bridge CLI/event/abort schema remains unconfirmed.
- Fresh review is still needed before commit/push because this remains a large dirty implementation with review-fix history.

## Dashboard UI Integration Apply: sdd-apply-1781117928054-12ad4e52e5a81791

### Scope

- Added minimal Hermes dashboard plugin integration for `hermes-pi-workspaces`; no commit or push performed.
- Preserved existing dirty Hermes workspaces implementation and OpenSpec artifacts.
- Did not mutate `/home/bernat/personal/pepito-agent`.

### Fixes Completed

- Added `dashboard/manifest.json` so Hermes dashboard discovery can find a visible `Pi Workspaces` tab.
- Added plain JS dashboard bundle at `dashboard/dist/index.js` that registers `hermes-pi-workspaces` with `window.__HERMES_PLUGINS__`, shows effective config, state counts, workspace rows, refresh, diagnostics, and config validate/save controls.
- Added `dashboard/plugin_api.py` with FastAPI routes mounted under `/api/plugins/hermes-pi-workspaces/`, delegating to existing `dashboard_api.py` and `config_tools.py` services.
- Extended `verify_plugin.py` coverage for manifest parseability, bundle registration/API route references, plugin API import, and plugin API smoke calls against dashboard/config services.
- Updated README and validation docs with dashboard discovery, routes, and restart/rescan verification notes.

### Validation Commands Run

| Command | Result |
| --- | --- |
| `python -m compileall -q hermes-plugins/hermes-pi-workspaces hermes-plugins/hermes-task-orchestrator` | Passed |
| `cd hermes-plugins/hermes-pi-workspaces && python verify_plugin.py` | Passed; `native_workspace_verification: ok` |
| `node scripts/verify-vstack-migration.mjs` | Passed; `vstack migration inventory OK` |
| `git diff --check` | Passed |
| `hermes dashboard --status` | Passed; one dashboard process running on `127.0.0.1:9119` |
| `GET /api/dashboard/plugins` | Returned `hermes-achievements` and `kanban`; `hermes-pi-workspaces` not visible in current server cache until authorized rescan or dashboard restart |
| `GET /api/dashboard/plugins/rescan` | HTTP 401 without dashboard session token |

### Remaining Risks

- Current running dashboard process did not pick up the new manifest from cache; restart dashboard or use authenticated `/api/dashboard/plugins/rescan` to make the new tab appear.
- Real pi-bridge CLI/event/abort schema remains unconfirmed.
- Fresh review is needed before commit/push, focused on dashboard plugin conventions, backend route safety/import behavior, config save semantics, and visible UI behavior in a restarted/authenticated dashboard.

## Dashboard UI Review-Fix Apply: sdd-apply-1781118686202-70c1102e8358a403

### Scope

- Fixed only fresh-review blockers for the Hermes Pi Workspaces dashboard UI integration; no commit or push performed.
- Preserved existing dirty Hermes workspaces implementation and OpenSpec artifacts.
- Did not mutate `/home/bernat/personal/pepito-agent`.

### Fixes Completed

- Added visible per-workspace dashboard controls for refresh/detail/open/attach/stop/clean and prompt-based send/follow-up/steer. Controls use each item action capability map, disable unavailable actions, expose reasons/degraded markers, call `/actions/{taskRef}/{action}`, and refresh after completion.
- Added explicit config save scope UI with user/project selector, project `cwd` input, target settings path display, and scope/cwd propagation to validate/save requests.
- Made dashboard projections honor `dashboard.maxItems` and `dashboard.showInactive`.
- Hardened task id handling by adding slug validation and direct-child workspace-root checks in `workspace_manager`, plus dashboard route validation for task refs and actions.
- Added structured dashboard plugin API error normalization for expected workspace/config/value errors and safe unexpected-error payloads.
- Tightened config validation/persistence to reject unknown top-level and nested config fields.
- Updated dashboard JS fetch handling to surface `success:false` API errors/diagnostics instead of treating them as empty success.
- Restricted the dashboard FastAPI shim to `ImportError` and kept fake route decorators only for local verification without FastAPI.
- Expanded verification with Node VM bundle registration smoke, dashboard plugin route-list assertions, manifest/plugin parity, unsafe task-ref regressions, unknown config field regressions, structured route error checks, and dashboard maxItems/showInactive coverage.

### Validation Commands Run

| Command | Result |
| --- | --- |
| `python -m compileall -q hermes-plugins/hermes-pi-workspaces hermes-plugins/hermes-task-orchestrator` | Passed |
| `cd hermes-plugins/hermes-pi-workspaces && python verify_plugin.py` | Passed; `native_workspace_verification: ok` |
| `node --check hermes-plugins/hermes-pi-workspaces/dashboard/dist/index.js` | Passed |
| `node scripts/verify-vstack-migration.mjs` | Passed; `vstack migration inventory OK` |
| `git diff --check` | Passed |
| `hermes dashboard --status` | Passed; one dashboard process running on `127.0.0.1:9119` |
| `GET /api/dashboard/plugins` | Returned `hermes-achievements` and `kanban`; `hermes-pi-workspaces` still requires authenticated rescan or dashboard restart in the current server cache |

### Remaining Risks

- Running dashboard cache still needs restart or authenticated `/api/dashboard/plugins/rescan` before the new tab appears.
- Real pi-bridge CLI/event/abort schema remains unconfirmed.
- Fresh review is still needed before commit/push, focused on UI action behavior, config scope safety, route error envelopes, task-ref path hardening, and visible dashboard behavior after restart/rescan.

## Dashboard UI Follow-Up Review-Fix Apply: sdd-apply-1781119621852-9b559f7fc6370f89

### Scope

- Fixed only latest fresh-review blockers for Hermes Pi Workspaces dashboard UI integration; no commit or push performed.
- Preserved existing dirty Hermes workspaces implementation and OpenSpec artifacts.
- Did not mutate `/home/bernat/personal/pepito-agent`.

### Fixes Completed

- Reworked dashboard workspace controls to render from each item action/capability map rather than hard-coded lists. Unavailable actions, including `abort`, remain visible as disabled controls with reason/degraded markers.
- Kept prompt-required send/follow-up/steer controls wired to prompt payloads and action routes.
- Made dashboard status/list and config requests use the same selected scope/cwd query so project-scoped dashboard settings drive both visible config and list filtering.
- Removed automatic default user-scope selection in the UI. Validate/save now require deliberate user/project selection; project scope requires `cwd`.
- Fixed config parsing so envelope-only keys (`scope`, `cwd`, `dryRun`) are ignored only for flat args, not inside an explicit `config` object.
- Required explicit service-side scope for config validate/save and project `cwd` for project-scope writes. Config validate now returns `settingsPath`, `scope`, and storage `format`.
- Added dashboard plugin API logging for unexpected errors with correlation IDs while preserving structured client payloads for expected ValueError/WorkspaceError cases.
- Expanded verification for manifest/plugin name parity, reserved config-key rejection, explicit scope/cwd requirements, and updated dashboard bundle behavior.

### Validation Commands Run

| Command | Result |
| --- | --- |
| `python -m compileall -q hermes-plugins/hermes-pi-workspaces hermes-plugins/hermes-task-orchestrator` | Passed |
| `cd hermes-plugins/hermes-pi-workspaces && python verify_plugin.py` | Passed; `native_workspace_verification: ok` |
| `node --check hermes-plugins/hermes-pi-workspaces/dashboard/dist/index.js` | Passed |
| `node scripts/verify-vstack-migration.mjs` | Passed; `vstack migration inventory OK` |
| `git diff --check` | Passed |
| `hermes dashboard --status` | Passed; one dashboard process running on `127.0.0.1:9119` |
| `GET /api/dashboard/plugins` | Returned `hermes-achievements` and `kanban`; current running dashboard cache still needs authenticated rescan or restart to show `hermes-pi-workspaces` |

### Remaining Risks

- Running dashboard cache still needs restart or authenticated `/api/dashboard/plugins/rescan` before the tab appears.
- Real pi-bridge CLI/event/abort schema remains unconfirmed.
- Fresh review is still needed before commit/push, focused on capability-map action rendering, explicit config scope safety, reserved-key validation, API error logging/envelopes, and visible dashboard behavior after restart/rescan.

## Dashboard UI Cwd/Rendering Follow-Up Review-Fix Apply: sdd-apply-1781120452950-5a044b18dc6327e7

### Scope

- Fixed only latest fresh-review blockers for Hermes Pi Workspaces dashboard UI integration; no commit or push performed.
- Preserved existing dirty Hermes workspaces implementation and OpenSpec artifacts.
- Did not mutate `/home/bernat/personal/pepito-agent`.

### Fixes Completed

- Fixed project-scoped workspace actions to include the selected `scope` and `cwd` in every action request body so actions resolve the same project config/workspaceRoot as dashboard list/config views.
- Added Node VM render smoke coverage for `dashboard/dist/index.js`, including available, unavailable, degraded, and prompt-required action controls; verifies disabled reasons/titles, degraded labels, prompt input, and action body scope/cwd propagation.
- Tightened dashboard plugin API error classification so only known config/workspace validation failures are expected. Unexpected `ValueError` and other internals now log stack traces with operation/task context and return safe correlation-id payloads.
- Hardened workspace creation taskRef handling so explicit task ids are validated before any normalization. Path-like refs such as `/tmp`, `tmp/`, `/tmp/`, `a\\b`, `.`, `..`, and `../x` are rejected.
- Added regression coverage for project-scoped list/action using the same `cwd`/workspaceRoot, unexpected ValueError correlation, and invalid create task ids.
- Updated validation docs and README wording for action cwd propagation and render-smoke coverage.

### Validation Commands Run

| Command | Result |
| --- | --- |
| `python -m compileall -q hermes-plugins/hermes-pi-workspaces hermes-plugins/hermes-task-orchestrator` | Passed |
| `cd hermes-plugins/hermes-pi-workspaces && python verify_plugin.py` | Passed; `native_workspace_verification: ok`; expected unexpected-error probe logged stack/correlation evidence |
| `node --check hermes-plugins/hermes-pi-workspaces/dashboard/dist/index.js` | Passed |
| `node scripts/verify-vstack-migration.mjs` | Passed; `vstack migration inventory OK` |
| `git diff --check` | Passed |
| `hermes dashboard --status` | Passed; one dashboard process running on `127.0.0.1:9119` |
| `GET /api/dashboard/plugins` | Returned `hermes-achievements` and `kanban`; current running dashboard cache still needs authenticated rescan or restart to show `hermes-pi-workspaces` |

### Remaining Risks

- Running dashboard cache still needs restart or authenticated `/api/dashboard/plugins/rescan` before the tab appears.
- Real pi-bridge CLI/event/abort schema remains unconfirmed.
- Fresh review is still needed before commit/push, focused on project-scoped action cwd propagation, rendered capability-map controls, unexpected-error logging/correlation, and explicit taskRef rejection.

## Dashboard Config Error Handling Final Review-Fix Apply: sdd-apply-1781121107694-791123d6208e31b4

### Scope

- Fixed only the final error-review blocker for dashboard/config error handling; no commit or push performed.
- Preserved existing dirty Hermes workspaces implementation and OpenSpec artifacts.
- Did not mutate `/home/bernat/personal/pepito-agent`.

### Fixes Completed

- Changed `config_tools.py` so `config_validate` and `config_set` return `invalid-config` only for known config/input validation `ValueError` messages.
- Unexpected `RuntimeError` and unexpected `ValueError` now propagate out of `config_tools.py` instead of being mislabeled as user validation.
- Route-level `plugin_api._safe_call` now receives those unexpected config failures and produces logged unexpected-error envelopes with correlation IDs.
- Added direct regression coverage proving `config_tools.config_validate` / `config_tools.config_set` propagate unexpected exceptions.
- Added route wrapper regression coverage proving unexpected config validate/set backend failures become `unexpected-error` payloads with correlation IDs and do not leak raw internal messages.

### Validation Commands Run

| Command | Result |
| --- | --- |
| `python -m compileall -q hermes-plugins/hermes-pi-workspaces hermes-plugins/hermes-task-orchestrator` | Passed |
| `cd hermes-plugins/hermes-pi-workspaces && python verify_plugin.py` | Passed; `native_workspace_verification: ok`; expected unexpected-error probes logged stack/correlation evidence |
| `node --check hermes-plugins/hermes-pi-workspaces/dashboard/dist/index.js` | Passed |
| `node scripts/verify-vstack-migration.mjs` | Passed; `vstack migration inventory OK` |
| `git diff --check` | Passed |
| `hermes dashboard --status` | Passed; one dashboard process running on `127.0.0.1:9119` |

### Remaining Risks

- Running dashboard cache still needs restart or authenticated `/api/dashboard/plugins/rescan` before the tab appears.
- Real pi-bridge CLI/event/abort schema remains unconfirmed.
- Fresh review is still recommended before commit/push, focused on final config error classification and route-level unexpected-error correlation.

## Config Numeric Validation Final-Final Review-Fix Apply: sdd-apply-1781121533906-eb767eaed68f2893

### Scope

- Fixed only the latest error-review blocker for config numeric validation; no commit or push performed.
- Preserved existing dirty Hermes workspaces implementation and OpenSpec artifacts.
- Did not mutate `/home/bernat/personal/pepito-agent`.

### Fixes Completed

- Classified `WorkspaceConfig.validate` numeric user-input failures as expected invalid config, including `commandTimeoutMs must be positive` and `maxDiscoveryDepth must be non-negative`.
- Added the remaining `WorkspaceConfig.validate` user-input messages to config error classifiers: missing workspaceRoot and missing projectRoots when required.
- Validated canonical config payloads before persistence in `persist_config`, so invalid numeric values cannot be written before `resolve_config` fails.
- Preserved unexpected internal RuntimeError/ValueError propagation from `config_tools` to route-level unexpected-error correlation.
- Added regressions proving `config_validate` returns `invalid-config` for `maxDiscoveryDepth:-1`, `commandTimeoutMs:0`, and negative commandTimeoutMs.
- Added regressions proving route config validate returns `invalid-config` rather than `unexpected-error` for numeric validation.
- Added regressions proving invalid numeric config_set returns invalid-config and leaves the settings file unchanged.

### Validation Commands Run

| Command | Result |
| --- | --- |
| `python -m compileall -q hermes-plugins/hermes-pi-workspaces hermes-plugins/hermes-task-orchestrator` | Passed |
| `cd hermes-plugins/hermes-pi-workspaces && python verify_plugin.py` | Passed; `native_workspace_verification: ok`; expected unexpected-error probes logged stack/correlation evidence |
| `node --check hermes-plugins/hermes-pi-workspaces/dashboard/dist/index.js` | Passed |
| `node scripts/verify-vstack-migration.mjs` | Passed; `vstack migration inventory OK` |
| `git diff --check` | Passed |
| `hermes dashboard --status` | Passed; one dashboard process running on `127.0.0.1:9119` |

### Remaining Risks

- Running dashboard cache still needs restart or authenticated `/api/dashboard/plugins/rescan` before the tab appears.
- Real pi-bridge CLI/event/abort schema remains unconfirmed.
- Fresh review is still recommended before commit/push, focused on numeric validation classification and no-write-before-validate behavior.
