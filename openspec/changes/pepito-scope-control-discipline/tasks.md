# Tasks: Pepito scope-control discipline

## Implementation tasks

- [x] Add parent scope-control routing.
  - File: `agents/pepito.md`
  - Add a scope-control rule that treats the prepared OpenSpec boundary as source of truth.
  - Require new scope/milestones to route to human approval or a separate change.
  - Allow corrections needed to fulfill original scope.
  - Evidence before checking done: prompt text names the scope boundary, new-milestone prohibition, and repair routing.

- [x] Make prepare capture scope boundaries.
  - File: `agents/pepito-prepare.md`
  - Require in-scope outcomes, non-goals, out-of-scope work, allowed corrections, and delivery boundary in OpenSpec artifacts.
  - Require tasks/milestones to map to scope items or acceptance criteria.
  - Return `needs-human` when scope cannot be bounded safely.
  - Evidence before checking done: prompt text requires these artifact sections and task traceability.

- [x] Make apply reject new scope and milestones.
  - File: `agents/pepito-apply.md`
  - Define allowed corrections versus forbidden new scope.
  - Require apply to stop with `needs-prepare` or `blocked` before implementing out-of-scope milestones.
  - Require allowed corrections to be recorded in `apply-progress.md` without becoming new milestones.
  - Evidence before checking done: prompt text preserves task-tracking rules and adds the scope gate.

- [x] Make validation fail scope drift.
  - File: `agents/pepito-validate.md`
  - Check changed files, task tracking, apply report, and validator outputs against the approved scope boundary.
  - Return `FAIL` for unsupported milestones, out-of-scope work, or silently changed acceptance criteria.
  - Evidence before checking done: PASS/FAIL rules mention scope drift and unsupported milestones.

- [x] Make coherence validation check milestone traceability.
  - File: `agents/pepito-validate-coherence.md`
  - Require tasks/milestones to map to approved scope or evidence-backed required corrections.
  - Treat unapproved new milestones as blocking scope creep.
  - Evidence before checking done: coherence rubric distinguishes required correction from expansion.

## RED/GREEN validation tasks

- [x] Record the current gap before implementation.
  - Command: `grep -n "scope boundary\|new milestones\|allowed corrections\|out-of-scope" agents/pepito.md agents/pepito-prepare.md agents/pepito-apply.md agents/pepito-validate.md agents/pepito-validate-coherence.md`
  - Expected RED: current prompts have general scope language but do not define the requested strict scope boundary and new-milestone prohibition across all Pepito phases.

- [x] Run prompt sentinel checks after prompt edits.
  - Command: `grep -n "scope boundary\|new milestones\|allowed corrections\|out-of-scope\|scope drift" agents/pepito.md agents/pepito-prepare.md agents/pepito-apply.md agents/pepito-validate.md agents/pepito-validate-coherence.md`
  - Expected GREEN: all changed prompts expose the scope-control contract.

- [x] Run inventory validation after prompt edits.
  - Command: `node scripts/verify-vstack-migration.mjs`
  - Expected GREEN: passes with approved extension packages unchanged.

- [x] Verify generated/source boundaries.
  - Command: `git status --short .pi vstack.toml pi-extensions agents/orchestrator.md`
  - Expected GREEN: no generated `.pi/`, `vstack.toml`, extension, or generic orchestrator change from this task.

- [x] Refresh project install only if needed.
  - Command: `vstack refresh --scope project && vstack verify --scope project`
  - Expected GREEN: project-scoped install matches source if this task updates installed project agents.
  - Note: record and preserve any `.vstack-lock.json` changes if refresh updates source hashes.

## Validation checklist

- [x] Initial scope boundary is required in OpenSpec artifacts.
- [x] Non-goals and out-of-scope work are required before apply.
- [x] Tasks/milestones must map to approved scope or acceptance criteria.
- [x] Apply distinguishes allowed corrections from forbidden new scope.
- [x] Apply stops before implementing new milestones outside scope.
- [x] Validation fails scope drift and unsupported milestones.
- [x] Coherence validator checks milestone traceability.
- [x] Prior Task Git Manager and OpenSpec task-tracking changes remain intact.
- [x] No generic `orchestrator` prompt change is made.
- [x] Inventory validation passes.

## Review workload forecast

- Expected size: low/medium prompt-only diff across five Pepito files.
- Risk: medium because strict scope control must not block necessary corrections.
- Review focus: separation between original-scope corrections and new scope, route-to-human behavior, and preservation of existing task-tracking prompt additions.
