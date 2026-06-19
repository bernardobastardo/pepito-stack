# SDD Init: herdr-coding-workspaces

Change id: `herdr-coding-workspaces`
Date: 2026-06-18
Project: `pepito-stack` at `/home/bernat/personal/pepito-stack`

## User request

Change `hermes-plugins/hermes-pi-workspaces` so it works through Herdr only as the reliable communication intermediary. It should use Herdr's own API for communication and allow selecting any AI harness, for example Claude Code, Pi, OpenCode, etc. Rename the package/integration to `hermes-coding-workspaces`.

## Provided context

- Current commit referenced by the caller: `0d65df1`, after removal of Hermes Kanban Tasks from `hermes-plugins/hermes-pi-workspaces`.
- Guardrail: do not mutate `/home/bernat/personal/pepito-agent`.
- Keep root assets in vstack-native locations.
- Approved Pi extension package set remains `pi-agents-tmux`, `pi-agent-selector`, and `pi-runtimes` unless later scope explicitly changes it.
- Treat `hermes-plugins/hermes-pi-workspaces` as the current workspace package unless this change supersedes it.

## Evidence gathered in init

- `README.md` describes this repo as a vstack source catalog, not a traditional app.
- `hermes-plugins/hermes-pi-workspaces/plugin.yaml` names the current plugin `hermes-pi-workspaces` and exposes `pi_workspace_*` tools.
- `hermes-plugins/hermes-pi-workspaces/README.md` says the plugin currently owns Hermes workspace creation/control/dashboard integration, can launch Pi, chooses Herdr or tmux with `runtimeSelection: auto`, and sends prompts through `pi-bridge` after Pi session registration.
- `hermes-plugins/hermes-pi-workspaces/workspace_manager.py` contains current Herdr and tmux launch paths and current `pi-bridge`/tmux-oriented state names.
- `hermes-plugins/hermes-pi-workspaces/docs/validation.md` lists the current validation commands and expected plugin smoke-test output.
- `scripts/verify-vstack-migration.mjs` enforces the approved Pi extension package inventory and forbidden files.

## Testing and validation capabilities

Primary validation for this change should start from:

```bash
python -m compileall -q hermes-plugins/hermes-pi-workspaces
python hermes-plugins/hermes-pi-workspaces/verify_plugin.py
node scripts/verify-vstack-migration.mjs
```

Additional package tests exist for Pi extension packages and should run only if those package paths are affected:

```bash
(cd pi-extensions/pi-agents-tmux && bun test ./tests ./extensions/subagent/__tests__)
(cd pi-extensions/pi-agent-selector && bun test ./tests)
(cd pi-extensions/pi-runtimes && bun test ./tests)
```

## Initial constraints for later phases

- Do not implement during init.
- Research `https://herdr.dev/docs/` in explore before specifying Herdr API behavior.
- Keep compatibility and migration behavior explicit rather than assumed.
- Do not assume whether old `pi_workspace_*` tool names, settings keys, dashboard routes, or metadata keys remain supported; later phases must decide or record the open question.
- Do not assume the final harness config shape before reading Herdr docs and current plugin schemas.

## Recommended next phase

Run `sdd-explore` for change id `herdr-coding-workspaces`, with emphasis on Herdr API documentation, current package rename surfaces, current Pi/tmux/pi-bridge coupling, dashboard API/bundle naming, config schema, metadata schema, and validation updates.
