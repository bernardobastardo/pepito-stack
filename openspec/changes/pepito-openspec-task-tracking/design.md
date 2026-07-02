# Design: Pepito OpenSpec task-tracking discipline

## Current behavior

- `agents/pepito.md` already routes the parent flow through prepare/apply/validate and says OpenSpec artifacts are preferred, but it does not explicitly require task-tracking status to be passed through each phase.
- `agents/pepito-prepare.md` creates `tasks.md`, but it does not explicitly require checkbox-friendly task entries or evidence expectations for later completion.
- `agents/pepito-apply.md` reads approved artifacts and updates `apply-progress.md`, but it does not explicitly update `tasks.md` checkboxes or forbid unsupported task completion.
- `agents/pepito-validate.md` reads OpenSpec artifacts and writes `validation-report.md`, but it does not explicitly audit `tasks.md` completion evidence.
- `agents/pepito-validate-coherence.md` compares changes against OpenSpec artifacts, but it does not explicitly validate task-tracking consistency.
- `agents/sdd-apply.md` already provides a precedent: standard mode says to implement assigned tasks, update task checkboxes, and record verification evidence.

## Architecture

This is a prompt-contract change across the Pepito agent pack. No runtime code or new extension is needed.

### `agents/pepito.md`

Add a short OpenSpec task-tracking responsibility under the Pepito flow or Memory/Artifacts section:

- Parent must pass the OpenSpec change path and relevant artifacts into apply and validate.
- Parent must expect apply reports to include task-tracking changes.
- Parent must route missing/stale task tracking back to `pepito-apply` or `pepito-prepare` depending on whether the tasks are incomplete or ambiguous.
- Parent must not treat validation PASS as complete when task tracking is inconsistent.

### `agents/pepito-prepare.md`

Strengthen the `tasks.md` artifact requirement:

- Use checkbox tasks (`- [ ]`) by default.
- Separate implementation, RED/GREEN test, validation, and documentation tasks.
- Include evidence expectations or validation commands for tasks that will be marked complete.
- Make ownership clear: apply-owned tasks versus validate-owned tasks.
- If checkboxes are not suitable, define an explicit equivalent status format.

### `agents/pepito-apply.md`

Add a dedicated `OpenSpec Task Tracking` section:

1. Read all OpenSpec artifacts and identify assigned task IDs/checkboxes before editing.
2. Update `apply-progress.md` cumulatively with evidence for each completed task.
3. Mark only the tasks actually completed by apply as done in `tasks.md`.
4. Do not mark validation-owned, blocked, skipped, or deferred tasks done.
5. Do not mark parent/aggregate tasks done until all child tasks are complete.
6. If tasks are ambiguous, missing, or impossible to update safely, return `needs-prepare` or `blocked` instead of inventing tracking.
7. Extend `ApplyReport` with `task_tracking` entries that list each task, old status, new status, and evidence path/summary.

### `agents/pepito-validate.md`

Add validation-gate requirements:

- Compare checked `tasks.md` items with `apply-progress.md`, `ValidationReport`, command evidence, and changed files.
- Return `FAIL` when tasks are checked without evidence, completed work lacks task status, or task ownership is wrong.
- Include task-tracking consistency in validator prompts, especially coherence.
- Allow validate to mark validation-owned tasks complete only when it has written `validation-report.md` evidence, if the prompt elects to give validate write responsibility for `tasks.md`. The safer default is to report validation completion in `validation-report.md` and only require apply to check apply-owned tasks.

### `agents/pepito-validate-coherence.md`

Add task-tracking consistency to coherence validation:

- Checked tasks must map to spec/design requirements and apply/validation evidence.
- Unchecked tasks must be accounted for as remaining, deferred, blocked, or validation-owned.
- Scope creep includes completing work that has no corresponding OpenSpec task unless the apply report records a justified deviation.

## Data flow

1. `pepito-prepare` writes checkbox-friendly `tasks.md` with ownership and evidence expectations.
2. `pepito` delegates apply with the change directory and approved task scope.
3. `pepito-apply` completes assigned tasks, writes evidence to `apply-progress.md`, and updates only those task statuses in `tasks.md`.
4. `pepito-apply` returns task-tracking changes in `ApplyReport`.
5. `pepito-validate` and `pepito-validate-coherence` compare task status against evidence and fail unsupported completion.
6. `pepito` routes any tracking defect back to apply or prepare.

## Alternatives considered

- Update only `pepito-apply`: rejected because prepare must create trackable tasks, validate must enforce evidence, and parent Pepito must route tracking failures.
- Add a parser/script for OpenSpec tasks: rejected as unnecessary scope; prompt discipline is enough for this catalog change.
- Change SDD agents too: deferred because the request targets agents named `pepito`, and `sdd-apply` already includes checkbox behavior.

## Implementation boundary

Expected prompt-only changes:

- `agents/pepito.md`
- `agents/pepito-prepare.md`
- `agents/pepito-apply.md`
- `agents/pepito-validate.md`
- `agents/pepito-validate-coherence.md`

No changes are expected in `vstack.toml`, `pi-extensions/`, generated `.pi/`, or inventory counts.

## Review workload forecast

Low to medium. The diff should be limited to five prompt files plus these OpenSpec planning artifacts. Review should focus on phase boundaries, task evidence rules, and avoiding validator-side implementation ownership.
