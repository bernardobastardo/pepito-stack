# Apply Progress: pepito-direct-validator-routing

## Status

Applied on 2026-07-06.

## RED evidence

- Command: `python - <<'PY' ... final-state assertion for general validator removal ... PY`
- Result: failed as expected with exit 1.
- Output summary: live general-validator references still existed in `agents/pepito.md`, `agents/pepito-validate.md`, `vstack.toml`, `scripts/verify-vstack-migration.mjs`, and `.vstack-lock.json` before implementation.

- Command: `python - <<'PY' ... assert agents/pepito.md frontmatter contains only the four direct validators and excludes pepito-validate ... PY`
- Result: failed as expected with exit 1.
- Output summary: `agents/pepito.md` frontmatter still allowed `pepito-validate` and did not yet allowlist the four direct validators.

- Command: `python - <<'PY' ... assert agents/pepito-validate-coherence.md explicitly owns writing validation-report.md ... PY`
- Result: failed as expected with exit 1.
- Output summary: the coherence validator prompt did not yet declare direct-validator ownership of `validation-report.md`.

## Implementation evidence

- Completed task: Delete the general validator agent.
  - Files changed: deleted `agents/pepito-validate.md`.
  - Evidence: `agents/pepito-validate.md` is absent, `vstack remove --scope project pepito-validate` removed `.pi/agents/pepito-validate.md`, and the updated inventory script now rejects any restored `agents/pepito-validate.md` source file.

- Completed task: Rewrite parent Pepito routing to use direct validators.
  - Files changed: `agents/pepito.md`.
  - Evidence: the parent allowlist now contains `pepito-validate-tests`, `pepito-validate-coherence`, `pepito-validate-security`, and `pepito-validate-qa`; the flow, validation stage, repair loop, commit gate, and PASS gate now route directly through those validator reports.

- Completed task: Reassign validation-owned OpenSpec report ownership.
  - Files changed: `agents/pepito-validate-coherence.md`.
  - Evidence: the coherence validator now owns writing `openspec/changes/{change}/validation-report.md` after sibling validator reports are available, and its output contract now exposes sibling validator inputs plus a `validation_report` artifact path.

- Completed task: Update live catalog documentation.
  - Files changed: `README.md`.
  - Evidence: the live catalog description now says Pepito ships the prepare/apply pair plus the four direct validators instead of a prepare/apply/validate pack.

- Completed task: Remove source-catalog config for the general validator.
  - Files changed: `vstack.toml`.
  - Evidence: the `pepito-validate = {...}` override was removed and the remaining four validator overrides were preserved.

- Completed task: Update inventory validation.
  - Files changed: `scripts/verify-vstack-migration.mjs`.
  - Evidence: the script now expects 20 root agents, no longer requires `pepito-validate.md`, and fails if `agents/pepito-validate.md` exists.

- Completed task: Clean project install and lock state through vstack tooling.
  - Files changed: `.vstack-lock.json`; ignored `.pi/agents/pepito-validate.md` removed by tooling.
  - Evidence: `vstack remove --scope project pepito-validate` removed the installed project agent, `vstack refresh --scope project` synced the remaining validator install state, and `.vstack-lock.json` no longer contains a `pepito-validate` entry.

## Validation evidence

- Command: `python - <<'PY' ... assert no live exact general-validator references remain in agents/pepito.md, agents/pepito-validate-coherence.md, README.md, vstack.toml, scripts/verify-vstack-migration.mjs, and .vstack-lock.json ... PY`
- Result: passed.
- Output summary: no live exact `pepito-validate` source/config/install reference remains.

- Command: `grep -n "pepito-validate-tests\|pepito-validate-coherence\|pepito-validate-security\|pepito-validate-qa" agents/pepito.md`
- Result: passed.
- Output summary: `agents/pepito.md` now names all four direct validators in allowlist, flow, and gate wording.

- Command: `grep -n "validation-report.md" agents/pepito.md agents/pepito-validate-coherence.md agents/pepito-apply.md agents/pepito-prepare.md`
- Result: passed.
- Output summary: `agents/pepito.md` and `agents/pepito-validate-coherence.md` now keep validation-owned artifact handling explicit in the direct-validator flow.

- Command: `node scripts/verify-vstack-migration.mjs`
- Result: failed.
- Output summary: the script still reports the pre-existing unrelated skill inventory mismatch (`expected 15 skills, found 8` plus missing TWG skill checks), but the Pepito-validator-specific assertions changed in this run are present in source.

- Command: `vstack verify --scope project`
- Result: passed.
- Output summary: `4 checked, 4 OK, 0 failed` after removing `pepito-validate` and refreshing the remaining validators.

- Command: `git diff --check`
- Result: passed.
- Output summary: no whitespace errors.

- Command: `git status --short agents README.md vstack.toml scripts/verify-vstack-migration.mjs .vstack-lock.json .pi/agents openspec/changes/pepito-direct-validator-routing`
- Result: passed with expected scope changes.
- Output summary: only the planned source, lock, and OpenSpec files changed; `.pi/agents/pepito-validate.md` is gone.

## Repair evidence after validator FAIL

- Command: `python - <<'PY' ... assert stale standalone pepito-validate entries still exist in vstack-local.toml ... PY`
- Result: failed as expected with exit 1.
- Output summary: `vstack-local.toml` still contained standalone `pepito-validate` entries in launch instructions, additional instructions, and Pi frontmatter before the repair.

- Completed repair: remove stale tracked local config entries for the removed general validator.
  - Files changed: `vstack-local.toml`.
  - Evidence: removed the standalone `pepito-validate` entries from `[agent-launch-instructions]`, `[agent-additional-instructions]`, and `[agent-frontmatter.pi]` while preserving the four retained `pepito-validate-*` validator entries.

- Command: `vstack refresh --scope project && vstack verify --scope project`
- Result: passed.
- Output summary: refresh preserved the four direct validator agents, and project verify still passed with `4 checked, 4 OK, 0 failed`.

- Command: `python - <<'PY' ... assert vstack-local.toml has no standalone pepito-validate entries and still has the four retained validator entries ... PY`
- Result: passed.
- Output summary: `vstack-local.toml` no longer advertises `pepito-validate` and still preserves `pepito-validate-coherence`, `pepito-validate-qa`, `pepito-validate-security`, and `pepito-validate-tests`.

## Task tracking evidence

- `tasks.md` was updated only after this evidence was recorded.
- Apply completed the source, config, documentation, cleanup, and targeted RED/GREEN tasks it actually finished.
- No additional task status change was needed for this repair because it corrected the already in-scope generated/local-config byproduct of the completed cleanup task.
- The `Run inventory validation` RED/GREEN task remains incomplete because `node scripts/verify-vstack-migration.mjs` still fails on a pre-existing unrelated skill inventory mismatch outside this approved scope.
- Validate-owned tasks remain incomplete for the validator phase.

## Corrections and deviations

- The prepared `grep -R "pepito-validate" ...` cleanup command would always match the retained validator names because they share the `pepito-validate-*` prefix. I replaced that assertion with exact general-validator checks so the GREEN evidence stays meaningful while preserving the approved acceptance criterion.
- `node scripts/verify-vstack-migration.mjs` did not reach a full green state because of an unrelated pre-existing skill inventory mismatch. I did not broaden scope to rewrite the catalog's skill expectations.

## Remaining risks

- `node scripts/verify-vstack-migration.mjs` still has unrelated failing skill-inventory expectations that the validator phase must treat as an external pre-existing issue unless scope is expanded.
- Historical OpenSpec artifacts outside this live change still mention `pepito-validate` as past evidence, which the approved scope explicitly allowed to remain.
