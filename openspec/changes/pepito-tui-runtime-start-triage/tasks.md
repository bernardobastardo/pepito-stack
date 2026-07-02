# Tasks: Pepito TUI runtime-start triage

## Review workload forecast

| Field | Value |
|-------|-------|
| Estimated changed files for prepare | 4 OpenSpec artifacts |
| Estimated product-code files if scope switches | 2-4 files in `/home/bernat/personal/pepito` |
| Oversized diff risk | Low for prepare, unknown for follow-up fix |
| Human gate needed | Yes, if implementation must move to `/home/bernat/personal/pepito` |

## Prepare-owned tasks

- [x] Confirm the active runtime surfaces and recent catalog behavior. [Supports proposal success criteria 1, 5]
  - Evidence: `pi-extensions/pi-runtimes/README.md`, `pi-extensions/pi-runtimes/tests/runtime-detection.test.ts`, and commit history show `/runtime` is preview-only and `/runtime:start` is the lifecycle command.

- [x] Inspect the Pepito application runtime callers read-only. [Supports spec requirement 2]
  - Evidence: `/home/bernat/personal/pepito/internal/tui/tui.go`, `/home/bernat/personal/pepito/internal/cli/root.go`, and `/home/bernat/personal/pepito/src/runtimes/application/service.go`.

- [x] Run a no-side-effect parity reproduction. [Supports spec requirement 1]
  - Evidence: stub-docker comparison of `pepito task runtime start <task-id>` versus `pepito runtime start` from the same task workspace, with matching docker cwd and output.

- [x] Inspect recent local runtime artifacts for corroborating traces. [Supports proposal success criteria 2, 3]
  - Evidence: recent task workspaces under `/home/bernat/pepito/workspaces` and generated `.pi/runtime` / `.pepito/runtime` state paths.
  - Concrete target evidence: `cre-48afa19b4a-promt-manual/creacarta` contains both Pi and Pepito generated runtime state, with different ports (`39136` vs `22726`), while the live running container matches the Pepito port `22726`.

- [x] Write the triage packet and user evidence request. [Supports spec requirement 3]
  - Evidence: this OpenSpec change plus the final PrepareReport.

- [x] Compare the concrete target task path through both non-destructive start callers. [Supports spec requirement 1]
  - Evidence: stub-docker comparison for `cre-48afa19b4a-promt-manual` showed identical compose cwd `/home/bernat/pepito/workspaces/cre-48afa19b4a-promt-manual/creacarta`, project `pepito-creacarta-6c1785af`, override path, and host port `22726` for both `pepito task runtime start cre-48afa19b4a-promt-manual` and `(cd /home/bernat/pepito/workspaces/cre-48afa19b4a-promt-manual && pepito runtime start)`.

## Apply-owned tasks for any future fix

- [ ] Wait for human confirmation of the actual failing surface and approved implementation repo. [Supports proposal success criteria 5]
  - Note: do not implement from this change until the user confirms whether the failure is Pepito TUI `S`/`R`, `pepito task runtime start`, or a Pi `/runtime` command surface.

- [ ] If the Pepito application repo is confirmed, start a new prepare/apply cycle in `/home/bernat/personal/pepito` with the concrete failing task id and captured evidence. [Supports design expected fix scope]
  - Evidence expectation: new OpenSpec artifacts in the Pepito application repo, not in `pepito-stack`.

## Validate-owned tasks for any future fix

- [ ] Reproduce the confirmed failing case with the exact task id or a minimized fixture before claiming a fix. [Supports proposal success criteria 1, 2]
  - Evidence expectation: validation report with exact command/key path and observed before/after behavior.

- [ ] Re-run the no-side-effect parity check and the confirmed live repro after any fix. [Supports spec requirements 1, 2]
  - Evidence expectation: validation report or command transcript showing both the regression case and the preserved manual runtime path.
