"""SQLAlchemy persistence for specification-phase tools."""

from __future__ import annotations

from datetime import UTC, datetime
from uuid import UUID, uuid4

from sqlalchemy import select
from sqlalchemy.orm.exc import StaleDataError

from mcp_sdd.api.spec_tools import (
    AnswerOpenQuestionInput,
    ChangeProposalInput,
    CreateAcceptanceScenarioInput,
    CreateBusinessRuleInput,
    CreateOpenQuestionInput,
    RecordExplorationNoteInput,
    RequirementInput,
    SpecArtifactSummary,
    SpecContext,
    SpecificationInput,
)
from mcp_sdd.db.models import (
    AcceptanceScenario,
    Artifact,
    ArtifactVersion,
    BusinessRule,
    Change,
    ChangeProposal,
    NonGoal,
    OpenQuestion,
    Requirement,
    ScopeItem,
    Specification,
    Task,
    TaskPlan,
)
from mcp_sdd.db.repositories.core import SqlAlchemyCoreRepository
from mcp_sdd.domain.core import (
    DomainError,
)
from mcp_sdd.domain.errors import (
    CHANGE_NOT_FOUND,
    HUMAN_VALIDATION_REQUIRED,
    INVALID_STATE_TRANSITION,
    REQUIREMENT_NOT_FOUND,
    SPECIFICATION_NOT_FOUND,
    VERSION_CONFLICT,
)
from mcp_sdd.execution_contract import validate_execution_contract


class SqlAlchemySpecRepository(SqlAlchemyCoreRepository):
    """Project/change-scoped specification repository.

    Requirement traceability is kept in ``Specification.metadata_json`` because
    the schema deliberately models the minimal V1 relation without a separate
    join table.
    """

    def record_exploration_note(self, project_id: UUID, request: RecordExplorationNoteInput):
        payload = {
            "change_id": str(request.change_id),
            "note": request.note,
            "tags": list(request.tags),
        }
        artifact = Artifact(
            project_id=project_id,
            artifact_key=f"exploration:{request.change_id}:{uuid4()}",
            artifact_type="exploration_note",
            phase="explore",
            status="active",
            current_version=1,
        )
        self.session.add(artifact)
        self.session.flush()
        self.session.add(
            ArtifactVersion(
                artifact_id=artifact.artifact_id,
                project_id=project_id,
                version_number=1,
                content_hash=str(hash(request.note)),
                payload_json=payload,
            )
        )
        self.session.flush()
        return self._summary(artifact.artifact_id, "exploration_note", 1, payload)

    def create_open_question(self, project_id: UUID, request: CreateOpenQuestionInput):
        self._ensure_change(project_id, request.change_id)
        question = OpenQuestion(
            project_id=project_id,
            change_id=request.change_id,
            question=request.question,
            status="open",
        )
        question.answer = None
        self.session.add(question)
        self.session.flush()
        return self._summary(
            question.open_question_id, "open_question", 1, {"question": question.question}
        )

    def answer_open_question(self, project_id: UUID, request: AnswerOpenQuestionInput):
        question = self.session.scalar(
            select(OpenQuestion).where(
                OpenQuestion.open_question_id == request.open_question_id,
                OpenQuestion.project_id == project_id,
                OpenQuestion.change_id == request.change_id,
            )
        )
        if question is None:
            raise DomainError(REQUIREMENT_NOT_FOUND, "Open question does not exist in the change")
        question.answer = request.answer
        question.status = "answered"
        self.session.flush()
        return self._summary(
            question.open_question_id, "open_question", 1, {"status": question.status}
        )

    def create_change_proposal(self, project_id: UUID, request: ChangeProposalInput):
        self._ensure_change(project_id, request.change_id)
        proposal = self.session.scalar(
            select(ChangeProposal).where(
                ChangeProposal.project_id == project_id,
                ChangeProposal.change_id == request.change_id,
            )
        )
        if proposal is None:
            proposal = ChangeProposal(
                project_id=project_id,
                change_id=request.change_id,
                title=request.title,
                objective=request.objective,
                status="draft",
            )
            self.session.add(proposal)
            self.session.flush()
        else:
            self._check_version(proposal.current_version, request.expected_version)
            proposal.title, proposal.objective = request.title, request.objective
            proposal.current_version += 1
        self._replace_proposal_children(proposal, request.scope_items, request.non_goals)
        return self._summary(
            proposal.change_proposal_id,
            "change_proposal",
            1,
            {"title": proposal.title, "objective": proposal.objective, "status": proposal.status},
        )

    def update_change_proposal(self, project_id: UUID, request: ChangeProposalInput):
        proposal = self.session.scalar(
            select(ChangeProposal).where(
                ChangeProposal.change_proposal_id == request.change_proposal_id,
                ChangeProposal.project_id == project_id,
                ChangeProposal.change_id == request.change_id,
            )
        )
        if proposal is None:
            raise DomainError(CHANGE_NOT_FOUND, "Change proposal does not exist")
        self._check_version(getattr(proposal, "current_version", 1), request.expected_version)
        proposal.title, proposal.objective = request.title, request.objective
        self._replace_proposal_children(proposal, request.scope_items, request.non_goals)
        self.session.flush()
        return self._summary(
            proposal.change_proposal_id, "change_proposal", 1, {"title": proposal.title}
        )

    def get_change_proposal(self, project_id: UUID, change_id: UUID):
        proposal = self.session.scalar(
            select(ChangeProposal).where(
                ChangeProposal.project_id == project_id, ChangeProposal.change_id == change_id
            )
        )
        if proposal is None:
            raise DomainError(CHANGE_NOT_FOUND, "Change proposal does not exist")
        return self._summary(
            proposal.change_proposal_id,
            "change_proposal",
            1,
            {
                "title": proposal.title,
                "objective": proposal.objective,
                "status": proposal.status,
            },
        )

    def create_requirement(self, project_id: UUID, request: RequirementInput):
        self._lock_governed_change(project_id, request.change_id)
        item = Requirement(
            project_id=project_id,
            change_id=request.change_id,
            requirement_key=request.requirement_key,
            title=request.title,
            description=request.description,
        )
        self.session.add(item)
        self.session.flush()
        return self._requirement_summary(item)

    def update_requirement(self, project_id: UUID, request: RequirementInput):
        self._lock_governed_change(project_id, request.change_id)
        item = self.session.scalar(
            select(Requirement).where(
                Requirement.requirement_id == request.requirement_id,
                Requirement.project_id == project_id,
                Requirement.change_id == request.change_id,
            )
        )
        if item is None:
            raise DomainError(REQUIREMENT_NOT_FOUND, "Requirement does not exist")
        self._check_version(item.current_version, request.expected_version)
        if request.requirement_key is not None:
            item.requirement_key = request.requirement_key
        if request.title is not None:
            item.title = request.title
        if request.description is not None:
            item.description = request.description
        item.current_version += 1
        self._flush_versioned(item)
        return self._requirement_summary(item)

    def get_requirement(self, project_id: UUID, change_id: UUID, requirement_id: UUID):
        item = self._requirement(project_id, change_id, requirement_id)
        return self._requirement_summary(item)

    def delete_requirement(self, project_id: UUID, request):
        self._lock_governed_change(project_id, request.change_id)
        item = self._requirement(project_id, request.change_id, request.artifact_id)
        self._check_version(item.current_version, request.expected_version)
        linked = self.session.scalar(
            select(Specification.specification_id)
            .where(
                Specification.project_id == project_id,
                Specification.change_id == request.change_id,
                Specification.metadata_json["requirement_ids"].contains([str(item.requirement_id)]),
            )
            .limit(1)
        )
        if linked is not None:
            raise DomainError(
                INVALID_STATE_TRANSITION,
                "Requirement is still linked to a specification; remove the link first",
            )
        result = self._requirement_summary(item)
        self.session.delete(item)
        self._flush_versioned(item)
        return result

    def list_requirements(self, project_id: UUID, change_id: UUID):
        self._ensure_change(project_id, change_id)
        return [
            self._requirement_summary(item)
            for item in self.session.scalars(
                select(Requirement)
                .where(Requirement.project_id == project_id, Requirement.change_id == change_id)
                .order_by(Requirement.requirement_key)
            )
        ]

    def create_specification(self, project_id: UUID, request: SpecificationInput):
        self._require_current_requirement_approval(project_id, request.change_id)
        self._ensure_requirements(project_id, request.change_id, request.requirement_ids)
        validate_execution_contract(request.metadata_json)
        item = Specification(
            project_id=project_id,
            change_id=request.change_id,
            spec_key=request.spec_key,
            title=request.title,
            status="draft",
            text_markdown=request.text_markdown,
            current_version=1,
            metadata_json={
                **dict(request.metadata_json or {}),
                "requirement_ids": [str(value) for value in request.requirement_ids],
            },
        )
        self.session.add(item)
        self.session.flush()
        if request.status != "draft":
            self._apply_spec_status(item, request.status, request.expected_version)
        return self._spec_summary(item)

    def update_specification(self, project_id: UUID, request: SpecificationInput):
        self._require_current_requirement_approval(project_id, request.change_id)
        item = self.session.scalar(
            select(Specification).where(
                Specification.specification_id == request.specification_id,
                Specification.project_id == project_id,
                Specification.change_id == request.change_id,
            )
        )
        if item is None:
            raise DomainError(SPECIFICATION_NOT_FOUND)
        self._check_version(item.current_version, request.expected_version)
        if request.requirement_ids is not None:
            self._ensure_requirements(project_id, request.change_id, request.requirement_ids)
        if request.spec_key is not None:
            item.spec_key = request.spec_key
        if request.title is not None:
            item.title = request.title
        if request.text_markdown is not None:
            item.text_markdown = request.text_markdown
        if request.metadata_json is not None or request.requirement_ids is not None:
            metadata = (
                dict(item.metadata_json)
                if request.metadata_json is None
                else dict(request.metadata_json)
            )
            metadata["requirement_ids"] = (
                [str(value) for value in request.requirement_ids]
                if request.requirement_ids is not None
                else list(item.metadata_json.get("requirement_ids", ()))
            )
            item.metadata_json = metadata
            validate_execution_contract(metadata)
        validate_execution_contract(item.metadata_json)
        if request.status is not None:
            self._apply_spec_status(item, request.status, request.expected_version)
        else:
            item.current_version += 1
        self._flush_versioned(item)
        return self._spec_summary(item)

    def get_specification(self, project_id: UUID, change_id: UUID, specification_id: UUID):
        item = self._spec(project_id, change_id, specification_id)
        return self._spec_summary(item)

    def delete_specification(self, project_id: UUID, request):
        self._lock_governed_change(project_id, request.change_id)
        item = self._spec(project_id, request.change_id, request.artifact_id)
        self._check_version(item.current_version, request.expected_version)
        plans = list(
            self.session.scalars(
                select(TaskPlan).where(
                    TaskPlan.project_id == project_id,
                    TaskPlan.change_id == request.change_id,
                    TaskPlan.specification_id == item.specification_id,
                )
            )
        )
        dependent_task = self.session.scalar(
            select(Task.task_id)
            .where(
                Task.project_id == project_id,
                Task.change_id == request.change_id,
                Task.task_plan_id.in_([plan.task_plan_id for plan in plans]),
            )
            .limit(1)
        )
        if dependent_task is not None:
            raise DomainError(
                INVALID_STATE_TRANSITION,
                "Specification still has tasks; delete each task before deleting the specification",
            )
        for plan in plans:
            self.session.delete(plan)
        self._flush_versioned()
        result = self._spec_summary(item)
        self.session.delete(item)
        self._flush_versioned()
        return result

    def list_specifications(self, project_id: UUID, change_id: UUID, requirement_id: UUID):
        self._requirement(project_id, change_id, requirement_id)
        return tuple(
            self._summary(
                item.specification_id,
                "specification",
                item.current_version,
                {**self._spec_mapping(item), "requirement_id": str(requirement_id)},
            )
            for item in self.session.scalars(
                select(Specification)
                .where(Specification.project_id == project_id, Specification.change_id == change_id)
                .order_by(Specification.spec_key)
            )
            if str(requirement_id) in item.metadata_json.get("requirement_ids", ())
        )

    def create_acceptance_scenario(self, project_id: UUID, request: CreateAcceptanceScenarioInput):
        spec = self._spec(project_id, request.change_id, request.specification_id)
        item = AcceptanceScenario(
            project_id=project_id,
            specification_id=spec.specification_id,
            title=request.title,
            given_when_then={"given": request.given, "when": request.when, "then": request.then},
            position=request.position,
        )
        self.session.add(item)
        self.session.flush()
        return self._summary(
            item.acceptance_scenario_id, "acceptance_scenario", 1, item.given_when_then
        )

    def create_business_rule(self, project_id: UUID, request: CreateBusinessRuleInput):
        spec = self._spec(project_id, request.change_id, request.specification_id)
        item = BusinessRule(
            project_id=project_id,
            specification_id=spec.specification_id,
            rule_key=request.rule_key,
            statement=request.statement,
        )
        self.session.add(item)
        self.session.flush()
        return self._summary(
            item.business_rule_id,
            "business_rule",
            1,
            {
                "rule_key": item.rule_key,
                "statement": item.statement,
            },
        )

    def get_spec_context(self, project_id: UUID, change_id: UUID):
        self._ensure_change(project_id, change_id)
        try:
            approval = self._require_current_requirement_approval(project_id, change_id)
            requirements_approved = True
        except DomainError as error:
            if error.error_code != HUMAN_VALIDATION_REQUIRED:
                raise
            requirements_approved = False
            approval = None
        proposal = self.session.scalar(
            select(ChangeProposal).where(
                ChangeProposal.project_id == project_id, ChangeProposal.change_id == change_id
            )
        )
        specs = list(
            self.session.scalars(
                select(Specification).where(
                    Specification.project_id == project_id, Specification.change_id == change_id
                )
            )
        )
        rules = []
        scenarios = []
        for spec in specs:
            rules.extend(
                self.session.scalars(
                    select(BusinessRule).where(
                        BusinessRule.project_id == project_id,
                        BusinessRule.specification_id == spec.specification_id,
                    )
                )
            )
            scenarios.extend(
                self.session.scalars(
                    select(AcceptanceScenario).where(
                        AcceptanceScenario.project_id == project_id,
                        AcceptanceScenario.specification_id == spec.specification_id,
                    )
                )
            )
        return SpecContext(
            proposal=None
            if proposal is None
            else {"title": proposal.title, "objective": proposal.objective},
            requirements=tuple(
                item.summary for item in self.list_requirements(project_id, change_id)
            ),
            specifications=tuple(self._spec_mapping(item) for item in specs),
            business_rules=tuple(
                {"rule_key": item.rule_key, "statement": item.statement} for item in rules
            ),
            acceptance_scenarios=tuple(
                {"title": item.title, **dict(item.given_when_then)} for item in scenarios
            ),
            open_questions=tuple(
                {"question": item.question, "answer": item.answer, "status": item.status}
                for item in self.session.scalars(
                    select(OpenQuestion).where(
                        OpenQuestion.project_id == project_id, OpenQuestion.change_id == change_id
                    )
                )
            ),
            requirements_approved=requirements_approved,
            requirements_approval=None
            if approval is None
            else {
                "event_id": str(approval.human_validation_event_id),
                "artifact_versions": dict(approval.artifact_versions_json),
                "result": approval.result,
            },
        )

    def _ensure_change(self, project_id: UUID, change_id: UUID) -> Change:
        change = self.session.scalar(
            select(Change).where(Change.project_id == project_id, Change.change_id == change_id)
        )
        if change is None:
            raise DomainError(CHANGE_NOT_FOUND)
        return change

    def _ensure_requirements(self, project_id: UUID, change_id: UUID, ids: tuple[UUID, ...]):
        existing = set(
            self.session.scalars(
                select(Requirement.requirement_id).where(
                    Requirement.project_id == project_id,
                    Requirement.change_id == change_id,
                    Requirement.requirement_id.in_(ids),
                )
            )
        )
        missing = [str(value) for value in ids if value not in existing]
        if missing:
            raise DomainError(
                REQUIREMENT_NOT_FOUND, f"Requirements do not exist: {', '.join(missing)}"
            )

    def _requirement(self, project_id: UUID, change_id: UUID, requirement_id: UUID):
        item = self.session.scalar(
            select(Requirement).where(
                Requirement.project_id == project_id,
                Requirement.change_id == change_id,
                Requirement.requirement_id == requirement_id,
            )
        )
        if item is None:
            raise DomainError(REQUIREMENT_NOT_FOUND)
        return item

    def _spec(self, project_id: UUID, change_id: UUID, specification_id: UUID):
        item = self.session.scalar(
            select(Specification).where(
                Specification.project_id == project_id,
                Specification.change_id == change_id,
                Specification.specification_id == specification_id,
            )
        )
        if item is None:
            raise DomainError(SPECIFICATION_NOT_FOUND)
        return item

    def _apply_spec_status(
        self,
        item: Specification,
        status: str,
        expected_version: int | None,
        *,
        bump_on_same: bool = True,
    ):
        current = getattr(item, "current_version", 0)
        if expected_version is not None and expected_version != current:
            raise DomainError(VERSION_CONFLICT)
        if item.status == status and not bump_on_same:
            return
        if status == "approved":
            self._require_current_requirement_approval(item.project_id, item.change_id)
            self._ensure_requirements(
                item.project_id,
                item.change_id,
                tuple(UUID(value) for value in item.metadata_json.get("requirement_ids", ())),
            )
            if (
                self.session.scalar(
                    select(OpenQuestion)
                    .where(
                        OpenQuestion.project_id == item.project_id,
                        OpenQuestion.change_id == item.change_id,
                        OpenQuestion.status == "open",
                    )
                    .limit(1)
                )
                is not None
            ):
                raise DomainError("OPEN_BLOCKING_QUESTIONS")
            item.approved_at = datetime.now(UTC)
        item.status = status
        item.current_version = current + 1

    def _replace_proposal_children(self, proposal, scope_items, non_goals):
        self.session.query(ScopeItem).filter(
            ScopeItem.change_proposal_id == proposal.change_proposal_id
        ).delete()
        self.session.query(NonGoal).filter(
            NonGoal.change_proposal_id == proposal.change_proposal_id
        ).delete()
        self.session.add_all(
            [
                ScopeItem(
                    project_id=proposal.project_id,
                    change_proposal_id=proposal.change_proposal_id,
                    description=value,
                )
                for value in scope_items
            ]
            + [
                NonGoal(
                    project_id=proposal.project_id,
                    change_proposal_id=proposal.change_proposal_id,
                    description=value,
                )
                for value in non_goals
            ]
        )
        self.session.flush()

    @staticmethod
    def _summary(artifact_id, artifact_type, version, summary):
        return SpecArtifactSummary(
            artifact_id=artifact_id,
            artifact_type=artifact_type,
            current_version=version,
            summary=summary,
        )

    def _spec_summary(self, item):
        return self._summary(
            item.specification_id, "specification", item.current_version, self._spec_mapping(item)
        )

    def _requirement_summary(self, item):
        return self._summary(
            item.requirement_id,
            "requirement",
            item.current_version,
            {
                "requirement_id": str(item.requirement_id),
                "requirement_key": item.requirement_key,
                "title": item.title,
                "description": item.description,
                "current_version": item.current_version,
            },
        )

    @staticmethod
    def _spec_mapping(item):
        return {
            "specification_id": str(item.specification_id),
            "spec_key": item.spec_key,
            "title": item.title,
            "status": item.status,
            "text_markdown": item.text_markdown,
            "current_version": item.current_version,
            "requirement_ids": tuple(item.metadata_json.get("requirement_ids", ())),
            "metadata_json": dict(item.metadata_json),
            "approved_at": None if item.approved_at is None else item.approved_at.isoformat(),
        }

    @staticmethod
    def _check_version(current, expected):
        if expected is not None and expected != current:
            raise DomainError(VERSION_CONFLICT)

    def _flush_versioned(self, item=None) -> None:
        try:
            self.session.flush()
        except StaleDataError as error:
            raise DomainError(VERSION_CONFLICT) from error
