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

`/runtime` is a preview command, not an action multiplexer. It detects runtimes and opens or refreshes a simple runtime preview widget when Pi UI is available; without UI it returns the same textual preview.

```bash
/runtime
/runtime:detect
/runtime:status
/runtime:ports
/runtime:start
/runtime:stop
/runtime:clean [--force]
/runtime:init [project-key] [project-name]
```

Tools:

```text
pi_runtime_init
pi_runtime_detect
```

Current behavior:

- from a repo: detects/initializes that repo.
- from a workspace/task dir: detects/initializes all direct child runtime repos.
- `runtime:status` and `runtime:ports` include deterministic localhost endpoint ports and configured exposed endpoint URLs.
- `runtime:start` supports docker-compose runtimes with Compose-normalized `ports` and/or complete `runtime.expose` entries. It writes a generated override under `.pi/runtime/...`, resets inherited `container_name` values with `container_name: !reset null`, joins a deterministic shared runtime network, adds provider aliases, injects consumer env mappings, and replaces inherited host bindings with deterministic `127.0.0.1` bindings using `ports: !override`.
- `runtime:stop` runs `docker compose down --remove-orphans` with the same deterministic compose project and generated override, preserving volumes and state.
- `runtime:clean` runs `docker compose down --remove-orphans --volumes` and removes generated `.pi/runtime/...` state after UI confirmation, or only with `--force` when confirmation is unavailable.
- unsupported or unknown runtime types are reported without attempting lifecycle actions.
- `project-name` is only used when one repo is detected; multi-repo init infers each repo name from its directory.

For multi-repo workspaces, lifecycle commands run per detected repo unless a future runtime group config says otherwise.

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

Optional exposed URLs and internal aliases:

```toml
[runtime.expose.app]
service = "backend"
port = 5000
health = "/health"
aliases = ["backend-app", "grupoindieprof-backend-app"]

[runtime.expose.flower]
service = "flower"
port = 5555
protocol = "tcp"
```

Optional runtime-to-runtime connection env generation:

```toml
[runtime.connect.api]
target = "backend.flask"
service = "nuxt"
env = "NUXT_BACKEND_URL"
value = "http://{alias}:5000/"
required = true
```

Preferred `runtime.connect.*.target` uses `<provider-kind>.<compose-service>`, for example `backend.flask`. Default aliases for service targets are `<provider-kind>-<service>` and `<project-key>-<provider-kind>-<service>`, for example `backend-flask` and `gru-backend-flask`. Literal ports in `value` are left untouched. Set `port` only when the template uses `{port}` and the provider service has multiple candidate target/container ports. Backward-compatible `endpoint = "backend.app"` still resolves against `[runtime.expose.app]`. `value` defaults to `http://{alias}:{port}`. Supported placeholders are `{alias}`, `{port}`, `{service}`, `{endpoint}`, `{projectKey}`, and `{provider}`.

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
- deterministic localhost endpoint ports from the repo root absolute path plus service, target/container port, and protocol

`/runtime:init` creates minimal `pepito.toml` files using those detections.

## Docker Compose isolation rule

Do not mutate internal Docker topology.

Internal names stay stable:

```text
frontend -> http://backend:5000
backend  -> db:3306
```

Only host-bound ports become dynamic. Pi assigns each endpoint a deterministic localhost port from the configured range, based on the repo root absolute path, service name, target/container port, and protocol:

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
    container_name: !reset null
    networks:
      pi_runtime:
        aliases:
          - "backend-app"
          - "grupoindieprof-backend-app"
    ports: !override
      - target: 5000
        published: "23456"
        host_ip: "127.0.0.1"
        protocol: "tcp"
  db:
    container_name: !reset null
    networks:
      pi_runtime:
  frontend:
    container_name: !reset null
    environment:
      "NUXT_PUBLIC_API_URL": "http://backend-app:5000"
    networks:
      pi_runtime:
    ports: !override
      - target: 3000
        published: "34567"
        host_ip: "127.0.0.1"
        protocol: "tcp"
networks:
  pi_runtime:
    name: "pi-grupoindieprof-runtime-<hash>"
    external: true
```

`docker compose config --format json` normalizes short syntax, long syntax, `.env` interpolation, shell/default interpolation, and missing host-port variables to target/container ports. `pi-runtimes` preserves target port, protocol, and useful mode fields while replacing published host port and host IP in the generated override. It also resets literal base `container_name` values for every detected service so Compose can use project-scoped names like `<composeProject>-db-1`, allowing multiple worktrees/tasks and manually started containers to coexist. Original `docker-compose.yml`, `.env`, and env files are never mutated.

`runtime:start` creates the deterministic shared external network when missing, starts provider runtimes before consumer runtimes when `runtime.connect` entries exist, and leaves the network on stop. `runtime:clean` removes the network only when it is empty.

`runtime:status` and `runtime:ports` report the deterministic host ports, shared network name, internal endpoint aliases, generated env mappings, and predicted Compose container names.

## Compose compatibility requirements

Recommended project compose rules:

- no `container_name` (pi-runtimes resets inherited names in generated overrides when starting)
- no mandatory fixed host ports like `5000:5000` (pi-runtimes replaces host bindings in generated overrides when starting)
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
