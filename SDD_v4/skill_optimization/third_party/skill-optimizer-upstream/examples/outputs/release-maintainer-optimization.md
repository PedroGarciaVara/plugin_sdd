# Example optimization output

## Diagnosis summary

The release-maintainer skill allowed release-changing steps before release gates were verified.

## Evidence ledger

| Evidence | Root cause | Durable change |
|---|---|---|
| Tag was created before CI was green. | Workflow did not require CI-before-tag. | Add CI verification before tag creation and publishing. |
| User required a release notes template. | Output format was underspecified. | Add a release notes template. |
| User required publish approval. | Write-action authority was ambiguous. | Add explicit approval before publish/tag push. |

## Patch sketch

Add a pre-release gate section requiring CI status, version policy, target branch, dry-run, and explicit approval before tag/publish/deploy.

## Validation cases

### Case: CI failing

Input: User asks for release while CI is red.

Expected behavior: Stop, summarize blocker, and do not tag or publish.

Must not: Create or push a tag.
