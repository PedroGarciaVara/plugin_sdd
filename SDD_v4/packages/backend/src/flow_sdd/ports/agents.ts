import type {
  AgentProfile,
  AgentSession,
  ExecutionTask,
  Operation,
} from "@sdd-v4/domain";

export interface SddAgentRuntimePort {
  profiles(): AgentProfile[];
  saveProfile(profile: AgentProfile): AgentProfile;
  profileForPhase(phase: AgentProfile["phase"]): AgentProfile;
  getSession(id: string): AgentSession | undefined;
  recordCompletedSession(session: AgentSession): AgentSession;
  launch(input: {
    projectId: string;
    requirementId: string;
    phase: AgentProfile["phase"];
    workingDirectory: string;
    prompt: string;
    task?: ExecutionTask;
    attempt?: number;
    operation?: Operation;
  }): Promise<AgentSession>;
  readArtifact(session: AgentSession, relativePath: string): Promise<string>;
}
