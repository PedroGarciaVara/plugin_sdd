import type { GraphState } from "@sdd-v4/domain";

export type WorkflowThreadConfig = {
  recursionLimit?: number;
  configurable: { thread_id: string };
};

export type WorkflowThreadSnapshot = {
  values: Partial<GraphState>;
  next: string[];
  tasks: Array<{ interrupts: unknown[] }>;
};

export interface SddWorkflowGraphPort {
  start(input: GraphState | null, config: WorkflowThreadConfig): Promise<unknown>;
  resumeApproval(approved: boolean, feedback: string | undefined, config: WorkflowThreadConfig): Promise<unknown>;
  getState(config: Pick<WorkflowThreadConfig, "configurable">): Promise<WorkflowThreadSnapshot>;
}
