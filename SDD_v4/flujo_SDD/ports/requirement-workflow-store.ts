import type { AgentSession, EventRecord, GraphState, Project, Requirement } from "@sdd-v4/domain";
import type { RequirementReviewState } from "@sdd-v4/domain/requirement-review";

export interface RequirementWorkflowStore {
  getRequirement(id: string): Requirement | undefined;
  listRequirements(projectId?: string): Requirement[];
  saveRequirement(requirement: Requirement): void;
  getProject(id: string): Project | undefined;
  saveProject(project: Project): void;
  listAgentSessions(requirementId?: string): AgentSession[];
  resetLangGraphThread(threadId: string): void;
  events(requirementId: string): EventRecord[];
  loadCheckpoint(requirementId: string): GraphState | undefined;
  saveCheckpoint(requirementId: string, state: GraphState): void;
  addEvent(event: Omit<EventRecord, "id">): EventRecord;
  addAudit(eventType: string, message: string): void;
  latestDraftReview(projectId: string, draftId: string): RequirementReviewState | undefined;
  getRequirementReview(threadId: string, projectId: string): RequirementReviewState | undefined;
  saveRequirementReview(state: RequirementReviewState): void;
  transaction<T>(operation: () => T): T;
  acquireWorkflowRunLock(threadId: string, ownerToken: string): boolean;
  releaseWorkflowRunLock(threadId: string, ownerToken: string): void;
}
