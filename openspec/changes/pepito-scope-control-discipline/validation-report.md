```yaml
ValidationReport:
  status: PASS
  change_id: pepito-scope-control-discipline
  executive_summary: "Validation passed. Pepito prompts now define and propagate approved scope boundaries, allow corrections required for original scope, reject new milestones/scope expansion, and make validation/coherence fail scope drift. Required commands and specialist validators passed."
  validator_results:
    tests:
      status: PASS
      report: inline: pepito-validate-tests reported required commands and mutation/sentinel checks passed
    coherence:
      status: PASS
      report: inline: pepito-validate-coherence reported spec, architecture, scope, milestone traceability, and task-tracking alignment
    security:
      status: PASS
      report: inline: pepito-validate-security reported no blocking security regression and scope controls reduce authority-expansion risk
    endtoend:
      status: PASS
      report: inline: pepito-validate-endtoend reported operator/source verification, refresh consistency, prompt behavior, and guardrail checks passed
    qa:
      status: skipped
      report: inline: non-applicable because endtoend covered operator-facing prompt/catalog acceptance for this change
  task_tracking:
    status: consistent
    evidence: "Checked tasks in `openspec/changes/pepito-scope-control-discipline/tasks.md` map to `apply-progress.md` implementation evidence, command evidence, changed prompt files, and apply-owned checklist validation. `apply-progress.md` records evidence before task completion and states no blocked, deferred, skipped, validation-owned, or human-owned task was marked complete."
  scope_control:
    status: within_scope
    evidence: "Changed files match the approved implementation boundary for prompt-only scope-control discipline plus legitimate project lock refresh. Previously validated stacked Task Git Manager and OpenSpec task-tracking changes were preserved and not treated as blockers for this change."
  blocking_findings: []
  non_blocking_findings:
    - "The worktree contains unrelated previously validated stacked changes from `pepito-pr-atlassian-agent` and `pepito-openspec-task-tracking`; validators accounted for this context."
    - "`.vstack-lock.json` contains legitimate `vstack refresh --scope project` updates: changed source hashes for `pepito-validate` and `pepito-validate-coherence`, plus refresh timestamps for project validator agents."
    - "`vstack refresh --scope project` can create `vstack-local.toml`; validation side effect was removed before completion."
  commands_run:
    - command: "node scripts/verify-vstack-migration.mjs"
      result: passed
      summary: "vstack migration inventory OK."
    - command: "vstack verify --scope project"
      result: passed
      summary: "6 checked, 6 OK, 0 failed."
    - command: "git diff --check"
      result: passed
      summary: "No whitespace or patch-format errors."
    - command: "grep -n \"scope boundary\\|new milestones\\|allowed corrections\\|out-of-scope\\|scope drift\" agents/pepito.md agents/pepito-prepare.md agents/pepito-apply.md agents/pepito-validate.md agents/pepito-validate-coherence.md"
      result: passed
      summary: "All five changed Pepito prompts expose the scope-control contract."
    - command: "git status --short .pi vstack.toml pi-extensions agents/orchestrator.md && git diff --name-only -- agents/orchestrator.md"
      result: passed
      summary: "No generated `.pi`, `vstack.toml`, pi-extension, or generic orchestrator changes were present."
    - command: "git diff -- .vstack-lock.json"
      result: passed
      summary: "Lock diff shows source hash changes for changed project validator prompts and refresh timestamps."
    - command: "pepito-validate-tests specialist"
      result: passed
      summary: "Required commands passed; sentinel mutation caught weakened critical scope-control wording and cleanup was confirmed."
    - command: "pepito-validate-coherence specialist"
      result: passed
      summary: "Scope-control prompt changes align with OpenSpec requirements, task tracking, source catalog guardrails, and stacked-work context."
    - command: "pepito-validate-security specialist"
      result: passed
      summary: "Scope-control changes constrain authority, require human approval for expansion, and make validators fail drift."
    - command: "pepito-validate-endtoend specialist"
      result: passed
      summary: "Operator/source verification, refresh/source consistency, prompt behavior, and scope guardrails passed."
  artifacts:
    validation_report: openspec/changes/pepito-scope-control-discipline/validation-report.md
  next_recommended: finish
```

Concise evidence:

- Required validators all passed: tests, coherence, security, and end-to-end.
- Required commands passed: migration inventory, scoped project verify, diff check, prompt sentinel grep, generated-scope check, and orchestrator no-change check.
- `pepito-prepare` requires explicit scope boundaries, non-goals, out-of-scope work, allowed corrections, delivery boundary, and task traceability.
- `pepito-apply` allows corrections required for the original approved scope but stops before new milestones or out-of-scope work.
- `pepito-validate` and `pepito-validate-coherence` fail scope drift, unsupported milestones, scope-expanded task tracking, and silently changed acceptance criteria.
