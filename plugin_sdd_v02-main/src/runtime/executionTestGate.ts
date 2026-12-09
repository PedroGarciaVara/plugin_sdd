/** Catalog coverage and executable-test readiness are separate host decisions. */
export async function requirePreparedTaskTests(tasks: Record<string, unknown>[],
  verify: () => Promise<{ catalog_status?: string; execution_readiness: string }>): Promise<void> {
  if (!tasks.some(task => !['done', 'rejected', 'skipped'].includes(String(task.status)))) return;
  const catalog = await verify();
  if (catalog.catalog_status !== 'verified' || catalog.execution_readiness !== 'prepared') {
    throw new Error('TEST_ARTIFACTS_NOT_PREPARED: catálogo registrado; faltan archivos de prueba y preparación verificada por el host. No se inicia implementación.');
  }
}
