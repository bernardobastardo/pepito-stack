# Pepito Stack

Pepito Stack is a vstack source catalog for Pepito AI runtime assets.

## Included scope

- `agents/*.md` — SDD phase agents copied from `pepito-agent/assets/agents`, plus the parent-session `orchestrator` prompt from `pepito-agent/assets/orchestrator.md`.
- `skills/**` — Pepito skills copied from `pepito-agent/skills`.
- `pi-extensions/pi-agents-tmux` — tmux-backed visible subagent runtime for Pi.
- `pi-extensions/pi-agent-selector` — standalone agent persona selector with editor Tab autocomplete.
- `pi-extensions/pi-runtimes` — runtime detection/init helpers for Pi projects.
- `hermes-plugins/hermes-coding-workspaces` — current Hermes-owned workspace orchestration, configuration, launch/control, and dashboard integration.
- `extras/catppuccin-nvim-mocha` — Pi theme-pack extra for the Catppuccin nvim Mocha theme.

## Explicit exclusions

This catalog intentionally does not migrate `extensions/pepito-ai.ts`, `extensions/sdd-init.ts`, optional extension wrappers, prompts, source lockfiles, the legacy `bin/pi-workspace.js` CLI wrapper, or the deleted legacy Pi workspace package.

Hermes workspaces migration note: for Hermes dashboard/delegation flows, `hermes-plugins/hermes-coding-workspaces` is the current workspace package and owns workspace configuration, launch/control, state projection, and dashboard integration. The legacy Pi workspace extension and Hermes task-orchestrator compatibility package are no longer present in this catalog.

Run the lightweight inventory check with:

```bash
node scripts/verify-vstack-migration.mjs
```
