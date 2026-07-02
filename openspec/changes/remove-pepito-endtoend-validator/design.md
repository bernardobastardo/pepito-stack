# Design: Remove `pepito-validate-endtoend`

## Current findings

Live source-catalog references exist in these places:

- `agents/pepito-validate-endtoend.md` defines the duplicate validator agent.
- `agents/pepito-validate.md` frontmatter allowlists `pepito-validate-endtoend` and the prompt includes it in specialist roles, mandatory delegation, `validator_results.endtoend`, and blocking-finding enum values.
- `agents/pepito.md` lists both `pepito-validate-endtoend` and `pepito-validate-qa` as validation specialists.
- `agents/pepito-validate-qa.md` says it uses the same contract as `pepito-validate-endtoend`.
- `vstack.toml` allowlists and configures `pepito-validate-endtoend` for Pi.
- `scripts/verify-vstack-migration.mjs` expects 22 root agents and requires `pepito-validate-endtoend.md`.
- `.vstack-lock.json` has a project-scope installed agent entry for `pepito-validate-endtoend`.
- `.pi/agents/pepito-validate-endtoend.md` exists as generated project install state; it should be removed through vstack tooling, not manual source edits.

Historical OpenSpec validation reports also mention the old validator as evidence. Those are not active source-catalog routing references and should not be rewritten unless validation policy requires it.

## Architecture

This is a catalog removal plus prompt cleanup. QA/E2E validation responsibility collapses into `pepito-validate-qa`.

### Source files

Delete:

- `agents/pepito-validate-endtoend.md`

Modify:

- `agents/pepito.md`
  - Replace the two-role QA/E2E list with a single `pepito-validate-qa` bullet.
  - Keep task-tracking and scope-control stacked changes intact.

- `agents/pepito-validate.md`
  - Remove `pepito-validate-endtoend` from frontmatter `allowed-subagents`.
  - Remove specialist bullet for endtoend.
  - Require `pepito-validate-qa` for user-visible, CLI, API, workflow, browser, terminal, and E2E acceptance checks.
  - Remove `validator_results.endtoend` from the output contract.
  - Remove `endtoend` from blocking-finding validator enum.
  - Keep task-tracking and scope-control fields intact.

- `agents/pepito-validate-qa.md`
  - Update description/body to say this is the sole QA/E2E validator.
  - Remove alias wording that references `pepito-validate-endtoend`.
  - Keep output contract as `QAValidationReport`.

- `vstack.toml`
  - Remove `pepito-validate-endtoend` from `pepito-validate.allowed-subagents`.
  - Delete the `pepito-validate-endtoend = { pane = false }` entry.

- `scripts/verify-vstack-migration.mjs`
  - Reduce expected root agent count from 22 to 21.
  - Remove `pepito-validate-endtoend.md` from required Pepito agents.
  - Add a guard that fails if `agents/pepito-validate-endtoend.md` exists.

Optional documentation:

- `README.md` currently does not name individual validators. No README change is required unless apply wants to document QA-only validation explicitly.

### Project install and lock state

Because this repo has a project `.vstack-lock.json` entry and generated `.pi/agents/pepito-validate-endtoend.md`, apply should clean project install state with vstack tooling. Preferred sequence:

1. Remove source references and delete the agent file.
2. Run `vstack remove --scope project pepito-validate-endtoend` to remove generated project install and lock entry.
3. Run `vstack refresh --scope project` to sync remaining modified agents.
4. Run `vstack verify --scope project`.

If `vstack remove` behaves differently, apply should record the exact command and resulting lock/install state in `apply-progress.md`, then use the smallest safe vstack-supported cleanup path. Do not edit `.pi/agents/*` directly.

## Data flow after change

1. `pepito` delegates validation to `pepito-validate`.
2. `pepito-validate` invokes tests, coherence, security, and QA as needed.
3. `pepito-validate-qa` performs all QA/E2E acceptance validation.
4. Aggregate validation reports include `qa` results only; no `endtoend` result exists.

## Alternatives considered

- Keep `pepito-validate-endtoend` as an alias: rejected by the user; it must not exist.
- Rename `pepito-validate-endtoend` to QA: rejected because `pepito-validate-qa` already exists and should own the responsibility.
- Leave project install lock stale: rejected because the agent would still exist in generated project state.
- Rewrite historical OpenSpec validation reports: rejected by default because they are past evidence, not live catalog routing.

## Implementation boundary

Expected files:

- delete `agents/pepito-validate-endtoend.md`;
- modify `agents/pepito.md`;
- modify `agents/pepito-validate.md`;
- modify `agents/pepito-validate-qa.md`;
- modify `vstack.toml`;
- modify `scripts/verify-vstack-migration.mjs`;
- modify `.vstack-lock.json` through vstack tooling;
- generated `.pi/agents/pepito-validate-endtoend.md` should disappear through vstack tooling but remains ignored.

## Review workload forecast

Low to medium. The change is mostly deletion and reference cleanup, but review must check all live routing references and project install lock state.
