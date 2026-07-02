# Proposal: Pepito scope-control discipline

## Intent

Strengthen Pepito agents so every task starts with a clear approved scope boundary, and later milestones/tasks cannot expand beyond that boundary during implementation. Corrections and direction changes remain allowed when they are necessary to satisfy the original task, but new scope must be routed to human approval or a separate change.

## Scope

- Update Pepito prompt sources under `agents/` only.
- Require `pepito-prepare` to capture the initial scope boundary, non-goals, allowed corrections, and explicit out-of-scope examples in OpenSpec artifacts.
- Require `tasks.md` milestones/tasks to map back to the approved scope and acceptance criteria.
- Require `pepito-apply` to stop before adding new milestones or out-of-scope work.
- Require `pepito-validate` and `pepito-validate-coherence` to fail scope drift, unsupported milestones, and task tracking that expands beyond approved scope.
- Preserve prior stacked changes: Task Git Manager work and Pepito OpenSpec task-tracking discipline.

## Non-goals

- Do not change generic `agents/orchestrator.md` behavior.
- Do not add new agents, skills, or Pi extension packages.
- Do not change `vstack.toml` unless apply discovers source-catalog frontmatter must change; no such change is expected.
- Do not implement runtime scope parsers, milestone validators, or new tooling.
- Do not prohibit necessary corrections, refactors, or direction changes that are required to fulfill the original approved task.

## Success criteria

- `pepito` parent prompt treats the prepared scope boundary as a gate and routes scope expansion to human approval or a new change.
- `pepito-prepare` artifacts define initial scope, non-goals, allowed corrections, and out-of-scope work before implementation.
- `pepito-prepare` tasks/milestones must cite the approved scope or acceptance criteria they support.
- `pepito-apply` may make required corrections to satisfy the original task, but must not add new milestones/tasks or implement adjacent improvements outside scope.
- `pepito-apply` returns `needs-prepare` or `blocked` when scope is ambiguous or a requested change would expand scope.
- `pepito-validate` returns `FAIL` when implementation, task tracking, or milestones drift beyond approved scope.
- `pepito-validate-coherence` explicitly checks scope boundary alignment.
- Inventory validation remains green.

## Risks

- Scope control is prompt discipline, so validation relies on targeted sentinel checks plus coherence review rather than a compiler-enforced rule.
- Overly rigid wording could block legitimate implementation corrections; prompts must distinguish required corrections from new scope.
- Existing uncommitted stacked changes must be preserved and not overwritten.

## Rollback

Revert prompt edits in the Pepito agent files, remove this OpenSpec change directory if the change is abandoned, and rerun `node scripts/verify-vstack-migration.mjs`.
