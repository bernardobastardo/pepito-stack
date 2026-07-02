# Design: Pepito TUI runtime-start triage

## Current findings

- `pi-runtimes` in this catalog intentionally split `/runtime` and `/runtime:start` on 2026-06-08. `/runtime` is a read-only preview command and explicitly ignores lifecycle args. This is covered by `pi-extensions/pi-runtimes/tests/runtime-detection.test.ts` and documented in `pi-extensions/pi-runtimes/README.md`.
- The user report names `pepito runtime start`, which maps to the separate Pepito application repo at `/home/bernat/personal/pepito`, not to the `pi-runtimes` slash-command surface in this catalog.
- In the Pepito application, both Pepito TUI runtime start and `pepito task runtime start <task-id>` call `runtimeService.Start(..., state.Workspace)`, while manual `pepito runtime start` uses `runtimeService.Start(..., mustWorkingDir())`.
- A stubbed-docker comparison on task `cre-7e7b4b7c2a-copiarpegar` produced identical runtime output and identical docker invocation cwd for:
  - `/tmp/pepito task runtime start cre-7e7b4b7c2a-copiarpegar`
  - `(cd /home/bernat/pepito/workspaces/cre-7e7b4b7c2a-copiarpegar && /tmp/pepito runtime start)`
- Local workspace inspection found generated `.pi/runtime/...` state in multiple recent tasks and generated `.pepito/runtime/...` state in at least one recent task, but no persisted Pepito TUI failure log.
- Concrete target `cre-48afa19b4a-promt-manual` currently contains both:
  - `creacarta/.pepito/runtime/docker-compose.pepito.generated.yml` with host port `22726`
  - `creacarta/.pi/runtime/docker-compose.pi.generated.yml` with host port `39136`
- The running Docker container for that workspace is `pepito-creacarta-6c1785af-dashboard-1` on `127.0.0.1:22726`, which matches Pepito runtime state, not Pi runtime state.

## Architecture conclusion

A pure runtime-engine or cwd mismatch is unlikely. The shared runtime service resolves to the same repo root and docker compose cwd when invoked through task-id and task-directory paths.

The remaining plausible surfaces are:

1. Pepito TUI caller behavior in `/home/bernat/personal/pepito`, especially key dispatch, selected-task state, or mode-specific handling before `runtimeService.Start` is called.
2. A user-surface mix-up between Pepito TUI runtime actions and Pi `/runtime` preview commands. If the failed action was actually a Pi `/runtime start` style invocation, that is expected non-start behavior after the June command split.
3. Task-specific state that was not present in the local stub reproduction, which requires a concrete failing task id and live UI evidence.
4. Verification confusion caused by mixed Pepito and Pi runtime artifacts in the same workspace. In the concrete failing workspace, the two runtime systems advertise different generated ports and different state directories.

## Expected fix scope if confirmed

Primary expected fix repo: `/home/bernat/personal/pepito`.

Likely candidate files if the Pepito TUI path is confirmed:

- `internal/tui/tui.go`
- `internal/tui/tui_test.go`
- possibly `internal/cli/root.go` and `internal/cli/root_test.go` only if task runtime command parity breaks under the real failing case.

Likely candidate files if the report was actually about Pi runtime commands in this catalog:

- `pi-extensions/pi-runtimes/README.md` or the caller that still emits `/runtime start` instead of `/runtime:start`.

## Reproduction boundary

Use a no-side-effect stub `docker` to compare:

1. `pepito task runtime start <task-id>`
2. `pepito runtime start` from inside the same task workspace

For `cre-48afa19b4a-promt-manual`, this comparison already matched exactly, including docker cwd `/home/bernat/pepito/workspaces/cre-48afa19b4a-promt-manual/creacarta`, compose project `pepito-creacarta-6c1785af`, override path, and host port `22726`.

That reproduction is sufficient to disprove a generic cwd mismatch. A live failing reproduction still needs the exact user task and UI action.

## Deferred work

- No fix is planned in this repository until the user confirms the failing surface.
- No cross-repo implementation work should start until scope is explicitly approved for `/home/bernat/personal/pepito` if that remains the likely fix location.
