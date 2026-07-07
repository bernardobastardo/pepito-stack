# Tasks: Route Pepito directly to specific validators

## Review workload forecast

| Field | Value |
|-------|-------|
| Estimated changed source files | 5 source files plus install metadata cleanup |
| Estimated changed lines | 120-260 |
| Oversized diff risk | Low to medium |
| Primary review focus | Parent-flow gate semantics, validation artifact ownership, and vstack cleanup |

## Implementation tasks

- [x] Delete the general validator agent. [Supports S1]
  - File: `agents/pepito-validate.md`
  - Action: delete.
  - Evidence before checking done: file no longer exists and inventory validation rejects its reappearance.

- [x] Rewrite parent Pepito routing to use direct validators. [Supports S2, S3]
  - File: `agents/pepito.md`
  - Remove `pepito-validate` from frontmatter allowlist.
  - Add `pepito-validate-tests`, `pepito-validate-coherence`, `pepito-validate-security`, and `pepito-validate-qa` to the allowlist.
  - Replace the `pepito-prepare → pepito-apply → pepito-validate` flow wording with the new direct-validator routing.
  - Update repair-loop, commit gate, and completion gate wording so they depend on direct validator reports instead of a `pepito-validate` agent.
  - Preserve existing scope-control and OpenSpec task-tracking rules unless a direct-validator wording correction is required.

- [x] Reassign validation-owned OpenSpec report ownership. [Supports S3, S4]
  - File: `agents/pepito-validate-coherence.md`
  - Define the smallest direct-validator-compatible ownership for `validation-report.md` or the equivalent validation-owned artifact.
  - If the output contract changes, keep it machine-readable and explicit about sibling validator result references.
  - Do not turn coherence into a hidden replacement general validator beyond what is needed to preserve validation-owned evidence.

- [x] Update live catalog documentation. [Supports S5]
  - File: `README.md`
  - Replace wording that says the catalog includes a Pepito prepare/apply/validate agent pack when that wording implies `pepito-validate` still exists.

- [x] Remove source-catalog config for the general validator. [Supports S1]
  - File: `vstack.toml`
  - Remove the `pepito-validate = {...}` entry.
  - Keep the four specific validator entries unchanged unless a direct-routing correction requires a documented adjustment.

- [x] Update inventory validation. [Supports S1, S5]
  - File: `scripts/verify-vstack-migration.mjs`
  - Reduce expected root agent count from 21 to 20.
  - Remove `pepito-validate.md` from required Pepito agents.
  - Add a guard that fails if `agents/pepito-validate.md` exists.

- [x] Clean project install and lock state through vstack tooling. [Supports S1]
  - Files: `.vstack-lock.json`, ignored `.pi/agents/*`, generated `vstack-local.toml` as a byproduct.
  - Preferred commands: `vstack remove --scope project pepito-validate`, then `vstack refresh --scope project`, then `vstack verify --scope project`.
  - Evidence before checking done: `.vstack-lock.json` has no `pepito-validate` entry and project verify passes.

## RED/GREEN tasks

- [x] Record live references before implementation. [Supports S1, S5]
  - Command: `grep -R "pepito-validate" agents README.md vstack.toml scripts/verify-vstack-migration.mjs .vstack-lock.json`
  - Expected RED: live source/config/install references exist.

- [x] Confirm live source cleanup after implementation. [Supports S1, S5]
  - Command: `grep -R "pepito-validate" agents README.md vstack.toml scripts/verify-vstack-migration.mjs .vstack-lock.json || true`
  - Expected GREEN: no live source/config/install reference to the removed general validator remains.
  - Note: historical OpenSpec artifacts are out of scope for this grep unless the validation command explicitly narrows to live files.

- [x] Confirm parent Pepito directly names the four validators. [Supports S2]
  - Command: `grep -n "pepito-validate-tests\|pepito-validate-coherence\|pepito-validate-security\|pepito-validate-qa" agents/pepito.md`
  - Expected GREEN: all four validators appear in direct-routing/gate wording.

- [x] Confirm `validation-report.md` ownership remains explicit. [Supports S4]
  - Command: `grep -n "validation-report.md" agents/pepito.md agents/pepito-validate-coherence.md agents/pepito-apply.md agents/pepito-prepare.md`
  - Expected GREEN: validation-owned artifact handling remains explicit without `agents/pepito-validate.md`.

- [ ] Run inventory validation. [Supports S1, S5]
  - Apply note: `node scripts/verify-vstack-migration.mjs` still fails on a pre-existing unrelated skill inventory mismatch. See `apply-progress.md`.
  - Command: `node scripts/verify-vstack-migration.mjs`
  - Expected GREEN: passes with 20 root agents and no `pepito-validate.md` requirement.

- [x] Run project install verification after vstack cleanup. [Supports S1]
  - Command: `vstack verify --scope project`
  - Expected GREEN: project lock/install state matches source.

## Validation checklist

- [x] `agents/pepito-validate.md` is deleted.
- [x] `agents/pepito.md` no longer allowlists or routes through `pepito-validate`.
- [x] `agents/pepito.md` directly names the four specific validators.
- [x] The direct-validator flow still defines validation-owned OpenSpec evidence.
- [x] `README.md` no longer describes a general `pepito-validate` agent.
- [x] `vstack.toml` no longer configures `pepito-validate`.
- [x] `scripts/verify-vstack-migration.mjs` expects one fewer root agent and rejects the removed file.
- [x] `.vstack-lock.json` no longer references `pepito-validate` after vstack cleanup.
- [x] The approved Pi extension package set remains unchanged.

## Validate-owned tasks

- [ ] Verify that direct validator gating still blocks completion when a required validator is missing, failed, or blocked. [Supports S3]
  - Evidence expectation: validation report or command summary showing the parent flow did not silently pass without a required validator.

- [ ] Verify that OpenSpec task-tracking and scope-control evidence still remain reviewable without the removed general validator. [Supports S4]
  - Evidence expectation: `validation-report.md` or equivalent validation-owned artifact plus validator outputs that keep scope/task checks explicit.
