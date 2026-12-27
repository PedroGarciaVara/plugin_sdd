"""Canonical, human-visible final validation snapshot and digest."""

from __future__ import annotations

import hashlib
import json

from sqlalchemy import select
from sqlalchemy.orm import Session

from mcp_sdd.db.models import Evidence, FinalCandidate, Finding, VerificationReport


def final_validation_snapshot(session: Session, report: VerificationReport) -> dict[str, object]:
    findings = session.scalars(
        select(Finding)
        .where(
            Finding.project_id == report.project_id,
            Finding.change_id == report.change_id,
            Finding.verification_report_id == report.verification_report_id,
        )
        .order_by(Finding.finding_key)
    ).all()
    evidence = session.scalars(
        select(Evidence)
        .where(
            Evidence.project_id == report.project_id,
            Evidence.change_id == report.change_id,
            Evidence.verification_report_id == report.verification_report_id,
        )
        .order_by(Evidence.evidence_key)
    ).all()
    candidate = session.scalar(
        select(FinalCandidate)
        .where(
            FinalCandidate.report_id == report.verification_report_id,
        )
        .order_by(FinalCandidate.created_at.desc(), FinalCandidate.candidate_id.desc())
        .limit(1)
    )
    return {
        **(
            {
                "candidate": {
                    "id": str(candidate.candidate_id),
                    "digest": candidate.digest,
                    "content": candidate.content,
                }
            }
            if candidate is not None
            else {}
        ),
        "report_id": str(report.verification_report_id),
        "report_key": report.report_key,
        "title": report.title,
        "summary": report.summary,
        "status": report.status,
        "version": report.current_version,
        "metadata": report.metadata_json,
        "findings": [
            {
                "id": str(item.finding_id),
                "key": item.finding_key,
                "title": item.title,
                "description": item.description,
                "severity": item.severity,
                "status": item.status,
                "remediation": item.remediation,
            }
            for item in findings
        ],
        "evidence": [
            {
                "id": str(item.evidence_id),
                "key": item.evidence_key,
                "type": item.evidence_type,
                "status": item.status,
                "content": item.content_json,
            }
            for item in evidence
        ],
    }


def final_validation_digest(snapshot: dict[str, object]) -> str:
    canonical = json.dumps(snapshot, sort_keys=True, ensure_ascii=False, separators=(",", ":"))
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()
