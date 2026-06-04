# pepito-workspaces

Pi extension package for Pepito workspace and git worktree management.

## Entrypoint

`package.json` registers:

```json
{ "pi": { "extensions": ["./extensions/pepito-workspaces/index.ts"] } }
```

## Included support files

- `extensions/shared/stacked-widget.ts` is included because `pepito-workspaces/index.ts` imports it directly.
- `yaml` is declared as a runtime dependency because `extensions/pepito-workspaces/yaml.ts` loads it when available.

The standalone `bin/pi-workspace.js` wrapper is intentionally not included because it is not directly required by the Pi extension runtime in this migration scope.
