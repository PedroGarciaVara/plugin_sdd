import * as vscode from 'vscode';
import { randomUUID } from 'node:crypto';
import { TestHarness } from '../harness/testHarness';
import { AgentLogStore } from '../storage/agentLogStore';
import { SddSessionController } from '../runtime/sddSessionController';

export class SddChatParticipant {
  private readonly harness = new TestHarness();

  public constructor(private readonly agentLogStore: AgentLogStore, private readonly runtime?: SddSessionController) {}

  public register(): vscode.Disposable {
    const participant = vscode.chat.createChatParticipant('sdd', async (request, chatContext, response, token) => {
      const previous = chatContext.history.find((turn) => 'result' in turn && typeof turn.result.metadata?.sddChatKey === 'string');
      const sessionKey = previous && 'result' in previous ? previous.result.metadata?.sddChatKey as string : randomUUID();
      const lastSdkTurn = [...chatContext.history].reverse().find((turn) => 'result' in turn
        && typeof turn.result.metadata?.sddSdkSessionId === 'string');
      const previousSessionId = lastSdkTurn && 'result' in lastSdkTurn
        ? lastSdkTurn.result.metadata?.sddSdkSessionId as string | undefined : undefined;
      const previousConfigurationSha256 = lastSdkTurn && 'result' in lastSdkTurn
        ? lastSdkTurn.result.metadata?.sddConfigurationSha256 as string | undefined : undefined;
      const previousWorkspace = lastSdkTurn && 'result' in lastSdkTurn
        ? lastSdkTurn.result.metadata?.sddWorkspace as string | undefined : undefined;
      const completed = (status: string, extras: Record<string, unknown> = {}) => {
        const activeSessionId = this.runtime?.getChatSessionId(sessionKey);
        // A failed resume must not stamp the old session with the new manifest.
        const activeStatus = activeSessionId ? this.runtime?.getStatus() : undefined;
        return {
          metadata: {
          status,
          sddChatKey: sessionKey,
          sddSdkSessionId: activeSessionId ?? previousSessionId,
          sddConfigurationSha256: activeStatus?.configurationSha256 ?? previousConfigurationSha256,
          sddWorkspace: activeStatus?.workspace ?? previousWorkspace,
          ...extras,
          },
        };
      };
      const prompt = request.prompt.trim();
      const lowercase = prompt.toLowerCase();
      const normalizedPrompt = lowercase.replace(/\s+/g, ' ').trim();
      const isGetAllAgentRecordsCommand =
        /^(?:get_all_agent_records|get all agent records)\s*\(?\s*\)?[.!?]?$/.test(normalizedPrompt);

      if (this.runtime && this.runtime.getStatus().enabled && !lowercase.includes('iniciar test')
        && !isGetAllAgentRecordsCommand) {
        if (!prompt) {
          response.markdown('Escribe una tarea para la sesión SDD activa.');
          return completed('idle');
        }
        response.progress('Procesando en la sesión SDD del Copilot SDK...');
        try {
          const answer = await this.runtime.send(prompt, sessionKey, token, previousSessionId,
            previousConfigurationSha256, previousWorkspace);
          if (!token.isCancellationRequested) response.markdown(answer);
          return completed('completed');
        } catch (error) {
          response.markdown(`La sesión SDD no pudo completar la tarea: ${error instanceof Error ? error.message : String(error)}`);
          return completed('error');
        }
      }

      if (
        lowercase.includes('preparar inyección de credenciales empresariales') ||
        lowercase.includes('preparar inyeccion de credenciales empresariales')
      ) {
        response.markdown(
          'Usa `#prepareCredentialInjection` pasando el `pageId` explícito de la página compartida. La extensión debe usar `read_page`, `type_in_page` y `screenshot_page` sobre ese mismo `pageId`, sin JavaScript ni submit.',
        );
        return completed('idle');
      }

      if (lowercase.includes('iniciar test') && !lowercase.includes('agentes')) {
        this.harness.startSession(sessionKey);
        response.progress('Iniciando test del harness SDD...');

        const summary = await this.harness.runThreeIterations(sessionKey, request.model, token, (message) => {
          response.progress(message);
        });

        response.markdown(summary);
        return completed('completed');
      }

      if (isGetAllAgentRecordsCommand) {
        const records = await this.agentLogStore.get_all_agent_records();
        if (!records.length) {
          response.markdown('La tabla `agent_log` está vacía: no hay registros de agentes.');
          return completed('completed', { records });
        }

        response.markdown(
          records
            .map(
              (record) =>
                `${record.id}. agent_name: ${record.agent_name} — title: ${record.title} — status: ${record.status} — created_at: ${record.created_at}`,
            )
            .join('\n'),
        );
        return completed('completed', { records });
      }

      if (lowercase.includes('qué nombres tienes guardados') || lowercase.includes('que nombres tienes guardados')) {
        const names = this.harness.getNames(sessionKey);
        if (!names.length) {
          response.markdown('Todavía no hay nombres guardados. Ejecuta `@sdd iniciar test` primero.');
          return completed('idle');
        }

        response.markdown(this.harness.getNamesSummary(sessionKey));
        return completed('completed');
      }

      if (
        lowercase.includes('cuál de los nombres guardados tiene más caracteres') ||
        lowercase.includes('cual de los nombres guardados tiene mas caracteres')
      ) {
        const names = this.harness.getNames(sessionKey);
        if (!names.length) {
          response.markdown('Todavía no hay nombres guardados. Ejecuta `@sdd iniciar test` primero.');
          return completed('idle');
        }

        response.progress('Comparando los nombres guardados...');
        const result = await this.harness.askAboutNames(sessionKey, request.model, token);
        response.markdown(result);
        return completed('completed');
      }

      response.markdown(
        'Activa `SDD: Activar harness` para enviar tareas al SDK. También puedes usar `@sdd iniciar test` o `@sdd get_all_agent_records()`.',
      );
      return completed('idle');
    });

    return participant;
  }
}
