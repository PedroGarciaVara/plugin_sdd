import type { Increment } from "./types.js";
import { useDraftReview } from "./use-draft-review.js";

export function DraftReview({
  projectId,
  draft,
}: {
  projectId: string;
  draft: Increment;
}) {
  const { review, busy, message, text, setText, submit } =
    useDraftReview(projectId, draft);
  return (
    <section aria-label="Revisión del borrador">
      {message && <p role="alert">{message}</p>}
      {!review && (
        <button
          type="button"
          disabled={busy || !draft.text.trim()}
          onClick={() => void submit()}
        >
          Revisar borrador
        </button>
      )}
      {review?.interrupt && (
        <>
          <p>
            {review.state.qa_history.length} respondidas ·{" "}
            {review.state.pending_questions.length} en este lote
          </p>
          <p><strong>{review.interrupt.question}</strong></p>
          {review.interrupt.clarification && <p>{review.interrupt.clarification}</p>}
          <label>
            Respuesta o duda
            <textarea value={text} onChange={(event) => setText(event.target.value)} />
          </label>
          <button
            type="button"
            disabled={busy || !text.trim()}
            onClick={() => void submit("answer")}
          >
            Responder
          </button>
          <button
            type="button"
            disabled={
              busy
              || !text.trim()
              || review.interrupt.doubt_rounds >= review.state.max_doubt_rounds
            }
            onClick={() => void submit("doubt")}
          >
            Consultar duda
          </button>
          {review.interrupt.doubt_rounds >= review.state.max_doubt_rounds && (
            <p>Se alcanzó el límite de aclaraciones.</p>
          )}
          <button
            type="button"
            disabled={busy || !text.trim()}
            onClick={() => void submit("not_applicable")}
          >
            Justificar que no aplica
          </button>
        </>
      )}
      {review?.state.phase === "functional_approval" && (
        <>
          {review.state.coverage_notes.map((note) => <p key={note}>{note}</p>)}
          <button
            type="button"
            disabled={busy || !review.state.spec_ready}
            onClick={() => void submit("approve_functional")}
          >
            Validar cobertura funcional
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void submit("reject_functional")}
          >
            Devolver a revisión
          </button>
        </>
      )}
      {review?.state.phase === "review"
        && review.state.review_round >= review.state.max_review_rounds
        && <p role="status">La revisión quedó pendiente al alcanzar el límite de rondas.</p>}
      {review?.state.functional_approved && <p>Cobertura funcional validada.</p>}
      {review?.state.functional_approved && !review.state.cycle && (
        <button
          type="button"
          disabled={busy}
          onClick={() => void submit("begin_technical")}
        >
          Iniciar revisión técnica
        </button>
      )}
      {review?.state.cycle === "technical" && review.state.spec_ready && (
        <>
          <p>Revisión técnica completada.</p>
          {review.state.coverage_notes.map((note) => <p key={note}>{note}</p>)}
        </>
      )}
    </section>
  );
}
