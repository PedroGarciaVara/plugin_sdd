"""Pure generation of versioned SPEC/task drafts for host review."""

from difflib import unified_diff
import hashlib
import json
from typing import Annotated

from pydantic import BaseModel, ConfigDict, Field, field_validator

from factory import Finding

Text = Annotated[str, Field(min_length=1, max_length=1000)]


class ScopeDraft(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True, str_strip_whitespace=True)

    finding_ids: list[Annotated[str, Field(min_length=1, max_length=64)]] = Field(
        min_length=1, max_length=30
    )
    objective: Text
    spec_addition: str = Field(min_length=1, max_length=4000)
    acceptance_criteria: list[Text] = Field(min_length=1, max_length=50)
    affected_tests: list[Text] = Field(min_length=1, max_length=100)

    @field_validator("finding_ids", "acceptance_criteria", "affected_tests")
    @classmethod
    def unique(cls, items):
        if len(set(items)) != len(items):
            raise ValueError("No se permiten duplicados.")
        return items


class ScopeBase(BaseModel):
    model_config = ConfigDict(strict=True)
    spec: str = Field(max_length=200000)
    task_text: str = Field(max_length=200000)
    spec_version: int = Field(gt=0)
    task_revision: int = Field(gt=0)
    task_id: str = Field(max_length=200)
    repo_dir: str = Field(max_length=4096)
    findings: list[Finding] = Field(min_length=1, max_length=30)

    @field_validator("spec", "task_text", "task_id", "repo_dir")
    @classmethod
    def nonblank(cls, text):
        if not text.strip():
            raise ValueError("La versión de origen no puede estar vacía.")
        return text


def diff(before, after, name, version):
    return "\n".join(
        unified_diff(
            before.splitlines(),
            after.splitlines(),
            fromfile=f"{name}/v{version}",
            tofile=f"{name}/v{version + 1}",
            lineterm="",
        )
    )


def make_proposal(state: dict, draft: ScopeDraft) -> dict:
    base = ScopeBase.model_validate(state)
    if sorted(draft.finding_ids) != sorted(f.id for f in base.findings):
        raise ValueError("La propuesta no cubre exactamente los hallazgos de origen.")
    criteria = "\n".join(f"- {item}" for item in draft.acceptance_criteria)
    tests = "\n".join(f"- {item}" for item in draft.affected_tests)
    spec = f"{base.spec}\n\n## Ampliación de alcance\n\n{draft.spec_addition}\n"
    task = (
        f"{base.task_text}\n\n## Objetivo de la revisión\n\n{draft.objective}\n\n"
        f"## Criterios de aceptación\n\n{criteria}\n\n## Pruebas afectadas\n\n{tests}\n"
    )
    result = dict(
        task_id=base.task_id,
        base_spec_version=base.spec_version,
        base_task_revision=base.task_revision,
        spec_version=base.spec_version + 1,
        task_revision=base.task_revision + 1,
        spec=spec,
        task_text=task,
        spec_diff=diff(base.spec, spec, "spec", base.spec_version),
        task_diff=diff(base.task_text, task, "task", base.task_revision),
        draft=draft.model_dump(),
    )
    canonical = json.dumps(
        {"base": base.model_dump(), "proposal": result},
        sort_keys=True,
        separators=(",", ":"),
        ensure_ascii=False,
    )
    return {**result, "proposal_id": hashlib.sha256(canonical.encode()).hexdigest()}
