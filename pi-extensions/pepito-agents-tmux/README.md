# pepito-agents-tmux

Pi extension package for Pepito's tmux-backed visible subagent tools and agent dashboard.

## Entrypoint

`package.json` registers:

```json
{ "pi": { "extensions": ["./extensions/pepito-agents-tmux/index.ts"] } }
```

## Included support files

- `extensions/optional/tmux-subagents.ts` is included because `pepito-agents-tmux/index.ts` imports it directly for package asset sync.
- `extensions/shared/stacked-widget.ts` is included because `pepito-agents-tmux/stacked-widget.ts` re-exports it.
- `assets/agents/*.md` is included because `tmux-subagents.ts` reads `PACKAGE_ROOT/assets/agents`.
