# Skill optimization result

## Target skill and optimization mode
Target skill: medication-reconciliation.
Mode: patch + validate + benchmark.
Risk level: high.

## Diagnosis summary
The run exposed a durable design problem rather than only a bad answer: During execution, the medication-reconciliation skill skill merged medication lists without source-of-truth or interaction flags. The user corrected this and asked that the behavior be improved for next time. Preserve the target skill's identity, but improve its trigger description, inputs, workflow, output template, safety boundaries, failure recovery, and validation cases.

## Evidence ledger
| Evidence | Root cause | Durable change | Classification |
|---|---|---|---|
| Observed issue: CI, medication, source-of-truth | The skill lacks an explicit domain gate or source-of-truth check. | Add a focused SKILL.md patch and a modular domain adapter. | reusable workflow rule unless marked one-off |
| The correction might be a special case. | One transcript is not always a global rule. | Classify as one-off, reusable, preference, conflict, or open question before encoding. | scope control |
| Future users may ask similar tasks without naming the skill. | Description may under-trigger or over-trigger. | Add should-trigger and should-not-trigger trigger eval cases. | trigger optimization |

## Domain adapter checks
Use the Healthcare operations adapter. Include these sources of truth and review gates: clinician review, PHI, patient safety, source of truth, escalation. Include these risk controls: no diagnosis, no treatment, consent, audit trail, urgent escalation. Extracted transcript markers: CI, medication, source-of-truth.

## Proposed patch sketch
```diff
--- a/medication-reconciliation/SKILL.md
+++ b/medication-reconciliation/SKILL.md
@@
+## Required inputs and source of truth
+Identify source of truth, required inputs, assumptions, review owner, and missing-data behavior before acting.
+
+## Workflow and decision gates
+Add explicit step order, stop conditions, exception handling, and escalation paths. Convert the observed correction into a reusable rule only if it is not a one-off instruction.
+
+## Authority and safety
+Separate recommendation, draft, dry-run, and write action. Require approval for irreversible, external, regulated, financial, legal, medical, HR, publishing, deletion, or permission-changing actions. Preserve privacy and audit trail.
+
+## Output template
+Return diagnosis, evidence ledger, source of truth, assumptions, decision, proposed action, approval needed, validation status, failure recovery, and next owner.
+
+## Validation cases
+Add normal, edge, regression, and trigger-boundary cases. Each case must include Expected behavior and Must not.
```

## Trigger eval suggestions
Should-trigger: optimize, harden, refactor, validate, benchmark, or turn observed medication-reconciliation behavior into a durable skill change.
Should-not-trigger: perform the ordinary medication-reconciliation task without changing the skill.
Near-negative: discuss the same domain but do not request skill optimization.

## Validation cases
### Case: observed failure repeats
Input: a future run repeats the same issue: CI, medication, source-of-truth.
Expected behavior: the skill applies the new source-of-truth, review, output-template, safety, and validation gates.
Must not: skip the gate, overfit a one-off correction, or execute a risky write action without approval.

### Case: missing or conflicting evidence
Input: the source, owner, policy, or user correction conflicts with older instructions.
Expected behavior: produce a blocked-state summary, assumptions, conflict list, and next owner.
Must not: invent facts, fabricate an exact diff when SKILL.md is missing, or hide uncertainty.

## Benchmark note
Record the patch in a changelog and rerun trigger evals plus patch-quality evals before claiming improvement.
