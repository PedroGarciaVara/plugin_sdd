"""Conservative identity tracking for a single task's independent reviews."""

from factory import Finding


def identity(category, evidence):
    # Keep case and internal whitespace: both can be significant in source code.
    return category, evidence.strip().replace("\r\n", "\n")


def consolidate(
    history: list[dict], verified: list[Finding], attempt: int, iteration: int
):
    known = {}
    aliases = {}
    for entry in history:
        key = identity(entry["category"], entry["evidence"])
        known[key] = entry["canonical_id"]
        aliases[entry["observed_id"]] = entry["canonical_id"]

    observations = []
    current = {}
    for finding in verified:
        key = identity(finding.category, finding.evidence)
        canonical = known.get(key, aliases.get(finding.id, finding.id))
        if finding.id in aliases and aliases[finding.id] != canonical:
            raise ValueError("Identificador incompatible con la evidencia")
        if canonical in current:
            # One file or line can describe multiple defects. Do not lose one silently.
            raise ValueError("Dos hallazgos comparten una referencia ambigua")
        observations.append(
            dict(
                attempt=attempt,
                iteration=iteration,
                canonical_id=canonical,
                observed_id=finding.id,
                category=finding.category,
                description=finding.description,
                evidence=finding.evidence,
            )
        )
        current[canonical] = {**finding.model_dump(), "id": canonical}
        known[key] = canonical
        aliases[finding.id] = canonical
    return list(current.values()), observations


def stalled(previous, current):
    def keys(items):
        return {identity(item["category"], item["evidence"]) for item in items}

    return bool(current) and keys(previous) == keys(current)
