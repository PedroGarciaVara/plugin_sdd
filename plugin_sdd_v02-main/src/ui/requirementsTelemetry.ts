export interface RequirementsLogSink {
  appendLine(value: string): void;
}

type LogValue = string | number | boolean | undefined;

const ALLOWED_FIELDS = new Set([
  'correlation_id', 'operation', 'artifact_type', 'tool_name', 'family',
  'status', 'elapsed_ms', 'count', 'diagnostics_count', 'error_code',
]);

export function logRequirementsEvent(
  output: RequirementsLogSink | undefined,
  event: string,
  details: Readonly<Record<string, LogValue>> = {},
): void {
  if (!output) return;
  const record: Record<string, LogValue> = { event };
  for (const [key, value] of Object.entries(details)) {
    if (!ALLOWED_FIELDS.has(key) || value === undefined) continue;
    if (key === 'correlation_id' && typeof value === 'string' && !/^[A-Za-z0-9._:-]{1,128}$/.test(value)) continue;
    record[key] = typeof value === 'string'
      ? value.replace(/[\r\n\x00-\x1f\x7f]/g, '').slice(0, 160)
      : value;
  }
  output.appendLine(`[REQ-05] ${JSON.stringify(record)}`);
}