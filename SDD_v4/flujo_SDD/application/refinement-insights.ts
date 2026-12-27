import type { VerificationAttempt } from "@sdd-v4/domain";

type RequirementEvidence = { id: string; attempts: VerificationAttempt[] };

export function refinementInsights(evidence: RequirementEvidence[]) {
  const cases = new Map<string, { requirements: Set<string>; references: Set<string> }>();
  for (const requirement of evidence) {
    for (const attempt of requirement.attempts) {
      if (attempt.result !== "FAIL") continue;
      const group = cases.get(attempt.disposition) ?? {requirements:new Set<string>(),references:new Set<string>()};
      group.requirements.add(requirement.id);
      group.references.add(`${requirement.id}:${attempt.attempt}`);
      cases.set(attempt.disposition,group);
    }
  }
  return [...cases].filter(([,group]) => group.references.size >= 2).sort(([a],[b]) => a.localeCompare(b))
    .map(([pattern,group]) => ({
      pattern, occurrences:group.references.size, requirements:group.requirements.size,
      evidenceRefs:[...group.references].sort(),
      proposal: pattern === "no_progress"
        ? "Revisar el traspaso entre verificación y refinamiento para que el ejecutor reciba el fallo reproducible."
        : "Revisar la calidad de la información que recibe el ejecutor al reintentar.",
      regressionCheck: "Repetir intentos con el mismo fallo y comprobar que la decisión de reintentar o bloquear es verificable.",
      status:"proposed" as const,
    }));
}
