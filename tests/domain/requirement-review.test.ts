import test from "node:test";
import assert from "node:assert/strict";
import { createRequirementReviewState, reduceRequirementReview } from "../../SDD_v4/packages/domain/src/requirement-review.ts";

const initial = () => createRequirementReviewState({ thread_id: "t1", project_id: "p1", draft_id: "d1", draft_version: 2, requirement_input: "Need a feature", reviewer_id: "reviewer" });

test("review queues a full batch, answers FIFO, and records doubt once", () => {
  let state = reduceRequirementReview(initial(), { type: "set_batch", questions: [
    { id: "q1", question: "First?", clarification: null, doubt_rounds: 0 },
    { id: "q2", question: "Second?", clarification: null, doubt_rounds: 0 },
  ] });
  state = reduceRequirementReview(state, { type: "doubt", question_id: "q1", text: "What means first?" });
  assert.equal(state.pending_questions[0].id, "q1");
  state = reduceRequirementReview(state, { type: "clarified", question_id: "q1", clarification: "Rephrased" });
  state = reduceRequirementReview(state, { type: "answer", question_id: "q1", text: "Yes" });
  assert.equal(state.pending_questions[0].id, "q2");
  assert.equal(state.qa_history[0].had_doubt, true);
  assert.equal(state.qa_history[0].doubt_rounds, 1);
});

test("rejects stale/empty actions and keeps functional approval separate", () => {
  let state = reduceRequirementReview(initial(), { type: "set_batch", questions: [], spec_ready: true, spec_draft: "Draft" });
  assert.throws(() => reduceRequirementReview(state, { type: "answer", question_id: "old", text: "ok" }), /stale/);
  assert.equal(state.functional_approved, false);
  state = reduceRequirementReview(state, { type: "approve_functional" });
  assert.equal(state.phase, "spec_ready");
  assert.equal(state.functional_approved, true);
});

test("requires positive draft version and unique question IDs", () => {
  assert.throws(() => createRequirementReviewState({ thread_id: "t", project_id: "p", draft_id: "d", draft_version: 0, requirement_input: "x", reviewer_id: "r" }));
  assert.throws(() => reduceRequirementReview(initial(), { type: "set_batch", questions: [
    { id: "q", question: "one", clarification: null, doubt_rounds: 0 }, { id: "q", question: "two", clarification: null, doubt_rounds: 0 },
  ] }), /unique IDs/);
});
