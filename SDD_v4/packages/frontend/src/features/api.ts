export type ApiError = {
  error?: string;
  message?: string;
  validation?: { errors?: string[]; warnings?: string[] };
};

export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, {
    ...init,
    headers: { "content-type": "application/json", ...(init?.headers ?? {}) },
  });
  const payload = await response.json() as T & ApiError;
  if (!response.ok) {
    const validation = payload.validation;
    throw new Error(
      validation?.errors?.join(" ")
      ?? payload.message
      ?? payload.error
      ?? `HTTP ${response.status}`,
    );
  }
  return payload;
}
