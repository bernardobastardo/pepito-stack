# Final Archive: herdr-coding-workspaces

Status: ARCHIVED WITH WARNINGS

## Executive summary

The `herdr-coding-workspaces` SDD change completed apply, verify, sync, and archive. Verification passed with non-blocking warnings. Sync created the canonical spec at `openspec/specs/hermes-coding-workspaces/spec.md`, and this change is archived under `openspec/changes/archive/2026-06-18-herdr-coding-workspaces/`.

## Archive status

- Archive action: moved active change directory to the dated OpenSpec archive path.
- Archived path: `openspec/changes/archive/2026-06-18-herdr-coding-workspaces/`.
- Canonical spec preserved: `openspec/specs/hermes-coding-workspaces/spec.md`.
- Strict TDD: inactive per `openspec/config.yaml`.
- Staging/commit/push: not performed.
- Persistent live workspace creation: not performed.

## Artifacts read

- `openspec/config.yaml`
- `openspec/changes/herdr-coding-workspaces/proposal.md`
- `openspec/changes/herdr-coding-workspaces/specs/hermes-coding-workspaces/spec.md`
- `openspec/changes/herdr-coding-workspaces/design.md`
- `openspec/changes/herdr-coding-workspaces/tasks.md`
- `openspec/changes/herdr-coding-workspaces/apply-progress.md`
- `openspec/changes/herdr-coding-workspaces/verify.md`
- `openspec/changes/herdr-coding-workspaces/verify-report.md`
- `openspec/changes/herdr-coding-workspaces/sync-report.md`
- `openspec/changes/herdr-coding-workspaces/archive.md`
- `openspec/specs/hermes-coding-workspaces/spec.md`

## Domains synced

- `hermes-coding-workspaces`

## Requirement changes synced

ADDED:

- Coding Workspace Identity
- Herdr-Only Communication
- Harness Selection
- Workspace Lifecycle Behavior
- Configuration Schema
- Dashboard Behavior
- Migration and Backward Compatibility
- Documentation and Validation

MODIFIED: none.

REMOVED: none.

## Implementation summary

- Renamed the package and canonical identity from `hermes-pi-workspaces` to `hermes-coding-workspaces`.
- Added canonical `coding_workspace_*` tools and preserved legacy `pi_workspace_*` compatibility aliases.
- Made `vstack.extensionManager.config["hermes-coding-workspaces"]` canonical while preserving diagnostic reads of legacy `hermes-pi-workspaces` config.
- Added Herdr-backed workspace/tab/pane launch and prompt/control delivery through recorded pane IDs.
- Added selectable built-in and custom harness configuration for Pi, Claude Code, OpenCode, Codex, and configured commands.
- Updated dashboard projections, docs, validation notes, runtime-state wording, and verification coverage for Herdr-backed coding workspaces.

## Validation evidence

- `python -m compileall -q hermes-plugins/hermes-coding-workspaces`: PASS.
- `python hermes-plugins/hermes-coding-workspaces/verify_plugin.py`: PASS; final JSON reported `"native_workspace_verification": "ok"`.
- `node scripts/verify-vstack-migration.mjs`: PASS; `vstack migration inventory OK`.
- `herdr status server && herdr --version`: PASS, read-only; Herdr `0.7.0`, protocol `14`, compatible `yes`.
- Stale-wording grep: PASS WITH CLASSIFICATION.
- `sync-report.md`: `Status: synced`; canonical spec created from the verified change spec.

## Compatibility decisions

- Legacy `pi_workspace_*` tool aliases remain callable during the migration window.
- Legacy `hermes-pi-workspaces` config reads remain supported and diagnostic; canonical writes use `hermes-coding-workspaces`.
- Legacy metadata remains inspectable; no destructive migration or cleanup was performed.
- Legacy bridge/tmux classes and metadata fields remain compatibility surfaces and are not the canonical prompt/control path.
- Herdr CLI wrappers were accepted as the implementation boundary because they are documented socket/API helpers.
- Pane-level Herdr launch/control was chosen to satisfy recorded-pane-ID routing.

## Remaining warnings and follow-ups

These warnings are preserved as non-blocking verification findings:

- `hermes-plugins/hermes-coding-workspaces/schemas.py:54` still contains stale prompt copy that mentions launching Pi, bridge registration, and bridge control.
- `hermes-plugins/hermes-coding-workspaces/__init__.py:4-6` and `hermes-plugins/hermes-coding-workspaces/tools.py:3-5` contain stale Pi-specific internal docstrings.
- `hermes-plugins/hermes-coding-workspaces/runtime_state.py:116-119` can still mark sessions active from legacy bridge/tmux evidence; verification classified this as migration compatibility unless Herdr-only runtime status is interpreted strictly.
- No live create/send Herdr smoke was run because archive and verify avoided persistent live workspaces.

## Memory traceability

- Prior archive summary observation: `3582`.
- Final archive status observation: `3586`.

## Commit readiness

The change is archived and ready for human review, staging, commit, and push by a later explicit action. No implementation code was edited during final archive.
