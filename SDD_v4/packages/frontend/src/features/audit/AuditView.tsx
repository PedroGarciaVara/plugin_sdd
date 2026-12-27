import { useEffect, useState } from "react";
import { api } from "../api.js";

export function AuditView() {
  const [rows, setRows] = useState<Array<{ id: number; event_type: string; message: string; created_at: string }>>([]);
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("all");
  useEffect(() => {
    void api<{ events: typeof rows }>("/api/audit").then((result) => setRows(result.events));
  }, []);
  const categories = [...new Set(rows.map((row) => row.event_type.split(".")[0] ?? "system"))];
  const visible = rows.filter((row) =>
    (category === "all" || row.event_type.startsWith(category))
    && `${row.event_type} ${row.message}`.toLowerCase().includes(search.toLowerCase()),
  );
  return (
    <section className="system-view audit-view">
      <div className="section-heading">
        <div><span className="label">Registros SQLite</span><h2>Auditoría del orquestador</h2></div>
        <span className="pill">{visible.length} de {rows.length}</span>
      </div>
      <div className="audit-controls">
        <label>Buscar<input aria-label="Buscar registros" value={search} onChange={(event) => setSearch(event.target.value)} /></label>
        <label>Categoría<select aria-label="Categoría de registros" value={category} onChange={(event) => setCategory(event.target.value)}>
          <option value="all">Todas</option>
          {categories.map((value) => <option value={value} key={value}>{value}</option>)}
        </select></label>
      </div>
      <div className="audit-table">
        <div className="audit-row audit-head"><span>Fecha</span><span>Tipo</span><span>Evento</span></div>
        {visible.map((row) => (
          <div className="audit-row" key={row.id}>
            <time>{new Date(row.created_at).toLocaleString()}</time>
            <span className="badge">{row.event_type}</span>
            <p>{row.message}</p>
          </div>
        ))}
      </div>
      {visible.length === 0 && <p className="muted">No hay eventos que coincidan con el filtro.</p>}
    </section>
  );
}

