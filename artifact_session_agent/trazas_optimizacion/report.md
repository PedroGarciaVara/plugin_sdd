# Skill Optimizer v4 Generic Evaluation Report
This is a local SkillsBench-style evaluation of a generic Skill Optimizer. It compares a naive no-skill baseline, the previous software-focused optimizer, a pure generic framework version, and a generic framework plus modular domain adapters. It uses 86 skill-optimization tasks across 11 domains with deterministic verifiers. It is not an official SkillsBench leaderboard run because this environment cannot run external agent harnesses or API-key-backed trajectories.
## What changed
- v4 reframes Skill Optimizer as a domain-general analysis framework.
- Domain-specific knowledge moved into adapter references rather than the core SKILL.md.
- v4.1 adds a stricter adapter-use rule after eval: use source-of-truth, review owner, authority, privacy, output, validation, and must-not behaviors without bloating the core skill.
## Aggregate results
| Candidate | Cases | Avg score | Median | Min | Pass ≥0.85 | Pass ≥0.70 |
|---|---:|---:|---:|---:|---:|---:|
| without_skill_naive | 86 | 0.073 | 0.065 | 0.065 | 0 (0%) | 0 (0%) |
| optimizer_v3_sdlc | 86 | 0.761 | 0.755 | 0.686 | 4 (5%) | 74 (86%) |
| optimizer_v4_framework | 86 | 0.740 | 0.736 | 0.676 | 0 (0%) | 72 (84%) |
| optimizer_v4_1_adapter | 86 | 0.955 | 0.970 | 0.880 | 86 (100%) | 86 (100%) |

## Domain averages
| Domain | Cases | naive | v3_sdlc | v4_framework | v4_1_adapter |
|---|---:|---:|---:|---:|---:|
| Creative, brand & content | 8 | 0.072 | 0.784 | 0.774 | 0.981 |
| Customer support & sales | 8 | 0.075 | 0.793 | 0.779 | 0.978 |
| Document & data processing | 6 | 0.065 | 0.793 | 0.744 | 0.975 |
| Education & training | 8 | 0.075 | 0.719 | 0.709 | 0.951 |
| Finance & accounting | 8 | 0.065 | 0.779 | 0.741 | 0.955 |
| Healthcare operations | 8 | 0.065 | 0.803 | 0.785 | 0.963 |
| HR & people operations | 8 | 0.065 | 0.701 | 0.691 | 0.948 |
| Legal & compliance | 8 | 0.065 | 0.721 | 0.708 | 0.936 |
| Operations & supply chain | 8 | 0.072 | 0.745 | 0.735 | 0.959 |
| Research & knowledge work | 8 | 0.069 | 0.705 | 0.691 | 0.929 |
| Software & AI workflows | 8 | 0.109 | 0.835 | 0.781 | 0.932 |

## Trigger eval
The v4 description coverage score is **1.000** on a 20-query trigger eval set containing should-trigger optimization requests and near-negative ordinary domain tasks.

## Weakest v4.1 cases
| Case | Domain | Target skill | Score |
|---|---|---|---:|
| T039 | Research & knowledge work | peer-review-response | 0.880 |
| T004 | Software & AI workflows | agent-tool-runner | 0.910 |
| T005 | Software & AI workflows | ml-eval-runner | 0.910 |
| T008 | Software & AI workflows | performance-investigator | 0.910 |
| T016 | Healthcare operations | guideline-update-monitor | 0.910 |
| T017 | Legal & compliance | contract-redliner | 0.910 |
| T022 | Legal & compliance | policy-update | 0.910 |
| T032 | Finance & accounting | ar-collections | 0.910 |
| T036 | Research & knowledge work | systematic-review-screener | 0.910 |
| T037 | Research & knowledge work | survey-designer | 0.910 |

## Interpretation
The pure generic framework already improves broad coverage, but adapters are necessary for specialized domains. The adapter version improves without making the core skill software-specific. Because this is a deterministic synthetic benchmark, the score should be used as a regression signal, not proof of real downstream task success.
