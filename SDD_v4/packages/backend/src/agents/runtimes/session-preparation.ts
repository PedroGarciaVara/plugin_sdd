import type { AgentProfile, AgentSession, ExecutionTask, Operation } from "@sdd-v4/domain";
import { buildLayeredContext, discoverProjectContext } from "./context-builder.js";
import type { SkillDocumentDelivery, SkillResolver } from "../../skill-registry/index.js";

export async function prepareAgentSession(input: {
  projectId: string;
  phase: AgentProfile["phase"];
  workingDirectory: string;
  prompt: string;
  operation?: Operation;
  task?: ExecutionTask;
}, profile: AgentProfile, fixture: boolean, skills?: SkillResolver, delivery?: SkillDocumentDelivery,
parentSessionId?: string): Promise<{
  prompt: string;
  skillDecision?: AgentSession["skillDecision"];
}> {
  const projectContext = !fixture && skills && input.operation
    ? await discoverProjectContext(input.workingDirectory)
    : "";
  let skillDecision: AgentSession["skillDecision"];
  let activeSkills = "";
  if (skills && input.operation) {
    skillDecision = await skills.resolve(
      { projectId: input.projectId, phase: input.phase, ...(parentSessionId ? { parentSessionId } : {}) },
      { ...input.operation, projectContext, projectRoot: input.workingDirectory },
    );
    if (skillDecision?.status === "selected" && delivery?.mode !== "observe" && delivery) {
      try {
        const documents = await delivery.read(skillDecision, { projectId: input.projectId, phase: input.phase });
        if (delivery.mode === "active" && documents.length === 0) {
          throw new Error("El catálogo activo no entregó la skill seleccionada.");
        }
        activeSkills = documents.map(document => document.body).join("\n\n");
        if (!fixture && activeSkills.trim()) skillDecision.delivery = "confirmed";
      } catch {
        skillDecision.delivery = "unavailable";
        skillDecision.status = "unavailable";
      }
    }
  }
  if (!fixture && delivery?.mode === "active" && skillDecision && skillDecision.status !== "unavailable") {
    skillDecision.delivery = "confirmed";
  }
  return {
    prompt: fixture
      ? `${profile.instructions}\n\n${input.prompt}`
      : buildLayeredContext({
          systemRules: profile.instructions,
          projectContext: delivery?.mode === "observe" ? "" : skillDecision?.contextSummary || projectContext,
          domainContext: input.operation?.node ?? profile.phase,
          activeSkills,
          task: input.prompt,
        }),
    ...(skillDecision ? { skillDecision } : {}),
  };
}
