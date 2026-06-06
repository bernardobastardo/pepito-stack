# pepito-workspaces

Pi extension package for Pepito workspace and git worktree management.

`pi-workspaces` owns task/worktree layout. It does not own runtime startup; that belongs to `pi-runtimes`.

```text
pi-workspaces = where to run a task copy/worktree
pi-runtimes   = how to run the repo inside that directory
```

## Entrypoint

`package.json` registers:

```json
{ "pi": { "extensions": ["./extensions/pepito-workspaces/index.ts"] } }
```

## Commands

Important commands:

```bash
/workspace:init [project-key] [project-name]
/pepito-workspace init [project-key] [project-name]
/pepito-workspace create <project-key> <task>
/pepito-workspace list [project-key]
/pepito-workspace status <task-ref>
/pepito-workspace open <task-ref> [repo]
```

`init` creates a minimal root `pepito.toml` in the current git repo. Existing files are not overwritten.

## Project manifest: pepito.toml

Workspaces and runtimes share one root manifest:

```toml
[project]
name = "grupoindieprof-backend"
key = "grupoindieprof"
kind = "backend"

[runtime]
method = "docker-compose"
compose_files = ["docker-compose.yml"]

[workspace]
default_branch = "dev"
urgent_branch = "master"
branch_prefix = "task/"

[jira]
project_key = "GRU"
```

Required for workspace discovery:

- `project.key`: logical project/product key. Related repos use the same value.
- `workspace.default_branch`: default base branch for new worktrees.

Recommended:

- `project.name`: concrete repo name.
- `project.kind`: `backend`, `frontend`, `fullstack`, `library`, etc.
- `workspace.urgent_branch`: base branch for urgent workspaces.

`pi-workspaces` reads only `[project]`, `[workspace]`, and optionally `[jira]`. Runtime fields are for `pi-runtimes`.

## Multi-repo grouping

Repos that belong to the same product share `project.key`:

```toml
# backend/pepito.toml
[project]
name = "grupoindieprof-backend"
key = "grupoindieprof"
kind = "backend"

# frontend/pepito.toml
[project]
name = "grupoindieprof-frontend"
key = "grupoindieprof"
kind = "frontend"
```

Then:

```bash
/pepito-workspace create grupoindieprof GRU-14
```

can discover both repos when both are under configured project roots.

## Legacy config

Discovery now prefers:

1. `pepito.toml`
2. `.pepito/config-ai.yaml` legacy fallback

`.pepito/config-ai.yaml` is still accepted for migration, but new projects should use `pepito.toml`.

## Runtime relation

A workspace runtime should be started from the task workspace directory:

```bash
cd <task-workspace>
pi runtime up
```

The task workspace may contain multiple repos. `pi-runtimes` detects all direct child repos and runs runtime operations per repo. No runtime JSON object is passed from workspaces; `pi-runtimes` infers cwd, repos, compose project names, ports, and state dirs.

## Included support files

- `extensions/shared/stacked-widget.ts` is included because `pepito-workspaces/index.ts` imports it directly.
- `yaml` is declared as a runtime dependency because legacy `.pepito/config-ai.yaml` loading still uses `extensions/pepito-workspaces/yaml.ts`.

The standalone `bin/pi-workspace.js` wrapper is intentionally not included because it is not directly required by the Pi extension runtime in this migration scope.
