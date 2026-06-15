# Implementation Tasks: Hermes Workspaces

## Review Workload Forecast

| Field | Value |
|-------|-------|
| Estimated changed lines | ~1,200-1,800 additions/deletions total if implemented as one change |
| Estimated files touched | ~18-24 files |
| Areas touched | `hermes-plugins/hermes-pi-workspaces/`, `hermes-plugins/hermes-task-orchestrator/`, `README.md`, `vstack.toml` if catalog metadata changes, reference-only checks under `pi-extensions/pepito-workspaces/` and `pi-extensions/pi-agents-tmux/` |
| 400-line budget risk | High |
| Oversized change risk | Yes |
| Suggested split | Work unit 1: shared config + metadata/history foundation -> Work unit 2: runtime state + transport/control semantics -> Work unit 3: dashboard projection/API/actions -> Work unit 4: task-orchestrator adapters + migration docs |
| Delivery strategy | ask-to-reduce-scope |

Decision needed before apply: Yes
Oversized change risk: Yes
400-line budget risk: High

Implementation should not start as one monolithic apply. Ask the user to approve one work unit, or grant a size exception, before `sdd-apply`.

## Task Assumptions and Open Questions to Carry

- Canonical Hermes config persistence path is not settled; implement a single loader seam in `hermes-plugins/hermes-pi-workspaces/config.py` and keep persistence paths configurable until approved.
- Exact pi-bridge event and abort schema is not settled; model unsupported events as `unknown`, `waiting`, or unavailable capability rather than inventing success.
- Tmux `send-keys` fallback requires explicit config enablement and cwd verification before use.
- Compatibility window length is unspecified; expose it as configuration and documentation placeholder, not a hard-coded product promise.
- Orphan/external tmux adoption policy is unresolved; display as legacy/external/unverified unless a later decision approves adoption.
- Do not mutate `/home/bernat/personal/pepito-agent`; use `pi-extensions/pepito-workspaces/` and `pi-extensions/pi-agents-tmux/` as read-only references.

## Requirement Map

| ID | Spec requirement |
|----|------------------|
| R1 | Ownership Boundary |
| R2 | Shared Configuration Schema |
| R3 | Configuration Persistence |
| R4 | Dashboard Workspace Coverage |
| R5 | Task State Coverage |
| R6 | Workspace, Session, and Task State Machines |
| R7 | Interaction Availability Semantics |
| R8 | Delegation Lifecycle |
| R9 | Messaging and Transport Preference |
| R10 | Fallback Transport Semantics |
| R11 | Observability and History |
| R12 | Migration and Deprecation |
| R13 | Validation and Verification |
| R14 | Reliability |
| R15 | Idempotence |
| R16 | Degraded Mode Clarity |
| R17 | User Safety |
| R18 | Portability |
| R19 | Compatibility |

## Work Unit 1: Shared Config, Metadata, and History Foundation

Goal: establish one Hermes-owned configuration and durable artifact layer used by slash/tool inputs and future dashboard settings.

### RED

- [x] Add failing coverage in `hermes-plugins/hermes-pi-workspaces/verify_plugin.py` for shared config resolution: explicit args override dashboard/project/user/default config, source diagnostics are returned, and compatible legacy keys are recognized. Covers R2, R3, R13, R19.
- [x] Add failing coverage in `hermes-plugins/hermes-pi-workspaces/verify_plugin.py` for idempotent prompt/control/history artifacts under `<workspace_root>/<task_id>/.pepito/`. Covers R8, R11, R15.

### GREEN

- [x] Create `hermes-plugins/hermes-pi-workspaces/config.py` with `WorkspaceConfig`, nested dashboard/bridge/fallback/compatibility settings, validation, defaults, legacy key mapping, and source diagnostics. Covers R2, R3, R14, R18, R19.
- [x] Update `hermes-plugins/hermes-pi-workspaces/workspace_manager.py` so `load_settings()` delegates to `config.py` while preserving current compatible behavior and `.pepito-workspace.yaml` shape. Covers R2, R3, R8, R15, R19.
- [x] Extend durable artifact helpers in `hermes-plugins/hermes-pi-workspaces/workspace_manager.py` for control/history/result references without treating dashboard projections as authoritative state. Covers R6, R11, R14, R16.
- [x] Update `hermes-plugins/hermes-pi-workspaces/schemas.py` and `hermes-plugins/hermes-pi-workspaces/tools.py` so existing tool/slash inputs use canonical field names and expose source diagnostics where useful. Covers R2, R3, R8.

### TRIANGULATE

- [x] Add cases in `hermes-plugins/hermes-pi-workspaces/verify_plugin.py` for legacy Pi/vstack-style keys, missing config files, invalid roots, and command timeout handling. Covers R3, R13, R14, R18, R19.

### REFACTOR

- [x] Keep config parsing out of `workspace_manager.py` except for backward-compatible wrapper calls; document new boundaries in `hermes-plugins/hermes-pi-workspaces/README.md`. Covers R1, R2, R12.

Validation:

```bash
cd hermes-plugins/hermes-pi-workspaces
python -m py_compile __init__.py schemas.py tools.py workspace_manager.py config.py verify_plugin.py
python verify_plugin.py
python -m compileall -q .
```

## Work Unit 2: Runtime State, Transport, and Control Semantics

Goal: add Hermes-owned runtime truth, pi-bridge-first delivery, explicit degraded fallback, and safe control availability.

### RED

- [x] Add failing runtime/control scenarios in `hermes-plugins/hermes-pi-workspaces/verify_plugin.py` for live bridge, missing bridge, cwd-mismatched tmux fallback refusal, manual-action-required fallback, and unsupported abort. Covers R5, R7, R9, R10, R13, R17.
- [x] Add failing state machine cases in `hermes-plugins/hermes-pi-workspaces/verify_plugin.py` for workspace/session/task transitions, including `unknown` when evidence is insufficient. Covers R4, R5, R6, R16.

### GREEN

- [x] Create `hermes-plugins/hermes-pi-workspaces/runtime_state.py` with `WorkspaceRuntimeSnapshot` builder that reads `.pepito-workspace.yaml`, tmux liveness/cwd, pi-bridge state when available, result artifacts, and control/history evidence. Covers R4, R5, R6, R11, R14, R18.
- [x] Create `hermes-plugins/hermes-pi-workspaces/transports.py` with `TransportAdapter`, `PiBridgeTransport`, `TmuxFallbackTransport`, and artifact/manual fallback outcomes. Covers R9, R10, R14, R16, R18.
- [x] Create `hermes-plugins/hermes-pi-workspaces/controls.py` with `WorkspaceControlService` for send, follow-up, steer, abort, stop, attach, open, and clean capability checks and action results. Covers R7, R8, R9, R10, R15, R17.
- [x] Update `hermes-plugins/hermes-pi-workspaces/workspace_manager.py` to call the new runtime/control modules for state, prompt, stop, and clean behavior while preserving existing public tool names. Covers R7, R8, R11, R14, R15.
- [x] Update `hermes-plugins/hermes-pi-workspaces/schemas.py` and `hermes-plugins/hermes-pi-workspaces/tools.py` with abort/capability-related inputs only where supported by the spec; keep destructive stop separate from semantic abort. Covers R7, R9, R10, R17.

### TRIANGULATE

- [x] Add verification cases for successful bridge delivery, bridge unavailable, degraded tmux fallback, no safe fallback, stale tmux session, and failed delivery diagnostics. Covers R9, R10, R11, R13, R16.

### REFACTOR

- [x] Ensure tmux inspection is only liveness/cwd evidence and never becomes semantic Pi task truth in `runtime_state.py` and `transports.py`. Covers R5, R6, R9, R16.

Validation:

```bash
cd hermes-plugins/hermes-pi-workspaces
python -m py_compile __init__.py schemas.py tools.py workspace_manager.py config.py runtime_state.py transports.py controls.py verify_plugin.py
python verify_plugin.py
python -m compileall -q .
```

## Work Unit 3: Dashboard Projection and Action API

Goal: expose active/inactive/running/thinking/waiting/error dashboard state and dashboard actions through Hermes-owned APIs.

### RED

- [x] Add failing projection tests in `hermes-plugins/hermes-pi-workspaces/verify_plugin.py` for active workspace, inactive metadata-only workspace, stale runtime, running/thinking/waiting/error task states, and unavailable action reasons. Covers R4, R5, R6, R7, R13, R16.
- [x] Add failing dashboard action tests in `hermes-plugins/hermes-pi-workspaces/verify_plugin.py` for list, detail, refresh, capabilities, send, follow-up, steer, abort, attach, open, and clean. Covers R7, R8, R11, R17.

### GREEN

- [x] Create `hermes-plugins/hermes-pi-workspaces/dashboard_model.py` to convert `WorkspaceRuntimeSnapshot` records into dashboard items with state reason, degraded markers, refreshedAt, diagnostics, and action availability. Covers R4, R5, R6, R7, R11, R16.
- [x] Create `hermes-plugins/hermes-pi-workspaces/dashboard_api.py` with list/detail/refresh/capabilities/action handlers that call `WorkspaceControlService` and `WorkspaceManager` only. Covers R4, R7, R8, R11, R14, R17.
- [x] Update `hermes-plugins/hermes-pi-workspaces/tools.py` and `hermes-plugins/hermes-pi-workspaces/schemas.py` to expose dashboard-compatible tool entry points or extend existing tools without creating a parallel schema. Covers R2, R4, R7.
- [x] Update `hermes-plugins/hermes-pi-workspaces/README.md` with dashboard states, action availability, degraded modes, and manual-action-required semantics. Covers R1, R4, R5, R7, R10, R16.

### TRIANGULATE

- [x] Add mixed workspace list coverage in `hermes-plugins/hermes-pi-workspaces/verify_plugin.py` for Hermes-owned, legacy-compatible, stale, and failed records. Covers R4, R12, R13, R19.

### REFACTOR

- [x] Keep dashboard projections read-only and rebuildable; do not persist dashboard state as durable truth in `dashboard_model.py` or `dashboard_api.py`. Covers R6, R11, R14, R16.

Validation:

```bash
cd hermes-plugins/hermes-pi-workspaces
python -m py_compile __init__.py schemas.py tools.py workspace_manager.py config.py runtime_state.py transports.py controls.py dashboard_model.py dashboard_api.py verify_plugin.py
python verify_plugin.py
python -m compileall -q .
```

## Work Unit 4: Task-Orchestrator Integration and Migration Documentation

Goal: wire `hermes-task-orchestrator` to the Hermes-owned workspace/control plane and document Pi extension deprecation/compatibility.

### RED

- [x] Add failing adapter coverage in `hermes-plugins/hermes-task-orchestrator/` for `workspace_providers/pi_workspaces.py` preparing a Hermes workspace and `executors/pi.py` launching/attaching via Hermes runtime results instead of returning unavailable-provider/unavailable-executor. Covers R8, R13, R15.
- [x] Add failing migration compatibility coverage in `hermes-plugins/hermes-pi-workspaces/verify_plugin.py` for compatible legacy metadata and clear incompatibility diagnostics. Covers R12, R19.

### GREEN

- [x] Create `hermes-plugins/hermes-pi-workspaces/compatibility.py` with legacy metadata/settings readers and deprecation diagnostics scoped to the migration window. Covers R1, R3, R12, R19.
- [x] Update `hermes-plugins/hermes-task-orchestrator/workspace_providers/pi_workspaces.py` to call Hermes workspace preparation APIs and return workspace id/path/branch/prompt artifact with structured errors. Covers R8, R14, R15.
- [x] Update `hermes-plugins/hermes-task-orchestrator/executors/pi.py` to launch or attach Pi through Hermes runtime/control APIs and return normalized executor status. Covers R8, R9, R14, R15.
- [x] Update `hermes-plugins/hermes-task-orchestrator/contracts.py` and `hermes-plugins/hermes-task-orchestrator/README.md` if response fields or status mappings need extension for degraded/manual/error states. Covers R8, R10, R16.
- [x] Update `hermes-plugins/hermes-pi-workspaces/README.md`, `hermes-plugins/hermes-pi-workspaces/docs/validation.md`, root `README.md`, and `vstack.toml` only if needed to state Hermes ownership and Pi extension deprecation/reference compatibility. Covers R1, R12.
- [x] Inspect `pi-extensions/pepito-workspaces/` and `pi-extensions/pi-agents-tmux/` as concrete reference targets for state/task behavior, but do not mutate them unless the approved task explicitly requires catalog deprecation copy. Covers R1, R9, R12.

### TRIANGULATE

- [x] Add orchestrator smoke coverage for repeated compatible requests, provider reuse, executor unavailable/degraded handling, and preserved structured errors. Covers R8, R13, R14, R15, R16.

### REFACTOR

- [x] Keep `hermes-task-orchestrator` integration through provider/executor seams; do not make the orchestrator own worktree, tmux, bridge, or dashboard internals. Covers R1, R8, R14.

Validation:

```bash
python -m compileall -q hermes-plugins/hermes-pi-workspaces hermes-plugins/hermes-task-orchestrator
cd hermes-plugins/hermes-pi-workspaces && python verify_plugin.py
node scripts/verify-vstack-migration.mjs
```

## Acceptance Mapping

| Work unit | Requirements/scenarios covered |
|-----------|--------------------------------|
| WU1 Shared config/foundation | R1 ownership docs, R2 shared schema, R3 persistence/legacy keys, R8 lifecycle artifacts, R11 history, R13 config/idempotence verification, R14 reliability, R15 idempotence, R18 portability, R19 compatibility |
| WU2 Runtime/transport/controls | R4 stale/live coverage, R5 task states, R6 state machines, R7 action availability, R8 delegation controls, R9 bridge preference, R10 fallback semantics, R11 transport evidence, R13 degraded/failed verification, R14 fail-open/fail-closed behavior, R16 degraded clarity, R17 abort/stop safety, R18 missing tmux/bridge portability |
| WU3 Dashboard API/model | R2 same schema for dashboard/tool surfaces, R4 active/inactive display, R5 running/thinking/waiting/error states, R6 deterministic projections, R7 list/detail/refresh/capabilities/action semantics, R10 degraded markers, R11 diagnostics/history, R13 dashboard verification, R16 unknown/unverified clarity, R17 clean/action guards |
| WU4 Orchestrator/migration | R1 Hermes ownership/deprecation, R8 delegation lifecycle through provider/executor, R9 bridge-first launch/control integration, R10 degraded/manual propagation, R12 migration/rollback docs, R13 idempotence/migration validation, R14 structured errors, R15 replay safety, R16 degraded/manual status mapping, R19 legacy metadata compatibility |

## Overall Validation Plan

Run after each approved work unit, scoped to touched files:

```bash
python -m compileall -q hermes-plugins/hermes-pi-workspaces hermes-plugins/hermes-task-orchestrator
cd hermes-plugins/hermes-pi-workspaces && python verify_plugin.py
```

Run after documentation/catalog or migration-related edits:

```bash
node scripts/verify-vstack-migration.mjs
```

Manual verification targets for the final integrated change:

- Hermes dashboard/API can list one live workspace and one inactive metadata-only workspace with distinct states.
- Bridge delivery returns acknowledged/sent correlation metadata when available.
- Bridge-unavailable fallback returns degraded or manual-action-required and never bridge-confirmed.
- Replayed delegation request reuses the workspace/task identity and does not duplicate worktrees or prompt records.
- Abort on unverifiable session is refused or clearly degraded; it is not treated as tmux kill unless a separate destructive stop policy is explicitly confirmed.

## Risks

- Full implementation spans multiple modules and likely exceeds review budget unless split.
- pi-bridge schemas and abort semantics remain uncertain and may require a follow-up decision before enabling abort.
- Tmux fallback can be unsafe without cwd verification and explicit config.
- Dashboard state can drift if implementations persist projections rather than rebuilding from durable metadata and live probes.
- Compatibility behavior may expose legacy records that cannot be safely controlled; show these as unverified/manual-action-required.

## Next Recommended

Pause before `sdd-apply`. Ask the user to approve Work Unit 1 first, choose a different focused unit, or explicitly grant a size exception for a larger apply.
