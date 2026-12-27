/** Serializable state and deterministic actions for the incremental requirement review. */
export type RequirementQuestion = {
  id: string;
  question: string;
  clarification: string | null;
  doubt_rounds: number;
};

export type RequirementAnswer = {
  question_id: string;
  question: string;
  text: string;
  had_doubt: boolean;
  doubt_rounds: number;
  disposition?: "not_applicable";
};

export type RequirementReviewState = {
  schema_version: 1;
  thread_id: string;
  project_id: string;
  draft_id: string;
  draft_version: number;
  requirement_input: string;
  phase: "review" | "awaiting_answer" | "clarify" | "functional_approval" | "spec_ready";
  reviewer_id: string;
  coverage_notes: string[];
  qa_history: RequirementAnswer[];
  pending_questions: RequirementQuestion[];
  mode: "review" | "clarify";
  active_doubt: string | null;
  review_round: number;
  max_review_rounds: number;
  max_doubt_rounds: number;
  spec_ready: boolean;
  spec_draft: string | null;
  functional_approved: boolean;
  cycle?: "technical";
  functional_agreement?: { draft_version: number; actor: "local-user"; coverage: string[] };
};

export type RequirementReviewAction =
  | { type: "set_batch"; questions: RequirementQuestion[]; coverage_notes?: string[]; spec_ready?: boolean; spec_draft?: string | null }
  | { type: "answer"; question_id: string; text: string }
  | { type: "not_applicable"; question_id: string; text: string }
  | { type: "doubt"; question_id: string; text: string }
  | { type: "clarified"; question_id: string; clarification: string }
  | { type: "begin_technical" }
  | { type: "approve_functional" }
  | { type: "reject_functional" };

export function createRequirementReviewState(input: Pick<RequirementReviewState,
  "thread_id" | "project_id" | "draft_id" | "draft_version" | "requirement_input" | "reviewer_id"> &
  Partial<Pick<RequirementReviewState, "max_review_rounds" | "max_doubt_rounds">>): RequirementReviewState {
  if (!input.thread_id || !input.project_id || !input.draft_id || !input.reviewer_id) throw new Error("Review identifiers are required.");
  if (!Number.isInteger(input.draft_version) || input.draft_version < 1) throw new Error("draft_version must be a positive integer.");
  return { schema_version: 1, ...input, phase: "review", coverage_notes: [], qa_history: [], pending_questions: [],
    mode: "review", active_doubt: null, review_round: 0, max_review_rounds: input.max_review_rounds ?? 5,
    max_doubt_rounds: input.max_doubt_rounds ?? 3, spec_ready: false, spec_draft: null, functional_approved: false };
}

export function reduceRequirementReview(state: RequirementReviewState, action: RequirementReviewAction): RequirementReviewState {
  const head = state.pending_questions[0];
  const requireHead = (id: string) => {
    if (!head || head.id !== id) throw new Error("Question is stale or is not the active question.");
    return head;
  };
  switch (action.type) {
    case "set_batch": {
      if (state.phase !== "review" || state.pending_questions.length || state.mode === "clarify") throw new Error("Cannot replace a non-empty or unresolved question queue.");
      if (state.review_round >= state.max_review_rounds) return { ...state, spec_ready: false, phase: "review" };
      const ids = new Set<string>();
      for (const q of action.questions) {
        if (!q.id || !q.question.trim() || ids.has(q.id)) throw new Error("Questions need unique IDs and non-empty text.");
        ids.add(q.id);
      }
      return { ...state, pending_questions: action.questions.map(q => ({ ...q })), coverage_notes: action.coverage_notes ?? state.coverage_notes,
        spec_ready: !action.questions.length && action.spec_ready === true, spec_draft: action.spec_draft ?? state.spec_draft,
        review_round: state.review_round + 1, phase: action.questions.length ? "awaiting_answer" : state.cycle === "technical" ? "spec_ready" : "functional_approval" };
    }
    case "not_applicable":
    case "answer": {
      const q = requireHead(action.question_id);
      if (!action.text.trim()) throw new Error("Answer cannot be empty.");
      return { ...state, qa_history: [...state.qa_history, { question_id: q.id, question: q.question, text: action.text.trim(), had_doubt: q.doubt_rounds > 0, doubt_rounds: q.doubt_rounds, ...(action.type === "not_applicable" ? { disposition: "not_applicable" as const } : {}) }],
        pending_questions: state.pending_questions.slice(1), phase: state.pending_questions.length > 1 ? "awaiting_answer" : "review", mode: "review", active_doubt: null };
    }
    case "doubt": {
      const q = requireHead(action.question_id);
      if (!action.text.trim()) throw new Error("Doubt cannot be empty.");
      if (q.doubt_rounds >= state.max_doubt_rounds) throw new Error("Maximum clarification rounds reached.");
      return { ...state, pending_questions: [{ ...q, doubt_rounds: q.doubt_rounds + 1 }, ...state.pending_questions.slice(1)],
        phase: "clarify", mode: "clarify", active_doubt: action.text.trim() };
    }
    case "clarified": {
      const q = requireHead(action.question_id);
      if (state.mode !== "clarify" || !action.clarification.trim()) throw new Error("No active doubt or clarification is empty.");
      return { ...state, pending_questions: [{ ...q, clarification: action.clarification.trim() }, ...state.pending_questions.slice(1)], phase: "awaiting_answer", mode: "review", active_doubt: null };
    }
    case "begin_technical":
      if (state.cycle || !state.functional_approved || !state.functional_agreement) throw new Error("Falta acuerdo funcional vigente.");
      return { ...state, cycle: "technical", phase: "review", review_round: 0, spec_ready: false, coverage_notes: [] };
    case "approve_functional":
      if (state.phase !== "functional_approval" || !state.spec_ready || state.pending_questions.length) throw new Error("Requirement is not ready for functional approval.");
      return { ...state, functional_approved: true, phase: "spec_ready", functional_agreement: { draft_version: state.draft_version, actor: "local-user", coverage: [...state.coverage_notes] } };
    case "reject_functional":
      if (state.phase !== "functional_approval") throw new Error("No hay acuerdo funcional pendiente de decisión.");
      const { functional_agreement: _agreement, cycle: _cycle, ...draft } = state;
      return { ...draft, functional_approved: false, phase: "review", spec_ready: false, spec_draft: null };
  }
}
