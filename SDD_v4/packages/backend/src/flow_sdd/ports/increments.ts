import type { Increment } from "@sdd-v4/domain";

export type IncrementInput = {
  parentId: string | null;
  title: string;
  text: string;
  criteria: string;
};

export interface IncrementPort {
  list(projectId: string): Increment[];
  get(projectId: string, id: string): Increment | undefined;
  history(projectId: string, id: string): Increment[];
  create(projectId: string, input: IncrementInput, source?: Increment["source"], dedupeKey?: string): Increment;
  edit(projectId: string, id: string, revision: number, input: Omit<IncrementInput, "parentId">): Increment;
  finish(projectId: string, id: string, revision: number, requirementId: string | null): Increment;
}
