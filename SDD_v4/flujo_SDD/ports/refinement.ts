import type { ExecutionTask, GraphState, RefinementStep } from "@sdd-v4/domain";

export type RefinementResult = {
  status: "passed" | "waiting" | "blocked" | "retry";
  reason: string;
  question_id?: string;
  session_ids: string[];
  timeline?: RefinementStep[];
  review_digest?: string;
  spec?: string;
  task_text?: string;
  acceptance_checks?: string[];
};

/** Optional, bounded task refinement. It runs only when explicitly injected at composition. */
export interface RefinementRuntimePort {
  readonly available: boolean;
  refineTask(state: GraphState, task: ExecutionTask): Promise<RefinementResult>;
}
