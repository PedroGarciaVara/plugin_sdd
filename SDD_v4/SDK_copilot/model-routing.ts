import type { AgentProfile, ExecutionTask } from "@sdd-v4/domain";
import {
  agentModelRoutingConfiguration,
  type AgentModelRoutingConfiguration,
} from "../project_configuration/runtime/index.js";

export function routeAgentModel(
  profile: AgentProfile,
  task: ExecutionTask | undefined,
  source: AgentModelRoutingConfiguration | NodeJS.ProcessEnv,
) {
  const candidate = source as AgentModelRoutingConfiguration;
  const configuration = candidate.phaseModels
    && typeof candidate.phaseModels === "object"
    ? candidate
    : agentModelRoutingConfiguration(source as NodeJS.ProcessEnv);
  const alternative = profile.model;
  const roleModel = configuration.phaseModels[profile.phase];
  if (roleModel) return { model: roleModel, alternative, reason: "phase" as const };
  const advanced = profile.phase === "requirements" || profile.phase === "planning" ||
    (profile.phase === "execution" && (!task || task.acceptanceChecks.length > 3 || task.objective.length > 600));
  const configured = advanced ? configuration.complexModel : configuration.boundedModel;
  return configured
    ? { model: configured, alternative, reason: advanced ? "complex" as const : "bounded" as const }
    : { model: alternative, alternative, reason: "profile" as const };
}
