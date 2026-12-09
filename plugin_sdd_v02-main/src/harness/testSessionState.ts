export type TestSessionStatus = 'idle' | 'running' | 'completed' | 'error';

export interface TestSessionState {
  iteration: number;
  names: string[];
  status: TestSessionStatus;
}

export function createInitialState(): TestSessionState {
  return {
    iteration: 0,
    names: [],
    status: 'idle',
  };
}

export function buildNamesSummary(names: readonly string[]): string {
  if (!names.length) {
    return 'Todavía no hay nombres guardados.';
  }

  const numbered = names.map((name, index) => `${index + 1}. ${name}`).join('\n');
  return `Los nombres guardados son:\n\n${numbered}`;
}

export function normalizeName(value: string): string {
  const cleaned = value
    .replace(/\r?\n/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned) {
    return '';
  }

  const trimmed = cleaned.replace(/^[^A-Za-zÀ-ÖØ-öø-ÿ]+|[^A-Za-zÀ-ÖØ-öø-ÿ]+$/g, '');
  return trimmed.trim();
}
