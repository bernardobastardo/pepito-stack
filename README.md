# Pepito Stack

Pepito Stack is a vstack source catalog for Pepito AI runtime assets.

## Included scope

- `agents/*.md` — SDD phase agents copied from `pepito-agent/assets/agents`, the parent-session `orchestrator` prompt from `pepito-agent/assets/orchestrator.md`, the Pepito prepare/apply agent pair plus the four direct validator agents, and the Task Git Manager agent.
- `skills/**` — Pepito skills copied from `pepito-agent/skills` plus the captured TWG skill family for Jira, Confluence, Bitbucket, context discovery, status rollups, and operational health.
- `pi-extensions/pi-agents-tmux` — tmux-backed visible subagent runtime for Pi.
- `pi-extensions/pi-agent-selector` — standalone agent persona selector with editor Tab autocomplete.
- `pi-extensions/pi-runtimes` — runtime detection/init helpers for Pi projects.
- `extras/catppuccin-nvim-mocha` — Pi theme-pack extra for the Catppuccin nvim Mocha theme.

## Explicit exclusions

This catalog intentionally does not migrate `extensions/pepito-ai.ts`, `extensions/sdd-init.ts`, optional extension wrappers, prompts, source lockfiles, the legacy `bin/pi-workspace.js` CLI wrapper, or Hermes workspace plugin packages.

Run the lightweight inventory check with:

```bash
node scripts/verify-vstack-migration.mjs
```

For this source catalog, use scoped vstack verification for project-local installs:

```bash
vstack verify --scope project
node scripts/verify-task-git-manager-install.mjs
```

Plain `vstack verify` includes unrelated global user installs, and current vstack copied-skill verification does not use Pi's live skill path. The `verify-task-git-manager-install.mjs` script tests the supported isolated Pi install path for the captured TWG skills directly.
