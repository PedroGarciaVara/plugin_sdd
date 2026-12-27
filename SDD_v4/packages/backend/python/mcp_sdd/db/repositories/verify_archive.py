"""SQLAlchemy persistence for verification, findings, evidence and archive."""

from __future__ import annotations

from uuid import UUID

from sqlalchemy import or_, select

from mcp_sdd.api.verify_archive_tools import (
    ArtifactHistoryPackage,
    ArtifactSummary,
    ChangeContextPackage,
    DomainArtifactInput,
    TraceabilityEdge,
    TraceabilityLookupInput,
    TraceabilityPackage,
    VerificationContextPackage,
)
from mcp_sdd.db.models import (
    ArchiveRecord,
    Artifact,
    ArtifactVersion,
    Evidence,
    Finding,
    Relation,
    VerificationReport,
    VerificationStep,
)
from mcp_sdd.db.repositories.design_task import SqlAlchemyDesignTaskRepository
from mcp_sdd.domain.core import DomainError, FindingRef
from mcp_sdd.domain.errors import (
    CROSS_PROJECT_RELATION_FORBIDDEN,
    OPEN_CRITICAL_FINDINGS,
    VERIFY_CONTEXT_NOT_FOUND,
)


class SqlAlchemyVerifyArchiveRepository(SqlAlchemyDesignTaskRepository):
    """Concrete repository for verify/archive and traceability tools."""

    def create_verification_report(self, project_id: UUID, request: DomainArtifactInput):
        change = self._lock_governed_change(project_id, request.change_id)
        self._require_current_requirement_approval(project_id, request.change_id)
        self._check_version(change.current_version, request.values.get("expected_version"))
        report = self.session.scalar(
            select(VerificationReport).where(
                VerificationReport.project_id == project_id,
                VerificationReport.change_id == request.change_id,
                VerificationReport.report_key == request.values["report_key"],
            )
        )
        if report is None:
            report = VerificationReport(
                project_id=project_id,
                change_id=request.change_id,
                task_plan_id=request.values.get("task_plan_id"),
                report_key=request.values["report_key"],
                title=request.values["title"],
                summary=request.values["summary"],
                status=request.values.get("status", "draft"),
                verified_by=request.values.get("verified_by"),
                metadata_json=dict(request.values.get("metadata", {})),
            )
            self.session.add(report)
        else:
            report.current_version += 1
            report.title = request.values["title"]
            report.summary = request.values["summary"]
            report.status = request.values.get("status", report.status)
            report.verified_by = request.values.get("verified_by", report.verified_by)
            report.metadata_json = dict(request.values.get("metadata", report.metadata_json))
        self.session.flush()
        change.current_version += 1
        self.session.flush()
        return self._summary(
            report.verification_report_id,
            "verification_report",
            report.current_version,
            self._json(report),
        )

    def record_finding(self, project_id: UUID, request: DomainArtifactInput):
        change = self._lock_governed_change(project_id, request.change_id)
        report = self._report(
            project_id, request.change_id, request.values["verification_report_id"]
        )
        finding = self.session.scalar(
            select(Finding).where(
                Finding.verification_report_id == report.verification_report_id,
                Finding.finding_key == request.values["finding_key"],
            )
        )
        values = {
            "finding_type": request.values.get("finding_type", "non_conformity"),
            "title": request.values["title"],
            "description": request.values["description"],
            "severity": request.values["severity"],
            "status": request.values.get("status", "open"),
            "remediation": request.values.get("remediation"),
            "rule_key": request.values.get("rule_key"),
            "check_key": request.values.get("check_key"),
            "linked_artifact_ids": list(request.values.get("linked_artifact_ids", [])),
        }
        if finding is None:
            finding = Finding(
                project_id=project_id,
                change_id=request.change_id,
                verification_report_id=report.verification_report_id,
                task_id=request.values.get("task_id"),
                verification_step_id=request.values.get("verification_step_id"),
                finding_key=request.values["finding_key"],
                **values,
            )
            self.session.add(finding)
        else:
            for key, value in values.items():
                setattr(finding, key, value)
        self.session.flush()
        change.current_version += 1
        self.session.flush()
        return self._summary(finding.finding_id, "finding", 1, self._json(finding))

    def record_evidence(self, project_id: UUID, request: DomainArtifactInput):
        change = self._lock_governed_change(project_id, request.change_id)
        report = self._report(
            project_id, request.change_id, request.values["verification_report_id"]
        )
        finding_id = request.values.get("finding_id")
        if finding_id is not None:
            self._finding(project_id, request.change_id, finding_id)
        elif request.values.get("status") == "failed":
            finding = Finding(
                project_id=project_id,
                change_id=request.change_id,
                verification_report_id=report.verification_report_id,
                task_id=request.values.get("task_id"),
                verification_step_id=request.values.get("verification_step_id"),
                finding_key=request.values["finding_key"],
                finding_type="non_conformity",
                title=request.values["finding_title"],
                description=request.values["finding_description"],
                severity=request.values["finding_severity"],
                status="open",
                linked_artifact_ids=[],
            )
            self.session.add(finding)
            self.session.flush()
            finding_id = finding.finding_id
        evidence = self.session.scalar(
            select(Evidence).where(
                Evidence.verification_report_id == report.verification_report_id,
                Evidence.evidence_key == request.values["evidence_key"],
            )
        )
        values = {
            "evidence_type": request.values["evidence_type"],
            "status": request.values["status"],
            "content_json": dict(request.values.get("content", {})),
            "recorded_by": request.values.get("recorded_by"),
            "finding_id": finding_id,
            "task_id": request.values.get("task_id"),
            "verification_step_id": request.values.get("verification_step_id"),
        }
        if evidence is None:
            evidence = Evidence(
                project_id=project_id,
                change_id=request.change_id,
                verification_report_id=report.verification_report_id,
                evidence_key=request.values["evidence_key"],
                **values,
            )
            self.session.add(evidence)
        else:
            for key, value in values.items():
                setattr(evidence, key, value)
        self.session.flush()
        change.current_version += 1
        self.session.flush()
        return self._summary(evidence.evidence_id, "evidence", 1, self._json(evidence))

    def get_verification_context(self, project_id: UUID, change_id: UUID):
        self._ensure_change(project_id, change_id)
        reports = list(
            self.session.scalars(
                select(VerificationReport).where(
                    VerificationReport.project_id == project_id,
                    VerificationReport.change_id == change_id,
                )
            )
        )
        if not reports:
            raise DomainError(VERIFY_CONTEXT_NOT_FOUND)
        findings = list(
            self.session.scalars(
                select(Finding).where(
                    Finding.project_id == project_id,
                    Finding.change_id == change_id,
                )
            )
        )
        evidence = list(
            self.session.scalars(
                select(Evidence).where(
                    Evidence.project_id == project_id,
                    Evidence.change_id == change_id,
                )
            )
        )
        critical = [
            item for item in findings if item.severity == "critical" and item.status == "open"
        ]
        steps = list(
            self.session.scalars(
                select(VerificationStep)
                .join(
                    Finding,
                    Finding.verification_step_id == VerificationStep.verification_step_id,
                    isouter=True,
                )
                .where(VerificationStep.project_id == project_id)
            )
        )
        return VerificationContextPackage(
            reports=tuple(self._json(item) for item in reports),
            findings=tuple(self._json(item) for item in findings),
            evidence=tuple(self._json(item) for item in evidence),
            open_critical_findings=tuple(self._json(item) for item in critical),
            verification_steps=tuple(self._json(item) for item in steps),
        )

    def list_open_findings(self, project_id: UUID, change_id: UUID, task_id: UUID | None = None):
        filters = [
            Finding.project_id == project_id,
            Finding.change_id == change_id,
            Finding.status == "open",
        ]
        if task_id is not None:
            filters.append(Finding.task_id == task_id)
        findings = self.session.scalars(select(Finding).where(*filters)).all()
        return [
            FindingRef(
                finding_id=item.finding_id,
                project_id=item.project_id,
                change_id=item.change_id,
                task_id=item.task_id,
                severity=item.severity,
                status=item.status,
            )
            for item in findings
        ]

    def create_archive_record(self, project_id: UUID, request: DomainArtifactInput):
        change = self._lock_governed_change(project_id, request.change_id)
        from mcp_sdd.db.models import ExecutionRun

        run = self.session.scalar(
            select(ExecutionRun).where(
                ExecutionRun.project_id == project_id,
                ExecutionRun.change_id == request.change_id,
            )
        )
        if run is not None:
            raise DomainError(
                OPEN_CRITICAL_FINDINGS, "Scheduler candidates are archived atomically by the host"
            )
        self._check_version(change.current_version, request.values.get("expected_version"))
        if request.values["status"] == "archived":
            report = self._report(
                project_id, request.change_id, request.values.get("verification_report_id")
            )
            if report.status != "passed":
                raise DomainError(
                    OPEN_CRITICAL_FINDINGS,
                    "Verification report must be passed before archive",
                )
            self._require_final_acceptance(project_id, request.change_id, report)
            if any(
                finding.severity == "critical"
                for finding in self.list_open_findings(project_id, request.change_id)
            ):
                raise DomainError(OPEN_CRITICAL_FINDINGS)
            change.status = "archived"
        archive = self.session.scalar(
            select(ArchiveRecord).where(
                ArchiveRecord.project_id == project_id, ArchiveRecord.change_id == request.change_id
            )
        )
        if archive is None:
            archive = ArchiveRecord(
                project_id=project_id,
                change_id=request.change_id,
                verification_report_id=request.values.get("verification_report_id"),
                status=request.values["status"],
                summary=request.values["summary"],
                archived_by=request.values.get("archived_by"),
                archive_metadata_json=dict(request.values["traceability_snapshot"]),
            )
            self.session.add(archive)
        else:
            archive.status = request.values["status"]
            archive.summary = request.values["summary"]
            archive.archive_metadata_json = dict(request.values["traceability_snapshot"])
        self.session.flush()
        change.current_version += 1
        self.session.flush()
        return self._summary(archive.archive_record_id, "archive_record", 1, self._json(archive))

    def get_archive_record(self, project_id: UUID, change_id: UUID):
        archive = self.session.scalar(
            select(ArchiveRecord).where(
                ArchiveRecord.project_id == project_id, ArchiveRecord.change_id == change_id
            )
        )
        if archive is None:
            raise DomainError(VERIFY_CONTEXT_NOT_FOUND)
        return self._summary(archive.archive_record_id, "archive_record", 1, self._json(archive))

    def create_relation(self, project_id: UUID, request: DomainArtifactInput):
        source = self.session.get(Artifact, request.values["source_artifact_id"])
        target = self.session.get(Artifact, request.values["target_artifact_id"])
        if source is None or target is None:
            raise DomainError(VERIFY_CONTEXT_NOT_FOUND, "Both artifacts must exist")
        if source.project_id != project_id or target.project_id != project_id:
            raise DomainError(CROSS_PROJECT_RELATION_FORBIDDEN)
        relation = Relation(
            project_id=project_id,
            source_artifact_id=source.artifact_id,
            target_artifact_id=target.artifact_id,
            relation_type=request.values["relation_type"],
            justification=request.values.get("justification"),
        )
        self.session.add(relation)
        self.session.flush()
        return self._summary(relation.relation_id, "relation", 1, self._json(relation))

    def get_traceability(self, project_id: UUID, request: TraceabilityLookupInput):
        filters = [Relation.project_id == project_id]
        if request.artifact_id is not None:
            if request.direction == "outbound":
                filters.append(Relation.source_artifact_id == request.artifact_id)
            elif request.direction == "inbound":
                filters.append(Relation.target_artifact_id == request.artifact_id)
            else:
                filters.append(
                    or_(
                        Relation.source_artifact_id == request.artifact_id,
                        Relation.target_artifact_id == request.artifact_id,
                    )
                )
        relations = self.session.scalars(select(Relation).where(*filters)).all()
        return TraceabilityPackage(
            artifact_id=request.artifact_id,
            edges=tuple(
                TraceabilityEdge(
                    item.source_artifact_id,
                    item.target_artifact_id,
                    item.relation_type,
                    item.status,
                    item.justification,
                )
                for item in relations
            ),
        )

    def get_artifact_history(self, project_id: UUID, change_id: UUID, artifact_id: UUID):
        versions = self.session.scalars(
            select(ArtifactVersion)
            .where(
                ArtifactVersion.project_id == project_id,
                ArtifactVersion.artifact_id == artifact_id,
            )
            .order_by(ArtifactVersion.version_number)
        ).all()
        return ArtifactHistoryPackage(
            artifact_id=artifact_id,
            versions=tuple(self._json(item) for item in versions),
            audit_events=(),
        )

    def get_change_context(self, project_id: UUID, change_id: UUID):
        change = self._ensure_change(project_id, change_id)
        phases = self.list_change_phases(project_id, change_id)
        artifacts = self.session.scalars(
            select(Artifact).where(Artifact.project_id == project_id)
        ).all()
        relations = self.session.scalars(
            select(Relation).where(Relation.project_id == project_id)
        ).all()
        return ChangeContextPackage(
            change=self._json(change),
            phases=tuple(item.__dict__ for item in phases),
            artifacts=tuple(self._json(item) for item in artifacts),
            traceability=tuple(
                TraceabilityEdge(
                    item.source_artifact_id,
                    item.target_artifact_id,
                    item.relation_type,
                    item.status,
                    item.justification,
                )
                for item in relations
            ),
        )

    def _report(self, project_id, change_id, report_id):
        if report_id is None:
            raise DomainError(VERIFY_CONTEXT_NOT_FOUND, "A verification report is required")
        item = self.session.scalar(
            select(VerificationReport).where(
                VerificationReport.verification_report_id == report_id,
                VerificationReport.project_id == project_id,
                VerificationReport.change_id == change_id,
            )
        )
        if item is None:
            raise DomainError(VERIFY_CONTEXT_NOT_FOUND, "Verification report does not exist")
        return item

    def _finding(self, project_id, change_id, finding_id):
        item = self.session.scalar(
            select(Finding).where(
                Finding.finding_id == finding_id,
                Finding.project_id == project_id,
                Finding.change_id == change_id,
            )
        )
        if item is None:
            raise DomainError(VERIFY_CONTEXT_NOT_FOUND, "Finding does not exist")
        return item

    @staticmethod
    def _json(item):
        return {key: value for key, value in item.__dict__.items() if key != "_sa_instance_state"}

    def _summary(self, artifact_id, artifact_type, version, summary):
        return ArtifactSummary(artifact_id, artifact_type, version, summary)
