# Spec: Route Pepito directly to specific validators

## Requirement: The catalog must not define a general `pepito-validate` agent

The Pepito stack catalog MUST NOT define or install `pepito-validate` as a root agent after this change.

### Scenario: Source and install state are cleaned

- GIVEN the catalog after implementation
- THEN `agents/pepito-validate.md` is absent
- AND `vstack.toml` has no per-agent entry for `pepito-validate`
- AND `scripts/verify-vstack-migration.mjs` no longer requires `pepito-validate.md`
- AND project install state no longer contains `.pi/agents/pepito-validate.md` after the approved vstack cleanup path
- AND `.vstack-lock.json` no longer has a `pepito-validate` entry after project install cleanup.

## Requirement: Parent Pepito must coordinate specific validators directly

The parent `pepito` orchestrator MUST treat the four specialist validators as its direct validation path.

### Scenario: Validation phase runs without `pepito-validate`

- GIVEN a prepared and applied change
- WHEN the parent Pepito enters validation
- THEN it delegates directly to `pepito-validate-tests`, `pepito-validate-coherence`, `pepito-validate-security`, and `pepito-validate-qa` when applicable
- AND it gates progress on their reported results instead of delegating to a general `pepito-validate` agent
- AND it routes failures back to `pepito-apply`, `pepito-prepare`, or the human using the same smallest-safe repair rules.

## Requirement: PASS/FAIL gating must remain explicit

Removing `pepito-validate` MUST NOT weaken the validation gate.

### Scenario: A required direct validator is missing or fails

- GIVEN a change that requires one or more specific validators
- WHEN any required validator returns `FAIL`, `blocked`, or no credible report
- THEN the parent Pepito MUST keep the loop open and MUST NOT treat the work as complete
- AND final completion still requires direct validator reports with no blocking findings.

## Requirement: OpenSpec validation-owned evidence must remain defined

The direct-validator flow MUST preserve a clear validation-owned evidence path for OpenSpec-backed work.

### Scenario: OpenSpec-backed work is validated

- GIVEN an OpenSpec change with `tasks.md`, `apply-progress.md`, and validation evidence
- WHEN validation completes through the direct validators
- THEN the catalog defines which remaining validator owns `validation-report.md` or the equivalent validation-owned artifact
- AND task-tracking consistency, scope control, and validator outcomes remain reviewable without the removed general validator.

## Requirement: Live documentation must stop describing a general validator phase agent

Live catalog docs and prompts MUST describe the new direct-validator flow.

### Scenario: A user or agent reads the Pepito flow docs

- GIVEN live source files such as `agents/pepito.md` and `README.md`
- WHEN they describe the Pepito flow or validator pack
- THEN they name the four direct validators instead of `pepito-validate`
- AND they no longer describe a prepare/apply/validate agent pack when that wording specifically implies a general validation coordinator still exists.
