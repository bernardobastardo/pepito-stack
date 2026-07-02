# Proposal: Remove Pepito end-to-end validator alias

## Intent

Remove `pepito-validate-endtoend` from the Pepito stack catalog so QA/E2E validation is owned only by `pepito-validate-qa`.

## Scope

- Delete the source-catalog agent file `agents/pepito-validate-endtoend.md`.
- Remove `pepito-validate-endtoend` from Pepito validation allowlists, validator descriptions, output contracts, and source-catalog frontmatter overrides.
- Update `pepito-validate-qa` so it clearly owns QA/E2E validation and no longer aliases or delegates to the removed agent.
- Update inventory validation and project install/lock references so the removed agent is no longer expected or installed.
- Preserve prior stacked changes: Task Git Manager, Pepito OpenSpec task-tracking, and Pepito scope-control discipline.

## Non-goals

- Do not remove `pepito-validate-qa`.
- Do not change generic `agents/orchestrator.md` behavior.
- Do not add a replacement agent, skill, or Pi extension.
- Do not edit generated `.pi/agents/*` directly; use source catalog edits plus vstack project-scope refresh/remove as needed.
- Do not rewrite historical validation evidence in older OpenSpec reports unless implementation needs to remove live workflow references; historical reports may mention the old validator as past evidence.

## Success criteria

- `agents/pepito-validate-endtoend.md` is deleted.
- `agents/pepito.md` lists only `pepito-validate-qa` for QA/E2E responsibility.
- `agents/pepito-validate.md` allowlist, specialist list, mandatory delegation rules, output contract, and finding enum use `qa` only for QA/E2E validation.
- `agents/pepito-validate-qa.md` describes itself as the sole QA/E2E validator and has no reference to `pepito-validate-endtoend`.
- `vstack.toml` no longer configures or allowlists `pepito-validate-endtoend`.
- `scripts/verify-vstack-migration.mjs` expects one fewer root agent and no longer requires `pepito-validate-endtoend.md`.
- Project install state no longer lists or contains the removed agent after the appropriate vstack operation.
- Approved Pi extension package set remains unchanged.

## Risks

- Removing an installed agent requires careful project lock cleanup; `vstack refresh --scope project` alone may not remove a locked entry, so apply may need `vstack remove --scope project pepito-validate-endtoend` before refresh/verify.
- Grepping the whole repo may still find historical OpenSpec validation reports mentioning the old validator. Validation should distinguish historical evidence from live source-catalog references.
- Existing stacked prompt edits must be preserved when modifying `agents/pepito.md` and `agents/pepito-validate.md`.

## Rollback

Restore `agents/pepito-validate-endtoend.md`, re-add it to `vstack.toml`, `agents/pepito.md`, `agents/pepito-validate.md`, and `scripts/verify-vstack-migration.mjs`, then run project-scope vstack refresh/verify and inventory validation.
