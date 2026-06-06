# Pi Runtimes

Standalone Pi extension for project runtime detection and lifecycle commands.

```text
pi-runtimes   = how to run repos
pi-workspaces = where to place task repos/worktrees
```

Important correction: Pi may be running from a task workspace directory, not from a repo directory.

```text
workspace/GRU-14/
  grupoindieprof-backend/
  grupoindieprof-frontend/
```

So `pi-runtimes` treats the cwd as either:

1. a single repo, when cwd is inside a git repo; or
2. a workspace/task directory, when cwd is not a git repo and contains one or more repo directories.

In workspace mode, detect/init/up/test must operate on every detected repo inside the task directory.

## Commands

Implemented in this scaffold:

```bash
/runtime init [project-key] [project-name]
/runtime detect
/runtime status
/runtime:init [project-key] [project-name]
/runtime:detect
```

Tools:

```text
pi_runtime_init
pi_runtime_detect
```

Current behavior:

- from a repo: detects/initializes that repo.
- from a workspace/task dir: detects/initializes all direct child runtime repos.
- `project-name` is only used when one repo is detected; multi-repo init infers each repo name from its directory.

Planned lifecycle contract:

```bash
pi runtime up
pi runtime down
pi runtime services
pi runtime ports
pi runtime exec <repo-or-service> <cmd...>
pi runtime test
pi runtime lint
pi runtime health
```

For multi-repo workspaces, lifecycle commands must run per repo unless a future runtime group config says otherwise.

## Project manifest: pepito.toml

Each repo can define a single root `pepito.toml`. This file is shared by Pi extensions; each extension reads only its section.

Minimal:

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
branch_prefix = "task/"
```

Optional exposed URLs:

```toml
[runtime.expose.app]
service = "backend"
port = 5000
health = "/health"

[runtime.expose.flower]
service = "flower"
port = 5555
```

Optional abstract commands:

```toml
[runtime.commands]
test = ["exec backend pytest -v"]
lint = ["exec backend flake8"]
health = ["http app"]
```

Optional Jira grouping:

```toml
[jira]
project_key = "GRU"
```

Required identity fields:

- `project.name`: concrete repo identity, e.g. `grupoindieprof-backend`.
- `project.key`: logical product key shared by related repos, e.g. backend and frontend both use `grupoindieprof`.

`runtime.expose` does not list every service/port. It only marks endpoints interesting to humans, Hermes, browser QA, or previews.

## Runtime inference

If `pepito.toml` is missing or incomplete, `pi-runtimes` infers:

- repo root from git root when cwd is inside a repo
- workspace child repos from direct children with `.git`, `pepito.toml`, or a compose file
- compose file from `compose.yml`, `compose.yaml`, `docker-compose.yml`, `docker-compose.yaml`
- services from `docker compose config --services`
- deterministic localhost service ports from the service name plus the repo root absolute path

`/runtime init` creates minimal `pepito.toml` files using those detections.

## Docker Compose isolation rule

Do not mutate internal Docker topology.

Internal names stay stable:

```text
frontend -> http://backend:5000
backend  -> db:3306
```

Only host-bound ports become dynamic. Pi assigns each service a deterministic localhost port from the configured range, based on the service name plus the repo root absolute path:

```text
127.0.0.1:<deterministic> -> backend:5000
127.0.0.1:<deterministic> -> frontend:3000
```

The Docker Compose driver should use a unique compose project per repo runtime. In a task workspace, the project name should include both task/workspace identity and repo identity:

```bash
docker compose \
  -p pi-<task>-<repo>-<hash> \
  -f docker-compose.yml \
  -f <state-dir>/<repo>/docker-compose.pi.generated.yml \
  up -d
```

Generated override example:

```yaml
services:
  backend:
    ports:
      - "127.0.0.1::5000"
  frontend:
    ports:
      - "127.0.0.1::3000"
```

Then discover real ports with:

```bash
docker compose -p <project> port backend 5000
```

## Compose compatibility requirements

Recommended project compose rules:

- no `container_name`
- no mandatory fixed host ports like `5000:5000`
- no fixed external network unless intentionally shared
- no global named volumes when task isolation matters
- container-to-container URLs should use Docker service DNS, e.g. `http://backend:5000`

`localhost` inside container env is suspicious and should be reported.

## State

Generated runtime state belongs under:

```text
.pi/runtime/                 # single repo mode
.pi/runtime/<repo-name>/     # workspace/task multi-repo mode
```

`pepito.toml` is versioned config; `.pi/` is generated state.
