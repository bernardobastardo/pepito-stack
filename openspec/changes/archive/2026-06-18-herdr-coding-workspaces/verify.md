# Verify: herdr-coding-workspaces

Status: PASS WITH WARNINGS

No blocker was found. Required validation passed. The implementation satisfies the main SDD goals for canonical `hermes-coding-workspaces` identity, Herdr-backed launch/control/send routing, selectable harness configuration, compatibility aliases, and dashboard/docs migration. Warnings remain for stale schema/internal wording and legacy runtime evidence still influencing `sessionState`.

## Inputs verified

- `openspec/config.yaml`
- `openspec/changes/herdr-coding-workspaces/proposal.md`
- `openspec/changes/herdr-coding-workspaces/explore.md`
- `openspec/changes/herdr-coding-workspaces/specs/hermes-coding-workspaces/spec.md`
- `openspec/changes/herdr-coding-workspaces/design.md`
- `openspec/changes/herdr-coding-workspaces/tasks.md`
- `openspec/changes/herdr-coding-workspaces/apply-progress.md`
- Current working tree for root README/AGENTS, `hermes-plugins/hermes-coding-workspaces`, and removed `hermes-plugins/hermes-pi-workspaces`.

## Validation commands

| Command | Result |
|---|---|
| `python -m compileall -q hermes-plugins/hermes-coding-workspaces` | PASS. No output. Generated `__pycache__` files were removed after validation cleanup. |
| `python hermes-plugins/hermes-coding-workspaces/verify_plugin.py` | PASS. Exit 0. Expected dashboard error-probe tracebacks appeared, then JSON reported canonical and legacy tools plus `"native_workspace_verification": "ok"`. |
| `node scripts/verify-vstack-migration.mjs` | PASS. Output: `vstack migration inventory OK`. |
| `herdr status server && herdr --version` | PASS, read-only. Server running, version `0.7.0`, protocol `14`, compatible `yes`, socket `/home/bernat/.config/herdr/herdr.sock`; CLI `herdr 0.7.0`. |
| `grep -R "hermes-pi-workspaces\|Pi Workspaces\|pi-bridge\|tmux" README.md AGENTS.md hermes-plugins/hermes-coding-workspaces openspec/changes/herdr-coding-workspaces` | PASS WITH CLASSIFICATION. Remaining matches are root approved `pi-agents-tmux` inventory, OpenSpec historical/spec/task evidence, explicit migration compatibility, negative assertions, legacy metadata/test fixtures, and the warnings listed below. |
| `git status --short` | PASS. No staged files. Shows root README/AGENTS modifications, old package path deletions, untracked `hermes-plugins/hermes-coding-workspaces/`, and untracked `openspec/`. |

## Spec coverage

- Coding Workspace Identity: Covered. `plugin.yaml` names `hermes-coding-workspaces`, dashboard manifest names `hermes-coding-workspaces` with label `Coding Workspaces`, root README and AGENTS point to `hermes-plugins/hermes-coding-workspaces`, and the old package path is absent.
- Herdr-Only Communication: Covered for canonical launch/control/send/follow-up/steer. `workspace_manager.launch_runtime()` returns an explicit unavailable Herdr result for `runtime_selection == "tmux"` and otherwise calls `launch_herdr()`. `controls.deliver_prompt()` uses `TransportRouter`, and `TransportRouter.send()` sends only via `HerdrClient.send_text()` against the recorded pane id.
- Harness Selection: Covered. Built-ins include `pi`, `claude-code`, `opencode`, and `codex`; custom harness maps are accepted through `harnesses`; selected harness identity and argv are stored in config/metadata/runtime projections.
- Workspace Lifecycle Behavior: Covered. Hermes still owns deterministic repo/worktree metadata/history/result/stop/clean behavior, while Herdr owns visible runtime launch and pane/workspace stop when ids exist.
- Configuration Schema: Covered with compatibility. Canonical storage key is `hermes-coding-workspaces`; legacy `hermes-pi-workspaces` reads emit compatibility diagnostics; saves prune legacy bridge bin fields and write canonical key.
- Dashboard Behavior: Covered. Dashboard manifest route is `/coding-workspaces`; bundle copy uses Herdr communication, selected harness, and Herdr pane fields; no `Pi Workspaces` dashboard identity remains.
- Migration and Backward Compatibility: Covered. `pi_workspace_*` aliases remain registered, legacy config key reads are tested, and old metadata fields remain inspectable.
- Documentation and Validation: Covered. Package README and validation docs describe Herdr-required communication, harness selection, migration compatibility, and validation commands.

## Task completion status

- Work Unit 1: Complete. Package identity, canonical config key, `coding_workspace_*` tools, and compatibility aliases are present.
- Work Unit 2: Complete. Herdr adapter and Herdr pane-based launch/send/stop paths are present, with harness selection and unavailable-Herdr diagnostics.
- Work Unit 3: Complete. Dashboard/status/docs were updated for Herdr-backed coding workspaces and selected harness identity.

## Strict TDD compliance

Strict TDD is inactive. `openspec/config.yaml` sets `strict_tdd.enabled: false`, so TDD cycle evidence was not required and was not treated as a failure.

## Review workload / work-unit boundary

The `tasks.md` forecast recorded high oversized-change risk and split the work into three work units. `apply-progress.md` records that the user approved sequential apply by work unit. The verified diff spans all three approved work units plus SDD artifacts; no forbidden `pepito-agent` mutation, disallowed Pi wrapper, staging, commit, push, or persistent live workspace creation was observed.

## Stale reference classification

- Root `README.md` and `AGENTS.md`: remaining `tmux` matches are approved Pi extension inventory, not workspace package identity.
- OpenSpec artifacts: remaining old-name, bridge, and tmux matches are historical evidence, explicit requirements, task instructions, or apply-progress classification.
- Package docs/tests/config: remaining old-name/bridge/tmux matches are migration compatibility, negative assertions, legacy fixtures, or diagnostics.
- Canonical communication path: `TransportRouter` uses Herdr only; legacy `PiBridgeTransport` and `TmuxFallbackTransport` classes remain but are not used by the canonical router.

## Warnings / follow-up

1. User-facing schema copy is stale at `hermes-plugins/hermes-coding-workspaces/schemas.py:54`: the `prompt` property description still says Hermes "launches Pi, waits for bridge registration, and sends this text inline through bridge control." This conflicts with the Herdr/harness model even though the create tool description at line 69 is correct.
2. Internal docstrings remain Pi-specific at `hermes-plugins/hermes-coding-workspaces/__init__.py:4-6` and `hermes-plugins/hermes-coding-workspaces/tools.py:3-5`. These are not user-facing dashboard/docs copy, but they are stale maintainability signals.
3. Runtime projection can still mark a session active from legacy bridge or tmux evidence at `hermes-plugins/hermes-coding-workspaces/runtime_state.py:116-119`. This appears intentional as migration compatibility, and canonical send/control remains Herdr-only. If "Herdr-only runtime status" is interpreted strictly, this should be tightened before archive.

## Blockers

None.
