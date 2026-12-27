import type { FormEvent } from "react";
import type { CreateState, EditState } from "./types.js";

export function CreateIncrementForm({
  value,
  saving,
  onChange,
  onSubmit,
  onCancel,
}: {
  value: CreateState;
  saving: boolean;
  onChange(patch: Partial<CreateState>): void;
  onSubmit(event: FormEvent): void;
  onCancel(): void;
}) {
  return (
    <form className="increment-form" onSubmit={onSubmit}>
      <strong>
        {value.parentId
          ? "Nuevo borrador vinculado"
          : "Nuevo borrador independiente"}
      </strong>
      <label>
        Título
        <input
          value={value.title}
          onChange={(event) => onChange({ title: event.target.value })}
          required
        />
      </label>
      <label>
        Texto
        <textarea
          value={value.text}
          onChange={(event) => onChange({ text: event.target.value })}
        />
      </label>
      <label>
        Criterios
        <textarea
          value={value.criteria}
          onChange={(event) => onChange({ criteria: event.target.value })}
        />
      </label>
      <div className="increment-actions">
        <button type="submit" className="primary" disabled={saving}>
          Crear borrador
        </button>
        <button type="button" onClick={onCancel} disabled={saving}>
          Cancelar
        </button>
      </div>
    </form>
  );
}

export function EditIncrementForm({
  value,
  saving,
  onChange,
  onSubmit,
  onCancel,
}: {
  value: EditState;
  saving: boolean;
  onChange(patch: Partial<EditState>): void;
  onSubmit(event: FormEvent): void;
  onCancel(): void;
}) {
  return (
    <form className="increment-form" onSubmit={onSubmit}>
      <p>Revisa los cambios. La versión anterior se conserva al guardar.</p>
      <label>
        Título
        <input
          value={value.title}
          onChange={(event) => onChange({ title: event.target.value })}
          required
        />
      </label>
      <label>
        Texto
        <textarea
          aria-label="Texto"
          rows={8}
          value={value.text}
          onChange={(event) => onChange({ text: event.target.value })}
        />
      </label>
      <label>
        Criterios
        <textarea
          aria-label="Criterios"
          rows={5}
          value={value.criteria}
          onChange={(event) => onChange({ criteria: event.target.value })}
        />
      </label>
      <div className="increment-actions">
        <button type="submit" className="primary" disabled={saving}>
          Guardar revisión
        </button>
        <button type="button" onClick={onCancel} disabled={saving}>
          Cerrar
        </button>
      </div>
    </form>
  );
}
