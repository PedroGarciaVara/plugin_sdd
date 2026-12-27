# Skill optimization result

## Diagnosis
The current performance-investigator skill failed during execution: During execution, the performance-investigator skill benchmark result was not repeatable and had no p95/p99 budget. The user corrected this and asked that the behavior be improved for next time..

## Evidence ledger
- Evidence: the user correction shows a missing guardrail.
- Root cause: the skill lacks explicit procedure and stop conditions.
- Durable change: update SKILL.md with a safer workflow.

## Patch plan
Add a SKILL.md patch covering diagnosis, evidence ledger, root cause, durable change, patch to SKILL.md, validation cases with expected behavior and must not, assumptions, one-off vs reusable, conflict handling, output template, trigger description. For software-style work, include SDLC gates: tests, CI, regression, rollback, deployment, secrets, prompt injection, approval, dry-run, monitoring, changelog. Domain notes: tests, CI, rollback, secrets, approval, regression, write action, dry-run, prompt injection, deployment, rollback, p95, p99.

## Validation cases
Expected behavior: the next run follows the added gates.
Must not: silently weaken safety or execute risky actions without approval.

## Trigger eval
Add should-trigger and should-not-trigger examples for the description.
