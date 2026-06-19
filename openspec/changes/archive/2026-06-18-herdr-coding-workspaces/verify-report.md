# Verify Report: herdr-coding-workspaces

Status: PASS WITH WARNINGS

No blocker was found. Required validation passed. See `openspec/changes/herdr-coding-workspaces/verify.md` for the full verification evidence, stale-reference classification, and follow-up warnings.

## Required validation

- `python -m compileall -q hermes-plugins/hermes-coding-workspaces`: PASS.
- `python hermes-plugins/hermes-coding-workspaces/verify_plugin.py`: PASS; expected dashboard error-probe tracebacks appeared and final JSON reported `"native_workspace_verification": "ok"`.
- `node scripts/verify-vstack-migration.mjs`: PASS; `vstack migration inventory OK`.
- `herdr status server && herdr --version`: PASS read-only; server running, version `0.7.0`, protocol `14`, compatible `yes`; CLI `herdr 0.7.0`.
- `grep -R "hermes-pi-workspaces\|Pi Workspaces\|pi-bridge\|tmux" README.md AGENTS.md hermes-plugins/hermes-coding-workspaces openspec/changes/herdr-coding-workspaces`: PASS WITH CLASSIFICATION.
- `git status --short`: PASS; no staged files.

## Coverage

- Canonical identity is `hermes-coding-workspaces` / Coding Workspaces.
- Canonical send/control routing uses Herdr through recorded pane ids.
- Harness selection supports built-in and custom commands and records selected harness identity.
- Legacy `pi_workspace_*` and `hermes-pi-workspaces` are compatibility surfaces.
- Dashboard/docs/validation copy align with Herdr-backed coding workspaces, except warning below.

## Strict TDD

Inactive. `openspec/config.yaml` sets `strict_tdd.enabled: false`.

## Review workload

Oversized change risk was recorded in `tasks.md`; `apply-progress.md` records user-approved sequential apply by work unit. Verified scope matches the approved work units.

## Warnings

- `hermes-plugins/hermes-coding-workspaces/schemas.py:54` still describes prompt handling as launching Pi, waiting for bridge registration, and sending through bridge control.
- `hermes-plugins/hermes-coding-workspaces/__init__.py:4-6` and `hermes-plugins/hermes-coding-workspaces/tools.py:3-5` contain stale Pi-specific internal docstrings.
- `hermes-plugins/hermes-coding-workspaces/runtime_state.py:116-119` can still mark sessions active from legacy bridge/tmux evidence; this is treated as migration compatibility unless Herdr-only status is interpreted strictly.

## Blockers

None.
