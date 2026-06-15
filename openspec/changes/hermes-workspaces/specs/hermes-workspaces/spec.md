# Hermes Workspaces Specification

## Purpose

Hermes owns Pi workspace orchestration for delegation, tracking, dashboard interaction, and tmux-backed Pi agent sessions. Pi workspace extensions remain reference, compatibility, or fallback surfaces and are no longer the primary orchestration owner.

## Requirements

### Requirement: Ownership Boundary

The system MUST document Hermes as the product and architecture owner for configuring, launching, tracking, displaying, and interacting with Pi agents running in tmux-backed workspaces. The system MUST document Pi workspace extension responsibility as deprecated, reference, compatibility, or fallback only.

#### Scenario: Ownership is clear

- GIVEN a user reads Hermes workspace documentation or design artifacts
- WHEN they look for the component that owns Pi workspace orchestration
- THEN Hermes is identified as the primary owner
- AND Pi workspace extension ownership is described as deprecated or compatibility-only

#### Scenario: Reference dependency is allowed

- GIVEN Hermes needs behavior that exists in Pi workspace extension code or documentation
- WHEN the behavior is reused or described
- THEN the Pi extension is treated as reference or compatibility evidence
- AND the primary runtime surface remains Hermes-owned

### Requirement: Shared Configuration Schema

The system MUST define one shared Hermes workspace configuration schema used by slash command input and dashboard settings. The schema MUST cover workspace root, project roots, repository selection, reuse policy, tmux enablement, Pi launch behavior, Pi executable, dashboard behavior, bridge enablement, bridge discovery timeout, bridge binary or extension overrides, command timeout, and discovery depth. The schema MUST define precedence between explicit slash command input, dashboard settings, project-local configuration, user-level configuration, and defaults.

#### Scenario: Slash command and dashboard use the same option

- GIVEN a workspace setting is configurable from the slash command and the dashboard
- WHEN both surfaces describe or persist that setting
- THEN both surfaces use the same canonical field name, type, default, validation rule, and meaning

#### Scenario: Configuration precedence is deterministic

- GIVEN the same configuration value appears in slash command input and persisted dashboard settings
- WHEN Hermes resolves the effective workspace configuration
- THEN the slash command value wins for that request
- AND the resolved value records enough source information for user-facing diagnostics

### Requirement: Configuration Persistence

The system MUST persist dashboard workspace settings through the same shared schema used by slash command input. The system MUST preserve existing compatible Pi/vstack-style setting keys during the migration window when they map unambiguously to the Hermes schema.

#### Scenario: Dashboard setting survives restart

- GIVEN a user changes a Hermes workspace dashboard setting
- WHEN Hermes restarts
- THEN the setting is restored through the shared schema
- AND subsequent slash command help reflects the same configured default when applicable

#### Scenario: Compatible legacy setting is recognized

- GIVEN a user has an existing compatible Pi workspace setting
- WHEN Hermes resolves workspace configuration during the compatibility window
- THEN Hermes applies the mapped setting
- AND Hermes records that the value came from a compatibility key

### Requirement: Dashboard Workspace Coverage

The dashboard MUST display active and inactive Hermes-owned workspaces. Each workspace entry MUST show enough state to distinguish ready workspaces, missing or stale runtime sessions, failed workspaces, and workspaces requiring manual action.

#### Scenario: Active and inactive workspaces are visible

- GIVEN workspace metadata exists for one workspace with a live tmux session and one workspace without a live tmux session
- WHEN the dashboard refreshes
- THEN both workspaces are represented
- AND the live workspace is distinguishable from the inactive workspace

#### Scenario: Stale runtime is visible

- GIVEN workspace metadata references a tmux session that no longer exists
- WHEN the dashboard refreshes runtime state
- THEN the workspace is marked stale, missing, or otherwise requiring attention
- AND the dashboard exposes a diagnostic or fallback action

### Requirement: Task State Coverage

The dashboard MUST model Pi task states as running, thinking, waiting, error, and terminal outcomes when those states are observable. The dashboard MUST preserve an explicit unknown or unverified state when Hermes cannot prove the current task state.

#### Scenario: Running task is shown

- GIVEN Hermes observes a Pi-backed task that has started and has no terminal result
- WHEN the dashboard renders the task
- THEN the task is shown as running or thinking according to the best available Pi state signal

#### Scenario: Waiting task is shown

- GIVEN Hermes observes that a Pi session is live but waiting for user input, completion, rate-limit recovery, manual delivery, or an acknowledgement
- WHEN the dashboard renders the task
- THEN the task is shown as waiting
- AND the reason is available in detail or diagnostics

#### Scenario: Error task is shown

- GIVEN Hermes observes a failed launch, stale bridge, failed delivery, stale pane cwd, or terminal task failure
- WHEN the dashboard renders the task
- THEN the task is shown as error
- AND the dashboard exposes the diagnostic source

### Requirement: Workspace, Session, and Task State Machines

The system MUST define separate state machines for workspace, session, and task lifecycle. Workspace states MUST include planned or draft, ready, failed, rolled back or cleaned, and unknown for unverifiable legacy records. Session states MUST include inactive, launching, active, stale, stopped, error, and unknown. Task states MUST include queued, running, thinking, waiting, completed, blocked, failed, aborted, and unknown. State transitions MUST be deterministic from Hermes-observed events, metadata, bridge signals, tmux liveness, and terminal result artifacts.

#### Scenario: Workspace state transition is deterministic

- GIVEN Hermes creates or reuses a workspace successfully
- WHEN metadata is written and required worktrees exist
- THEN the workspace state becomes ready

#### Scenario: Session state transition is deterministic

- GIVEN a workspace has a recorded tmux session
- WHEN Hermes verifies the session is live and matches the expected workspace context
- THEN the session state becomes active
- WHEN Hermes cannot find the recorded tmux session
- THEN the session state becomes stale or stopped according to the recorded stop intent

#### Scenario: Task state transition is deterministic

- GIVEN Hermes receives a task queued event, task started event, task completion event, or task failure event from Pi bridge-compatible telemetry
- WHEN the dashboard model refreshes
- THEN the corresponding task moves to queued, running, completed, blocked, or failed
- AND unsupported or missing events leave the task in unknown or waiting rather than fabricating progress

### Requirement: Interaction Availability Semantics

The system MUST define when send, follow-up, steer, abort, attach, refresh, and inspect interactions are available. Availability MUST be derived from workspace state, session state, task state, transport capability, and safety constraints. Unavailable interactions MUST expose a user-facing reason.

#### Scenario: Follow-up is available for a live session

- GIVEN a workspace is ready and its Pi session is active
- WHEN the bridge or approved fallback transport can accept input
- THEN send or follow-up is available
- AND the dashboard identifies the selected delivery mode

#### Scenario: Steer is unavailable without task support

- GIVEN a workspace has no active task or the transport cannot distinguish steer from follow-up
- WHEN the user requests steer
- THEN Hermes refuses or degrades according to documented semantics
- AND the dashboard explains that steer is unavailable or degraded

#### Scenario: Abort is guarded

- GIVEN a task is running or waiting
- WHEN the user requests abort
- THEN Hermes performs only the documented abort behavior for the available transport
- AND destructive or session-killing behavior requires an explicit user-visible confirmation or policy

### Requirement: Delegation Lifecycle

The system MUST define the Hermes-owned lifecycle for delegating work to a Pi agent: configure request, create or reuse workspace, prepare prompt artifact, launch or reuse tmux session, deliver initial task, track execution, accept interactions, record result, and clean or stop when requested. The lifecycle MUST be idempotent for repeated requests with the same task identity and compatible configuration.

#### Scenario: Delegation launches in a prepared workspace

- GIVEN a valid Hermes workspace delegation request
- WHEN Hermes starts delegation
- THEN Hermes creates or reuses the workspace before launching or reusing the Pi session
- AND the initial task is associated with the Hermes task identity

#### Scenario: Repeated request is idempotent

- GIVEN a workspace already exists for a task identity
- WHEN Hermes receives the same compatible delegation request again
- THEN Hermes reuses the existing workspace and session when allowed
- AND Hermes does not create duplicate branches, worktrees, or task identities

### Requirement: Messaging and Transport Preference

The system MUST prefer pi-bridge-compatible delivery for initial prompts, send, follow-up, steer, and supported abort interactions. Bridge delivery MUST expose accepted, delivered or sent, waiting-confirmation, failed, and unavailable outcomes without treating unconfirmed fallback delivery as equivalent to bridge acknowledgement.

#### Scenario: Bridge delivery succeeds

- GIVEN a live Pi session has an available pi-bridge target
- WHEN Hermes sends a follow-up
- THEN Hermes uses the bridge transport
- AND records an acknowledged or sent delivery outcome with correlation metadata

#### Scenario: Bridge delivery is unavailable

- GIVEN no live bridge target is available for a workspace session
- WHEN Hermes sends a prompt
- THEN Hermes marks bridge delivery unavailable or failed
- AND Hermes evaluates only documented fallback behavior

### Requirement: Fallback Transport Semantics

The system MUST define an approved degraded fallback transport for cases where pi-bridge is unavailable. Fallback delivery MUST be explicitly observable as degraded, MUST record whether delivery is confirmed or unconfirmed, and MUST provide manual recovery instructions when no safe automated fallback exists.

#### Scenario: Fallback delivery is degraded

- GIVEN pi-bridge delivery is unavailable and a configured fallback is allowed
- WHEN Hermes sends a follow-up through fallback
- THEN the dashboard and history mark the delivery as degraded
- AND the prompt is not reported as bridge-acknowledged

#### Scenario: No safe fallback exists

- GIVEN pi-bridge delivery is unavailable and no approved fallback can safely deliver the prompt
- WHEN the user requests send or follow-up
- THEN Hermes records manual-action-required
- AND Hermes provides a fallback command or instruction rather than silently dropping the prompt

### Requirement: Observability and History

The system MUST record workspace, session, task, interaction, transport, and fallback outcomes in a user-inspectable history. Records MUST include timestamps, correlation identifiers where available, state source, diagnostics, delivery method, degraded-mode indicators, and result or completion references when available.

#### Scenario: Interaction history includes transport evidence

- GIVEN a user sends a follow-up to a workspace
- WHEN Hermes records the interaction
- THEN the history includes the prompt artifact or reference, delivery method, delivery state, timestamp, and diagnostics if any

#### Scenario: Dashboard drift is diagnosable

- GIVEN dashboard state differs from process truth or cannot be verified
- WHEN a user inspects the workspace
- THEN Hermes exposes the last refresh time, state source, and diagnostics explaining the uncertainty

### Requirement: Migration and Deprecation

The system MUST provide migration and deprecation documentation for existing Pi workspace users. The documentation MUST cover Hermes ownership, compatible setting mappings, deprecated Pi extension responsibilities, compatibility window policy, rollback path, and user-facing deprecation messages.

#### Scenario: Existing user sees migration path

- GIVEN a user currently uses the Pi workspace extension
- WHEN they read migration documentation
- THEN they can identify which responsibilities moved to Hermes
- AND they can identify which settings and commands remain compatible during the migration window

#### Scenario: Rollback path is documented

- GIVEN Hermes workspace orchestration fails for a user during migration
- WHEN they consult rollback documentation
- THEN they can identify the supported rollback or compatibility mode and its limitations

### Requirement: Validation and Verification

The system MUST provide verification scenarios for configuration resolution, dashboard state modeling, delegation lifecycle, bridge delivery, fallback delivery, migration compatibility, observability, idempotence, and safety guards. Verification MUST include expected outcomes for successful, degraded, and failed paths.

#### Scenario: Validation covers degraded delivery

- GIVEN pi-bridge is unavailable in a verification environment
- WHEN fallback delivery is exercised
- THEN the expected outcome requires degraded-state observability
- AND the test fails if fallback delivery is presented as bridge-confirmed

#### Scenario: Validation covers idempotence

- GIVEN the same delegation request is run twice with reuse enabled
- WHEN verification compares created workspaces and task identities
- THEN exactly one compatible workspace identity exists
- AND the second request reports reuse rather than duplicate creation

### Requirement: Reliability

The system MUST fail open for non-critical observability publication errors and fail closed for unsafe workspace, transport, or abort operations. The system MUST avoid reporting success for unverified runtime or transport actions.

#### Scenario: Observability publication fails

- GIVEN a non-critical dashboard or activity publication fails
- WHEN workspace delegation itself succeeds
- THEN Hermes preserves delegation state and records the observability diagnostic
- AND the publication failure does not corrupt workspace state

#### Scenario: Unsafe operation is refused

- GIVEN Hermes cannot verify the target session for an abort or destructive action
- WHEN the action is requested
- THEN Hermes refuses or requires explicit recovery steps
- AND does not claim the target was safely aborted

### Requirement: Idempotence

The system MUST make workspace creation, session launch or reuse, prompt artifact recording, and repeated compatible delegation requests idempotent by task identity and correlation identifier where available.

#### Scenario: Replayed request does not duplicate side effects

- GIVEN Hermes receives a replayed request with the same task identity and request id
- WHEN the previous workspace is compatible
- THEN Hermes returns the existing workspace and state
- AND does not create duplicate worktrees or duplicate initial prompt records

### Requirement: Degraded Mode Clarity

The system MUST clearly distinguish fully supported, degraded, unverified, manual-action-required, and failed modes in dashboard state, command output, and history.

#### Scenario: Unverified is not reported as healthy

- GIVEN Hermes has metadata for a workspace but cannot verify the Pi process or bridge target
- WHEN a user views status
- THEN the state is unverified, stale, or manual-action-required
- AND the state is not reported as healthy running

### Requirement: User Safety

The system MUST guard destructive actions such as aborting, stopping, cleaning, deleting branches, or killing tmux sessions with explicit semantics and user-visible confirmation or policy. The system MUST preserve prompt artifacts and history for failed or degraded interactions.

#### Scenario: Clean requires confirmation

- GIVEN a user requests workspace cleanup
- WHEN the request would remove worktrees or branches
- THEN Hermes requires explicit confirmation or an equivalent documented safety policy
- AND records the cleanup outcome

### Requirement: Portability

The system SHOULD support portable operation across environments where tmux, pi-bridge, or Pi are missing by exposing unavailable, degraded, or manual-action-required states instead of crashing. Environment-specific behavior MUST be documented where required.

#### Scenario: tmux is unavailable

- GIVEN Hermes runs where tmux is not available
- WHEN workspace creation is requested without requiring a live Pi session
- THEN Hermes can still create or track the workspace when possible
- AND reports session launch as unavailable or manual-action-required

### Requirement: Compatibility

The system MUST preserve compatibility for existing Hermes-owned workspace metadata and compatible Pi workspace metadata during the documented migration window. Compatibility behavior MUST be scoped and MUST not restore Pi workspace extension as the primary owner.

#### Scenario: Compatible metadata is loaded

- GIVEN existing workspace metadata from a compatible Pi workspace extension version
- WHEN Hermes scans workspace state during the compatibility window
- THEN Hermes loads the compatible record or reports a precise incompatibility diagnostic
- AND Hermes continues to identify Hermes as the primary owner

## State Machine Semantics

### Workspace State

- `planned` or `draft`: Hermes has accepted or prepared a workspace request, but required worktrees are not verified ready.
- `ready`: Required workspace metadata and worktrees exist and match the request.
- `failed`: Workspace creation, reuse, verification, or required metadata handling failed.
- `rolled-back` or `cleaned`: Hermes intentionally reverted or removed workspace resources.
- `unknown`: Legacy or external metadata exists, but Hermes cannot verify enough to classify the workspace safely.

Allowed transitions MUST include `planned/draft -> ready`, `planned/draft -> failed`, `failed -> rolled-back`, `ready -> cleaned`, `ready -> unknown` when verification becomes impossible, and `unknown -> ready|failed` after explicit verification.

### Session State

- `inactive`: No live runtime is requested or known.
- `launching`: Hermes has requested tmux/Pi launch and awaits verification.
- `active`: Hermes verifies the tmux/Pi session and expected workspace context.
- `stale`: Recorded session identity no longer maps to a verified live runtime.
- `stopped`: Hermes intentionally stopped the session.
- `error`: Launch, verification, or session interaction failed.
- `unknown`: Hermes lacks enough telemetry to classify the session safely.

Allowed transitions MUST include `inactive -> launching -> active`, `launching -> error`, `active -> stale`, `active -> stopped`, `stale -> active` after verified recovery, and any unverifiable legacy state to `unknown`.

### Task State

- `queued`: Task accepted but not started by Pi.
- `running`: Pi has started executing the task.
- `thinking`: Pi is actively producing or computing without needing user input when such signal is available.
- `waiting`: Pi awaits input, completion recording, rate-limit recovery, bridge acknowledgement, or manual action.
- `completed`: Pi reports successful terminal completion.
- `blocked`: Pi reports terminal blocked status.
- `failed`: Pi reports terminal failure or Hermes detects failed delivery/launch that prevents execution.
- `aborted`: User-requested abort completed according to documented semantics.
- `unknown`: Hermes cannot classify the task safely.

Allowed transitions MUST include `queued -> running|failed`, `running -> thinking|waiting|completed|blocked|failed|aborted`, `thinking -> running|waiting|completed|blocked|failed|aborted`, `waiting -> running|completed|blocked|failed|aborted`, and `unknown -> queued|running|waiting|completed|blocked|failed` only after new evidence.

### Interaction Availability

- `inspect` and `refresh` MUST be available for any discoverable workspace record.
- `attach` MUST require an active or recoverable tmux session.
- `send` and `follow-up` MUST require a ready workspace plus bridge delivery or an approved fallback/manual path.
- `steer` MUST require an active task and a transport that supports steering semantics; otherwise it MUST be unavailable or explicitly degraded to follow-up if policy allows.
- `abort` MUST require a running, thinking, or waiting task plus documented transport support or explicit stop semantics.
- `clean` MUST require a workspace record and explicit destructive-action confirmation or policy.

## Out of Scope

- Implementing Hermes workspace orchestration code in this spec phase.
- Rewriting Pi agent tmux internals.
- Defining a new generic agent runtime beyond Pi-backed tmux sessions.
- Full parity for every historical Pi workspace command outside the documented compatibility window.
- Jira, Linear, or non-Hermes task-source integrations unless already part of the Hermes task-orchestrator seam.
- Changing `/home/bernat/personal/pepito-agent`.

## Acceptance Criteria

- Documentation or design artifacts state Hermes ownership and Pi workspace extension deprecation.
- One shared schema represents slash command and dashboard configuration.
- Dashboard model covers active and inactive sessions and running, thinking, waiting, and error task states.
- Interaction availability semantics are defined for send, follow-up, steer, abort, attach, refresh, inspect, and clean.
- Transport model prefers pi-bridge and exposes degraded fallback guarantees and observability.
- Migration/deprecation plan covers existing users, compatibility, deprecation messaging, and rollback.
- Verification scenarios cover success, degraded, failed, idempotent, and safety-guarded paths.

## Verification Scenarios

- Configuration resolution: explicit slash command values override persisted dashboard settings; expected outcome is a resolved configuration with source diagnostics.
- Dashboard coverage: one ready workspace with live tmux and one inactive metadata-only workspace appear in the dashboard; expected outcome is active/inactive distinction.
- Task states: simulated bridge events for queued, running, waiting, completed, blocked, and failed map to the expected dashboard states; missing evidence maps to unknown or waiting.
- Bridge delivery: a live pi-bridge target accepts a follow-up; expected outcome is bridge delivery with acknowledged or sent state and correlation metadata.
- Fallback delivery: pi-bridge is unavailable and fallback is enabled; expected outcome is degraded delivery or manual-action-required, never bridge-confirmed.
- Delegation idempotence: the same request is submitted twice with reuse enabled; expected outcome is a reused workspace and no duplicate worktrees or task identity.
- Abort safety: abort is requested for an unverifiable session; expected outcome is refused or confirmed degraded stop semantics, not silent session killing.
- Migration compatibility: compatible legacy metadata/settings are present; expected outcome is loaded compatibility state with deprecation diagnostics.
- Observability drift: recorded tmux session is missing; expected outcome is stale/unverified state with diagnostics and fallback instructions.

## Risks

- Existing Pi extension dependencies may be undocumented and could affect migration completeness.
- Fallback transport is weaker than pi-bridge and may not provide acknowledgement or state telemetry.
- Dashboard state may drift from process truth when tmux, bridge, or transcript state is stale.
- Deprecation may have incomplete parity for users relying on older Pi workspace commands.
- Configuration may diverge if slash command and dashboard surfaces do not use one schema.

## Open Questions

- What is the canonical Hermes config schema and persistence location?
- Which pi-bridge events and acknowledgement semantics are available for running, thinking, waiting, error, and terminal states?
- Which fallback transport is approved when pi-bridge is unavailable?
- What are the exact abort semantics for Pi agents in tmux sessions: bridge cancel, follow-up instruction, tmux stop, or another operation?
- What compatibility window is approved for Pi workspace extension behavior and settings?
- How should Hermes discover, adopt, or ignore orphaned and externally-created tmux sessions?
