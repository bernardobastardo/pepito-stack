# Apply Progress: herdr-coding-workspaces

## Prior Completed Apply Work

### Step 0: SDD artifact reconciliation

- Reconciled the canonical change id `herdr-coding-workspaces` and removed the stale wrong-id path after copying needed artifacts.
- Created/recovered proposal, design, tasks, and progress artifacts for the canonical change.
- Validation recorded at the time: proposal/design/tasks readback checks passed, wrong-id directory removal check passed, `node scripts/verify-vstack-migration.mjs` passed, and `git status --short` showed OpenSpec artifacts untracked.

### Work Unit 1: Package/API rename and settings compatibility

- Renamed `hermes-plugins/hermes-pi-workspaces` to `hermes-plugins/hermes-coding-workspaces`.
- Updated canonical plugin/package/dashboard identity to `hermes-coding-workspaces` and Coding Workspaces labels/routes.
- Added canonical `coding_workspace_*` tools while preserving legacy `pi_workspace_*` aliases.
- Updated config persistence so new writes use `vstack.extensionManager.config["hermes-coding-workspaces"]` and legacy `hermes-pi-workspaces` settings remain readable with diagnostics.
- Updated root/package docs and OpenSpec config runner paths.
- Validation recorded at the time: `python -m compileall -q hermes-plugins/hermes-coding-workspaces` passed, `python hermes-plugins/hermes-coding-workspaces/verify_plugin.py` passed, `node scripts/verify-vstack-migration.mjs` passed, compatibility grep found only intentional legacy references, and `git status --short` showed nothing staged.

### Work Unit 2: Herdr transport and harness launch

- Added `herdr_client.py` as the Herdr CLI adapter.
- Added canonical harness config support with built-ins for `pi`, `claude-code`, `opencode`, and `codex`, plus custom harness command/argv/env support.
- Added Herdr config for CLI bin, focus, split direction, enabled/require flags.
- Updated workspace launch/control metadata to record Herdr workspace/tab/pane identifiers and harness identity.
- Updated prompt/control delivery to use `herdr pane send-text` with the recorded pane id and no `pi-bridge` or tmux send-key fallback.
- Recorded Herdr command/API evidence in validation docs.
- Validation recorded at the time: compileall passed, verify_plugin passed, vstack migration verification passed, read-only `herdr status server` and `herdr --version` passed, and `git status --short` showed nothing staged.

### Work Unit 3: Dashboard, runtime state, docs, and migration validation

- Updated dashboard/runtime projections to include selected harness identity, Herdr transport status, Herdr pane/workspace ids, and canonical plugin metadata.
- Updated dashboard bundle/backend/config editor metadata for Harness and Herdr communication sections while demoting bridge/tmux fields to legacy compatibility.
- Updated control/open status wording and runtime reasons to report Herdr harness launch/status.
- Rewrote package README and validation notes around Herdr-owned communication, selectable harnesses, dashboard projection, validation, and migration compatibility.
- Extended verification for dashboard copy, Herdr transport/harness fields, config editor sections, and absence of stale canonical dashboard copy.
- Validation recorded at the time: compileall passed, verify_plugin passed, vstack migration verification passed, stale-wording grep was classified as intentional compatibility/history/negative-test references, read-only Herdr status/version passed, and `git status --short` showed nothing staged.

## Urgent Bugfix: Herdr duplicate/no-harness regression

### Workload / Work-Unit Boundary

- Step: standalone urgent `sdd-apply` bugfix on archived Herdr coding workspaces change.
- Scope decision: parent selected a focused minimal runtime fix and regression tests despite the archived tasks file carrying high workload guards.
- Boundary: only Herdr workspace reuse, verified harness launch, focused regression coverage, validation notes, and this progress note were changed. No staging, commits, pushes, live Herdr workspace creation, or duplicate workspace deletion were performed.

### Completed Tasks

- Made Herdr launch reuse first: recorded Herdr workspace/tab/pane metadata is verified before creation, and same-label Herdr workspaces are discovered with read-only list/get calls before `workspace create` runs.
- Prevented repeated Herdr tab/pane creation when valid recorded or discovered Herdr evidence exists.
- Switched selected harness launch to the verified `herdr agent start <name> ... -- <argv...>` mechanism instead of pane-level shell command execution.
- Kept status/runtime/dashboard polling read-only; regression coverage exercises state and dashboard polling without create commands.
- Preserved explicit Herdr unavailable diagnostics and avoided tmux or `pi-bridge` fallback as communication paths.
- Recorded read-only Herdr evidence for `herdr status server`, `herdr --version`, command help, and duplicate `pepito-deterministic-case` workspaces `w6`, `w7`, `w8`.

### Files Changed

- `hermes-plugins/hermes-coding-workspaces/herdr_client.py`
- `hermes-plugins/hermes-coding-workspaces/workspace_manager.py`
- `hermes-plugins/hermes-coding-workspaces/verify_plugin.py`
- `hermes-plugins/hermes-coding-workspaces/docs/validation.md`
- `openspec/changes/archive/2026-06-18-herdr-coding-workspaces/apply-progress.md`

### Validation Evidence

| Command / Check | Result |
|---|---|
| `python -m compileall -q hermes-plugins/hermes-coding-workspaces` | Passed. |
| `python hermes-plugins/hermes-coding-workspaces/verify_plugin.py` | Passed; final JSON reported `native_workspace_verification: ok`. Expected dashboard error-probe tracebacks appeared during smoke coverage. |
| `herdr status server` | Passed/read-only; Herdr server reported running, version `0.7.0`, protocol `14`, compatible `yes`, socket `/home/bernat/.config/herdr/herdr.sock`. |
| `herdr --version` | Passed/read-only; `herdr 0.7.0`. |
| `herdr agent --help` | Passed/read-only; verified `herdr agent start <name> [--cwd PATH] [--workspace ID] [--tab ID] [--split right\|down] [--env KEY=VALUE] [--focus\|--no-focus] -- <argv...>`. |
| `herdr agent start --help` | Returned exit 2 with exact usage, confirming the same command contract. |
| `herdr workspace --help`, `herdr tab --help`, `herdr pane --help` | Passed/read-only; verified list/get/create/close and pane read/send/run command surfaces. |
| `herdr workspace list` | Passed/read-only; observed duplicate `pepito-deterministic-case` workspaces `w6`, `w7`, and `w8`. |
| `node scripts/verify-vstack-migration.mjs` | Passed; `vstack migration inventory OK`. |
| `git status --short` | Passed/read-only; showed prior rename/untracked OpenSpec working-tree state with nothing staged. |

### Deviations From Design

- This fix intentionally uses `herdr agent start` for harness launch because local Herdr help verifies it as the agent-start contract. It leaves richer agent send/read semantics for future work and continues prompt delivery through `pane send-text` using the recorded pane id.
- Existing compatibility names and legacy metadata fields remain unchanged.

### Remaining Tasks

- No additional apply tasks remain in this focused bugfix.
- Do not delete `w6`, `w7`, or `w8`; report verified manual cleanup commands only.

## Focused Follow-Up Bugfix: Herdr root tab reuse

### Workload / Work-Unit Boundary

- Step: standalone focused `sdd-apply` blocker fix after fresh reviewer verdict.
- Scope decision: parent selected only root tab/pane reuse, regression coverage, and small safe recorded-pane validation.
- Boundary: no staging, commits, pushes, live Herdr workspace creation, live workspace deletion, broad docs rewrite, or unrelated cleanup.

### Completed Tasks

- Captured `root_tab` / `root_pane` evidence from `herdr workspace create` and reused the returned tab id for `herdr agent start` instead of creating an extra tab.
- Added context validation for recorded Herdr pane reuse so surfaced `workspace_id`, `tab_id`, and `cwd` must match the selected workspace before the pane is reused.
- Updated fake Herdr regression coverage so new workspace creation returns root tab/pane evidence and asserts no `tab create` or `pane split` call occurs.
- Preserved the prior repeated-create/idempotent harness path through `herdr agent start` and Herdr prompt delivery.

### Files Changed

- `hermes-plugins/hermes-coding-workspaces/workspace_manager.py`
- `hermes-plugins/hermes-coding-workspaces/verify_plugin.py`
- `openspec/changes/archive/2026-06-18-herdr-coding-workspaces/apply-progress.md`

### Validation Evidence

| Command / Check | Result |
|---|---|
| `python -m compileall -q hermes-plugins/hermes-coding-workspaces` | Passed. |
| `python hermes-plugins/hermes-coding-workspaces/verify_plugin.py` | Passed; expected dashboard error-probe tracebacks appeared during smoke coverage and final JSON reported `native_workspace_verification: ok`. |
| `node scripts/verify-vstack-migration.mjs` | Passed; `vstack migration inventory OK`. |
| `git status --short` | Passed/read-only; showed prior rename/untracked OpenSpec working-tree state with nothing staged. |

### Deviations From Design

- None beyond the focused bugfix boundary. Herdr communication remains routed through `herdr agent start` and `pane send-text` as established by the previous apply step.

### Remaining Tasks

- No additional apply tasks remain in this focused follow-up bugfix.

## Focused Bugfix: Simplified create contract

### Workload / Work-Unit Boundary

- Step: standalone focused `sdd-apply` bugfix for the public create contract.
- Scope decision: limit changes to the Hermes coding workspaces package, public create schema, sequential task-id generation, and directly related validation/docs.
- Boundary: no `vstack.toml` edits, no package rename, no broad runtime refactor, and no live Herdr workspace smoke were performed.

### Completed Tasks

- Simplified `pi_workspace_create` / `coding_workspace_create` to expose only the public `project_key` input with optional `prompt` and `harness`.
- Implemented sequential project-scoped task ids in the form `PROJECTKEY-L-0001` via a repo-local counter file under the workspace root.
- Kept legacy direct-call compatibility in the backend path for existing non-public callers while removing those inputs from the public create schema.
- Updated create-focused verification and user-facing create examples to reflect the simplified contract and sequential ids.

### Files Changed

- `hermes-plugins/hermes-coding-workspaces/schemas.py`
- `hermes-plugins/hermes-coding-workspaces/workspace_manager.py`
- `hermes-plugins/hermes-coding-workspaces/verify_plugin.py`
- `hermes-plugins/hermes-coding-workspaces/README.md`
- `hermes-plugins/hermes-coding-workspaces/docs/validation.md`
- `openspec/changes/archive/2026-06-18-herdr-coding-workspaces/apply-progress.md`

### Validation Evidence

| Command / Check | Result |
|---|---|
| `python -m compileall -q hermes-plugins/hermes-coding-workspaces` | Passed. |
| `python hermes-plugins/hermes-coding-workspaces/verify_plugin.py` | Passed; final JSON reported `native_workspace_verification: ok`. Intentional dashboard API error-probe tracebacks appeared during smoke coverage. |
| `node scripts/verify-vstack-migration.mjs` | Passed; `vstack migration inventory OK`. |
| `git status --short` | Passed; showed only the expected modified Hermes workspace files and this progress note. |

### Deviations From Design

- The public create schema is narrower than the older migration-era contract and intentionally omits task/repo/cwd/prompt-file inputs.
- The backend still accepts legacy direct-call task identifiers so existing internal paths do not break during migration.

### Remaining Tasks

- No additional apply tasks remain for this focused create-contract bugfix.

## Focused Bugfix: Configurable task-id middle token

### Workload / Work-Unit Boundary

- Step: standalone focused `sdd-apply` bugfix for the task-id middle token option.
- Scope decision: limit changes to the Hermes coding workspaces package, config schema/UI, sequential task-id generation, tests, and directly related docs.
- Boundary: no `vstack.toml` edits, no contract expansion, and no unrelated runtime changes were performed.

### Completed Tasks

- Added the `taskIdMiddleToken` plugin option with default `L` and exposed it in the backend config schema/UI.
- Normalized and validated the configured token at config load/save time so persisted settings and generated task ids stay in sync.
- Updated sequential id generation to use the configured token while keeping per-project counters and the simplified create contract unchanged.
- Extended verification to cover config validation, config serialization, editor metadata, and generated ids for custom token settings.

### Files Changed

- `hermes-plugins/hermes-coding-workspaces/config.py`
- `hermes-plugins/hermes-coding-workspaces/config_tools.py`
- `hermes-plugins/hermes-coding-workspaces/dashboard/plugin_api.py`
- `hermes-plugins/hermes-coding-workspaces/schemas.py`
- `hermes-plugins/hermes-coding-workspaces/workspace_manager.py`
- `hermes-plugins/hermes-coding-workspaces/verify_plugin.py`
- `hermes-plugins/hermes-coding-workspaces/README.md`
- `hermes-plugins/hermes-coding-workspaces/docs/validation.md`
- `openspec/changes/archive/2026-06-18-herdr-coding-workspaces/apply-progress.md`

### Validation Evidence

| Command / Check | Result |
|---|---|
| `python -m compileall -q hermes-plugins/hermes-coding-workspaces` | Passed. |
| `python hermes-plugins/hermes-coding-workspaces/verify_plugin.py` | Passed; final JSON reported `native_workspace_verification: ok`. Expected dashboard API error-probe tracebacks appeared during smoke coverage. |
| `node scripts/verify-vstack-migration.mjs` | Passed; `vstack migration inventory OK`. |
| `git status --short` | Passed; showed the expected modified Hermes workspace files and this progress note. |

### Deviations From Design

- None beyond the scoped option addition. The option is intentionally canonical in config and serialized as `taskIdMiddleToken` while the create contract remains unchanged.

### Remaining Tasks

- No additional apply tasks remain for this focused token-option bugfix.
