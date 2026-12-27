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
