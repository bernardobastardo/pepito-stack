# Tasks: Remove `pepito-validate-endtoend`

## Implementation tasks

- [x] Delete the duplicate validator agent.
  - File: `agents/pepito-validate-endtoend.md`
  - Action: delete.
  - Evidence before checking done: file no longer exists and inventory script rejects its presence.

- [x] Update parent Pepito validation specialist list.
  - File: `agents/pepito.md`
  - Replace `pepito-validate-endtoend` plus `pepito-validate-qa` with only `pepito-validate-qa` for QA/E2E responsibility.
  - Preserve OpenSpec task-tracking and scope-control stacked prompt changes.
  - Evidence before checking done: grep shows no `pepito-validate-endtoend` in `agents/pepito.md` and QA/E2E responsibility remains present.

- [x] Update validation coordinator routing and report contract.
  - File: `agents/pepito-validate.md`
  - Remove `pepito-validate-endtoend` from frontmatter allowlist.
  - Remove endtoend specialist and invocation rules.
  - Route user-visible/browser/terminal/CLI/API/workflow/E2E checks to `pepito-validate-qa`.
  - Remove `validator_results.endtoend` and `endtoend` enum value.
  - Preserve task-tracking and scope-control contract fields.
  - Evidence before checking done: grep shows no removed validator name or `validator_results.endtoend` contract.

- [x] Update QA validator ownership wording.
  - File: `agents/pepito-validate-qa.md`
  - State that QA owns QA/E2E validation.
  - Remove alias wording that references `pepito-validate-endtoend`.
  - Evidence before checking done: grep shows no removed validator reference and prompt still covers end-to-end behavior.

- [x] Update vstack frontmatter overrides.
  - File: `vstack.toml`
  - Remove `pepito-validate-endtoend` from `pepito-validate.allowed-subagents`.
  - Remove `pepito-validate-endtoend = { pane = false }`.
  - Evidence before checking done: grep shows no removed validator in `vstack.toml`.

- [x] Update inventory validation.
  - File: `scripts/verify-vstack-migration.mjs`
  - Reduce expected agent count by one.
  - Remove `pepito-validate-endtoend.md` from required agents.
  - Add a guard that fails if `agents/pepito-validate-endtoend.md` exists.
  - Evidence before checking done: inventory validation passes and would reject the removed file if restored.

- [x] Clean project install and lock state through vstack tooling.
  - Files: `.vstack-lock.json`, ignored `.pi/agents/*` generated state.
  - Preferred commands: `vstack remove --scope project pepito-validate-endtoend`, then `vstack refresh --scope project`, then `vstack verify --scope project`.
  - Evidence before checking done: `.vstack-lock.json` has no `pepito-validate-endtoend` entry and project verify passes.

## RED/GREEN validation tasks

- [x] Record current live-reference gap before implementation.
  - Command: `grep -R "pepito-validate-endtoend\|validator_results:[[:space:]]*$\|endtoend:" agents vstack.toml scripts/verify-vstack-migration.mjs .vstack-lock.json`
  - Expected RED: current live source and lock state contain `pepito-validate-endtoend` references.

- [x] Run live-reference cleanup check after implementation.
  - Command: `grep -R "pepito-validate-endtoend" agents vstack.toml scripts/verify-vstack-migration.mjs .vstack-lock.json`
  - Expected GREEN: no matches.

- [x] Confirm QA/E2E responsibility remains clear.
  - Command: `grep -n "QA/E2E\|end-to-end\|browser\|terminal\|CLI\|workflow" agents/pepito.md agents/pepito-validate.md agents/pepito-validate-qa.md`
  - Expected GREEN: QA validator remains responsible for E2E/user-facing validation.

- [x] Run catalog inventory validation.
  - Command: `node scripts/verify-vstack-migration.mjs`
  - Expected GREEN: passes with expected agent count reduced by one and approved extension packages unchanged.

- [x] Run project install verification after vstack cleanup.
  - Command: `vstack verify --scope project`
  - Expected GREEN: project lock/install state matches source.

- [x] Verify generated/source boundaries.
  - Command: `git status --short .pi pi-extensions agents/orchestrator.md`
  - Expected GREEN: no committed generated `.pi/`, extension, or generic orchestrator changes from this task.

## Validation checklist

- [x] `agents/pepito-validate-endtoend.md` is deleted.
- [x] `agents/pepito.md` mentions only `pepito-validate-qa` for QA/E2E validation.
- [x] `agents/pepito-validate.md` has no `endtoend` validator result or enum field.
- [x] `agents/pepito-validate-qa.md` owns QA/E2E and no longer references the removed validator.
- [x] `vstack.toml` no longer references the removed validator.
- [x] `scripts/verify-vstack-migration.mjs` expects the new agent inventory and rejects the removed file.
- [x] `.vstack-lock.json` no longer references the removed validator after vstack cleanup.
- [x] Prior Task Git Manager, OpenSpec task-tracking, and scope-control changes remain intact.
- [x] Approved Pi extension package set remains unchanged.

## Review workload forecast

- Expected size: low/medium, mostly one deletion plus reference cleanup.
- Risk: medium because stale project lock/generated install references can leave the agent available even after source deletion.
- Review focus: no live references remain, QA responsibility remains clear, and vstack lock/install cleanup is evidence-backed.
