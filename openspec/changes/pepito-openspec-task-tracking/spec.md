# Spec: Pepito OpenSpec task tracking

## Requirement: Pepito agents follow the full OpenSpec packet

Pepito agents MUST treat the OpenSpec change packet as the source of truth for scoped work. When available, this includes:

- `openspec/config.yaml`
- `openspec/changes/{change}/proposal.md`
- `openspec/changes/{change}/spec.md` or `openspec/changes/{change}/specs/**/spec.md`
- `openspec/changes/{change}/design.md`
- `openspec/changes/{change}/tasks.md`
- `openspec/changes/{change}/apply-progress.md`
- `openspec/changes/{change}/validation-report.md`

Acceptance criteria:

- `agents/pepito.md` tells the parent to pass OpenSpec artifact paths into prepare/apply/validate prompts and expect task-tracking status in reports.
- `agents/pepito-apply.md` explicitly requires reading all relevant OpenSpec artifacts before writing.
- `agents/pepito-validate.md` explicitly checks task status against apply and validation evidence.

## Requirement: Prepare creates trackable tasks

`pepito-prepare` MUST create `tasks.md` entries that later agents can update without ambiguity.

Acceptance criteria:

- `agents/pepito-prepare.md` requires checkbox-style implementation, RED/GREEN, and validation tasks, or an explicit equivalent status format when checkboxes are unsuitable.
- `tasks.md` guidance requires evidence expectations for tasks that will be marked complete.
- `tasks.md` guidance separates implementation tasks from validation tasks so apply and validate do not claim each other's work.

## Requirement: Apply marks completed tasks with evidence

`pepito-apply` MUST update task tracking when it completes work.

Acceptance criteria:

- `agents/pepito-apply.md` requires updating `openspec/changes/{change}/tasks.md` checkboxes or equivalent task status for assigned tasks it completes.
- `agents/pepito-apply.md` requires writing corresponding evidence to `apply-progress.md` before marking a task complete.
- `agents/pepito-apply.md` forbids marking tasks done without evidence.
- `agents/pepito-apply.md` forbids marking aggregate/parent tasks complete while child tasks remain incomplete.
- `agents/pepito-apply.md` requires leaving blocked, deferred, skipped, or validation-owned tasks incomplete with a note.
- `ApplyReport` includes a task-tracking summary so Pepito and validators can see which tasks changed.

## Requirement: Validate enforces task-tracking integrity

Pepito validation MUST reject unsupported task completion.

Acceptance criteria:

- `agents/pepito-validate.md` requires checking completed `tasks.md` items against `apply-progress.md`, validation reports, commands, and changed files.
- `agents/pepito-validate.md` must return `FAIL` when tasks are checked off without credible evidence, when completed implementation work is not reflected in task tracking, or when validation-owned tasks are incorrectly checked by apply.
- `agents/pepito-validate-coherence.md` includes task-tracking consistency in its coherence checks and blocking findings.

## Requirement: No generated-file or extension scope creep

The change MUST stay in source catalog prompt/artifact files.

Acceptance criteria:

- No generated `.pi/agents/*` file is edited directly.
- Approved Pi extension package set remains unchanged.
- `node scripts/verify-vstack-migration.mjs` passes after implementation.
