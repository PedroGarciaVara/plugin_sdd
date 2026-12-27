import type { Candidate, SkillSelectionAgent, SkillSelectionInput, SkillSelectionResult } from "../ports.js";
import { resolve } from "node:path";
import {
  factoryConfiguration,
  type AgentRuntimeConfiguration,
} from "../../project_configuration/runtime/index.js";
import { runSpecialistSession } from "../../SDK_copilot/specialist-sdk.js";

export function parseSkillSelection(output: string, candidates: readonly Candidate[]): string[] {
  const parsed = JSON.parse(output.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "")) as {
    selectedIndices?: unknown;
  };
  if (!parsed || !Array.isArray(parsed.selectedIndices)
    || parsed.selectedIndices.some((index) => !Number.isSafeInteger(index))) {
    throw new Error("El agente de skills no devolvió una lista de índices válida.");
  }
  const indices = parsed.selectedIndices as number[];
  if (indices.length > 3 || new Set(indices).size !== indices.length
    || indices.some((index) => index < 0 || index >= candidates.length)) {
    throw new Error("El agente de skills eligió índices ajenos o un grupo demasiado grande.");
  }
  return indices.map((index) => candidates[index]!.id);
}

export class CopilotSkillSelectionAgent implements SkillSelectionAgent {
  private readonly pluginRoot = resolveRoot();

  constructor(
    private readonly runtimeConfiguration: AgentRuntimeConfiguration = factoryConfiguration().runtime,
  ) {}

  async select(input: SkillSelectionInput): Promise<SkillSelectionResult> {
    const result = await runSpecialistSession({
      runtimeConfiguration: this.runtimeConfiguration,
      pluginRoot: this.pluginRoot,
      role: "skills",
      instructionsFile: "agent_session/instructions/skill-registry-agent.agent.md",
      payload: {
        projectId: input.projectId,
        phase: input.phase,
        node: input.node,
        goal: input.goal,
        contextSummary: input.contextSummary.slice(0, 8000),
        candidates: input.candidates.slice(0, 40).map((candidate) => ({
          id: candidate.id,
          title: candidate.title?.slice(0, 160),
          description: candidate.description?.slice(0, 600),
          whenToUse: candidate.whenToUse?.slice(0, 500),
          whenToAvoid: candidate.whenToAvoid?.slice(0, 400),
          capabilities: candidate.covers,
          requires: candidate.requires ?? [],
          conflicts: candidate.conflicts ?? [],
          tokens: candidate.tokens,
          match: candidate.match,
        })),
      },
    });
    return {
      selectedIds: parseSkillSelection(result.output, input.candidates),
      sessionId: result.sessionId,
    };
  }
}

function resolveRoot(): string {
  return resolve(import.meta.dirname, "../..");
}
