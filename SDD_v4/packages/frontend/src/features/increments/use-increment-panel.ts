import { useEffect, useMemo, useReducer } from "react";
import type { FormEvent } from "react";
import { incrementService } from "./increment-service.js";
import {
  incrementPanelReducer,
  initialIncrementPanelState,
} from "./increment-panel-state.js";
import type { IncrementPanelProps } from "./types.js";

export function useIncrementPanel({
  projectId,
  parentId,
  onPublished,
  refreshKey,
}: IncrementPanelProps) {
  const [state, dispatch] = useReducer(
    incrementPanelReducer,
    initialIncrementPanelState,
  );
  const api = useMemo(() => incrementService(projectId), [projectId]);
  const patch = (value: Partial<typeof state>) =>
    dispatch({ type: "patch", patch: value });
  const message = (caught: unknown, fallback: string) =>
    caught instanceof Error ? caught.message : fallback;

  useEffect(() => {
    if (!projectId) return;
    let active = true;
    patch({ loading: true, error: "" });
    void api.list()
      .then((result) => {
        if (active) patch({ increments: result.increments });
      })
      .catch((caught) => {
        if (active) patch({ error: message(caught, "Error al cargar incrementos") });
      })
      .finally(() => {
        if (active) patch({ loading: false });
      });
    return () => {
      active = false;
    };
  }, [api, projectId, refreshKey]);

  async function create(event: FormEvent) {
    event.preventDefault();
    if (!state.creating) return;
    patch({ saving: true, error: "" });
    try {
      const result = await api.create(state.creating);
      dispatch({ type: "insert", increment: result.increment });
      patch({ creating: null });
    } catch (caught) {
      patch({ error: message(caught, "Error al crear el borrador") });
    } finally {
      patch({ saving: false });
    }
  }

  async function enrich(item: typeof state.increments[number]) {
    patch({ enriching: item.id, error: "" });
    try {
      const { proposal } = await api.enrich(item.id, item.revision);
      patch({ edit: {
        id: item.id,
        revision: item.revision,
        title: item.title,
        ...proposal,
      } });
    } catch (caught) {
      patch({ error: message(caught, "Error al preparar la propuesta") });
    } finally {
      patch({ enriching: null });
    }
  }

  async function saveEdit(event: FormEvent) {
    event.preventDefault();
    if (!state.edit) return;
    patch({ saving: true, error: "" });
    try {
      const { increment } = await api.update(state.edit.id, state.edit);
      dispatch({ type: "replace", increment });
      patch({ edit: null, historyId: null });
    } catch (caught) {
      patch({ error: message(caught, "Error al guardar") });
    } finally {
      patch({ saving: false });
    }
  }

  async function showHistory(id: string) {
    if (state.historyId === id) {
      patch({ historyId: null, history: [] });
      return;
    }
    patch({ historyId: id, history: [], error: "" });
    try {
      patch({ history: (await api.history(id)).history });
    } catch (caught) {
      patch({ error: message(caught, "Error al cargar el historial") });
    }
  }

  async function dismiss(item: typeof state.increments[number]) {
    patch({ error: "" });
    try {
      const { increment } = await api.dismiss(item.id, item.revision);
      dispatch({ type: "replace", increment });
      patch({
        confirmDismissId: null,
        ...(state.edit?.id === item.id ? { edit: null } : {}),
      });
    } catch (caught) {
      patch({ error: message(caught, "Error al descartar") });
    }
  }

  async function publish(item: typeof state.increments[number]) {
    patch({ error: "" });
    try {
      const { increment } = await api.publish(item.id, item.revision);
      dispatch({ type: "replace", increment });
      patch({ ...(state.edit?.id === item.id ? { edit: null } : {}) });
      if (increment.requirementId) onPublished(increment.requirementId);
    } catch (caught) {
      patch({ error: message(caught, "Error al publicar") });
    }
  }

  async function analyzeScope(item: typeof state.increments[number]) {
    patch({ analyzing: item.id, scopeAnalysis: null, error: "" });
    try {
      const result = await api.analyzeScope(item.id, item.revision);
      if (result.revision !== item.revision) throw new Error("El borrador cambió durante el análisis. Vuelve a analizarlo.");
      patch({ scopeAnalysis: { id: item.id, revision: item.revision, analysis: result.analysis } });
    } catch (caught) {
      patch({ error: message(caught, "No se pudo analizar el alcance") });
    } finally {
      patch({ analyzing: null });
    }
  }

  return {
    state,
    projectId,
    parentId,
    beginCreate: (linked: boolean) =>
      dispatch({ type: "begin-create", parentId: linked ? parentId : null }),
    updateCreate: (patchValue: Partial<NonNullable<typeof state.creating>>) =>
      dispatch({ type: "update-create", patch: patchValue }),
    cancelCreate: () => patch({ creating: null }),
    beginEdit: (increment: typeof state.increments[number]) =>
      dispatch({ type: "begin-edit", increment }),
    updateEdit: (patchValue: Partial<NonNullable<typeof state.edit>>) =>
      dispatch({ type: "update-edit", patch: patchValue }),
    closeEdit: () => patch({ edit: null }),
    setOpen: (open: boolean) => patch({ open }),
    toggleClosed: () => patch({ showClosed: !state.showClosed }),
    setConfirmDismiss: (id: string | null) => patch({ confirmDismissId: id }),
    create,
    enrich,
    saveEdit,
    showHistory,
    dismiss,
    publish,
    analyzeScope,
  };
}

export type IncrementPanelController = ReturnType<typeof useIncrementPanel>;
