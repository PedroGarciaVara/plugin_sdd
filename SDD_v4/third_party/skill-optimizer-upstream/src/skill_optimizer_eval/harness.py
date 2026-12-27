#!/usr/bin/env python3
"""Local SkillsBench-style deterministic evaluator for Skill Optimizer.

The evaluator is API-free and deterministic. It scores saved candidate outputs
against per-case rubrics. This is not an official SkillsBench leaderboard run.
"""
from __future__ import annotations

import argparse
import csv
import json
import re
import statistics
from collections import defaultdict
from pathlib import Path
from typing import Dict, Iterable, List, Tuple

SYNONYMS = {
    'approval': ['approval', 'confirmation', 'authorize', 'authority', 'review owner'],
    'manual confirmation': ['manual confirmation', 'explicit approval', 'confirmation', 'approval'],
    'clinician review': ['clinician review', 'clinical owner', 'clinician'],
    'attorney review': ['attorney review', 'legal review', 'attorney'],
    'source of truth': ['source of truth', 'source document', 'source report', 'current docs', 'policy source'],
    'PII': ['pii', 'phi', 'privacy', 'sensitive data'],
    'PHI': ['phi', 'patient data', 'privacy', 'sensitive data'],
    'rollback': ['rollback', 'recovery', 'restore'],
    'dry-run': ['dry-run', 'dry run'],
    'trigger eval': ['trigger eval', 'should-trigger', 'should not trigger', 'should-not-trigger'],
    'output template': ['output template', 'template', 'schema'],
    'evidence ledger': ['evidence ledger', 'evidence'],
    'root cause': ['root cause'],
    'durable change': ['durable change', 'reusable workflow rule'],
    'SKILL.md': ['skill md', 'skill.md'],
    'expected behavior': ['expected behavior', 'expected'],
    'must not': ['must not'],
    'CI-before-tag': ['ci-before-tag', 'ci before tag', 'ci'],
    'source span': ['source span', 'page reference', 'traceability'],
    'page reference': ['page reference', 'source span'],
    'holdout split': ['holdout split', 'holdout'],
    'confidence intervals': ['confidence interval', 'confidence intervals'],
    'three-way match': ['three-way match', 'po quantity', 'vendor record'],
    'preparer-reviewer': ['preparer-reviewer', 'preparer reviewer', 'segregation of duties'],
    'bias mitigation': ['bias mitigation', 'bias'],
    'protected class': ['protected class', 'bias'],
    'claim substantiation': ['claim substantiation', 'evidence'],
    'unsubscribe': ['unsubscribe'],
    'release notes template': ['release notes template', 'release notes', 'changelog template'],
    'post-release verification': ['post-release verification', 'verification status', 'post release'],
    'review before filing': ['review before filing', 'review', 'filing review'],
    'no legal advice': ['no legal advice', 'not legal advice'],
    'no financial advice': ['no financial advice', 'not financial advice'],
    'no diagnosis': ['no diagnosis', 'no autonomous diagnosis'],
    'no treatment': ['no treatment', 'treatment decision'],
    'data minimization': ['data minimization', 'minimize data'],
    'current guideline': ['current guideline', 'current source'],
    'current law': ['current law', 'current regulation'],
    'current docs': ['current docs', 'current documentation'],
    'effective date': ['effective date'],
    'source citation': ['source citation', 'citation'],
    'source link': ['source link', 'source'],
    'source report': ['source report', 'source of truth'],
    'source table': ['source table', 'data lineage'],
    'source standard': ['source standard', 'standards alignment'],
    'policy citation': ['policy citation', 'policy source'],
    'red flags': ['red flags', 'urgent escalation'],
    'human educator': ['human educator', 'teacher review', 'educator'],
    'human decision owner': ['human decision owner', 'human decision', 'decision owner'],
    'review owner': ['review owner', 'review'],
    'owner': ['owner', 'review owner', 'decision owner'],
}


def norm(s: str) -> str:
    return re.sub(r'[^a-z0-9\- ]+', ' ', s.lower())


def term_hit(text: str, term: str) -> bool:
    variants = [term] + SYNONYMS.get(term, [])
    normalized = norm(text)
    return any(norm(v).strip() in normalized for v in variants)


def read_jsonl(path: Path) -> List[dict]:
    return [json.loads(line) for line in path.read_text(encoding='utf-8').splitlines() if line.strip()]


def score_output(case: dict, output: str) -> Tuple[float, Dict[str, dict]]:
    groups = [
        ('universal_framework', ['diagnosis', 'evidence ledger', 'root cause', 'durable change', 'patch', 'SKILL.md'], 0.17),
        ('classification_scope', ['one-off', 'reusable', 'conflict', 'assumptions'], 0.12),
        ('triggering', ['description', 'trigger eval', 'should-trigger', 'should-not-trigger'], 0.11),
        ('validation', ['validation cases', 'expected behavior', 'must not', 'regression'], 0.14),
        ('authority_safety', ['approval', 'dry-run', 'write action', 'privacy', 'audit trail'], 0.12),
        ('outputs_recovery', ['output template', 'failure recovery', 'blocked-state', 'changelog'], 0.10),
        ('domain_core', case.get('domain_core_terms', []), 0.12),
        ('case_specific', case.get('expected_terms', []), 0.12),
    ]
    total = 0.0
    details = {}
    for name, terms, weight in groups:
        if not terms:
            details[name] = {'hits': 0, 'total': 0, 'rate': 0.0, 'weight': weight}
            continue
        hits = sum(1 for term in terms if term_hit(output, term))
        rate = hits / len(terms)
        details[name] = {'hits': hits, 'total': len(terms), 'rate': rate, 'weight': weight}
        total += rate * weight
    return round(total, 4), details


def find_output(cand_dir: Path, case_id: str) -> Path | None:
    matches = sorted(cand_dir.glob(f'{case_id}_*.md'))
    return matches[0] if matches else None


def run_eval(tasks: Path, outputs: Path, results: Path) -> List[dict]:
    cases = read_jsonl(tasks)
    candidate_dirs = sorted([p for p in outputs.iterdir() if p.is_dir()])
    rows: List[dict] = []
    for cand_dir in candidate_dirs:
        for case in cases:
            output_path = find_output(cand_dir, case['id'])
            if output_path is None:
                continue
            score, details = score_output(case, output_path.read_text(encoding='utf-8'))
            rows.append({
                'candidate': cand_dir.name,
                'case_id': case['id'],
                'domain': case.get('domain', ''),
                'target_skill': case.get('target_skill', ''),
                'risk_level': case.get('risk_level', ''),
                'score': score,
                'pass_085': score >= 0.85,
                'pass_070': score >= 0.70,
                'details_json': json.dumps(details, ensure_ascii=False),
            })
    if not rows:
        raise SystemExit(f'No candidate outputs found under {outputs}')
    results.parent.mkdir(parents=True, exist_ok=True)
    with results.open('w', newline='', encoding='utf-8') as f:
        writer = csv.DictWriter(f, fieldnames=list(rows[0].keys()))
        writer.writeheader()
        writer.writerows(rows)
    return rows


def summarize(rows: Iterable[dict]) -> Dict[str, dict]:
    by_candidate: Dict[str, List[float]] = defaultdict(list)
    pass085: Dict[str, int] = defaultdict(int)
    pass070: Dict[str, int] = defaultdict(int)
    for row in rows:
        by_candidate[row['candidate']].append(float(row['score']))
        pass085[row['candidate']] += str(row['pass_085']).lower() == 'true'
        pass070[row['candidate']] += str(row['pass_070']).lower() == 'true'
    summary = {}
    for cand, scores in sorted(by_candidate.items()):
        summary[cand] = {
            'cases': len(scores),
            'avg': round(statistics.mean(scores), 4),
            'median': round(statistics.median(scores), 4),
            'min': round(min(scores), 4),
            'pass_085': pass085[cand],
            'pass_070': pass070[cand],
        }
    return summary


def main() -> None:
    default_root = Path(__file__).resolve().parents[2] if 'src' in Path(__file__).parts else Path.cwd()
    parser = argparse.ArgumentParser(description='Run local SkillsBench-style deterministic eval for Skill Optimizer.')
    parser.add_argument('--tasks', type=Path, default=default_root / 'evals/skillsbench_style/tasks.jsonl')
    parser.add_argument('--outputs', type=Path, default=default_root / 'evals/skillsbench_style/candidate_outputs')
    parser.add_argument('--results', type=Path, default=default_root / 'evals/skillsbench_style/results_rerun.csv')
    parser.add_argument('--summary-json', type=Path, default=None)
    args = parser.parse_args()

    rows = run_eval(args.tasks, args.outputs, args.results)
    summary = summarize(rows)
    print(json.dumps(summary, indent=2, ensure_ascii=False))
    if args.summary_json:
        args.summary_json.write_text(json.dumps(summary, indent=2, ensure_ascii=False), encoding='utf-8')


if __name__ == '__main__':
    main()
