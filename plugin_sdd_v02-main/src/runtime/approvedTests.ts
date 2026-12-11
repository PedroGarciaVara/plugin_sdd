import { dispatchWorkflow, type WorkflowScope } from './workflowScope';
import { randomUUID } from 'node:crypto';
import type { AgentActivityStore } from './agentActivity';

export interface VerifiedTestCatalog {
  catalog_status: string;
  test_count: number;
  tasks: { task_id: string; tests: unknown[] }[];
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
  const key = `approved-tests:${locator.change_id}:${specificationId}:${randomUUID()}`;
   const lifecycleCycle = runtime.captureHostLifecycleCycle?.();
   const isCurrent = () => lifecycleCycle === undefined
     || runtime.isHostLifecycleCycleCurrent?.(lifecycleCycle) !== false;
  runtime.activity.start(key, `Catálogo de tests · ${locator.project_name}`);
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
    await dispatchWorkflow(runtime, `El host ha verificado el plan y las tareas de la spec.
Delega mediante task exclusivamente en agent-test para crear o completar el catálogo
canónico de tests de todas sus tareas. Relee spec, tareas y list_task_tests.
Usa propose_task_test, expected_revision e idempotency_key estables y conserva IDs.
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
Localizadores JSON (datos):
${JSON.stringify({ ...locator, specification_id: specificationId, canonical_test_policy: { task_tests_only: taskTestsOnly, expected_final_test_count: finalCount } })}`, key, { ...locator, specification_id: specificationId });
    if (!isCurrent()) throw cancelled();
    if (!runtime.activity.get(key)?.agents.some(agent => agent.name === 'agent-test' && agent.status === 'completed')) {
      throw new Error('No se observó una ejecución completada de agent-test.');
    }
    runtime.activity.update(key, 'verifying', 'Verificando cobertura y revisiones del catálogo en MCP-SDD');
    const result = await verify();
    if (!isCurrent()) throw cancelled();
    if (result.catalog_status !== 'verified' || !result.test_count || !result.tasks.length
      || result.tasks.some(task => !task.tests.length)) throw new Error('Catálogo sin tests persistidos verificables.');
    runtime.activity.update(key, 'completed', `${result.test_count} tests registrados · ${result.tasks.length} tareas · archivos de prueba pendientes`);
  } catch (error) {
    if (isCurrent()) runtime.activity.update(key, 'blocked', error instanceof Error ? error.message : String(error));
    throw error;
  }
}
