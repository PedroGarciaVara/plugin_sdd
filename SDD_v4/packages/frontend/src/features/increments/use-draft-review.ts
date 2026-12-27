import { useEffect, useState } from "react";
import { reviewService } from "./increment-service.js";
import type { Increment, ReviewAction, ReviewResponse } from "./types.js";

export function useDraftReview(projectId: string, draft: Increment) {
  const [review, setReview] = useState<ReviewResponse | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [text, setText] = useState("");
  const storageKey = `sdd:review:${projectId}:${draft.id}:${draft.revision}`;

  useEffect(() => {
    const thread = localStorage.getItem(storageKey);
    if (!thread) return;
    let active = true;
    void reviewService.load(projectId, thread)
      .then((value) => {
        if (active) setReview(value);
      })
      .catch(() => {
        if (active) localStorage.removeItem(storageKey);
      });
    return () => {
      active = false;
    };
  }, [storageKey, projectId]);

  async function submit(action?: ReviewAction) {
    setBusy(true);
    setMessage("");
    try {
      const next = await reviewService.submit(projectId, draft, review, action, text);
      setReview(next);
      setText("");
      localStorage.setItem(storageKey, next.threadId);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "La revisión no está disponible.");
    } finally {
      setBusy(false);
    }
  }

  return { review, busy, message, text, setText, submit };
}
