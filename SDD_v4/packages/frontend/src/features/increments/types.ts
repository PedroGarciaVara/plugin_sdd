import type {
  RequirementQuestion,
  RequirementReviewState,
} from "@sdd-v4/domain/requirement-review";

export type Increment = {
  id: string;
  projectId: string;
  parentId: string | null;
  source: "manual" | "implementation" | "testing";
  title: string;
  text: string;
  criteria: string;
  revision: number;
  status: "draft" | "published" | "dismissed";
  requirementId: string | null;
  updatedAt: string;
};

export type IncrementPanelProps = {
  projectId: string;
  parentId: string | null;
  onPublished: (id: string) => void;
  refreshKey: string;
};

export type EditState = {
  id: string;
  revision: number;
  title: string;
  text: string;
  criteria: string;
};

export type CreateState = {
  parentId: string | null;
  title: string;
  text: string;
  criteria: string;
};

export type ReviewResponse = {
  threadId: string;
  state: RequirementReviewState;
  interrupt: RequirementQuestion | null;
};

export type ReviewAction =
  | "answer"
  | "doubt"
  | "not_applicable"
  | "begin_technical"
  | "approve_functional"
  | "reject_functional";

export type ScopeAnalysis = {
  classification: "extend_existing" | "new_requirement" | "duplicate" | "needs_clarification" | "conflict";
  compatibility: "compatible" | "conflict" | "uncertain";
  targetRequirementId: string | null;
  summary: string;
  relations: Array<{ requirementId: string; relation: "compatible" | "extends" | "depends_on" | "overlaps" | "duplicate" | "conflicts" | "uncertain"; explanation: string }>;
  questions: string[];
};

export const scopeClassificationLabels: Record<ScopeAnalysis["classification"], string> = {
  extend_existing: "Ampliación de requisito",
  new_requirement: "Requisito nuevo",
  duplicate: "Ya cubierto",
  needs_clarification: "Necesita aclaración",
  conflict: "Conflicto",
};

export const sourceLabels: Record<Increment["source"], string> = {
  manual: "Manual",
  implementation: "IA · desarrollo",
  testing: "IA · pruebas",
};

export const statusLabels: Record<Increment["status"], string> = {
  draft: "Borrador",
  published: "Publicado",
  dismissed: "Descartado",
};
