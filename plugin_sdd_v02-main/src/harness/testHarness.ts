import * as vscode from 'vscode';
import { generateTextFromModel } from '../copilot/copilotModelAdapter';
import { buildNamesSummary, createInitialState, normalizeName, type TestSessionState } from './testSessionState';

export class TestHarness {
  private readonly states = new Map<string, TestSessionState>();

  public getState(sessionId: string): TestSessionState {
    const current = this.states.get(sessionId);
    if (current) {
      return current;
    }

    const initial = createInitialState();
    this.states.set(sessionId, initial);
    return initial;
  }

  public setState(sessionId: string, state: TestSessionState): void {
    this.states.set(sessionId, state);
  }

  public clearState(sessionId: string): void {
    this.states.delete(sessionId);
  }

  public startSession(sessionId: string): TestSessionState {
    const state: TestSessionState = {
      iteration: 0,
      names: [],
      status: 'running',
    };

    this.setState(sessionId, state);
    return state;
  }

  public async runThreeIterations(
    sessionId: string,
    model: vscode.LanguageModelChat,
    token: vscode.CancellationToken,
    logger: (message: string) => void,
  ): Promise<string> {
    let state: TestSessionState = {
      iteration: 0,
      names: [],
      status: 'running',
    };

    this.setState(sessionId, state);
    logger('[SDD] Test started');

    for (let iteration = 1; iteration <= 3; iteration++) {
      logger(`[SDD] Iteration ${iteration} started`);

      const prompt = this.buildPromptForIteration(state.names, iteration);
      const rawResponse = await generateTextFromModel(model, prompt, token);
      const value = normalizeName(rawResponse);

      if (!value) {
        state = {
          ...state,
          status: 'error',
        };
        this.setState(sessionId, state);
        logger(`[SDD] Iteration ${iteration} failed: empty response`);
        return 'La respuesta del modelo estaba vacía. El test se ha detenido.';
      }

      if (state.names.includes(value)) {
        state = {
          ...state,
          status: 'error',
        };
        this.setState(sessionId, state);
        logger(`[SDD] Iteration ${iteration} failed: duplicate name ${value}`);
        return `El modelo devolvió un nombre duplicado: ${value}.`;
      }

      state = {
        ...state,
        iteration,
        names: [...state.names, value],
        status: 'running',
      };
      this.setState(sessionId, state);

      logger(`[SDD] Iteration ${iteration} response: ${value}`);
      logger(`Iteración ${iteration} completada.\nNombre: ${value}`);
    }

    state = {
      ...state,
      iteration: 3,
      status: 'completed',
    };
    this.setState(sessionId, state);
    logger('[SDD] Test completed');
    logger('Test completado.\nPuedes realizar otra pregunta.');

    return `SDD Harness iniciado.\n\nIteración 1 completada.\nNombre: ${state.names[0]}\n\nIteración 2 completada.\nNombre: ${state.names[1]}\n\nIteración 3 completada.\nNombre: ${state.names[2]}\n\nTest completado.\nPuedes realizar otra pregunta.`;
  }

  public getNames(sessionId: string): string[] {
    return [...this.getState(sessionId).names];
  }

  public getNamesSummary(sessionId: string): string {
    return buildNamesSummary(this.getNames(sessionId));
  }

  public async askAboutNames(
    sessionId: string,
    model: vscode.LanguageModelChat,
    token: vscode.CancellationToken,
  ): Promise<string> {
    const names = this.getNames(sessionId);
    if (!names.length) {
      return 'Todavía no hay nombres guardados en el harness.';
    }

    const longest = names.reduce((previous, current) => current.length > previous.length ? current : previous, names[0]);
    const prompt = [
      'Nombres disponibles:',
      ...names.map(name => `- ${name}`),
      '',
      'Indica cuál tiene más caracteres.',
      'Responde únicamente con el nombre.',
    ].join('\n');

    const answer = normalizeName(await generateTextFromModel(model, prompt, token));
    if (!answer) {
      return 'El modelo no devolvió un nombre válido para la comparación.';
    }

    return `El nombre con más caracteres es: ${answer}. El valor esperado según el estado guardado es: ${longest}.`;
  }

  private buildPromptForIteration(existingNames: readonly string[], iteration: number): string {
    const previous = existingNames.length ? existingNames.join('\n') : '';

    if (iteration === 1) {
      return 'Devuelve únicamente un nombre de persona.\nNo añadas explicaciones.';
    }

    return [
      'Devuelve únicamente un nombre de persona diferente de los siguientes:',
      previous,
      '',
      'No añadas explicaciones.',
    ].join('\n');
  }
}
