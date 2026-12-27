import { routeAgentModel } from "../../SDK_copilot/model-routing.js";
import { prepareAgentSession } from "./session-preparation.js";
import { runFixtureAgentSession } from "./fixture-agent-session.js";
import { executeAgentSession, recordCompletedAgentSession } from "./session-lifecycle.js";
import { readSessionArtifact } from "./artifact-reader.js";
import type { SkillDocumentDelivery, SkillResolver } from "../../skill_registry/index.js";
import { randomUUID } from "node:crypto";
import { mkdir } from "node:fs/promises";
import { resolve, sep } from "node:path";
import type {
  AgentProfile,
  AgentSession,
  ExecutionTask,
  Operation,
} from "@sdd-v4/domain";
import type { AgentPersistenceHost } from "../sessions-traces/sqlite-persistence.js";
import {
  factoryConfiguration,
  type AgentRuntimeConfiguration,
} from "../../project_configuration/runtime/index.js";
import { DEFAULT_AGENT_PROFILES } from "../definitions/default-profiles.js";
import { validateAgentToolPolicy } from "../definitions/tool-policy.js";
import { runCopilotSdkSession } from "../../SDK_copilot/copilot-sdk-session.js";

export const DEFAULT_COPILOT_SESSION_TIMEOUT_MS = 10 * 60 * 1000;

export class AgentRuntime {
  private readonly copilot: string;
  private readonly runtimeConfiguration: AgentRuntimeConfiguration;
  private readonly pluginRoot = resolve(import.meta.dirname, "../..");
  private readonly sessionTimeoutMs: number;

  constructor(
    private readonly store: AgentPersistenceHost,
    private readonly fixture = false,
    timeoutOrOptions?: number | { timeoutMs?: number; configuration?: AgentRuntimeConfiguration },
    private readonly skills?: SkillResolver,
    private readonly recordOutcome?: (session: AgentSession) => void,
    private readonly skillDelivery?: SkillDocumentDelivery,
    private readonly sdkSessionRunner: typeof runCopilotSdkSession = runCopilotSdkSession,
  ) {
    this.runtimeConfiguration = typeof timeoutOrOptions === "object" && timeoutOrOptions?.configuration
      ? timeoutOrOptions.configuration
      : factoryConfiguration().runtime;
    this.copilot = this.runtimeConfiguration.copilotCliPath;
    const configuredTimeout = typeof timeoutOrOptions === "number"
      ? timeoutOrOptions
      : timeoutOrOptions?.timeoutMs !== undefined
        ? timeoutOrOptions.timeoutMs
      : this.runtimeConfiguration.timeoutMs ?? DEFAULT_COPILOT_SESSION_TIMEOUT_MS;
    this.sessionTimeoutMs = normalizeTimeoutMs(configuredTimeout);
    for (const profile of DEFAULT_AGENT_PROFILES) {
      if (!store.agents.profiles.list().some((saved) => saved.id === profile.id)) {
        store.agents.profiles.save(profile);
      }
    }
  }

  profiles(): AgentProfile[] {
    return this.store.agents.profiles.list().map((profile) => {
      const defaults = DEFAULT_AGENT_PROFILES.find((item) => item.id === profile.id);
      return {
        ...profile,
        toolPolicy: validateAgentToolPolicy(profile.toolPolicy ?? defaults?.toolPolicy ?? {
          tools: ["view"], allow: ["read"], deny: ["shell(git push:*)"], mcpServers: [],
        }),
      };
    });
  }

  saveProfile(profile: AgentProfile): AgentProfile {
    const saved = { ...profile, toolPolicy: validateAgentToolPolicy(profile.toolPolicy) };
    this.store.agents.profiles.save(saved);
    this.store.addAudit("agent.profile.updated", `${profile.name} (${profile.phase}) actualizado.`);
    return saved;
  }

  profileForPhase(phase: AgentProfile["phase"]): AgentProfile {
    const profile = this.profiles().find((item) => item.phase === phase && item.enabled);
    if (!profile) throw new Error(`No existe subagente activo para la fase ${phase}.`);
    return profile;
  }

  getSession(id: string): AgentSession | undefined {
    return this.store.agents.sessions.get(id);
  }

  recordCompletedSession(session: AgentSession): AgentSession {
    return recordCompletedAgentSession(this.store, session, this.recordOutcome);
  }

  async launch(input: {
    projectId: string;
    requirementId: string;
    phase: AgentProfile["phase"];
    workingDirectory: string;
    prompt: string;
    task?: ExecutionTask;
    attempt?: number;
    operation?: Operation;
  }): Promise<AgentSession> {
    const marker = `${sep}.sdd-worktrees${sep}`;
    if (!input.workingDirectory.includes(marker)) {
      throw new Error("Una sesión de agente solo puede ejecutarse dentro de un worktree SDD.");
    }
    const profile = this.profileForPhase(input.phase);
    const sessionId = randomUUID();
    const routing = routeAgentModel(profile, input.task, { ...this.runtimeConfiguration.modelEnvironment });
    const session: AgentSession = {
      id: sessionId,
      requirementId: input.requirementId,
      projectId: input.projectId,
      agentId: profile.id,
      agentName: profile.name,
      runtime: this.fixture ? "fixture" : "copilot",
      phase: profile.phase,
      status: "preparing",
      model: routing.model,
      modelRouting: routing,
      workingDirectory: input.workingDirectory,
      prompt: input.prompt,
      output: "",
      startedAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      finishedAt: null,
      ...(input.attempt !== undefined ? { attempt: input.attempt } : {}),
      taskId: input.task?.id ?? null,
      taskKey: input.task?.key ?? null,
      taskTitle: input.task?.title ?? null,
      toolPolicy: structuredClone(profile.toolPolicy),
    };
    return executeAgentSession(
      this.store,
      session,
      async () => {
        await mkdir(resolve(input.workingDirectory, ".sdd-agent"), { recursive: true });
        const prepared = await prepareAgentSession(
          input, profile, this.fixture, this.skills, this.skillDelivery, sessionId,
        );
        session.prompt = prepared.prompt;
        if (prepared.skillDecision) session.skillDecision = prepared.skillDecision;
        this.store.agents.sessions.save(session);
        if (session.skillDecision?.status === "unavailable") {
          throw new Error("El agente de contexto o la entrega del Skill Registry no pudieron verificarse. La fase queda bloqueada.");
        }
        return this.fixture
          ? runFixtureAgentSession(this.store, session, input.requirementId, input.prompt)
          : this.runCopilot(session);
      },
      this.recordOutcome,
    );
  }

  async readArtifact(session: AgentSession, relativePath: string): Promise<string> {
    return readSessionArtifact(session, relativePath);
  }

  private runCopilot(session: AgentSession): Promise<string> {
    return this.sdkSessionRunner({
      session,
      copilot: this.copilot,
      pluginRoot: this.pluginRoot,
      timeoutMs: this.sessionTimeoutMs,
      configuration: this.runtimeConfiguration,
      store: this.store,
    });
  }

}

function normalizeTimeoutMs(value: number): number {
  return Number.isFinite(value) && value > 0
    ? Math.floor(value)
    : DEFAULT_COPILOT_SESSION_TIMEOUT_MS;
}

