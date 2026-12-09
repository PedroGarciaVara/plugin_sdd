export type ActivityStatus = 'preparing' | 'sending' | 'running' | 'verifying' | 'completed' | 'blocked' | 'error' | 'interrupted';
export interface AgentActivity {
  id: string; title: string; status: ActivityStatus; updatedAt: string; sessionId?: string;
  message: string; events: { at: string; message: string }[];
  agents: { callId: string; name: string; status: 'running' | 'completed' | 'error' }[];
}
const terminal = new Set<ActivityStatus>(['completed', 'blocked', 'error', 'interrupted']);

/** Observed host/SDK lifecycle only; no simulated subagent progress. */
export class AgentActivityStore {
  private readonly rows = new Map<string, AgentActivity>();
  private readonly listeners = new Set<() => void>();
  subscribe(listener: () => void): { dispose(): void } {
    this.listeners.add(listener); return { dispose: () => { this.listeners.delete(listener); } };
  }
  list(): AgentActivity[] { return structuredClone([...this.rows.values()].reverse()); }
  get(id: string): AgentActivity | undefined { const row = this.rows.get(id); return row ? structuredClone(row) : undefined; }
  start(id: string, title: string): void {
    if (this.rows.has(id)) return;
    this.rows.set(id, { id, title, status: 'preparing', message: '', updatedAt: '', events: [], agents: [] });
    this.update(id, 'preparing', 'Comprobando runtime y conexión MCP-SDD');
    if (this.rows.size > 50) for (const [key, row] of this.rows) {
      if (this.rows.size <= 50) break;
      if (terminal.has(row.status)) this.rows.delete(key);
    }
  }
  update(id: string, status: ActivityStatus, message: string, sessionId?: string): void {
    const row = this.rows.get(id); if (!row) return;
    row.status = status; row.message = message.slice(0, 8000); row.updatedAt = new Date().toISOString();
    if (sessionId) row.sessionId = sessionId;
    row.events.push({ at: row.updatedAt, message: row.message });
    row.events = row.events.slice(-100);
    this.emit();
  }
  sdkEvent(id: string, event: { type: string; data: Record<string, any> }): void {
    const row = this.rows.get(id); if (!row || terminal.has(row.status)) return;
    const data = event.data;
    if (event.type === 'subagent.started' || event.type === 'subagent.completed' || event.type === 'subagent.failed') {
      const status = event.type === 'subagent.started' ? 'running' : event.type === 'subagent.completed' ? 'completed' : 'error';
      let agent = row.agents.find(a => a.callId === data.toolCallId);
      if (!agent) { agent = { callId: data.toolCallId, name: data.agentName, status }; row.agents.push(agent); }
      agent.status = status;
      this.update(id, 'running', `${agent.name}: ${status === 'running' ? 'trabajando' : status === 'completed' ? 'terminado' : 'error'}`);
    } else if (event.type === 'tool.execution_start') {
      this.update(id, 'running', `Herramienta: ${String(data.toolName)}`);
    } else if (event.type === 'tool.execution_complete' && data.success === false) {
      this.update(id, 'running', `Herramienta fallida (${String(data.toolCallId)}). Consultando resultado del agente.`);
    } else if (event.type === 'assistant.turn_start') {
      this.update(id, 'running', 'El agente está procesando el encargo');
    }
  }
  interruptAll(): void {
    for (const row of this.rows.values()) if (!terminal.has(row.status)) {
      for (const agent of row.agents) if (agent.status === 'running') agent.status = 'error';
      this.update(row.id, 'interrupted', 'Sesión detenida por el host');
    }
  }
  private emit(): void { for (const listener of this.listeners) listener(); }
}
