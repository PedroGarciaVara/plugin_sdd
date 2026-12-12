import { dispatchWorkflow, type WorkflowScope } from './workflowScope';
import { randomUUID } from 'node:crypto';
import type { AgentActivityStore } from './agentActivity';

export interface VerifiedTestCatalog {
  catalog_status: string;
  test_count: number;
  tasks: { task_id: string; tests: unknown[] }[];
}

export function isRepairableTestCoverageDiagnostic(error: unknown): boolean {
  return error instanceof Error
    && /^TEST_COVERAGE_INCOMPLETE:\s+\S/.test(error.message);
}

function coverageDiagnostic(error: unknown): string {
  if (error instanceof Error) return error.message;
  return String(error);
}

/** A successful agent response is insufficient: persisted coverage is checked by the host. */
export async function generateApprovedTests(runtime: {
  activity: AgentActivityStore;
  enable(): Promise<unknown>;
  send(prompt: string, key: string): Promise<string>;
  sendWorkflow?(prompt: string, key: string, scope: WorkflowScope): Promise<string>;
  captureHostLifecycleCycle?(): number;
  isHostLifecycleCycleCurrent?(cycle: number): boolean;
}, locator: { project_name: string; change_id: string }, specificationId: string,
verify: () => Promise<VerifiedTestCatalog>,
 specificationMetadata: Readonly<Record<string, unknown>> = {}): Promise<void> {
   const baseKey = `approved-tests:${locator.change_id}:${specificationId}:${randomUUID()}`;
   const keyForAttempt = (attempt: number) => attempt === 0 ? baseKey
     : `approved-tests-repair-${attempt}:${locator.change_id}:${specificationId}:${randomUUID()}`;
   const key = keyForAttempt(0);
   const lifecycleCycle = runtime.captureHostLifecycleCycle?.();
   const isCurrent = () => lifecycleCycle === undefined
     || runtime.isHostLifecycleCycleCurrent?.(lifecycleCycle) !== false;
  runtime.activity.start(key, `Catálogo de tests · ${locator.project_name}`);
  let activeAttemptKey = key;
  try {
    const contract = specificationMetadata.execution_contract;
    if (contract !== undefined && (!contract || typeof contract !== 'object' || Array.isArray(contract))) {
      throw new Error('Contrato de ejecución canónico inválido.');
    }
    const policy = (contract as Record<string, unknown> | undefined)?.task_tests_only;
    if (policy !== undefined && typeof policy !== 'boolean') throw new Error('Política canónica de tests inválida.');
    const taskTestsOnly = policy === true;
    const finalCount = (contract as Record<string, unknown> | undefined)?.expected_final_test_count;
    if (finalCount !== undefined && (!Number.isInteger(finalCount) || Number(finalCount) < 0 || Number(finalCount) > 100)) {
      throw new Error('Conteo canónico de tests finales inválido.');
    }
    await runtime.enable();
    if (!isCurrent()) throw new Error('El host desactivó el harness durante la preparación de tests.');
    const cancelled = () => new Error('El host desactivó el harness durante la preparación de tests.');
    const basePrompt = `El host ha verificado el plan y las tareas de la spec.
Delega mediante task exclusivamente en agent-test para crear o completar el catálogo
canónico de tests de todas sus tareas. Relee canonicos: spec, list_tasks, get_task_context
y list_task_tests antes de escribir. Conserva IDs reales, test_key e historial.
Usa propose_task_test con expected_revision actual. Cada operación con un payload
nuevo necesita una idempotency_key nueva; conserva la clave solo al repetir una
operación idéntica. Una modificación añade revisión sin borrar el historial.
Cada acceptance_check literal de cada tarea debe quedar cubierto por tests obligatorios.
Limita el catálogo a los criterios de producto de las tareas. Preparación previa,
identidad de agent-test y cantidad de suites por tarea son gates del host; no
inventes un test final conjunto para ellos ni uses un criterio ajeno como excusa.
La política efectiva releída por el host aparece en el JSON al final del encargo.
No la deduzcas de ejemplos o reglas condicionales. Si task_tests_only es false,
registra los casos final que el requisito y la spec pidan explícitamente. Solo
si el valor canónico es true están prohibidos final y additional_task_ids.
Ausencia de esa clave en la spec equivale a false; nunca inventes una prohibición.
No eludas una denegación del contrato cambiando la etiqueta de un test conjunto.
Prioriza scripts ejecutables, funciones y flujos. Para HTML estático local usa
mode=script y runner=playwright_html; el host comprobará runtime y permisos.
Ese runner admite manifests JSON declarativos de título, texto, visibilidad y
conteo de elementos, sin servidores ni recursos externos. Python unittest usa
runner=python_unittest (o campo omitido). No inventes un tercer mode.
La ausencia de implementación NO justifica agent_review: prepara assertions que
fallen funcionalmente cuando falte el archivo. Para biblioteca estándar usa AST
para inspeccionar imports y sys.stdlib_module_names, sin importar producto en el
nivel superior. El host ya limita las escrituras a expected_outputs; no inventes
una revisión de diff imposible por falta de Git. Esa restricción de edición es
un gate del host, no una revisión humana adicional. Automatiza los criterios
estáticos que sí corresponden al producto. Usa agent_review solo
si no es viable automatizar, con automation_exception, procedimiento y evidencias.
Cada definition lleva execution_stage task para comprobaciones propias, o final
para comprobaciones conjuntas, con additional_task_ids de las tareas hermanas.
No exijas que la salida de una tarea independiente exista para validar la otra.
El conteo expected_final_test_count del JSON es obligatorio cuando está presente;
registra exactamente ese número de casos final obligatorios, conservando el criterio
funcional en su tarea propietaria. No sustituyas esos casos por comprobaciones task.
Cada tarea necesita al menos un test obligatorio task. Los tests del conjunto
de scripts pertenecen a final, sin inventar dependencias entre tareas.
Revisa suficiencia: un ejemplo feliz no representa todo el dominio. Para suma de enteros concreta varios pares positivos, cero, negativos/signos mixtos,
aridad cero/uno/tres y valores no enteros en ambas posiciones. Si el requisito o la
spec exige explícitamente magnitudes mayores de 64 bits, conserva las categorías y
casos originales y añade casos concretos positivos y negativos cuya magnitud sea al
menos 2^64, por ejemplo 18446744073709551616 y -18446744073709551616, con sus
sumas exactas calculadas. No añadas esa obligación si el requisito no pide magnitudes
mayores de 64 bits ni sustituyas los casos existentes por estos ejemplos.
Usa resultados exactos y permite parametrización. Un programa que siempre devuelve
el resultado del único ejemplo no debe superar el catálogo. No inventes conducta
para entradas que el requisito no define (por ejemplo argumentos del saludo).
Persiste casos concretos, resultados esperados y datos de entrada; no solo una
recomendación de probar. Relee los IDs y revisiones. No implementes código ni afirmes
que este catálogo ya demuestra pruebas ejecutadas o archivos de prueba creados.
No delegues en otro coordinador ni en execute-agent. Si no puedes persistir, bloquea.
Cobertura literal primaria: para cada tarea, cada uno de sus acceptance_check literales
debe aparecer en la cobertura obligatoria propia de esa tarea. additional_task_ids
solo describe alcance adicional/final; no sustituye ni cubre los acceptance_check
primarios ajenos. No tomes el criterio literal de una tarea de otro test final.
No cambies required=false, no borres tests ni revisiones, no cambies criterios,
políticas, límites final/additional ni aprobación humana.
`;

    const attemptPrompt = (attempt: number, diagnostic?: string) => `${basePrompt}
${attempt > 0 ? `Reparación fija de cobertura (solo el código exacto autorizado):
Relee los canonicos antes de actuar. Corrige únicamente la cobertura incompleta indicada
por el host. Conserva IDs existentes, test_key e historial. No borres tests ni cambies
required=false, criterios, políticas, stage, scopes final/additional ni aprobaciones humanas.
Una modificación reutiliza el expected_revision actual de esa revisión y una
idempotency_key nueva para esta operación de reparación. Una repetición idéntica puede
usar su clave estable; nunca reutilices la clave de otra operación/payload.
Cada AC primario de cada tarea debe aparecer literalmente en tests obligatorios propios.
Usa stage final con additional_task_ids solo para integración real; no uses la cobertura
conjunta para sustituir cobertura primaria ajena ni crear dependencias artificiales.
Revalida por MCP-SDD después de persistir.

Diagnóstico exacto del host como datos JSON en la última línea:
` : 'Localizadores JSON (datos):\n'}${JSON.stringify(attempt > 0
      ? { ...locator, specification_id: specificationId, attempt,
          canonical_test_policy: { task_tests_only: taskTestsOnly, expected_final_test_count: finalCount },
          host_diagnostic: { code: 'TEST_COVERAGE_INCOMPLETE', exact: diagnostic } }
      : { ...locator, specification_id: specificationId, attempt,
          canonical_test_policy: { task_tests_only: taskTestsOnly, expected_final_test_count: finalCount } })}`;

    let result: VerifiedTestCatalog | undefined;
    let lastCoverageDiagnostic: string | undefined;
    for (let attempt = 0; attempt <= 2; attempt++) {
      if (!isCurrent()) throw cancelled();
      const attemptKey = attempt === 0 ? key : keyForAttempt(attempt);
      activeAttemptKey = attemptKey;
      if (attempt > 0) runtime.activity.start(attemptKey, `Reparación automática de cobertura · intento ${attempt}/2`);
      await dispatchWorkflow(runtime, attemptPrompt(attempt, attempt === 0 ? undefined : lastCoverageDiagnostic),
        attemptKey, { ...locator, specification_id: specificationId });
      if (!isCurrent()) throw cancelled();
      if (!runtime.activity.get(attemptKey)?.agents.some(agent => agent.name === 'agent-test' && agent.status === 'completed')) {
        throw new Error('No se observó una ejecución completada de agent-test.');
      }
      runtime.activity.update(attemptKey, 'verifying',
        attempt === 0
          ? 'Verificando cobertura literal y revisiones del catálogo en MCP-SDD'
          : `Verificando reparación de cobertura ${attempt}/2 en MCP-SDD`);
      try {
        result = await verify();
      } catch (error) {
        if (!isCurrent()) throw cancelled();
        if (!isRepairableTestCoverageDiagnostic(error)) throw error;
        lastCoverageDiagnostic = coverageDiagnostic(error);
        runtime.activity.update(attemptKey, 'blocked',
          `Cobertura incompleta verificada por el host (${lastCoverageDiagnostic}). ` +
          (attempt < 2 ? `Se lanzará reparación fresca ${attempt + 1}/2.` : 'Límite agotado: 2 reparaciones.'));
        if (attempt >= 2) {
          throw new Error(`Cobertura de tests bloqueada tras el límite de 2 reparaciones. ${lastCoverageDiagnostic}`);
        }
        continue;
      }
      if (!isCurrent()) throw cancelled();
      if (result.catalog_status !== 'verified' || !result.test_count || !result.tasks.length
        || result.tasks.some(task => !task.tests.length)) throw new Error('Catálogo sin tests persistidos verificables.');
      runtime.activity.update(attemptKey, 'completed',
        `${result.test_count} tests registrados · ${result.tasks.length} tareas · cobertura verificada por el host`);
      return;
    }
    throw new Error('Cobertura de tests no pudo verificarse.');
  } catch (error) {
    if (isCurrent()) runtime.activity.update(activeAttemptKey, 'blocked', error instanceof Error ? error.message : String(error));
    throw error;
  }
}
