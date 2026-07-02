# Design: Pepito scope-control discipline

## Current findings

- `agents/pepito.md` already asks for scope boundaries in apply prompts and asks humans when scope changes materially, but it does not define a strict rule for rejecting new milestones during a running task.
- `agents/pepito-prepare.md` creates OpenSpec artifacts and task tracking, but it does not explicitly require a scope boundary section with non-goals, allowed corrections, and out-of-scope examples.
- `agents/pepito-apply.md` already says to implement only the approved plan and refactor only inside scope, but it needs a concrete distinction between allowed corrections and forbidden new scope/milestones.
- `agents/pepito-validate.md` already validates specs/tasks and task tracking, but it needs explicit scope-drift checks.
- `agents/pepito-validate-coherence.md` already checks scope creep generally; it should specifically check milestone/task traceability to the approved scope boundary.
- Prior stacked changes have added Task Git Manager and OpenSpec task-tracking behavior. This change should build on those prompts, not overwrite them.

## Architecture

This is a prompt-contract change across the Pepito agent pack. No runtime code, new extension, or inventory count change is expected.

### `agents/pepito.md`

Add a `Scope Control` subsection near OpenSpec task tracking or the Pepito flow:

- Treat the prepared scope boundary as the source of truth.
- Continue automatically for corrections needed to fulfill original scope.
- Stop and route to `pepito-prepare` plus human approval, or a separate change, when work would add new milestones or adjacent scope.
- Do not allow task/milestone expansion inside the current apply/validate loop just because work is already in progress.
- Pass the scope boundary into apply and validate prompts.

### `agents/pepito-prepare.md`

Strengthen artifact requirements:

- `proposal.md`: include in-scope outcomes, non-goals, out-of-scope work, allowed correction categories, rollback, and success criteria.
- `spec.md`: include acceptance criteria that define the boundary.
- `design.md`: include touched files, data/control flow, and explicit alternatives/deferred work without converting them into active tasks.
- `tasks.md`: each milestone/task group should cite the scope item or acceptance criterion it supports.
- Return `needs-human` when a scope boundary cannot be defined safely.

### `agents/pepito-apply.md`

Add an `Approved Scope Boundary` or `Scope Control` section:

- Read the scope/non-goal sections before editing.
- Allowed corrections: changes necessary to satisfy original acceptance criteria, repair defects discovered while implementing that scope, keep tests meaningful, or preserve architecture within approved boundaries.
- Forbidden new scope: adjacent features, opportunistic cleanup, new integrations, new user-visible behavior, broad refactors, new milestones, or tasks not required for approved criteria.
- If forbidden new scope appears necessary or is requested mid-run, stop with `needs-prepare` or `blocked`; do not implement it.
- Record allowed corrections in `apply-progress.md` as deviations/corrections, not as new milestones.
- Preserve task-tracking rules from the prior change.

### `agents/pepito-validate.md`

Add scope gate checks:

- Compare apply report, task tracking, changed files, and validator outputs against `proposal.md`/`spec.md`/`design.md` scope boundary.
- Return `FAIL` when completed tasks/milestones are not traceable to approved scope.
- Return `FAIL` when acceptance criteria were silently changed to fit implementation.
- Route unclear scope to `pepito-prepare` and true expansion to human decision/separate change.

### `agents/pepito-validate-coherence.md`

Strengthen the existing scope-control rubric:

- Require each task/milestone group to map to approved scope or an approved correction.
- Treat unapproved milestone additions as blocking scope creep.
- Distinguish required correction from expansion using evidence in `apply-progress.md` and OpenSpec artifacts.

## Data flow

1. `pepito-prepare` captures the scope boundary in OpenSpec artifacts and creates task/milestone groups that cite that boundary.
2. `pepito` delegates apply with the scope boundary and task-tracking expectations.
3. `pepito-apply` implements only approved scope plus necessary corrections, records corrections in `apply-progress.md`, and refuses new milestones.
4. `pepito-validate` checks implementation and task tracking against the original scope boundary.
5. `pepito` routes failures: unclear boundary to prepare, implementation drift to apply, true new scope to human approval or a separate change.

## Alternatives considered

- Update only `pepito-apply`: rejected because scope must be captured during prepare and enforced by parent/validation.
- Add a scope-validation script: rejected as unnecessary for this prompt-only catalog change.
- Modify `agents/orchestrator.md`: rejected because the request targets Pepito agents.
- Ban all direction changes: rejected because user explicitly allows corrections/direction changes needed for the original task.

## Implementation boundary

Expected prompt-only changes:

- `agents/pepito.md`
- `agents/pepito-prepare.md`
- `agents/pepito-apply.md`
- `agents/pepito-validate.md`
- `agents/pepito-validate-coherence.md`

No changes are expected in:

- `agents/orchestrator.md`
- `vstack.toml`
- `pi-extensions/`
- generated `.pi/`
- inventory counts

## Review workload forecast

Low to medium. The diff should be limited to five Pepito prompt files plus this OpenSpec plan. Review should focus on whether the prompts prevent new milestones without blocking legitimate corrections required by the original task.
