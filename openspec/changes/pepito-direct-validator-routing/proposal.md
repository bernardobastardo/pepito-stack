# Proposal: Route Pepito directly to specific validators

## Intent

Remove the general `pepito-validate` agent from the Pepito stack catalog and make the parent `pepito` orchestrator call the four specific validators directly:

- `pepito-validate-tests`
- `pepito-validate-coherence`
- `pepito-validate-security`
- `pepito-validate-qa`

## Scope

- Delete the source-catalog agent file `agents/pepito-validate.md`.
- Update the parent `agents/pepito.md` flow, allowlist, gate rules, and repair loop so it coordinates the four specific validators directly instead of delegating to `pepito-validate`.
- Preserve a validation-owned OpenSpec artifact path after removal of the general validator.
- Update catalog/config/install metadata so `pepito-validate` is no longer configured, verified, or installed.
- Update live documentation that describes the Pepito validator pack or the old prepare/apply/validate wording when it specifically implies `pepito-validate` exists.

## Non-goals

- Do not remove `pepito-validate-tests`, `pepito-validate-coherence`, `pepito-validate-security`, or `pepito-validate-qa`.
- Do not redesign the generic root `agents/orchestrator.md` prompt.
- Do not change Pepito prepare/apply scope beyond validator routing that directly depends on removing `pepito-validate`.
- Do not add new validator roles, new Pi extensions, or new packages.
- Do not rewrite historical OpenSpec reports that mention `pepito-validate` as past evidence unless a live routing/documentation reference must change.
- Do not edit generated `.pi/agents/*` or generated `vstack-local.toml` directly.

## Allowed corrections

- Update prompt wording wherever the parent Pepito flow currently names `pepito-validate` as a phase agent or gate owner.
- Reassign aggregate `validation-report.md` ownership to one of the remaining direct validators if that is the smallest way to preserve OpenSpec task-tracking evidence.
- Adjust verification scripts, expected agent counts, and vstack project install metadata to reflect one fewer root agent.

## Success criteria

- `agents/pepito-validate.md` is deleted from the source catalog.
- `agents/pepito.md` no longer allowlists or routes through `pepito-validate`.
- The Pepito parent flow directly coordinates `pepito-validate-tests`, `pepito-validate-coherence`, `pepito-validate-security`, and `pepito-validate-qa`.
- A direct-validator path still defines how OpenSpec `validation-report.md` or equivalent validation-owned evidence is produced.
- `vstack.toml`, `scripts/verify-vstack-migration.mjs`, and project install metadata no longer reference `pepito-validate`.
- Live catalog documentation no longer describes a general `pepito-validate` agent as part of the Pepito pack.

## Risks

- `pepito-validate` currently owns the aggregate PASS/FAIL contract and `validation-report.md` write path; removing it requires careful reassignment so OpenSpec task-tracking evidence stays coherent.
- The parent `pepito` prompt currently says it must not validate or decide PASS/FAIL from its own analysis, so the wording must distinguish forbidden self-review from allowed orchestration/gating based on validator reports.
- Source, lock, generated install state, and local generated config can drift if apply removes the agent file without the required vstack cleanup steps.
- Historical OpenSpec changes and validation reports contain many references to `pepito-validate`; validation must distinguish active source/catalog references from historical evidence.

## Rollback

Restore `agents/pepito-validate.md`, restore its references in `agents/pepito.md`, `vstack.toml`, `scripts/verify-vstack-migration.mjs`, and project install metadata, then rerun project-scope vstack refresh/verify and inventory validation.
