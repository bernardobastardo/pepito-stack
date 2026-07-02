# Spec: Pepito scope-control discipline

## Requirement: Initial scope boundary is explicit

OpenSpec-backed Pepito work MUST define the initial approved scope before implementation begins.

Acceptance criteria:

- `agents/pepito-prepare.md` requires `proposal.md`, `spec.md`, `design.md`, and `tasks.md` to capture:
  - in-scope outcomes;
  - non-goals and out-of-scope work;
  - accepted corrections or direction changes that may be needed to fulfill the original task;
  - review/delivery boundary.
- `agents/pepito.md` treats the prepared scope boundary as the source of truth for apply and validate.
- If initial requirements are ambiguous enough that scope cannot be bounded, `pepito-prepare` returns `needs-human` rather than inventing scope.

## Requirement: Tasks and milestones map to approved scope

Pepito OpenSpec tasks, milestones, and task-tracking entries MUST map to the original approved scope and acceptance criteria.

Acceptance criteria:

- `agents/pepito-prepare.md` requires each milestone/task group to cite the scope item, requirement, or acceptance criterion it supports.
- `agents/pepito-prepare.md` forbids adding speculative future milestones to the active task plan.
- `agents/pepito-apply.md` must not create or complete tasks/milestones that are not traceable to the approved scope unless it stops for prepare/human approval.
- Existing task-tracking discipline remains intact: completed tasks still require `apply-progress.md` evidence before completion.

## Requirement: Corrections are allowed; new scope is not

Pepito apply work MAY change direction, adjust implementation details, or refactor when necessary to satisfy the original approved task. It MUST NOT add adjacent features, opportunistic cleanup, or new milestones outside that task.

Acceptance criteria:

- `agents/pepito-apply.md` defines allowed corrections as work required to satisfy approved acceptance criteria, fix discovered defects in the chosen implementation path, or keep the implementation coherent within approved files/behavior.
- `agents/pepito-apply.md` defines new scope as new user-visible behavior, unrelated cleanup, new milestones, new integrations, or work not needed for the approved acceptance criteria.
- `agents/pepito-apply.md` returns `needs-prepare` or `blocked` when a requested or discovered change would expand scope.
- `agents/pepito-apply.md` records allowed corrections in `apply-progress.md` without marking them as new milestones.

## Requirement: Pepito routes scope expansion safely

Pepito MUST route scope expansion requests to the human or a separate change rather than allowing them into the active implementation loop.

Acceptance criteria:

- `agents/pepito.md` says scope expansion discovered mid-loop requires `pepito-prepare` adjustment plus human approval, or a separate OpenSpec change.
- `agents/pepito.md` may continue automatically for corrections needed to fulfill original scope when apply/validate evidence supports them.
- `agents/pepito.md` does not treat new milestones as part of the current loop unless the scope boundary is explicitly updated and approved.

## Requirement: Validation fails scope drift

Pepito validation MUST fail if implementation, task tracking, or milestones drift beyond approved scope.

Acceptance criteria:

- `agents/pepito-validate.md` checks the apply report, task tracking, changed files, and validators against the original scope boundary.
- `agents/pepito-validate.md` returns `FAIL` for unsupported milestones, out-of-scope work, scope-expanded task tracking, or acceptance criteria that were silently changed.
- `agents/pepito-validate-coherence.md` checks that tasks/milestones map to approved scope and flags scope creep as a blocking finding.

## Requirement: Source catalog guardrails stay intact

This change MUST stay within source catalog prompt files and OpenSpec artifacts.

Acceptance criteria:

- No generated `.pi/` file is edited directly.
- Approved Pi extension packages remain unchanged.
- `node scripts/verify-vstack-migration.mjs` passes after implementation.
