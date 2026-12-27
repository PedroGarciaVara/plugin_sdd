"""Deterministic local knowledge chunking and embedding primitives."""

from __future__ import annotations

import hashlib
import math
import re
from collections.abc import Iterable
from dataclasses import dataclass


@dataclass(frozen=True)
class FunctionalChunk:
    chunk_key: str
    title: str
    content: str
    chunk_index: int
    tags: tuple[str, ...] = ()

    @property
    def content_hash(self) -> str:
        return hashlib.sha256(self.content.encode("utf-8")).hexdigest()


_HEADING = re.compile(r"^\s*#{1,6}\s+(.+?)\s*$", re.MULTILINE)
_FUNCTIONAL = re.compile(
    r"(?im)^\s*(?:##?\s*)?(?:scenario|scenario:|use case|caso de uso|"
    r"acceptance criteria|criterios de aceptaci[oó]n|functional requirement|"
    r"requisito funcional|task|tarea)\b.*$"
)
_CRITICAL = re.compile(
    r"(?im)^\s*(?:##?\s*)?(?:transaction|transacci[oó]n|atomic|at[oó]mico|"
    r"commit|rollback|idempotenc|concurrenc|race condition|regla transaccional)\b.*$"
)


def chunk_artifact(
    content: str,
    *,
    artifact_type: str,
    max_chars: int = 6000,
) -> tuple[FunctionalChunk, ...]:
    """Split SDD content on functional boundaries, with a technical size guardrail."""

    if not content or not content.strip():
        return ()
    normalized = content.replace("\r\n", "\n").strip()
    boundaries = list(_HEADING.finditer(normalized))
    boundaries.extend(_FUNCTIONAL.finditer(normalized))
    boundaries.extend(_CRITICAL.finditer(normalized))
    unique_boundaries = {}
    for boundary in boundaries:
        unique_boundaries.setdefault(boundary.start(), boundary)
    boundaries = sorted(unique_boundaries.values(), key=lambda match: match.start())
    sections: list[tuple[str, str]] = []
    if boundaries:
        first_start = boundaries[0].start()
        if first_start > 0 and normalized[:first_start].strip():
            sections.append(("context", normalized[:first_start].strip()))
        for index, boundary in enumerate(boundaries):
            end = boundaries[index + 1].start() if index + 1 < len(boundaries) else len(normalized)
            title = boundary.group(0).strip().lstrip("# ").strip()
            sections.append(
                (title or f"{artifact_type}-{index}", normalized[boundary.start() : end].strip())
            )
    else:
        sections = _heading_sections(normalized)

    chunks: list[FunctionalChunk] = []
    for title, section in sections:
        if not section:
            continue
        tags = _tags(artifact_type, title, section)
        for piece_index, piece in enumerate(_bounded(section, max_chars)):
            suffix = f"-{piece_index}" if piece_index else ""
            key = _slug(f"{artifact_type}-{title}") + suffix
            chunks.append(
                FunctionalChunk(
                    chunk_key=key,
                    title=title,
                    content=piece,
                    chunk_index=len(chunks),
                    tags=tuple(tags),
                )
            )
    return tuple(chunks)


def chunk_specification(content: str, *, max_chars: int = 6000) -> tuple[FunctionalChunk, ...]:
    return chunk_artifact(content, artifact_type="specification", max_chars=max_chars)


def chunk_task_plan(content: str, *, max_chars: int = 6000) -> tuple[FunctionalChunk, ...]:
    return chunk_artifact(content, artifact_type="task_plan", max_chars=max_chars)


def chunk_transactional_rules(
    content: str, *, max_chars: int = 6000
) -> tuple[FunctionalChunk, ...]:
    return tuple(
        chunk
        for chunk in chunk_artifact(content, artifact_type="business_rule", max_chars=max_chars)
        if "transactional" in chunk.tags or "critical" in chunk.tags
    )


def deterministic_embedding(text: str, dimensions: int = 32) -> tuple[float, ...]:
    """Produce a stable local vector without external APIs or persisted secrets."""

    if dimensions <= 0:
        raise ValueError("dimensions must be positive")
    digest = hashlib.sha256(text.encode("utf-8")).digest()
    values = [((digest[index % len(digest)] / 255.0) * 2.0) - 1.0 for index in range(dimensions)]
    norm = math.sqrt(sum(value * value for value in values)) or 1.0
    return tuple(value / norm for value in values)


def cosine_similarity(left: Iterable[float], right: Iterable[float]) -> float:
    left_values, right_values = tuple(left), tuple(right)
    if len(left_values) != len(right_values) or not left_values:
        return 0.0
    left_norm = math.sqrt(sum(value * value for value in left_values))
    right_norm = math.sqrt(sum(value * value for value in right_values))
    if not left_norm or not right_norm:
        return 0.0
    return sum(a * b for a, b in zip(left_values, right_values, strict=True)) / (
        left_norm * right_norm
    )


def _heading_sections(content: str) -> list[tuple[str, str]]:
    matches = list(_HEADING.finditer(content))
    if not matches:
        return [("content", content)]
    sections: list[tuple[str, str]] = []
    for index, match in enumerate(matches):
        end = matches[index + 1].start() if index + 1 < len(matches) else len(content)
        sections.append((match.group(1).strip(), content[match.start() : end].strip()))
    return sections


def _bounded(section: str, max_chars: int) -> Iterable[str]:
    if max_chars <= 0:
        raise ValueError("max_chars must be positive")
    if len(section) <= max_chars:
        yield section
        return
    paragraphs = [part.strip() for part in re.split(r"\n\s*\n", section) if part.strip()]
    current = ""
    for paragraph in paragraphs:
        if current and len(current) + len(paragraph) + 2 > max_chars:
            yield current
            current = paragraph
        else:
            current = f"{current}\n\n{paragraph}".strip()
    if current:
        yield current


def _tags(artifact_type: str, title: str, content: str) -> list[str]:
    tags = [artifact_type]
    lowered = f"{title}\n{content}".lower()
    if re.search(
        r"\b(transaction|transacción|atomic|atómico|commit|rollback|idempotenc|"
        r"concurrenc|race condition)\w*",
        lowered,
    ):
        tags.extend(("transactional", "critical"))
    if "acceptance" in lowered or "criterio" in lowered:
        tags.append("acceptance")
    return tags


def _slug(value: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", value.lower()).strip("-")[:120] or "chunk"
