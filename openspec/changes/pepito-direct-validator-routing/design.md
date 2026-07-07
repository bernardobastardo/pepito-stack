# Design: Direct Pepito validator routing

## Current findings

Live source-catalog references that define the general validator today:

- `agents/pepito.md`
  - frontmatter `allowed-subagents` includes `pepito-validate`
  - the flow loop is written as `pepito-prepare → pepito-apply → pepito-validate`
  - gate rules, repair loop, commit gate, and validation completion all explicitly name `pepito-validate`
- `agents/pepito-validate.md`
  - defines the removed general validator agent
  - aggregates the four specialist validators
  - currently owns aggregate PASS/FAIL wording and `validation-report.md` writing
- `vstack.toml`
  - configures `pepito-validate` as a Pi agent with an allowlist of the four specific validators
- `scripts/verify-vstack-migration.mjs`
  - expects 21 root agents
  - explicitly requires `pepito-validate.md`
- `.vstack-lock.json`
  - currently contains an installed project-scope `pepito-validate` entry
- generated install state
  - `.pi/agents/pepito-validate.md` is expected to exist today and must be removed through vstack tooling
  - generated `vstack-local.toml` currently mirrors `pepito-validate` entries but is not a source file to edit directly
- `README.md`
  - still says the catalog includes the Pepito prepare/apply/validate agent pack

The four specific validators already exist as standalone agents:

- `agents/pepito-validate-tests.md`
- `agents/pepito-validate-coherence.md`
- `agents/pepito-validate-security.md`
- `agents/pepito-validate-qa.md`

## Architecture

This is a source-catalog removal plus parent-flow rewrite.

### 1. Remove the general coordinator agent

Delete `agents/pepito-validate.md` and all live catalog/config/install references to it.

### 2. Teach parent Pepito to orchestrate validators directly

Update `agents/pepito.md` so the validation phase is no longer a single delegated `pepito-validate` hop. Instead, the parent directly:

1. delegates to the required validator specialists;
2. waits for their machine-readable reports;
3. determines whether the loop continues based on those reports;
4. routes repairs using the existing smallest-safe rules.

This keeps Pepito as a coordinator. It still must not inspect code or self-validate; it only aggregates validator outputs and applies gate rules.

### 3. Preserve OpenSpec validation-owned evidence

The removed general validator currently owns `validation-report.md`. The smallest safe replacement is to move aggregate validation-report ownership to `pepito-validate-coherence`.

Why `pepito-validate-coherence`:

- it already checks scope control, task-tracking alignment, and artifact coherence;
- it already has `write` capability;
- it is the least surprising validator to assemble a reviewable validation summary that references sibling validator reports.

Under this design, Pepito still calls all required validators directly, but `pepito-validate-coherence` becomes the validation-owned artifact writer for OpenSpec-backed work after the other required reports are available.

### 4. Keep the validator set unchanged

Do not add new validators. The remaining validator inventory becomes exactly:

- `pepito-validate-tests`
- `pepito-validate-coherence`
- `pepito-validate-security`
- `pepito-validate-qa`

## Source files

Delete:

- `agents/pepito-validate.md`

Modify:

- `agents/pepito.md`
  - remove `pepito-validate` from frontmatter allowlist
  - add the four specific validators to the allowlist
  - rewrite the flow loop, validation phase, repair loop, and completion gate to use direct validator orchestration
  - replace references that imply `pepito-validate` is a phase agent or gate owner
- `agents/pepito-validate-coherence.md`
  - define direct-validator-flow responsibility for writing `validation-report.md` or the equivalent validation-owned artifact
  - if needed, extend its contract to reference sibling validator results explicitly
- `README.md`
  - replace the prepare/apply/validate pack wording with direct-validator wording
- `vstack.toml`
  - remove the `pepito-validate = {...}` entry
  - keep only the four specific validator entries
- `scripts/verify-vstack-migration.mjs`
  - reduce expected root agent count from 21 to 20
  - remove `pepito-validate.md` from required Pepito agents
  - add a guard that fails if `agents/pepito-validate.md` exists

Project install / generated state via tooling:

- `.vstack-lock.json`
- ignored `.pi/agents/pepito-validate.md`
- generated `vstack-local.toml` may change after refresh/remove but must not be edited directly

## Data flow after change

1. `pepito-prepare` returns a ready plan.
2. `pepito-apply` implements the plan and records apply evidence.
3. Parent `pepito` invokes the required specific validators directly.
4. `pepito-validate-tests`, `pepito-validate-security`, and `pepito-validate-qa` return their specialist reports.
5. `pepito-validate-coherence` checks scope/task/artifact alignment and records the validation-owned OpenSpec report with sibling validator outcomes.
6. Parent `pepito` gates on the collected direct validator reports and routes failures back to apply/prepare or stops on PASS.

## Alternatives considered

### Keep `pepito-validate` but stop documenting it

Rejected. The user explicitly asked to remove the general validator.

### Move aggregation into a new validator agent with another name

Rejected. That would preserve the same architecture under a new label and violate the request to keep only the four specific validators.

### Have parent Pepito write `validation-report.md`

Rejected. The Pepito parent must remain a coordinator and should not perform phase work or write validation artifacts itself.

### Remove `validation-report.md` entirely

Rejected for now. Existing OpenSpec task-tracking expectations already name `validation-report.md`, and removing the artifact would broaden scope beyond the user's request.

## Implementation boundary

Expected files:

- delete `agents/pepito-validate.md`
- modify `agents/pepito.md`
- modify `agents/pepito-validate-coherence.md`
- modify `README.md`
- modify `vstack.toml`
- modify `scripts/verify-vstack-migration.mjs`
- modify `.vstack-lock.json` through vstack tooling
- generated `.pi/agents/pepito-validate.md` should disappear through vstack tooling but remains ignored

## Review workload forecast

Medium. The textual change is not large, but review must verify that gate semantics, OpenSpec artifact ownership, source/config/install cleanup, and parent prompt wording all remain coherent after the coordinator removal.
