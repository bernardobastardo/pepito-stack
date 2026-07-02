# Spec: Pepito TUI runtime-start triage

## Requirement: Investigation must separate runtime-engine parity from caller divergence

The investigation MUST distinguish between the shared runtime engine and the higher-level caller surfaces.

### Scenario: Task runtime path matches manual runtime path under a stubbed docker executor

- GIVEN an active Pepito task workspace
- WHEN the investigator compares `pepito task runtime start <task-id>` with `pepito runtime start` executed inside that task workspace using a stub `docker`
- THEN both paths MUST show the same detected repo root, generated runtime state path, override path, and compose invocation cwd
- AND the report MUST conclude that a pure cwd/runtime-engine mismatch is not supported by that evidence.

## Requirement: Investigation must identify the remaining likely failing surfaces

The report MUST narrow the problem to the smallest remaining high-level component set.

### Scenario: Shared runtime engine parity is proven

- GIVEN the parity check above passes
- WHEN the report names the likely failing path
- THEN it MUST point to the caller layer above the runtime engine, such as Pepito TUI action dispatch/state selection in `/home/bernat/personal/pepito`, or a terminology mix-up with Pi `/runtime` versus `/runtime:start` semantics
- AND it MUST avoid claiming a concrete code defect without direct failure evidence.

## Requirement: Investigation must request exact missing evidence

The report MUST ask only for evidence that materially reduces ambiguity.

### Scenario: Local logs are insufficient

- GIVEN the local investigation cannot find persisted failure logs
- WHEN the report asks the user for follow-up evidence
- THEN it MUST request the failing task id/path, the exact UI surface and key/action used, the Pepito TUI status text before/after the attempt, and either a short capture or terminal transcript showing the failed attempt plus a successful manual `pepito runtime start` from the same task workspace.
