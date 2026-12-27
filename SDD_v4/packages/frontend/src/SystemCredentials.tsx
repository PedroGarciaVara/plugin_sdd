import { useEffect, useState, type FormEvent } from "react";
import "./system-credentials.css";

export type CredentialSummary = {
  id: string;
  system: string;
  kind: "password" | "apiKey" | "xApiKey";
  url: string;
  updatedAt: string;
};

type CredentialList = { credentials: CredentialSummary[] };
type ApiError = { error?: string };
type FormKind = CredentialSummary["kind"];

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, {
    ...init,
    headers: {
      ...(init?.body ? { "content-type": "application/json" } : {}),
      ...(init?.headers ?? {}),
    },
  });
  const payload = (await response.json().catch(() => ({}))) as T & ApiError;
  if (!response.ok) {
    throw new Error(payload.error || `HTTP ${response.status}`);
  }
  return payload;
}

function validateUrl(value: string): string | null {
  try {
    const url = new URL(value);
    if (url.protocol !== "https:") return "La URL debe usar HTTPS.";
    if (url.search || url.hash) return "La URL no puede incluir query ni fragmento.";
    if (url.username || url.password) return "La URL no puede incluir usuario o contraseña.";
    return null;
  } catch {
    return "Introduce una URL válida.";
  }
}

function formatUpdatedAt(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString("es-ES", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function SystemCredentials() {
  const [credentials, setCredentials] = useState<CredentialSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState("");
  const [system, setSystem] = useState("");
  const [kind, setKind] = useState<FormKind>("password");
  const [url, setUrl] = useState("");
  const [username, setUsername] = useState("");
  const [secret, setSecret] = useState("");
  const [saving, setSaving] = useState(false);
  const [checkId, setCheckId] = useState("");
  const [checkUrl, setCheckUrl] = useState("");
  const [checkConfirmUrl, setCheckConfirmUrl] = useState("");
  const [checking, setChecking] = useState(false);
  const [checkResult, setCheckResult] = useState<{ ok: boolean; status: number } | null>(null);
  const [deleteId, setDeleteId] = useState("");
  const [deleteName, setDeleteName] = useState("");
  const [deleteConfirmName, setDeleteConfirmName] = useState("");
  const [deleting, setDeleting] = useState(false);

  async function refresh() {
    setLoading(true);
    setError("");
    try {
      const result = await request<CredentialList>("/api/credentials");
      setCredentials(Array.isArray(result.credentials) ? result.credentials : []);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "No se pudieron cargar las credenciales.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void refresh();
  }, []);

  function clearSensitiveForm() {
    setUsername("");
    setSecret("");
  }

  function closeForm() {
    setFormOpen(false);
    setEditingId("");
    setSystem("");
    setKind("password");
    setUrl("");
    clearSensitiveForm();
  }

  function openNew() {
    setError("");
    setNotice("");
    setEditingId("");
    setSystem("");
    setKind("password");
    setUrl("");
    clearSensitiveForm();
    setFormOpen(true);
  }

  function openEdit(item: CredentialSummary) {
    setError("");
    setNotice("");
    setEditingId(item.id);
    setSystem(item.system);
    setKind(item.kind);
    setUrl(item.url);
    clearSensitiveForm();
    setFormOpen(true);
  }

  function changeKind(nextKind: FormKind) {
    setKind(nextKind);
    clearSensitiveForm();
  }

  async function saveCredential(event: FormEvent) {
    event.preventDefault();
    setError("");
    setNotice("");
    const replacing = Boolean(editingId);

    if (!system.trim()) {
      setError("Indica el nombre del sistema.");
      return;
    }
    const urlError = validateUrl(url.trim());
    if (urlError) {
      setError(urlError);
      return;
    }
    if (!secret) {
      setError("Indica el secreto nuevo.");
      return;
    }

    setSaving(true);
    try {
      const body: {
        id?: string;
        system: string;
        kind: FormKind;
        url: string;
        username?: string;
        secret: string;
      } = {
        ...(editingId ? { id: editingId } : {}),
        system: system.trim(),
        kind,
        url: url.trim(),
        secret,
      };
      if (kind === "password" && username.trim()) body.username = username.trim();

      await request<{ credential?: CredentialSummary }>("/api/credentials", {
        method: "POST",
        body: JSON.stringify(body),
      });
      closeForm();
      setNotice(replacing ? "Credencial reemplazada." : "Credencial creada.");
      await refresh();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "No se pudo guardar la credencial.");
    } finally {
      setSaving(false);
    }
  }

  function openCheck(item: CredentialSummary) {
    setError("");
    setNotice("");
    setCheckResult(null);
    setCheckId(item.id);
    setCheckUrl(item.url);
    setCheckConfirmUrl("");
  }

  function closeCheck() {
    setCheckId("");
    setCheckUrl("");
    setCheckConfirmUrl("");
    setCheckResult(null);
  }

  async function runCheck(event: FormEvent) {
    event.preventDefault();
    setError("");
    setNotice("");
    const item = credentials.find((credential) => credential.id === checkId);
    if (!item) {
      setError("La credencial ya no está disponible.");
      return;
    }
    if (checkConfirmUrl !== item.url) {
      setError("Confirma exactamente la URL mostrada para probar la credencial.");
      return;
    }
    const urlError = validateUrl(checkConfirmUrl);
    if (urlError) {
      setError(urlError);
      return;
    }

    setChecking(true);
    try {
      const result = await request<{ ok: boolean; status: number }>(
        `/api/credentials/${encodeURIComponent(checkId)}/check`,
        { method: "POST", body: JSON.stringify({ confirmUrl: checkConfirmUrl }) },
      );
      setCheckResult(result);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "No se pudo probar la credencial.");
    } finally {
      setChecking(false);
    }
  }

  function openDelete(item: CredentialSummary) {
    setError("");
    setNotice("");
    setDeleteId(item.id);
    setDeleteName(item.system);
    setDeleteConfirmName("");
  }

  function closeDelete() {
    setDeleteId("");
    setDeleteName("");
    setDeleteConfirmName("");
  }

  async function deleteCredential(event: FormEvent) {
    event.preventDefault();
    setError("");
    setNotice("");
    if (deleteConfirmName !== deleteName) {
      setError("Escribe exactamente el nombre del sistema para confirmar.");
      return;
    }

    setDeleting(true);
    try {
      await request<{ ok?: boolean }>(`/api/credentials/${encodeURIComponent(deleteId)}`, {
        method: "DELETE",
        body: JSON.stringify({ confirmName: deleteConfirmName }),
      });
      closeDelete();
      setNotice("Credencial eliminada.");
      await refresh();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "No se pudo eliminar la credencial.");
    } finally {
      setDeleting(false);
    }
  }

  return (
    <section className="system-credentials" aria-labelledby="system-credentials-title">
      <div className="sc-heading">
        <div>
          <span className="label">Runtime · seguridad</span>
          <h2 id="system-credentials-title">Credenciales de sistemas</h2>
        </div>
        <button type="button" className="primary" onClick={openNew}>Nueva credencial</button>
      </div>

      {(error || notice) && (
        <div className={error ? "sc-alert sc-error" : "sc-alert sc-success"} role="status" aria-live="polite">
          {error || notice}
        </div>
      )}

      <div className="sc-list" role="region" aria-label="Credenciales configuradas">
        {loading ? (
          <p className="muted">Cargando credenciales…</p>
        ) : credentials.length === 0 ? (
          <p className="muted">No hay credenciales configuradas.</p>
        ) : (
          <div className="sc-table">
            <div className="sc-row sc-table-head" aria-hidden="true">
              <span>Sistema</span><span>Tipo</span><span>URL</span><span>Actualizada</span><span>Acciones</span>
            </div>
            {credentials.map((item) => (
              <article className="sc-row" key={item.id}>
                <strong title={item.system}>{item.system}</strong>
                <span className="sc-kind">{item.kind === "password" ? "Contraseña" : item.kind === "xApiKey" ? "X-API-Key" : "Bearer"}</span>
                <span className="sc-url" title={item.url}>{item.url}</span>
                <time dateTime={item.updatedAt}>{formatUpdatedAt(item.updatedAt)}</time>
                <div className="sc-actions">
                  <button type="button" onClick={() => openCheck(item)}>Probar</button>
                  <button type="button" onClick={() => openEdit(item)}>Editar</button>
                  <button type="button" className="sc-danger" onClick={() => openDelete(item)}>Eliminar</button>
                </div>
              </article>
            ))}
          </div>
        )}
      </div>

      {formOpen && (
        <div className="sc-overlay" role="presentation">
          <section className="sc-dialog" role="dialog" aria-modal="true" aria-labelledby="sc-form-title">
            <div className="sc-dialog-heading">
              <h3 id="sc-form-title">{editingId ? "Reemplazar credencial" : "Nueva credencial"}</h3>
              <button type="button" aria-label="Cerrar" onClick={closeForm}>×</button>
            </div>
            {error && <p role="alert">{error}</p>}
            <form onSubmit={(event) => void saveCredential(event)}>
              <label>
                Sistema
                <input value={system} onChange={(event) => setSystem(event.target.value)} autoComplete="off" required />
              </label>
              <label>
                Tipo
                <select
                  value={kind}
                  onChange={(event) => changeKind(event.target.value as FormKind)}
                  aria-label="Tipo de credencial"
                >
                  <option value="password">Contraseña (Basic)</option>
                  <option value="apiKey">API key (Bearer)</option>
                  <option value="xApiKey">API key (X-API-Key)</option>
                </select>
              </label>
              <label>
                URL HTTPS
                <input
                  type="url"
                  value={url}
                  onChange={(event) => setUrl(event.target.value)}
                  placeholder="https://sistema.example.com"
                  autoComplete="off"
                  required
                />
              </label>
              {kind === "password" && (
                <label>
                  Usuario
                  <input
                    required value={username}
                    onChange={(event) => setUsername(event.target.value)}
                    autoComplete="off"
                  />
                </label>
              )}
              <label>
                Secreto nuevo
                <input
                  type="password"
                  value={secret}
                  onChange={(event) => setSecret(event.target.value)}
                  autoComplete="new-password"
                  required
                />
              </label>
              <p className="sc-hint">La aplicación cifra el usuario y el secreto en este equipo. Usa una URL pública sin datos sensibles. La prueba requiere HTTPS por el puerto 443.</p>
              <div className="sc-dialog-actions">
                <button type="button" onClick={closeForm}>Cancelar</button>
                <button type="submit" className="primary" disabled={saving}>
                  {saving ? "Guardando…" : "Guardar"}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}

      {checkId && (
        <div className="sc-overlay" role="presentation">
          <section className="sc-dialog sc-confirm" role="dialog" aria-modal="true" aria-labelledby="sc-check-title">
            <div className="sc-dialog-heading">
              <h3 id="sc-check-title">Confirmar prueba</h3>
              <button type="button" aria-label="Cerrar" onClick={closeCheck}>×</button>
            </div>
            {error && <p role="alert">{error}</p>}
            <form onSubmit={(event) => void runCheck(event)}>
              <p>Escribe exactamente la URL para realizar una petición HTTPS con la credencial seleccionada. No se siguen redirecciones.</p>
              <code className="sc-confirm-value">{checkUrl}</code>
              <label>
                Confirmar URL
                <input
                  value={checkConfirmUrl}
                  onChange={(event) => setCheckConfirmUrl(event.target.value)}
                  autoComplete="off"
                  required
                />
              </label>
              {checkResult && (
                <p className={checkResult.ok ? "sc-check-ok" : "sc-check-fail"} role="status">
                  Resultado: {checkResult.ok ? "correcto" : "fallido"} · HTTP {checkResult.status}
                </p>
              )}
              <div className="sc-dialog-actions">
                <button type="button" onClick={closeCheck}>Cancelar</button>
                <button type="submit" className="primary" disabled={checking}>
                  {checking ? "Probando…" : "Probar conexión"}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}

      {deleteId && (
        <div className="sc-overlay" role="presentation">
          <section className="sc-dialog sc-confirm" role="dialog" aria-modal="true" aria-labelledby="sc-delete-title">
            <div className="sc-dialog-heading">
              <h3 id="sc-delete-title">Eliminar credencial</h3>
              <button type="button" aria-label="Cerrar" onClick={closeDelete}>×</button>
            </div>
            {error && <p role="alert">{error}</p>}
            <form onSubmit={(event) => void deleteCredential(event)}>
              <p>Escribe exactamente el nombre del sistema: <strong>{deleteName}</strong></p>
              <label>
                Confirmación
                <input
                  value={deleteConfirmName}
                  onChange={(event) => setDeleteConfirmName(event.target.value)}
                  autoComplete="off"
                  required
                />
              </label>
              <div className="sc-dialog-actions">
                <button type="button" onClick={closeDelete}>Cancelar</button>
                <button type="submit" className="sc-danger sc-danger-solid" disabled={deleting}>
                  {deleting ? "Eliminando…" : "Eliminar"}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}
    </section>
  );
}
