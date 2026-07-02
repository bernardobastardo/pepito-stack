# Apply Progress: pepito-scope-control-discipline

## Status

Applied on 2026-06-30.

## RED evidence

- Command: `grep -n "scope boundary\|new milestones\|allowed corrections\|out-of-scope" agents/pepito.md agents/pepito-prepare.md agents/pepito-apply.md agents/pepito-validate.md agents/pepito-validate-coherence.md`
- Result: failed as expected with exit 1 and no output.
- Evidence: current Pepito prompts had general scope wording but not the explicit scope boundary, allowed corrections, out-of-scope, and new-milestone contract across all Pepito phases.

## Implementation evidence

- Completed task: Add parent scope-control routing.
  - Files changed: `agents/pepito.md`.
  - Evidence: prompt now treats the OpenSpec scope boundary as source of truth, passes scope/non-goals/allowed corrections into apply and validate, allows necessary corrections, and routes scope expansion/new milestones to prepare plus human approval or a separate change.

- Completed task: Make prepare capture scope boundaries.
  - Files changed: `agents/pepito-prepare.md`.
  - Evidence: prompt now requires in-scope outcomes, non-goals, out-of-scope work, allowed corrections, delivery boundary, boundary-defining acceptance criteria, deferred work handling, task traceability, and `needs-human` when scope cannot be bounded safely.

- Completed task: Make apply reject new scope and milestones.
  - Files changed: `agents/pepito-apply.md`.
  - Evidence: prompt now defines allowed corrections versus forbidden new scope, requires stopping with `needs-prepare` or `blocked` before out-of-scope milestones, records corrections in `apply-progress.md`, and preserves task tracking.

- Completed task: Make validation fail scope drift.
  - Files changed: `agents/pepito-validate.md`.
  - Evidence: prompt now checks task tracking, changed files, apply report, validator outputs, and scope boundary; returns `FAIL` for scope-expanded task tracking, unsupported milestones, out-of-scope work, or silently changed acceptance criteria.

- Completed task: Make coherence validation check milestone traceability.
  - Files changed: `agents/pepito-validate-coherence.md`.
  - Evidence: prompt now checks scope boundary clarity, milestone/task traceability to approved scope or evidence-backed required corrections, and treats unapproved new milestones as blocking scope creep.

## Validation evidence

- Command: `grep -n "scope boundary\|new milestones\|allowed corrections\|out-of-scope\|scope drift" agents/pepito.md agents/pepito-prepare.md agents/pepito-apply.md agents/pepito-validate.md agents/pepito-validate-coherence.md`
- Result: passed.
- Output summary: all five changed prompts expose scope boundary, new-milestone, allowed-correction, out-of-scope, or scope-drift language.

- Command: `node scripts/verify-vstack-migration.mjs`
- Result: passed.
- Output summary: `vstack migration inventory OK`

- Command: `vstack verify --scope project`
- Initial result: failed before refresh because `pepito-validate` and `pepito-validate-coherence` source hashes changed but project install still had old generated copies.
- Refresh command: `vstack refresh --scope project`
- Refresh result: passed; updated `pepito-validate` and `pepito-validate-coherence` installed copies and `.vstack-lock.json` source hashes. Generated `vstack-local.toml` was removed after refresh.
- Final result: passed.
- Output summary: `6 checked, 6 OK, 0 failed`

- Command: `git diff --check`
- Result: passed.
- Output summary: no whitespace errors.

- Command: `git status --short .pi vstack.toml pi-extensions agents/orchestrator.md`
- Result: passed.
- Output summary: no generated `.pi/`, `vstack.toml`, extension, or generic orchestrator changes from this task.

## Task tracking evidence

- `tasks.md` was updated only after this evidence was recorded.
- All apply-owned implementation, RED/GREEN validation, and validation checklist tasks are complete for this prompt-only apply pass.
- No blocked, deferred, skipped, validation-owned, or human-owned task was marked complete by apply.

## Remaining risks

- Prompt-only discipline needs Pepito validation review to confirm wording prevents scope expansion without blocking necessary corrections.
