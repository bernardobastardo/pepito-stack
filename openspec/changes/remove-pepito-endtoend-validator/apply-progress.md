# Apply Progress: remove-pepito-endtoend-validator

## Status

Applied on 2026-06-30.

## RED evidence

- Command: `grep -R "pepito-validate-endtoend\|validator_results:[[:space:]]*$\|endtoend:" agents vstack.toml scripts/verify-vstack-migration.mjs .vstack-lock.json`
- Result: failed as expected for the removal target by finding live source and lock references.
- Output summary: matches existed in `agents/pepito.md`, `agents/pepito-validate.md`, `agents/pepito-validate-endtoend.md`, `agents/pepito-validate-qa.md`, `vstack.toml`, `scripts/verify-vstack-migration.mjs`, and `.vstack-lock.json`.

## Implementation evidence

- Completed task: Delete the duplicate validator agent.
  - Files changed: deleted `agents/pepito-validate-endtoend.md`.
  - Evidence: `test ! -e agents/pepito-validate-endtoend.md` passed, and inventory validation now rejects the removed file if it reappears.

- Completed task: Update parent Pepito validation specialist list.
  - Files changed: `agents/pepito.md`.
  - Evidence: parent validation specialist list now names only `pepito-validate-qa` for QA/E2E behavior validation.

- Completed task: Update validation coordinator routing and report contract.
  - Files changed: `agents/pepito-validate.md`.
  - Evidence: frontmatter allowlist, specialist list, mandatory delegation rule, `ValidationReport.validator_results`, and blocking-finding enum now use QA only for QA/E2E validation.

- Completed task: Update QA validator ownership wording.
  - Files changed: `agents/pepito-validate-qa.md`.
  - Evidence: prompt describes itself as the sole Pepito QA/E2E specialist for user-facing, terminal, browser, CLI, API, workflow, and end-to-end acceptance validation.

- Completed task: Update vstack frontmatter overrides.
  - Files changed: `vstack.toml`.
  - Evidence: `pepito-validate.allowed-subagents` excludes the removed validator and no per-agent override remains.

- Completed task: Update inventory validation.
  - Files changed: `scripts/verify-vstack-migration.mjs`.
  - Evidence: expected root agent count is now 21, required Pepito agents omit the removed validator, and a guard rejects the removed file if restored.

- Completed task: Clean project install and lock state through vstack tooling.
  - Files changed: `.vstack-lock.json`; ignored `.pi/agents/pepito-validate-endtoend.md` removed by vstack tooling.
  - Evidence: `vstack remove --scope project pepito-validate-endtoend` removed the generated project agent; `vstack refresh --scope project` synced remaining modified agents; `vstack verify --scope project` passed with 5 checked, 5 OK, 0 failed.

## Validation evidence

- Command: `grep -R "pepito-validate-endtoend" agents vstack.toml scripts/verify-vstack-migration.mjs .vstack-lock.json || true`
- Result: passed.
- Output summary: no live source/lock references remain.

- Command: `grep -n "QA/E2E\|end-to-end\|browser\|terminal\|CLI\|workflow" agents/pepito.md agents/pepito-validate.md agents/pepito-validate-qa.md`
- Result: passed.
- Output summary: QA/E2E responsibility remains in `pepito.md`, `pepito-validate.md`, and `pepito-validate-qa.md`.

- Command: `node scripts/verify-vstack-migration.mjs`
- Result: passed.
- Output summary: `vstack migration inventory OK`

- Command: `vstack verify --scope project`
- Result: passed.
- Output summary: `5 checked, 5 OK, 0 failed`

- Command: `git diff --check`
- Result: passed.
- Output summary: no whitespace errors.

- Command: `git status --short .pi pi-extensions agents/orchestrator.md vstack.toml`
- Result: passed with expected source change only.
- Output summary: no generated `.pi/`, extension, or generic orchestrator changes; `vstack.toml` changed as planned.

## Task tracking evidence

- `tasks.md` was updated only after this evidence was recorded.
- All apply-owned implementation, RED/GREEN validation, and validation checklist tasks are complete for this removal pass.
- No blocked, deferred, skipped, validation-owned, or human-owned task was marked complete by apply.

## Remaining risks

- Historical OpenSpec validation reports outside live source routing may still mention the removed validator as past evidence; the plan explicitly allowed that.
