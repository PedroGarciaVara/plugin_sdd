import { useEffect, useState } from "react";
import type { CanvasItem } from "@sdd-v4/domain";
import { api } from "../api.js";

export function CanvasView({ projectId }: { projectId: string | null }) {
  const [items, setItems] = useState<CanvasItem[]>([]);
  const [selected, setSelected] = useState<CanvasItem | null>(null);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [taskView, setTaskView] = useState<"list" | "board">("list");
  const groups = ["requirement", "specification", "task_plan", "task", "test"] as const;
  const labels = {
    requirement: "1 · Requisitos",
    specification: "2 · Especificaciones",
    task_plan: "3 · Planes de tareas",
    task: "4 · Tareas",
    test: "5 · Tests",
  };
  const filtered = items.filter((item) =>
    `${item.title} ${item.key} ${item.description}`.toLowerCase().includes(search.toLowerCase())
    && (statusFilter === "all" || item.status.toLowerCase().includes(statusFilter)),
  );
  useEffect(() => {
    if (!projectId) return;
    void api<{ items: CanvasItem[] }>(`/api/canvas?projectId=${encodeURIComponent(projectId)}`)
      .then((result) => {
        setItems(result.items);
        setSelected((current) => result.items.find((item) => item.id === current?.id)
          ?? result.items[0] ?? null);
      });
  }, [projectId]);
  return (
    <section className="canvas-view">
      <div className="canvas-main">
        <div className="canvas-metrics">
          {groups.map((group) => (
            <div key={group}><strong>{items.filter((item) => item.type === group).length}</strong><span>{labels[group].replace(/^\d+ · /, "")}</span></div>
          ))}
        </div>
        <div className="canvas-controls">
          <label>Buscar<input value={search} onChange={(event) => setSearch(event.target.value)} aria-label="Buscar artefactos" /></label>
          <label>Estado<select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)} aria-label="Filtrar estado">
            <option value="all">Todos</option><option value="pending">Pendientes</option><option value="in_progress">En curso</option>
            <option value="blocked">Bloqueados</option><option value="approved">Aprobados</option><option value="completed">Completados</option>
          </select></label>
          <label>Tareas<select value={taskView} onChange={(event) => setTaskView(event.target.value as "list" | "board")} aria-label="Vista de tareas">
            <option value="list">Lista</option><option value="board">Tablero</option>
          </select></label>
        </div>
        <div className="breadcrumbs">
          {selected && <span>{selected.type} / {selected.key} / {selected.title}</span>}
        </div>
        <div className={taskView === "board" ? "canvas-lanes board-mode" : "canvas-lanes"}>
        {groups.map((group) => (
          <section className="canvas-lane" key={group}>
            <h2>{labels[group]}</h2>
            {filtered.filter((item) => item.type === group).map((item) => (
              <button
                className={selected?.id === item.id ? "canvas-item active" : "canvas-item"}
                key={item.id}
                onClick={() => setSelected(item)}
              >
                <span className={`badge ${item.status}`}>{item.status}</span>
                <strong>{item.title}</strong>
                <small>{item.key}</small>
              </button>
            ))}
            {!filtered.some((item) => item.type === group) && (
              <p className="muted">Selecciona el artefacto padre o inicia su fase.</p>
            )}
          </section>
        ))}
        </div>
      </div>
      <aside className="canvas-detail">
        <span className="label">Detalle canónico</span>
        <h2>{selected?.title ?? "Selecciona un artefacto"}</h2>
        <p>{selected?.description}</p>
        <pre>{selected?.detail ?? "La trazabilidad aparece aquí."}</pre>
      </aside>
    </section>
  );
}

