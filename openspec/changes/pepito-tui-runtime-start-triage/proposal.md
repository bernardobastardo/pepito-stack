# Proposal: Triage Pepito TUI runtime-start mismatch

## Intent

Determine whether the reported "Pepito TUI runtime start does not start, but `pepito runtime start` inside the task directory does" is a real product bug, a cwd/environment mismatch, or expected behavior on a different runtime surface.

## Scope

- Inspect the Pepito Stack runtime asset history and current `pi-runtimes` command semantics.
- Inspect the read-only Pepito application code path that powers `pepito tui`, `pepito task runtime start <task-id>`, and `pepito runtime start`.
- Collect local filesystem/runtime-state evidence from recent task workspaces without starting real containers.
- Produce a smallest safe reproduction recipe and an exact evidence request for the user.
- Record whether any follow-up fix belongs in this catalog or in `/home/bernat/personal/pepito`.

## Non-goals

- Do not implement a runtime fix.
- Do not mutate `/home/bernat/personal/pepito`.
- Do not start or stop real task runtimes.
- Do not broaden scope into general TUI polish or `pi-runtimes` feature work.

## Success criteria

- The investigation states whether a pure cwd/runtime-engine mismatch is supported by evidence.
- The likely failing surface is narrowed to one high-level component family.
- A bounded reproduction recipe exists.
- The missing user evidence is explicit.
- If a fix is needed, the report states whether it belongs in `pepito-stack` or the Pepito application repo.

## Risks

- Pepito TUI does not appear to persist detailed runtime-action logs locally, so reproduction may require user-provided evidence.
- The user may be referring to Pepito TUI `S`/`R` runtime actions or to a Pi runtime UI surface; those are different code paths.
- The likely fix surface may be outside this repository, which requires a scope decision before implementation.

## Rollback

No production rollback. If this OpenSpec change is no longer needed, delete `openspec/changes/pepito-tui-runtime-start-triage/`.
