# Spec: Remove `pepito-validate-endtoend`

## Requirement: End-to-end validator agent is removed

The catalog MUST NOT define `pepito-validate-endtoend` as an agent.

Acceptance criteria:

- `agents/pepito-validate-endtoend.md` is removed.
- `scripts/verify-vstack-migration.mjs` no longer requires `pepito-validate-endtoend.md`.
- The expected root-agent count in `scripts/verify-vstack-migration.mjs` is reduced by one.
- Project install state no longer contains `.pi/agents/pepito-validate-endtoend.md` after the approved vstack cleanup path.
- `.vstack-lock.json` no longer has a `pepito-validate-endtoend` entry after project install cleanup.

## Requirement: QA validator owns QA/E2E responsibility

`pepito-validate-qa` MUST be the only Pepito QA/E2E validation specialist.

Acceptance criteria:

- `agents/pepito-validate-qa.md` describes itself as QA/E2E validator for user-facing, terminal, browser, CLI, API, and workflow acceptance checks.
- `agents/pepito-validate-qa.md` does not reference `pepito-validate-endtoend`.
- `agents/pepito.md` lists `pepito-validate-qa` as the sole QA/E2E specialist.
- `agents/pepito-validate.md` lists `pepito-validate-qa` as the sole QA/E2E specialist.

## Requirement: Validation coordinator no longer routes to endtoend

`pepito-validate` MUST NOT allowlist, invoke, report, or require `pepito-validate-endtoend`.

Acceptance criteria:

- `agents/pepito-validate.md` frontmatter `allowed-subagents` excludes `pepito-validate-endtoend`.
- `vstack.toml` `[agent-frontmatter.pi].pepito-validate.allowed-subagents` excludes `pepito-validate-endtoend`.
- `vstack.toml` has no per-agent entry for `pepito-validate-endtoend`.
- `agents/pepito-validate.md` mandatory delegation rules invoke/request `pepito-validate-qa` for QA/E2E cases.
- `ValidationReport.validator_results` has no `endtoend` field.
- Blocking finding validator enum has no `endtoend` value.

## Requirement: Source catalog references are removed or renamed

Live source-catalog references to `pepito-validate-endtoend` MUST be removed or replaced with `pepito-validate-qa`.

Acceptance criteria:

- Grep over live source files returns no `pepito-validate-endtoend` reference in `agents/`, `vstack.toml`, `scripts/`, or `README.md` after implementation.
- Historical OpenSpec validation reports may retain past evidence if they are not live source-catalog routing documents.
- New OpenSpec artifacts for this removal may mention the removed name as the subject of the change.

## Requirement: Guardrails remain intact

The removal MUST preserve vstack catalog guardrails and stacked changes.

Acceptance criteria:

- Approved Pi extension packages remain exactly `pi-agent-selector`, `pi-agents-tmux`, and `pi-runtimes`.
- Task Git Manager files and TWG skills remain intact.
- Pepito OpenSpec task-tracking and scope-control prompt additions remain intact.
- `node scripts/verify-vstack-migration.mjs` passes after implementation.
- `vstack verify --scope project` passes after project install cleanup, if project install state is updated.
