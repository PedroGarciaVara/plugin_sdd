import type {
  Increment,
  ReviewAction,
  ReviewResponse,
  ScopeAnalysis,
} from "./types.js";

type IncrementError = { error: string };

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, {
    ...init,
    headers: {
      "content-type": "application/json",
      ...(init?.headers ?? {}),
    },
  });
  const payload = await response.json() as T & IncrementError;
  if (!response.ok) throw new Error(payload.error ?? `HTTP ${response.status}`);
  return payload;
}

export function incrementService(projectId: string) {
  const baseUrl = `/api/projects/${encodeURIComponent(projectId)}/increments`;
  const json = (body: unknown): RequestInit => ({
    method: "POST",
    body: JSON.stringify(body),
  });
  return {
    list: () => request<{ increments: Increment[] }>(baseUrl),
    create: (body: {
      parentId: string | null;
      title: string;
      text: string;
      criteria: string;
    }) => request<{ increment: Increment }>(baseUrl, json(body)),
    update: (id: string, body: {
      revision: number;
      title: string;
      text: string;
      criteria: string;
    }) => request<{ increment: Increment }>(
      `${baseUrl}/${encodeURIComponent(id)}`,
      { ...json(body), method: "PUT" },
    ),
    enrich: (id: string, revision: number) =>
      request<{ proposal: { text: string; criteria: string } }>(
        `${baseUrl}/${encodeURIComponent(id)}/enrich`,
        json({ revision }),
      ),
    analyzeScope: (id: string, revision: number) =>
      request<{ analysis: ScopeAnalysis; revision: number }>(
        `${baseUrl}/${encodeURIComponent(id)}/analyze-scope`,
        json({ revision }),
      ),
    history: (id: string) =>
      request<{ history: Increment[] }>(`${baseUrl}/${encodeURIComponent(id)}/history`),
    dismiss: (id: string, revision: number) =>
      request<{ increment: Increment }>(
        `${baseUrl}/${encodeURIComponent(id)}/dismiss`,
        json({ revision }),
      ),
    publish: (id: string, revision: number) =>
      request<{ increment: Increment }>(
        `${baseUrl}/${encodeURIComponent(id)}/publish`,
        json({ revision }),
      ),
  };
}

export const reviewService = {
  load(projectId: string, threadId: string) {
    return request<ReviewResponse>(
      `/api/requirements/review/${encodeURIComponent(threadId)}?projectId=${encodeURIComponent(projectId)}`,
    );
  },
  submit(
    projectId: string,
    draft: Increment,
    review: ReviewResponse | null,
    action: ReviewAction | undefined,
    text: string,
  ) {
    const body = action && review
      ? {
          projectId,
          action,
          questionId: review.interrupt?.id,
          text,
        }
      : {
          projectId,
          draftId: draft.id,
          draftVersion: draft.revision,
          requirementInput: draft.text,
        };
    const path = action && review
      ? `/api/requirements/review/${encodeURIComponent(review.threadId)}/resume`
      : "/api/requirements/review";
    return request<ReviewResponse>(path, {
      method: "POST",
      body: JSON.stringify(body),
    });
  },
};
