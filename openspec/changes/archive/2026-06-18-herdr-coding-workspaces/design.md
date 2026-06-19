# Design: Herdr-first Hermes coding workspaces

Change id: `herdr-coding-workspaces`

## Evidence basis

- Proposal and spec artifacts in this change require `hermes-coding-workspaces` as the canonical identity, Herdr as the only runtime communication intermediary, selectable coding harnesses, and migration compatibility for existing Pi workspace settings/metadata.
- SDD design evidence was recovered from Engram observation `3558` and transcript `/home/bernat/.pi/agent/vstack/sessions/019edc0a-dff8-7e2c-af6d-af5b1c959c31/pi-agents-tmux/sessions/sdd-design.jsonl`.
- Existing package paths referenced by the design are `hermes-plugins/hermes-pi-workspaces/{config.py,schemas.py,workspace_manager.py,transports.py,runtime_state.py,controls.py,dashboard_model.py,dashboard_api.py,config_tools.py,compatibility.py,plugin.yaml,README.md,docs/validation.md,verify_plugin.py}` plus `vstack.toml` and `scripts/verify-vstack-migration.mjs`.

## Technical approach

1. Rename identity first while preserving migration reads.
   - Make `hermes-coding-workspaces` canonical for package/plugin identity, dashboard manifest/API route, configuration key, docs, and verification expectations.
   - Keep legacy `hermes-pi-workspaces` settings and metadata readable during the migration window.
   - Prefer new canonical config when both old and new keys exist, and emit diagnostics for compatibility inputs.

2. Introduce a Herdr adapter boundary.
   - Add a dedicated Herdr client/adapter module instead of spreading CLI/socket calls through workspace lifecycle code.
   - Use Herdr for workspace/tab/pane/agent creation, prompt delivery, pane/agent reads, stop/close, and runtime evidence.
   - Treat `pi-bridge`, `pi-session-bridge`, tmux send-keys, and prompt-file side channels as non-canonical and unavailable as automatic fallbacks.
   - If Herdr is unavailable or lacks a needed capability, return explicit diagnostics rather than silently falling back.

3. Replace Pi-only runtime configuration with harness configuration.
   - Add a normalized harness selector with built-in presets such as Pi, Claude Code, OpenCode, and Codex where supported.
   - Allow configured custom harness commands with id, label, executable/argv, cwd/env handling, and validation diagnostics.
   - Keep Pi-specific fields such as `piBin` or `piCommand` only as compatibility aliases if implementation needs them for old callers.

4. Preserve Hermes-owned workspace lifecycle.
   - Keep current deterministic repository/project lookup, branch/worktree creation or reuse, workspace history, results, clean/stop semantics, and dashboard projection under Hermes ownership unless a later approved task changes ownership.
   - Store Herdr workspace/tab/pane/agent identifiers and selected harness identity in durable metadata so state can be rebuilt.
   - Keep legacy `.pepito-workspace.yaml` metadata inspectable during migration; any neutral metadata rename must include read-through support.

5. Rebuild runtime state from durable metadata plus Herdr evidence.
   - Runtime projection should combine stored workspace metadata/history/result evidence with Herdr pane/agent status.
   - Dashboard state must expose coding-workspace terminology, selected harness, Herdr identifiers/status, action availability, and reasons for unavailable actions.
   - Dashboard projections remain derived views, not authoritative state.

6. Validate through staged work units.
   - Work Unit 1 validates package/API rename and compatibility reads before transport behavior changes.
   - Work Unit 2 validates Herdr transport and harness launch with fakes or local Herdr evidence before removing old communication paths.
   - Work Unit 3 validates dashboard/status/docs migration and final inventory consistency.

## Failure handling

- Unknown, malformed, or unavailable harness selections fail with field-specific diagnostics and do not fall back to Pi.
- Missing Herdr runtime/API support fails as a required dependency for communication and state control.
- Destructive stop/clean actions remain explicit and must not be triggered by migration reads.

## Assumptions and open questions

- Assumption: Herdr CLI wrappers are acceptable implementation targets where they use Herdr's local API, unless later implementation evidence requires raw socket JSON.
- Assumption: Hermes continues to own git worktree lifecycle for this change; Herdr worktree APIs are not adopted without later approval.
- Open question: exact canonical public tool prefix and alias lifetime for `pi_workspace_*` callers.
- Open question: exact minimum Herdr version and exact adapter method mapping must be verified during Work Unit 2 discovery.
- Open question: generic completion/result semantics across non-Pi harnesses may remain best-effort unless Herdr or a harness reports stronger evidence.

## Deviations from prior design phase

- This file is a concise reconstruction from Engram/transcript evidence because the design phase did not write an OpenSpec `design.md` file.
- No implementation behavior was added or changed during this reconciliation step.
