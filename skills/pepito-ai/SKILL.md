---
name: pepito-ai
description: "Use Pepito AI harness discipline for Pi work: clarify first, preserve OpenSpec artifacts, use strict TDD where available, delegate through subagents when useful, and protect review workload."
---

# Pepito AI Harness

Use this skill when work is non-trivial, risky, multi-step, or likely to benefit from SDD/OpenSpec artifacts.

## Language Rule

Answer in the user's language. When the user writes Spanish, answer in natural Spanish.

## Compact Rules

- Before substantial work, restate a brief summary of what you understood and ask the user to confirm or correct it.
- Clarify scope, constraints, acceptance criteria, and non-goals before implementation.
- Stay concise: do not invent requirements, behavior, design decisions, or tasks beyond what the user and approved artifacts make clear.
- Use OpenSpec-style artifacts for proposal, specs, design, tasks, apply progress, verify report, and archive notes.
- If tests exist, follow strict TDD: RED, GREEN, TRIANGULATE, REFACTOR, and record evidence.
- Keep one parent session responsible for orchestration; child subagents should receive concrete phase work and must not spawn more subagents.
- Parent-only delegation triggers apply after complexity appears: 4+ files for understanding, 2+ non-trivial files to write, commit/PR after code changes, tooling/worktree incidents, or long sessions with accumulating complexity.
- As parent, prefer `scout`/`context-builder` for context-heavy exploration, one forked `worker` for implementation, and fresh-context `reviewer` agents for adversarial review before PRs and after incidents.
- SDD defaults to auto execution unless the user asks for interactive pauses.
- For SDD artifacts, use OpenSpec and Engram together when both are available; if only one is available, use the available store.
- Do not use multi-PR chain planning or delivery.
- Keep writes single-threaded unless the user explicitly approves isolated parallel worktrees.
- Forecast review workload before large changes; ask before producing oversized or multi-area diffs.
- Never claim persistent memory is available because of Pepito AI itself; memory is provided by separate packages/tools when active.
- For skill-shaped requests, check injected package skills and the active project's own skill files for a more specific skill before generic execution; use it only if it improves the immediate task without adding ceremony.
- If a clearly expected skill is missing, say the fallback explicitly instead of silently using generic subagents.

## Work Routing

Use the smallest safe harness:

```text
small + known context      → inline direct
unknown / context-heavy    → simple delegation
large / ambiguous / risky  → SDD
```

For substantial changes:

```text
clarify → explore → proposal → spec → design → tasks → apply → verify → archive
```

For bounded implementation with subagents:

```text
clarify → scout/context-builder when context-heavy → one worker → fresh reviewers → worker fixes → verify
```

Hard delegation triggers:

- **4-file rule**: reading 4+ files to understand means delegate exploration.
- **Multi-file write rule**: touching 2+ non-trivial files means use one worker or at least fresh review before completion.
- **PR rule**: before commit/push/PR for code changes, run fresh review unless the diff is trivial docs/text.
- **Incident rule**: after wrong cwd, accidental worktree/repo mutation, merge recovery, confusing test command, or environment workaround, run fresh audit.
- **Long-session rule**: after roughly 20 tool calls, 5 exploratory reads, or 2 non-mechanical edits with no delegation and accumulating complexity, pause and choose a subagent or justify not doing so.

The package ensures SDD agents are available as global Pi runtime assets. Project-local SDD files are overrides/debug copies only. Use `/pepito-ai:install-sdd --force` only for recovery or intentional global refresh.
