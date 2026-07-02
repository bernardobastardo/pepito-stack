```yaml
ValidationReport:
  status: PASS
  change_id: pepito-openspec-task-tracking
  executive_summary: "Validation passed. The Pepito prompt updates require full OpenSpec packet use, evidence-backed apply-owned task completion, task-tracking reports, and validation/coherence rejection of unsupported task completion. Required commands and specialist validators passed."
  validator_results:
    tests:
      status: PASS
      report: inline: pepito-validate-tests reported required commands and sentinel mutation checks passed
    coherence:
      status: PASS
      report: inline: pepito-validate-coherence reassessed with stacked-work context and reported OpenSpec, architecture, scope, and task-tracking alignment
    security:
      status: PASS
      report: inline: pepito-validate-security reassessed with stacked-work context and reported no blocking security regression from task-tracking authority changes
    endtoend:
      status: PASS
      report: inline: pepito-validate-endtoend reported operator/source verification, refresh consistency, prompt behavior, and guardrail checks passed
    qa:
      status: skipped
      report: inline: non-applicable because endtoend covered operator-facing prompt/catalog acceptance for this change
  task_tracking:
    status: consistent
    evidence: "Checked tasks in `openspec/changes/pepito-openspec-task-tracking/tasks.md` map to `apply-progress.md` implementation evidence, command evidence, changed prompt files, and apply-owned checklist validation for this prompt-only pass. No blocked, deferred, skipped, validation-owned, or human-owned task is unsupported by evidence."
  blocking_findings: []
  non_blocking_findings:
    - "The worktree contains unrelated previously validated stacked changes from `pepito-pr-atlassian-agent`, including `task-git-manager`/initial PR behavior. Validators reassessed with that context and did not treat the stacked work as scope creep for this change."
    - "`.vstack-lock.json` contains legitimate `vstack refresh --scope project` updates: changed source hashes for `pepito-validate` and `pepito-validate-coherence`, plus refresh timestamps for project validator agents."
    - "`vstack refresh --scope project` created an untracked `vstack-local.toml` during validation; it was removed before completion."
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
    - command: "grep -n \"task_tracking\\|Task Tracking\\|tasks.md.*complete\\|apply-progress.md.*evidence\\|OpenSpec packet\\|phase ownership\" agents/pepito.md agents/pepito-prepare.md agents/pepito-apply.md agents/pepito-validate.md agents/pepito-validate-coherence.md"
      result: passed
      summary: "All changed Pepito prompts expose the OpenSpec task-tracking contract."
    - command: "git status --short .pi vstack.toml pi-extensions && git diff --name-only -- agents/orchestrator.md"
      result: passed
      summary: "No generated `.pi`, `vstack.toml`, pi-extension, or generic orchestrator changes were present."
    - command: "git diff -- .vstack-lock.json"
      result: passed
      summary: "Lock diff shows source hash changes for changed project validator prompts and refresh timestamps."
    - command: "pepito-validate-tests specialist"
      result: passed
      summary: "Required commands passed, sentinel coverage caught removal of evidence-before-completion wording, and cleanup was confirmed."
    - command: "pepito-validate-coherence specialist"
      result: passed
      summary: "OpenSpec task-tracking prompt change is coherent after accounting for pre-existing stacked task-git-manager work."
    - command: "pepito-validate-security specialist"
      result: passed
      summary: "Task-tracking additions tighten evidence and phase ownership without expanding execution, credential, generated-file, extension, or task-git authority."
    - command: "pepito-validate-endtoend specialist"
      result: passed
      summary: "Operator/source verification, refresh/source consistency, prompt behavior, and scope guardrails passed."
  artifacts:
    validation_report: openspec/changes/pepito-openspec-task-tracking/validation-report.md
  next_recommended: finish
```

Concise evidence:

- Required validators all passed: tests, coherence, security, and end-to-end.
- Required commands passed: migration inventory, scoped project verify, diff check, prompt sentinel grep, generated-scope check, and orchestrator no-change check.
- `pepito-apply` requires reading the full OpenSpec packet, recording `apply-progress.md` evidence before completing apply-owned `tasks.md` items, and never marking unsupported or validation-owned tasks done.
- Parent, prepare, validate, and coherence prompts enforce OpenSpec packet use and task-tracking integrity without conflicting with Pepito flow.
