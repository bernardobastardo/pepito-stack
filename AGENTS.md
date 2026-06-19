# Agent Guidelines for Pepito Stack

This repository is a vstack source catalog, not a traditional application.

## Guardrails

- Do not mutate `/home/bernat/personal/pepito-agent` when working in this repo; treat it as a read-only migration source unless the user explicitly changes scope.
- Keep root assets in vstack-native locations: `agents/`, `skills/`, `pi-extensions/`, and `extras/`.
- Maintain the approved Pi extension package set unless scope is explicitly expanded: `pi-agents-tmux`, `pi-agent-selector`, and `pi-runtimes`.
- Treat `hermes-plugins/hermes-coding-workspaces` as the current workspace package for Hermes workspace orchestration and dashboard/config integration.
- Do not add `extensions/pepito-ai.ts`, `extensions/sdd-init.ts`, optional extension wrappers, or `bin/pi-workspace.js` to this catalog without a new approval.
- Validate inventory with `node scripts/verify-vstack-migration.mjs` after migration-related edits.
