# Proposal: Pepito OpenSpec task-tracking discipline

## Intent

Strengthen Pepito agent prompts so Pepito work follows all OpenSpec artifacts and keeps `tasks.md` task tracking current. The main behavioral gap is `pepito-apply`: it reads tasks and writes `apply-progress.md`, but it does not explicitly mark performed tasks complete or require evidence before marking them.

## Scope

- Update Pepito prompt sources under `agents/` only.
- Emphasize that Pepito agents must read and follow the full OpenSpec change package: `proposal.md`, `spec.md` or `specs/**`, `design.md`, `tasks.md`, `apply-progress.md` when present, `validation-report.md` when present, and `openspec/config.yaml`.
- Add explicit task-tracking rules for `pepito-apply`.
- Add coordination/validation pressure so `pepito`, `pepito-prepare`, `pepito-validate`, and `pepito-validate-coherence` enforce task tracking rather than relying on apply alone.
- Keep changes prompt-only; do not change Pi extensions or generated `.pi/` files.

## Non-goals

- Do not change generic `orchestrator` behavior.
- Do not modify SDD agents unless implementation discovers direct duplication is required; `agents/sdd-apply.md` already contains a useful precedent for updating task checkboxes.
- Do not introduce a new task-tracking tool, parser, or schema migration.
- Do not add or remove extension packages.
- Do not edit ignored generated installs directly.

## Success criteria

- `pepito-apply` must update `openspec/changes/{change}/tasks.md` checkboxes or the documented equivalent task status when it completes assigned work.
- `pepito-apply` must record evidence in `apply-progress.md` before marking tasks done.
- `pepito-apply` must not mark tasks done without evidence, must not mark aggregate/parent tasks complete while subtasks remain incomplete, and must leave blocked/deferred tasks visibly incomplete with notes.
- `pepito` must route work with OpenSpec artifact paths and expect apply/validate reports to include task-tracking status.
- `pepito-prepare` must create `tasks.md` in checkbox-friendly form with implementation, RED/GREEN, and validation tasks that later agents can update.
- `pepito-validate` and `pepito-validate-coherence` must treat missing or unsupported task completion as a validation/coherence problem.
- `node scripts/verify-vstack-migration.mjs` passes after prompt changes.

## Risks

- Prompt-only behavior is hard to prove with automated tests; validation must combine inventory checks with targeted content/sentinel checks.
- Multiple agents can edit OpenSpec artifacts, so prompts must preserve phase boundaries and avoid validators making implementation changes.
- The repository currently has unrelated in-progress catalog changes; implementation must avoid overwriting or reverting them.

## Rollback

Revert the prompt edits in `agents/pepito*.md` and `agents/pepito-validate-coherence.md`, remove this OpenSpec change directory if not needed, and rerun inventory validation.
