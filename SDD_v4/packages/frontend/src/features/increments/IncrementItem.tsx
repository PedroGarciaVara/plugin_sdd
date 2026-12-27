import { DraftReview } from "./DraftReview.js";
import { EditIncrementForm } from "./IncrementForms.js";
import type { IncrementPanelController } from "./use-increment-panel.js";
import { scopeClassificationLabels, sourceLabels, statusLabels, type Increment } from "./types.js";

export function IncrementItem({
  increment,
  controller,
}: {
  increment: Increment;
  controller: IncrementPanelController;
}) {
  const { state, projectId, parentId } = controller;
  const editing = state.edit?.id === increment.id;
  return (
    <article className="increment-item">
      <header className="increment-item-header">
        <div>
          <strong>{increment.title || "Borrador sin título"}</strong>
          <div className="increment-meta">
            <span>{sourceLabels[increment.source]}</span>
            <span className={`increment-status ${increment.status}`}>
              {statusLabels[increment.status]}
            </span>
            <span>rev. {increment.revision}</span>
            {increment.parentId && (
              <span title={increment.parentId}>
                {increment.parentId === parentId
                  ? "Vinculado al requisito activo"
                  : "Vinculado a otro requisito"}
              </span>
            )}
          </div>
        </div>
        <button
          type="button"
          onClick={() => controller.beginEdit(increment)}
          disabled={increment.status !== "draft" || !!state.enriching || !!state.edit}
        >
          Editar
        </button>
      </header>

      {increment.text && <p className="increment-text">{increment.text}</p>}
      {increment.criteria && (
        <p className="increment-criteria">
          <strong>Criterios:</strong> {increment.criteria}
        </p>
      )}

      {state.scopeAnalysis?.id === increment.id && state.scopeAnalysis.revision === increment.revision && (
        <section className="increment-scope-analysis" aria-label="Análisis de alcance">
          <strong>{scopeClassificationLabels[state.scopeAnalysis.analysis.classification]}</strong>
          <span>Compatibilidad: {state.scopeAnalysis.analysis.compatibility}</span>
          <p>{state.scopeAnalysis.analysis.summary}</p>
          {state.scopeAnalysis.analysis.targetRequirementId && (
            <p>Requisito relacionado: {state.scopeAnalysis.analysis.targetRequirementId}</p>
          )}
          {state.scopeAnalysis.analysis.relations.map((relation) => (
            <p key={`${relation.requirementId}-${relation.relation}`}>
              {relation.requirementId}: {relation.relation} · {relation.explanation}
            </p>
          ))}
          {state.scopeAnalysis.analysis.questions.map((question) => <p key={question}>Pendiente: {question}</p>)}
        </section>
      )}

      {increment.status === "draft" && !editing && (
        <DraftReview
          key={`${projectId}:${increment.id}:${increment.revision}`}
          projectId={projectId}
          draft={increment}
        />
      )}
      <div className="increment-actions">
        <button type="button" onClick={() => void controller.showHistory(increment.id)}>
          {state.historyId === increment.id ? "Cerrar historial" : "Historial"}
        </button>
        {increment.status === "draft" && (
          <>
            <button
              type="button"
              disabled={state.analyzing === increment.id || state.saving}
              onClick={() => void controller.analyzeScope(increment)}
            >
              {state.analyzing === increment.id ? "Analizando compatibilidad…" : "Analizar alcance y conflictos"}
            </button>
            <button
              type="button"
              disabled={!!state.enriching || !!state.edit || state.saving}
              onClick={() => void controller.enrich(increment)}
            >
              {state.enriching === increment.id ? "Preparando propuesta…" : "Enriquecer con IA"}
            </button>
            <button
              type="button"
              disabled={
                editing
                || state.saving
                || state.enriching === increment.id
              }
              onClick={() => void controller.publish(increment)}
            >
              Publicar como nuevo requisito
            </button>
            {state.confirmDismissId === increment.id ? (
              <>
                <button
                  type="button"
                  className="reject"
                  onClick={() => void controller.dismiss(increment)}
                >
                  Confirmar descarte
                </button>
                <button
                  type="button"
                  onClick={() => controller.setConfirmDismiss(null)}
                >
                  Cancelar
                </button>
              </>
            ) : (
              <button
                type="button"
                className="reject"
                disabled={state.enriching === increment.id}
                onClick={() => controller.setConfirmDismiss(increment.id)}
              >
                Descartar
              </button>
            )}
          </>
        )}
      </div>

      {editing && state.edit && (
        <EditIncrementForm
          value={state.edit}
          saving={state.saving}
          onChange={controller.updateEdit}
          onSubmit={controller.saveEdit}
          onCancel={controller.closeEdit}
        />
      )}

      {state.historyId === increment.id && (
        <div className="increment-history">
          {state.history.map((revision) => (
            <div key={`${revision.id}-${revision.revision}`}>
              <strong>Revisión {revision.revision}</strong>
              <span>{revision.updatedAt}</span>
              <p>{revision.title} · {statusLabels[revision.status]}</p>
              <p className="increment-text">{revision.text}</p>
              <p className="increment-criteria">{revision.criteria}</p>
            </div>
          ))}
          {state.history.length === 0 && (
            <p className="increment-muted">Sin revisiones disponibles.</p>
          )}
        </div>
      )}
    </article>
  );
}
