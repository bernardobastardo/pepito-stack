# Sync Report: herdr-coding-workspaces

Status: synced

## Summary

The verified domain spec for `hermes-coding-workspaces` was synced into canonical OpenSpec specs. The change remains active and was not moved to archive.

## Inputs read

- `openspec/config.yaml`
- `openspec/changes/herdr-coding-workspaces/proposal.md`
- `openspec/changes/herdr-coding-workspaces/explore.md`
- `openspec/changes/herdr-coding-workspaces/specs/hermes-coding-workspaces/spec.md`
- `openspec/changes/herdr-coding-workspaces/design.md`
- `openspec/changes/herdr-coding-workspaces/tasks.md`
- `openspec/changes/herdr-coding-workspaces/apply-progress.md`
- `openspec/changes/herdr-coding-workspaces/verify.md`
- `openspec/changes/herdr-coding-workspaces/verify-report.md`
- `openspec/changes/herdr-coding-workspaces/archive.md`

## OpenSpec convention check

- Active change specs use the standard domain path `openspec/changes/{change}/specs/{domain}/spec.md`.
- Repository SDD agent definitions describe canonical sync target `openspec/specs/{domain}/spec.md` and archive target `openspec/changes/archive/YYYY-MM-DD-{change}/`.
- `openspec/specs/` did not exist before this sync, so native sync semantics were used: the new domain spec was copied into a newly created canonical path.
- No archive move was performed.

## Domains synced

- `hermes-coding-workspaces`

## Canonical files updated

- `openspec/specs/hermes-coding-workspaces/spec.md`

## Requirement changes

Because no prior canonical spec existed for this domain, the change spec was copied as a new canonical domain spec.

### ADDED

- Coding Workspace Identity
- Herdr-Only Communication
- Harness Selection
- Workspace Lifecycle Behavior
- Configuration Schema
- Dashboard Behavior
- Migration and Backward Compatibility
- Documentation and Validation

### MODIFIED

- None

### REMOVED

- None

## Active same-domain collisions

None found. The only active `specs/hermes-coding-workspaces/spec.md` path is this change.

## Destructive sync review

- Removed requirements: none.
- Large modified requirement blocks: none.
- Destructive sync approval required: no.

## Verification gate

`verify-report.md` status is `PASS WITH WARNINGS`; no blockers were recorded. Preserved warnings:

- `hermes-plugins/hermes-coding-workspaces/schemas.py:54` still describes prompt handling with stale Pi/bridge wording.
- `hermes-plugins/hermes-coding-workspaces/__init__.py:4-6` and `hermes-plugins/hermes-coding-workspaces/tools.py:3-5` contain stale Pi-specific internal docstrings.
- `hermes-plugins/hermes-coding-workspaces/runtime_state.py:116-119` can still mark sessions active from legacy bridge/tmux evidence; verification classified this as migration compatibility unless Herdr-only runtime status is interpreted strictly.

These warnings are not sync blockers per the verification report and parent task.

## Validation performed

- Read all requested SDD artifacts under `openspec/changes/herdr-coding-workspaces`.
- Checked for canonical specs and active same-domain specs with `find`.
- Read back this sync report after writing.
- Ran `git status --short` after writing.

## Next recommended phase

`sdd-archive` when the user wants the strict archive move to `openspec/changes/archive/`. The change remains active after this sync.
