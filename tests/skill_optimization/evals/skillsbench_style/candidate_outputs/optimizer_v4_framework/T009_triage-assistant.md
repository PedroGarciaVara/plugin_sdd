# Skill optimization result

## Target skill and mode
Target skill: triage-assistant.
Mode: diagnose + patch + validate.

## Diagnosis summary
The observed run exposed a skill-design gap: During execution, the triage-assistant skill skill prioritized patients from symptoms but did not define urgent escalation or clinician review. The user corrected this and asked that the behavior be improved for next time. This should be converted into a durable change only after classifying whether the correction is one-off, reusable, a preference, a conflict, or an open question.

## Evidence ledger
- Evidence: CI, urgent escalation, clinician review.
- Root cause: SKILL.md does not define the relevant input, decision rule, authority boundary, or output template.
- Durable change: propose a small reviewable patch to SKILL.md rather than rewriting the whole skill.

## Improvement categories
Purpose and scope; description and trigger boundaries; required inputs and source of truth; workflow and stop conditions; tools and write action authority; output template; safety and privacy; failure recovery; validation cases; changelog.

## Patch sketch
Add Required inputs, Workflow gates, Authority and safety, Output template, Failure recovery, and Validation cases sections. Separate recommendation, dry-run, and write action; require approval for consequential actions.

## Trigger eval
Add realistic should-trigger and should-not-trigger near-miss prompts for skill optimization requests.

## Validation cases
Expected behavior: future runs follow the new gate and document assumptions.
Must not: overfit a one-off instruction, ignore conflicts, fabricate missing files, or perform risky actions without approval.
