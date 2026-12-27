import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import type { ProjectContextAgent, ProjectContextResult } from "../ports.js";
import {
  factoryConfiguration,
  type AgentRuntimeConfiguration,
} from "../../project_configuration/runtime/index.js";
import { runSpecialistSession } from "../../SDK_copilot/specialist-sdk.js";

function parseContext(output: string): string {
  const parsed = JSON.parse(output.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "")) as {
    context?: unknown;
  };
  if (!parsed || typeof parsed.context !== "string") {
    throw new Error("El agente de contexto no devolvió un resumen válido.");
  }
  return parsed.context.slice(0, 8000);
}

export class CopilotProjectContextAgent implements ProjectContextAgent {
  private readonly pluginRoot = resolve(import.meta.dirname, "../..");

  constructor(
    private readonly runtimeConfiguration: AgentRuntimeConfiguration = factoryConfiguration().runtime,
  ) {}

  async prepare(input: Parameters<ProjectContextAgent["prepare"]>[0]): Promise<ProjectContextResult> {
    const result = await runSpecialistSession({
      runtimeConfiguration: this.runtimeConfiguration,
      pluginRoot: this.pluginRoot,
      role: "context",
      instructionsFile: "agent_session/instructions/context-builder-agent.agent.md",
      projectRoot: input.projectRoot || this.pluginRoot,
      payload: {
        projectId: input.projectId,
        phase: input.phase,
        node: input.node,
        goal: input.goal,
        projectRoot: input.projectRoot || this.pluginRoot,
        projectContext: input.projectContext.slice(0, 12_000),
      },
    });
    return {
      contextSummary: parseContext(result.output),
      sessionId: result.sessionId || `context-${randomUUID()}`,
      toolsUsed: result.toolsUsed,
    };
  }
}
