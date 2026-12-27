import { useEffect, useState } from "react";
import type { AgentProfile } from "@sdd-v4/domain";
import { api } from "../api.js";

export function AgentsView() {
  const toolChoices = ["view", "grep", "glob", "create", "edit", "apply_patch", "bash", "playwright/*", "computer-use/*"];
  const [agents, setAgents] = useState<AgentProfile[]>([]);
  const [selected, setSelected] = useState<AgentProfile | null>(null);
  const [saved, setSaved] = useState("");
  useEffect(() => {
    void api<{ agents: AgentProfile[] }>("/api/agents").then((result) => {
      setAgents(result.agents);
      setSelected(result.agents[0] ?? null);
    });
  }, []);
  async function save() {
    if (!selected) return;
    const result = await api<{ agent: AgentProfile }>(`/api/agents/${selected.id}`, {
      method: "PUT",
      body: JSON.stringify(selected),
    });
    setAgents((current) => current.map((item) => item.id === result.agent.id ? result.agent : item));
    setSelected(result.agent);
    setSaved("Subagente guardado para nuevas sesiones.");
  }
  function setMcpServer(server: "playwright" | "computer-use", enabled: boolean) {
    if (!selected) return;
    const tool = `${server}/*`;
    setSelected({ ...selected, toolPolicy: {
      ...selected.toolPolicy,
      mcpServers: enabled
        ? [...new Set([...selected.toolPolicy.mcpServers, server])]
        : selected.toolPolicy.mcpServers.filter((item) => item !== server),
      tools: enabled
        ? [...new Set([...selected.toolPolicy.tools, tool])]
        : selected.toolPolicy.tools.filter((item) => item !== tool),
      allow: enabled
        ? [...new Set([...selected.toolPolicy.allow, server])]
        : selected.toolPolicy.allow.filter((item) => item !== server),
    } });
  }
  return (
    <section className="system-view agent-config">
      <div className="agent-list">
        <span className="label">Catálogo de subagentes</span>
        {agents.map((agent) => (
          <button className={selected?.id === agent.id ? "item active" : "item"}
            key={agent.id} onClick={() => setSelected(agent)}>
            <strong>{agent.name}</strong><span>{agent.phase} · {agent.model}</span>
          </button>
        ))}
      </div>
      {selected && (
        <div className="agent-editor">
          <h2>Configurar {selected.name}</h2>
          <label>Nombre<input value={selected.name} onChange={(event) => setSelected({ ...selected, name: event.target.value })} /></label>
          <label>Modelo<input value={selected.model} onChange={(event) => setSelected({ ...selected, model: event.target.value })} /></label>
          <label>Descripción<input value={selected.description} onChange={(event) => setSelected({ ...selected, description: event.target.value })} /></label>
          <label>Instrucciones<textarea value={selected.instructions} onChange={(event) => setSelected({ ...selected, instructions: event.target.value })} /></label>
          <fieldset className="agent-tools"><legend>Herramientas visibles para Copilot</legend>
            {toolChoices.map((tool) => <label className="checkbox" key={tool}>
              <input type="checkbox" checked={selected.toolPolicy.tools.includes(tool)}
                onChange={(event) => setSelected({ ...selected, toolPolicy: {
                  ...selected.toolPolicy,
                  tools: event.target.checked
                    ? [...selected.toolPolicy.tools, tool]
                    : selected.toolPolicy.tools.filter((item) => item !== tool),
                } })} /> {tool}
            </label>)}
          </fieldset>
          <fieldset className="agent-tools"><legend>MCP por sesión</legend>
            {(["playwright", "computer-use"] as const).map((server) => (
              <label className="checkbox" key={server}>
                <input type="checkbox" checked={selected.toolPolicy.mcpServers.includes(server)}
                  onChange={(event) => setMcpServer(server, event.target.checked)} /> {server} (MCP)
              </label>
            ))}
            <p className="muted">Los servidores se inician solo en las sesiones cuyo perfil los habilita.</p>
          </fieldset>
          <label className="checkbox"><input type="checkbox" checked={selected.enabled}
            onChange={(event) => setSelected({ ...selected, enabled: event.target.checked })} /> Habilitado para la fase</label>
          <button className="primary" onClick={() => void save()}>Guardar subagente</button>
          {saved && <p className="muted">{saved}</p>}
        </div>
      )}
    </section>
  );
}

