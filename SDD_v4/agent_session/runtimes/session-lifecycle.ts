import type { AgentSession } from "@sdd-v4/domain";
import type { AgentPersistenceHost } from "../sessions-traces/sqlite-persistence.js";

export async function executeAgentSession(
  store: AgentPersistenceHost,
  session: AgentSession,
  execute: () => Promise<string>,
  recordOutcome?: (session: AgentSession) => void,
): Promise<AgentSession> {
  store.agents.sessions.save(session);
  store.addAudit("agent.session.started", `${session.id} · ${session.agentName} · ${session.phase}`);
  try {
    if (session.skillDecision?.status === "unavailable") {
      throw new Error("El agente de contexto o la entrega del Skill Registry no pudieron verificarse. La fase queda bloqueada.");
    }
    session.output = (await execute()).slice(-120_000);
    session.status = "completed";
    session.finishedAt = new Date().toISOString();
    session.updatedAt = session.finishedAt;
    store.agents.sessions.save(session);
    publish(recordOutcome, session, store);
    store.addAudit("agent.session.completed", `${session.id} · ${session.agentName} finalizó ${session.phase}.`);
    return session;
  } catch (error) {
    session.output = sanitizeFailure(error);
    if (!session.finishedAt) {
      session.status = "error";
      session.updatedAt = session.finishedAt = new Date().toISOString();
      store.agents.sessions.save(session);
    }
    publish(recordOutcome, session, store);
    store.addAudit("agent.session.failed", `${session.id} · ${session.phase} · ${session.status}`);
    throw error;
  }
}

function sanitizeFailure(error: unknown): string {
  const name = error instanceof Error && /^[A-Za-z][A-Za-z0-9_]{0,60}$/.test(error.name)
    ? error.name
    : "AgentError";
  const message = error instanceof Error ? error.message : "Fallo no identificado.";
  const safeMessage = message
    .replace(/\b(password|secret|token|authorization|api[_-]?key)\b\s*[:=]\s*[^,\s;]+/gi, "$1=[redacted]")
    .replace(/\b(?:postgres(?:ql)?(?:\+\w+)?|https?):\/\/[^\s)]+/gi, "[redacted-url]")
    .replace(/(?:\/home\/|\/tmp\/)[^\s]+/g, "[redacted-path]")
    .slice(0, 1_500);
  return `${name}: ${safeMessage}`;
}

export function recordCompletedAgentSession(
  store: AgentPersistenceHost,
  session: AgentSession,
  recordOutcome?: (session: AgentSession) => void,
): AgentSession {
  if (!session.finishedAt || !["completed", "blocked", "error"].includes(session.status)) {
    throw new Error("Una sesión externa debe llegar con estado terminal y finishedAt.");
  }
  store.agents.sessions.save(session);
  store.addAudit("agent.session.started", `${session.id} · ${session.agentName} · ${session.phase}`);
  store.addAudit(
    session.status === "completed" ? "agent.session.completed" : "agent.session.failed",
    `${session.id} · ${session.agentName} finalizó ${session.phase} (${session.status}).`,
  );
  publish(recordOutcome, session, store);
  return session;
}

function publish(
  recordOutcome: ((session: AgentSession) => void) | undefined,
  session: AgentSession,
  store: AgentPersistenceHost,
): void {
  try { recordOutcome?.(session); }
  catch { store.addAudit("skill_registry.outcome.failed", session.id); }
}
