export type McpEnvelope = {
  ok?: boolean;
  project_id?: string;
  change_id?: string;
  current_version?: number;
  error_code?: string | null;
  message?: string;
  artifacts?: Array<{ artifact_id?: string; artifact_type?: string; current_version?: number }>;
  metadata?: Record<string, unknown>;
};

export function artifactId(envelope: McpEnvelope, type: string): string {
  const id = envelope.artifacts?.find((artifact) =>
    !type || artifact.artifact_type === type
  )?.artifact_id ?? envelope.artifacts?.[0]?.artifact_id;
  if (!id) throw new Error(`MCP-SDD no devolvió el ID canónico del ${type || "artefacto"}.`);
  return id;
}

export function collection(
  envelope: McpEnvelope,
  key: string,
): Array<Record<string, unknown>> {
  const metadata = envelope.metadata?.[key];
  const direct = (envelope as Record<string, unknown>)[key];
  const value = Array.isArray(metadata) ? metadata : Array.isArray(direct) ? direct : [];
  return value.filter((item): item is Record<string, unknown> =>
    Boolean(item) && typeof item === "object"
  );
}

export function textId(row: Record<string, unknown>, keys: string[]): string | null {
  for (const key of keys) {
    const value = row[key];
    if (typeof value === "string" && value.length > 0) return value;
  }
  return null;
}
