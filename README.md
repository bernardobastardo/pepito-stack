# Pepito Stack

Pepito Stack is a vstack source catalog for Pepito AI runtime assets.

## Included scope

- `agents/*.md` — SDD phase agents copied from `pepito-agent/assets/agents`, plus the parent-session `orchestrator` prompt from `pepito-agent/assets/orchestrator.md`.
- `skills/**` — Pepito skills copied from `pepito-agent/skills`.
- `pi-extensions/pi-agents-tmux` — tmux-backed visible subagent runtime for Pi.
- `pi-extensions/pi-agent-selector` — standalone agent persona selector with editor Tab autocomplete.
- `pi-extensions/pepito-workspaces` — workspace/worktree management runtime for Pi.
- `extras/catppuccin-nvim-mocha` — Pi theme-pack extra for the Catppuccin nvim Mocha theme.

## Explicit exclusions

This catalog intentionally does not migrate `extensions/pepito-ai.ts`, `extensions/sdd-init.ts`, optional extension wrappers, prompts, source lockfiles, or the `bin/pi-workspace.js` CLI wrapper. The workspace package still includes `extensions/pepito-workspaces/cli.ts` because it is part of the copied extension module graph, but the standalone CLI entrypoint is out of this strict migration scope.

Run the lightweight inventory check with:

```bash
node scripts/verify-vstack-migration.mjs
```
