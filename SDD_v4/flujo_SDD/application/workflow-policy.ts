import type { AgentSession, GraphState } from "@sdd-v4/domain";

type WorkflowSessionReader = {
  listAgentSessions(requirementId?: string): AgentSession[];
};

export function audit(
  state: GraphState,
  stage: GraphState["stage"],
  message: string,
): GraphState["events"] {
  return [...state.events, {
    requirementId: state.requirementId,
    kind: stage.endsWith("_approval") ? "approval" : "node",
    message,
    stage,
    at: new Date().toISOString(),
  }];
}

export function testAuthors(store: WorkflowSessionReader, id: string): Record<string, string> {
  const sessions = store.listAgentSessions(id)
    .filter((session) =>
      session.phase === "testing"
      && session.status === "completed"
      && session.taskId,
    )
    .sort((left, right) => left.startedAt.localeCompare(right.startedAt));
  return Object.fromEntries(sessions.map((session) => [session.taskId!, session.id]));
}

export function verificationSummary(
  checks: GraphState["checks"],
  output: string,
): string {
  const verification = checks
    .filter((check) => check.node === "verify_deterministic")
    .at(-1);
  if (verification?.conclusion !== "pass") {
    throw new Error("Falta una verificación satisfactoria.");
  }
  const totals = output.split("\n").filter((line) =>
    /^(Node|Python) tests: ran=\d+, passed=\d+, failures=\d+(, errors=\d+)?, skipped=\d+$/.test(line));
  return totals.join("\n") || verification.code;
}

export class RefinementBlocked extends Error {}

export class RefinementPause extends Error {
  get details() {
    return this.questionId
      ? { status: "waiting" as const, questionId: this.questionId }
      : { status: "retry" as const };
  }

  constructor(public readonly questionId?: string) {
    super(
      questionId
        ? "Ampliación pendiente de aprobación en MCP-SDD."
        : "No se pudo completar el refinamiento. Se conserva el avance.",
    );
  }
}
