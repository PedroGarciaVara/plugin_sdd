import type {
  AgentSession,
  AgentSessionView,
  AgentTimelineItem,
} from "@sdd-v4/domain";

export function humanSessionView(session: AgentSession): AgentSessionView {
  const timeline: AgentTimelineItem[] = [];
  const humanMessages: string[] = [];
  let thinking = false;
  for (const line of session.output.split(/\r?\n/)) {
    if (!line.trim().startsWith("{")) continue;
    let event: Record<string, unknown>;
    try {
      event = JSON.parse(line) as Record<string, unknown>;
    } catch {
      continue;
    }
    const type = String(event.type ?? "");
    const data = event.data && typeof event.data === "object"
      ? event.data as Record<string, unknown>
      : {};
    const timestamp = typeof event.timestamp === "string" ? event.timestamp : session.updatedAt;
    if (type === "model.call_start" && !thinking) {
      thinking = true;
      timeline.push(timelineItem(event, timestamp, "thinking", "Analizando", "Preparando el siguiente paso."));
    }
    if (type === "tool.execution_start") {
      thinking = false;
      const tool = String(data.toolName ?? "tool");
      const title = String(data.toolTitle ?? "");
      const summary = String(data.intentionSummary ?? "");
      const kind = /view|read|rg|grep/i.test(tool) ? "reading"
        : /apply|edit|write|patch/i.test(tool) ? "editing"
          : "running";
      const label = kind === "reading" ? "Leyendo"
        : kind === "editing" ? "Editando"
          : "Ejecutando";
      timeline.push(timelineItem(event, timestamp, kind, label, summary || title || tool));
    }
    if (type === "tool.execution_complete") {
      const success = data.success === true;
      timeline.push(timelineItem(
        event,
        timestamp,
        success ? "complete" : "error",
        success ? "Completado" : "Falló",
        success ? "La herramienta terminó correctamente." : "La herramienta devolvió un fallo.",
      ));
    }
    if (type === "assistant.message") {
      const content = typeof data.content === "string" ? data.content.trim() : "";
      if (content && !humanMessages.includes(content)) {
        humanMessages.push(content);
        timeline.push(timelineItem(event, timestamp, "message", "Respuesta del agente", content));
      }
    }
  }
  if (session.status === "completed") {
    timeline.push(timelineItem({}, session.finishedAt ?? session.updatedAt, "complete", "Sesión completada", session.taskTitle ?? session.phase));
  }
  if (session.status === "blocked" || session.status === "error") {
    timeline.push(timelineItem({}, session.finishedAt ?? session.updatedAt, "error", "Sesión bloqueada", "Revisa el run y los checks deterministas."));
  }
  return {
    ...session,
    output: "",
    prompt: "",
    humanMessages,
    timeline: timeline.slice(-120),
  };
}

function timelineItem(
  event: Record<string, unknown>,
  timestamp: string,
  kind: AgentTimelineItem["kind"],
  label: string,
  detail: string,
): AgentTimelineItem {
  return {
    id: typeof event.id === "string" ? event.id : `${timestamp}-${kind}-${label}`,
    timestamp,
    kind,
    label,
    detail: detail.slice(0, 500),
  };
}
