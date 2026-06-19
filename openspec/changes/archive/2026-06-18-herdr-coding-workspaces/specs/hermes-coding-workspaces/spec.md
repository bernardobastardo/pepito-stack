# Hermes Coding Workspaces Specification

## Purpose

Define the user-visible and behavioral requirements for renaming `hermes-pi-workspaces` to `hermes-coding-workspaces`, making Herdr the only communication intermediary, and supporting selectable AI coding harnesses such as Claude Code, Pi, and OpenCode.

## Requirements

### Requirement: Coding Workspace Identity

The system MUST present the integration as `hermes-coding-workspaces` for the package, plugin identity, dashboard registration, configuration key, documentation, and primary user-facing labels.

#### Scenario: New identity is visible

- GIVEN the workspace plugin is installed
- WHEN a user lists plugins, views the dashboard plugin list, or reads package documentation
- THEN the primary identity is `hermes-coding-workspaces`
- AND the primary label describes coding workspaces rather than Pi-only workspaces

#### Scenario: New configuration key is canonical

- GIVEN a user saves workspace settings
- WHEN the settings are persisted
- THEN the canonical package configuration key is `hermes-coding-workspaces`
- AND new documentation examples use that key

### Requirement: Herdr-Only Communication

The system MUST use Herdr's own local API as the sole communication and runtime-control intermediary for coding workspace sessions.

#### Scenario: Prompt delivery uses Herdr

- GIVEN a coding workspace session is running under Herdr
- WHEN a prompt, follow-up, or steering message is sent
- THEN the message is delivered through Herdr's API
- AND the result reports Herdr delivery status and diagnostics

#### Scenario: Legacy transport is not used for communication

- GIVEN no Herdr communication channel is available
- WHEN a prompt, follow-up, or steering message is sent
- THEN the system does not use `pi-bridge`, `pi-session-bridge`, tmux send-keys, or prompt-file side channels as automatic communication fallbacks
- AND the response reports that Herdr communication is unavailable

### Requirement: Harness Selection

The system MUST allow callers and saved configuration to select the AI coding harness launched inside a coding workspace, including Claude Code, Pi, OpenCode, or another configured command.

#### Scenario: Built-in harness choice launches selected harness

- GIVEN a user creates a coding workspace with harness `claude-code`, `pi`, or `opencode`
- WHEN the workspace runtime starts
- THEN the selected harness is the command launched in the workspace
- AND workspace state records which harness was requested and launched

#### Scenario: Custom harness command is accepted

- GIVEN a user configures a harness name with an executable command
- WHEN a workspace is created with that harness name
- THEN the configured command is launched in the workspace
- AND the workspace state identifies the harness by the configured name

#### Scenario: Missing harness fails clearly

- GIVEN a workspace request selects an unknown or unavailable harness
- WHEN the system validates or creates the workspace
- THEN it returns a validation error or unavailable-runtime result that names the harness problem
- AND it does not silently fall back to Pi or another harness

### Requirement: Workspace Lifecycle Behavior

The system MUST preserve Hermes-owned coding workspace lifecycle behavior for repository discovery, branch/worktree creation or reuse, durable workspace metadata, state lookup, history, result lookup, stop, clean, and dashboard projection.

#### Scenario: Workspace creation remains deterministic

- GIVEN a user provides explicit repositories or a project key with configured project roots
- WHEN a coding workspace is created
- THEN the system creates or reuses the task workspace, branch, and worktree deterministically
- AND it writes durable workspace metadata for later state reconstruction

#### Scenario: State is rebuildable

- GIVEN a coding workspace has durable metadata and history
- WHEN the user lists workspaces or requests workspace state
- THEN the system rebuilds the visible state from durable metadata, history, result evidence, and Herdr runtime evidence
- AND dashboard projections are not treated as authoritative state

### Requirement: Configuration Schema

The system MUST expose a shared configuration schema for tool calls and dashboard settings that includes workspace discovery, Herdr communication, harness selection, dashboard behavior, and compatibility controls.

#### Scenario: Configuration validates before saving

- GIVEN a user submits workspace configuration through a tool or dashboard UI
- WHEN the configuration is validated
- THEN unknown, malformed, or incompatible values are rejected with field-specific diagnostics
- AND valid values are normalized to canonical `hermes-coding-workspaces` settings

#### Scenario: Configuration precedence is deterministic

- GIVEN the same setting is provided by explicit call arguments, dashboard settings, project settings, user settings, and defaults
- WHEN effective configuration is resolved
- THEN the effective value follows the documented precedence order
- AND diagnostics identify the source of accepted compatibility aliases

### Requirement: Dashboard Behavior

The system MUST update the dashboard surface to use coding-workspace naming, Herdr runtime evidence, selected harness information, shared configuration controls, and action availability based on Herdr communication capability.

#### Scenario: Dashboard names the renamed integration

- GIVEN the dashboard discovers the workspace plugin
- WHEN the workspace tab is shown
- THEN the tab and routes use `hermes-coding-workspaces` identity
- AND visible copy does not describe the feature as Pi-only

#### Scenario: Dashboard actions reflect Herdr capability

- GIVEN a workspace is selected in the dashboard
- WHEN action capability is rendered
- THEN send, follow-up, steer, stop, open, clean, inspect, and refresh availability reflects durable workspace state and Herdr runtime evidence
- AND unavailable actions include user-visible reasons

### Requirement: Migration and Backward Compatibility

The system MUST provide a migration path from `hermes-pi-workspaces` records and settings to `hermes-coding-workspaces` without deleting existing workspace metadata or unrelated user settings.

#### Scenario: Legacy settings are read during migration

- GIVEN existing settings under the `hermes-pi-workspaces` key or legacy Pi-specific field aliases
- WHEN effective configuration is resolved during the migration window
- THEN compatible values are read and mapped to the canonical `hermes-coding-workspaces` schema
- AND diagnostics identify them as compatibility inputs

#### Scenario: New writes use canonical identity

- GIVEN compatibility settings were read from legacy keys
- WHEN the user saves configuration after migration
- THEN the saved settings use the `hermes-coding-workspaces` key and canonical field names
- AND unrelated settings are preserved

#### Scenario: Legacy metadata remains inspectable

- GIVEN a workspace created by `hermes-pi-workspaces` has durable metadata
- WHEN the renamed integration lists or inspects workspaces during the migration window
- THEN compatible metadata remains readable
- AND any deprecated Pi-specific fields are reported through compatibility diagnostics rather than silently ignored

### Requirement: Documentation and Validation

The system MUST document the renamed integration, Herdr-only communication model, harness selection, migration behavior, and validation commands.

#### Scenario: Documentation explains required behavior

- GIVEN a user opens the package README or validation notes
- WHEN they read setup, configuration, and migration sections
- THEN the documentation names `hermes-coding-workspaces`
- AND it explains that Herdr is the required communication intermediary and that harnesses are selectable

#### Scenario: Validation covers rename and behavior

- GIVEN implementation is complete
- WHEN repository validation is run
- THEN validation covers plugin registration, configuration schema, dashboard registration, Herdr communication behavior, harness selection, migration compatibility, and repository inventory
- AND the documented validation command set includes the repository inventory check
