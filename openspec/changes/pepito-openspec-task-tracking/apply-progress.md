# Apply Progress: pepito-openspec-task-tracking

## Status

Applied on 2026-06-30.

## RED evidence

- Command: `grep -n "task_tracking\|task tracking\|update task checkboxes\|mark.*tasks" agents/pepito-apply.md agents/pepito-validate.md agents/pepito-validate-coherence.md`
- Result: failed as expected with exit 1 and no output.
- Evidence: current Pepito prompts did not contain the explicit task-tracking contract before implementation.

## Implementation evidence

- Updated `agents/pepito.md` with OpenSpec task-tracking routing responsibilities, required artifact-path handoff, apply `task_tracking` expectations, and routing for stale/missing tracking.
- Updated `agents/pepito-prepare.md` so `tasks.md` guidance requires checkbox-friendly tasks, phase ownership, evidence expectations, and parent/child completion rules.
- Updated `agents/pepito-apply.md` so apply reads the full OpenSpec packet, writes `apply-progress.md` evidence before completing tasks, updates only apply-owned `tasks.md` status, and reports `task_tracking` changes.
- Updated `agents/pepito-validate.md` so validation checks task completion against apply/validation evidence, commands, changed files, and phase ownership before PASS.
- Updated `agents/pepito-validate-coherence.md` so coherence validation rejects unsupported task completion, missing task status, wrong phase ownership, and task-related scope creep.

## Validation evidence

- Command: `node scripts/verify-vstack-migration.mjs`
- Result: passed.
- Output summary: `vstack migration inventory OK`

- Command: `vstack verify --scope project`
- Initial result: failed before refresh because `pepito-validate` and `pepito-validate-coherence` source hashes changed but project install still had old generated copies.
- Refresh command: `vstack refresh --scope project`
- Refresh result: passed; updated `pepito-validate` and `pepito-validate-coherence` installed copies and `.vstack-lock.json` source hashes.
- Final result: passed.
- Output summary: `6 checked, 6 OK, 0 failed`

- Command: `git diff --check`
- Result: passed.
- Output summary: no whitespace errors.

- Command: `grep -n "task_tracking\|Task Tracking\|tasks.md.*complete\|apply-progress.md.*evidence" agents/pepito.md agents/pepito-prepare.md agents/pepito-apply.md agents/pepito-validate.md agents/pepito-validate-coherence.md`
- Result: passed.
- Output summary: all changed Pepito prompts expose the task-tracking contract.

- Command: `git status --short .pi vstack.toml pi-extensions`
- Result: passed.
- Output summary: no generated `.pi/`, `vstack.toml`, or `pi-extensions` changes from this task.

## Task tracking evidence

- `tasks.md` was updated after this evidence was recorded.
- All implementation, RED/GREEN, and validation checklist tasks are complete for this prompt-only apply pass.
- No blocked, deferred, skipped, validation-owned, or human-owned tasks were completed by apply.

## Remaining risks

- Prompt-only behavior still needs Pepito validation review for coherence and enforcement quality.
