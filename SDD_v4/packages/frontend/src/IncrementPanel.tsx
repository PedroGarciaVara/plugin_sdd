import "./increment-panel.css";
import { CreateIncrementForm } from "./features/increments/IncrementForms.js";
import { IncrementItem } from "./features/increments/IncrementItem.js";
import { useIncrementPanel } from "./features/increments/use-increment-panel.js";
import type { IncrementPanelProps } from "./features/increments/types.js";

export type {
  Increment,
  IncrementPanelProps,
} from "./features/increments/types.js";

export function IncrementPanel(props: IncrementPanelProps) {
  const controller = useIncrementPanel(props);
  const { state } = controller;
  const draftCount = state.increments.filter((item) => item.status === "draft").length;
  const visible = state.increments.filter(
    (item) => state.showClosed || item.status === "draft",
  );
  const aiCount = visible.filter(
    (item) => item.source === "implementation" || item.source === "testing",
  ).length;

  return (
    <details
      className="increment-panel"
      open={state.open}
      onToggle={(event) => controller.setOpen(event.currentTarget.open)}
    >
      <summary>
        <span>Redacción incremental</span>
        <span className="increment-counters">
          <span>{draftCount} {draftCount === 1 ? "borrador" : "borradores"}</span>
          <span>{aiCount} {aiCount === 1 ? "hallazgo de IA" : "hallazgos de IA"}</span>
        </span>
      </summary>

      <div className="increment-panel-body">
        {state.error && <div className="increment-error" role="alert">{state.error}</div>}
        <div className="increment-actions">
          {draftCount < state.increments.length && (
            <button type="button" onClick={controller.toggleClosed}>
              {state.showClosed ? "Solo borradores" : "Ver publicados y descartados"}
            </button>
          )}
          <button type="button" onClick={() => controller.beginCreate(false)}>
            Añadir desde cero
          </button>
          <button
            type="button"
            className="primary"
            onClick={() => controller.beginCreate(true)}
            disabled={!props.parentId}
          >
            Vincular al requisito activo
          </button>
        </div>

        {state.creating && (
          <CreateIncrementForm
            value={state.creating}
            saving={state.saving}
            onChange={controller.updateCreate}
            onSubmit={controller.create}
            onCancel={controller.cancelCreate}
          />
        )}
        {state.loading && <p className="increment-muted">Cargando incrementos...</p>}
        <div className="increment-list">
          {visible.map((increment) => (
            <IncrementItem
              key={increment.id}
              increment={increment}
              controller={controller}
            />
          ))}
          {!state.loading && visible.length === 0 && (
            <p className="increment-muted">No hay borradores pendientes.</p>
          )}
        </div>
      </div>
    </details>
  );
}
