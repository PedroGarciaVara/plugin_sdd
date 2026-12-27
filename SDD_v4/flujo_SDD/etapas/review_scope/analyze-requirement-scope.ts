import { constants } from "node:fs";
import { mkdir, mkdtemp, open, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Requirement } from "@sdd-v4/domain";
import type { Increment } from "@sdd-v4/domain";
import type { SddAgentRuntimePort } from "../../ports/agents.js";

export type ScopeAnalysis = {
  classification: "extend_existing" | "new_requirement" | "duplicate" | "needs_clarification" | "conflict";
  compatibility: "compatible" | "conflict" | "uncertain";
  targetRequirementId: string | null;
  summary: string;
  relations: Array<{ requirementId: string; relation: "compatible" | "extends" | "depends_on" | "overlaps" | "duplicate" | "conflicts" | "uncertain"; explanation: string }>;
  questions: string[];
};

const MAX_REPLY_BYTES = 16_000;

export class ScopeAnalysisError extends Error {
  constructor(
    readonly code: "SCOPE_ANALYSIS_OUTPUT_MISSING" | "SCOPE_ANALYSIS_OUTPUT_INVALID",
    message: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = "ScopeAnalysisError";
  }
}

export async function analyzeRequirementScope(
  agents: Pick<SddAgentRuntimePort, "launch">,
  draft: Increment,
  requirements: Requirement[],
): Promise<ScopeAnalysis> {
  if (requirements.length === 0) {
    return {
      classification: "new_requirement",
      compatibility: "compatible",
      targetRequirementId: null,
      summary: "El proyecto no tiene requisitos existentes; la aportación se registra como requisito nuevo.",
      relations: [],
      questions: [],
    };
  }
  const root = await mkdtemp(join(tmpdir(), "sdd-v4-scope-"));
  const worktree = join(root, ".sdd-worktrees", "analysis");
  try {
    await mkdir(worktree, { recursive: true });
    await agents.launch({
      projectId: draft.projectId,
      requirementId: `scope-${draft.id}`,
      phase: "requirements",
      workingDirectory: worktree,
      operation: { node: "analyzeRequirementScope", goal: `${draft.title}\n${draft.text}\n${draft.criteria}` },
      prompt: [
        "Clasifica una aportación de alcance de SDD comparándola con todos los requisitos proporcionados.",
        "Devuelve únicamente JSON válido en scope-analysis.json; no modifiques otros archivos.",
        "No inventes decisiones ni supongas que ausencia de evidencia significa compatibilidad.",
        "Usa compatibility=uncertain si no puedes descartar una contradicción semántica.",
        "Usa classification=extend_existing si amplía un objetivo existente; new_requirement si es capacidad distinguible; duplicate si ya está cubierta; needs_clarification si faltan datos; conflict si hay reglas incompatibles.",
        "Si existe conflicto, especifica cada requisito implicado en relations y explica la tensión. No elijas qué alternativa prevalece.",
        "Esquema: {classification,compatibility,targetRequirementId,summary,relations:[{requirementId,relation,explanation}],questions}.",
        "El targetRequirementId debe ser un ID de la lista o null. Limita summary y explicaciones a 1000 caracteres y questions a seis.",
        JSON.stringify({ draft: { title: draft.title, text: draft.text, criteria: draft.criteria, parentId: draft.parentId }, requirements: requirements.map((item) => ({
          id: item.id, title: item.title, text: item.text, status: item.status,
          approvedSpecification: item.mcpTrace.specificationStatus === "approved" ? item.specMarkdown : null,
        })) }),
      ].join("\n\n"),
    });
    const path = join(worktree, "scope-analysis.json");
    let file;
    try {
      file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") {
        throw new ScopeAnalysisError(
          "SCOPE_ANALYSIS_OUTPUT_MISSING",
          "El agente no produjo scope-analysis.json; el análisis de alcance no es válido.",
          { cause: error },
        );
      }
      throw new ScopeAnalysisError(
        "SCOPE_ANALYSIS_OUTPUT_INVALID",
        "No se pudo leer scope-analysis.json como un archivo regular.",
        { cause: error },
      );
    }
    try {
      const stat = await file.stat();
      if (!stat.isFile() || stat.size > MAX_REPLY_BYTES) {
        throw new ScopeAnalysisError(
          "SCOPE_ANALYSIS_OUTPUT_INVALID",
          "scope-analysis.json no es un archivo regular válido o excede el tamaño permitido.",
        );
      }
      let parsed: unknown;
      try {
        parsed = JSON.parse(await file.readFile("utf8")) as unknown;
      } catch (error) {
        throw new ScopeAnalysisError(
          "SCOPE_ANALYSIS_OUTPUT_INVALID",
          "scope-analysis.json no contiene JSON válido.",
          { cause: error },
        );
      }
      try {
        return validateAnalysis(parsed, requirements);
      } catch (error) {
        if (error instanceof ScopeAnalysisError) throw error;
        throw new ScopeAnalysisError(
          "SCOPE_ANALYSIS_OUTPUT_INVALID",
          `La respuesta de análisis de alcance no cumple el contrato: ${error instanceof Error ? error.message : "respuesta inválida."}`,
          { cause: error },
        );
      }
    } finally {
      await file.close();
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

function validateAnalysis(value: unknown, requirements: Requirement[]): ScopeAnalysis {
  if (!value || typeof value !== "object") throw new Error("Respuesta de análisis inválida.");
  const item = value as Record<string, unknown>;
  const classifications = ["extend_existing", "new_requirement", "duplicate", "needs_clarification", "conflict"];
  const compatibilities = ["compatible", "conflict", "uncertain"];
  const relationsAllowed = ["compatible", "extends", "depends_on", "overlaps", "duplicate", "conflicts", "uncertain"];
  const ids = new Set(requirements.map((requirement) => requirement.id));
  if (!classifications.includes(String(item.classification)) || !compatibilities.includes(String(item.compatibility)) ||
      typeof item.summary !== "string" || !item.summary.trim() || item.summary.length > 1000 ||
      !(item.targetRequirementId === null || (typeof item.targetRequirementId === "string" && ids.has(item.targetRequirementId))) ||
      !Array.isArray(item.relations) || item.relations.length > 100 || !Array.isArray(item.questions) || item.questions.length > 6 ||
      item.questions.some((question) => typeof question !== "string" || !question.trim() || question.length > 1000)) {
    throw new Error("Respuesta de análisis fuera del contrato.");
  }
  const relations = item.relations.map((value) => {
    if (!value || typeof value !== "object") throw new Error("Relación de alcance inválida.");
    const relation = value as Record<string, unknown>;
    if (typeof relation.requirementId !== "string" || !ids.has(relation.requirementId) ||
        !relationsAllowed.includes(String(relation.relation)) || typeof relation.explanation !== "string" ||
        !relation.explanation.trim() || relation.explanation.length > 1000) throw new Error("Relación de alcance inválida.");
    return { requirementId: relation.requirementId, relation: relation.relation as ScopeAnalysis["relations"][number]["relation"], explanation: relation.explanation };
  });
  const classification = item.classification as ScopeAnalysis["classification"];
  const compatibility = item.compatibility as ScopeAnalysis["compatibility"];
  if ((classification === "conflict" || relations.some((relation) => relation.relation === "conflicts")) && compatibility !== "conflict") {
    throw new Error("El análisis declara conflicto sin marcar compatibilidad conflictiva.");
  }
  return { classification, compatibility, targetRequirementId: item.targetRequirementId as string | null,
    summary: item.summary, relations, questions: item.questions as string[] };
}
