export interface TextboxReference {
  readonly ref: string;
  readonly line: string;
}

export function findTextboxReference(snapshot: string, label: string): TextboxReference | undefined {
  const normalizedLabel = label.toLowerCase();
  for (const line of snapshot.split(/\r?\n/)) {
    const normalizedLine = line.toLowerCase();
    if (!normalizedLine.includes('textbox') || !normalizedLine.includes(normalizedLabel)) continue;
    const match = line.match(/\[ref=([^\]]+)\]/i);
    if (match) return { ref: match[1], line };
  }
  return undefined;
}

export function buildCredentialInjectionInstructions(pageId: string): string {
  return [
    `La página compartida es ${JSON.stringify(pageId)}. Usa exclusivamente read_page, type_in_page y screenshot_page con ese pageId.`,
    'Obtén un snapshot actualizado, usa las referencias accesibles actuales de los textboxes y escribe sin JavaScript ni submit.',
    'Después de escribir, obtén otro snapshot y toma una captura visual. Solo considera éxito si los valores aparecen también en la captura.',
  ].join('\n');
}
