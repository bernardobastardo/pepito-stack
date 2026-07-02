# Tasks: Pepito OpenSpec task-tracking discipline

## Implementation tasks

- [x] Update parent Pepito OpenSpec routing.
  - File: `agents/pepito.md`
  - Add parent responsibility to pass OpenSpec artifact paths into apply/validate.
  - Add routing rule for stale or missing task tracking.
  - Evidence before checking done: prompt text names task-tracking status and routes defects to apply/prepare.

- [x] Make prepare create trackable OpenSpec tasks.
  - File: `agents/pepito-prepare.md`
  - Require checkbox-style tasks by default, or explicit equivalent status format.
  - Separate apply-owned implementation tasks from validate-owned validation tasks.
  - Require evidence expectations for tasks.
  - Evidence before checking done: generated prompt text would force future `tasks.md` artifacts to be updateable by later phases.

- [x] Make apply update task tracking.
  - File: `agents/pepito-apply.md`
  - Add OpenSpec task-tracking rules.
  - Require `apply-progress.md` evidence before marking tasks complete.
  - Forbid marking unsupported, aggregate-with-incomplete-children, validation-owned, blocked, skipped, or deferred tasks complete.
  - Extend `ApplyReport` with a task-tracking summary.
  - Evidence before checking done: prompt text includes all required task-state rules and report shape.

- [x] Make validation enforce task-tracking integrity.
  - File: `agents/pepito-validate.md`
  - Compare checked tasks against apply/validation evidence.
  - Return `FAIL` for unsupported completion, missing tracking for completed work, or wrong phase ownership.
  - Evidence before checking done: PASS/FAIL rules mention task-tracking integrity.

- [x] Make coherence validation check OpenSpec task status.
  - File: `agents/pepito-validate-coherence.md`
  - Add task-tracking consistency to scope and failure criteria.
  - Evidence before checking done: coherence checks require mapping checked tasks to evidence and scope.

## RED/GREEN validation tasks

- [x] Record the current gap before implementation.
  - Command: `grep -n "task_tracking\|task tracking\|update task checkboxes\|mark.*tasks" agents/pepito-apply.md agents/pepito-validate.md agents/pepito-validate-coherence.md`
  - Expected RED: current Pepito prompts do not contain the required explicit task-tracking contract, especially in `pepito-apply`.

- [x] Run inventory validation after prompt edits.
  - Command: `node scripts/verify-vstack-migration.mjs`
  - Expected GREEN: passes with existing agent/skill counts and approved Pi extension packages unchanged.

- [x] Run prompt sentinel checks after prompt edits.
  - Command: `grep -n "task_tracking\|Task Tracking\|tasks.md.*complete\|apply-progress.md.*evidence" agents/pepito.md agents/pepito-prepare.md agents/pepito-apply.md agents/pepito-validate.md agents/pepito-validate-coherence.md`
  - Expected GREEN: all changed Pepito prompts expose the new contract.

- [x] Confirm generated files were not edited directly.
  - Command: `git status --short .pi vstack.toml pi-extensions`
  - Expected GREEN: no generated `.pi/` or extension-package changes from this task.

## Validation checklist

- [x] `pepito-apply` now requires reading the full OpenSpec packet before writing.
- [x] `pepito-apply` now updates `tasks.md` status for completed apply-owned tasks.
- [x] `pepito-apply` now records evidence in `apply-progress.md` before checking off tasks.
- [x] `pepito-apply` now leaves blocked/deferred/validation-owned tasks incomplete.
- [x] `pepito-prepare` now emits trackable tasks with ownership/evidence expectations.
- [x] `pepito-validate` and `pepito-validate-coherence` now fail unsupported task completion.
- [x] No generic `orchestrator` prompt change is made.
- [x] Inventory validation passes.

## Review workload forecast

- Expected size: low/medium prompt-only diff across five agent files.
- Risk: medium because prompt contracts coordinate multiple agents and must not blur phase boundaries.
- Review focus: `pepito-apply` task-status rules, validation failure criteria, and preservation of source-catalog guardrails.
