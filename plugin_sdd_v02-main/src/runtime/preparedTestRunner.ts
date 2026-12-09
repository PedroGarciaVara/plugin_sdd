import { createHash } from 'node:crypto';
import type { IsolatedCheckDefinition, IsolatedCheckReceipt } from './isolatedCheckBroker';
import { playwrightHtmlRunnerArgs, playwrightHtmlRunnerDigest, type VerifiedPlaywrightHtmlRuntime } from './playwrightHtmlRunner';
import type { TestRunnerKind } from './testArtifactAuthor';

// Host-owned runner. Test bytes are data authored by agent-test, never an argv proposal.
const RUNNER = `import importlib.util,io,json,sys,unittest,traceback
class BoundedResult(unittest.TextTestResult):
 def printErrors(self):
  diagnostics=self.failures+self.errors
  for test,detail in diagnostics[:12]:
   self.stream.writeln(str(test).encode('utf-8')[:160].decode('utf-8','ignore'))
   self.stream.writeln(detail.encode('utf-8')[-600:].decode('utf-8','ignore'))
  if len(diagnostics)>12:
   self.stream.writeln('Additional diagnostics omitted: '+str(len(diagnostics)-12))
result=None
try:
 spec=importlib.util.spec_from_file_location('sdd_test',sys.argv[1])
 module=importlib.util.module_from_spec(spec)
 spec.loader.exec_module(module)
 suite=unittest.defaultTestLoader.loadTestsFromModule(module)
 result=unittest.TextTestRunner(stream=sys.stderr,verbosity=0,resultclass=BoundedResult).run(suite)
 payload={'tests_run':result.testsRun,'failures':len(result.failures),'errors':len(result.errors),'skipped':len(result.skipped),'expected_failures':len(result.expectedFailures),'unexpected_successes':len(result.unexpectedSuccesses)}
except BaseException:
 traceback.print_exc()
 payload={'tests_run':0,'failures':0,'errors':1,'skipped':0,'expected_failures':0,'unexpected_successes':0}
print('__SDD_TEST_RESULT__'+json.dumps(payload),flush=True)
sys.exit(0 if payload['tests_run']>0 and not any(payload[k] for k in ['failures','errors','skipped','expected_failures','unexpected_successes']) else 1)
`;

export interface PreparedArtifact { test_revision_id: string; path: string; sha256: string; runner?: TestRunnerKind; authorizedOutputs?: string[] }
export function preparedTestCheck(
  artifact: PreparedArtifact, taskKey: string, executionStage: 'task' | 'final' = 'task',
  playwrightRuntime?: VerifiedPlaywrightHtmlRuntime,
): IsolatedCheckDefinition {
  const runner = artifact.runner ?? 'python_unittest';
  const extension = runner === 'playwright_html' ? 'json' : 'py';
  if (!['python_unittest', 'playwright_html'].includes(runner)
    || !/^[a-f0-9-]{36}$/.test(artifact.test_revision_id)
    || !new RegExp(`^tests/sdd/[a-f0-9-]{36}/[1-9][0-9]*/test_[a-f0-9]{32}\\.${extension}$`).test(artifact.path)) {
    throw new Error('Artefacto de prueba fuera del contrato del runner.');
  }
  if (runner === 'playwright_html') {
    if (!playwrightRuntime || !artifact.authorizedOutputs?.length) throw new Error('Runtime Playwright HTML o scope de salida no configurado.');
    return { id: `test_${artifact.test_revision_id.replaceAll('-', '')}`, timeoutMs: 60000,
      taskKeys: [taskKey], ...(executionStage === 'final' ? { executionStage } : {}),
      runner, argv: playwrightHtmlRunnerArgs(artifact.path, artifact.authorizedOutputs) };
  }
  return { id: `test_${artifact.test_revision_id.replaceAll('-', '')}`, timeoutMs: 30000,
    taskKeys: [taskKey], ...(executionStage === 'final' ? { executionStage } : {}),
    argv: ['/usr/bin/python3', '-I', '-B', '-c', RUNNER, artifact.path] };
}

export function initialTestResult(artifact: PreparedArtifact, receipt: IsolatedCheckReceipt) {
  if (receipt.outputTruncated || !['passed', 'failed'].includes(receipt.outcome)
    || receipt.signal || receipt.exitCode === null) throw new Error('TEST_RUNNER_INFRASTRUCTURE_ERROR');
  const marker = (artifact.runner ?? 'python_unittest') === 'playwright_html'
    ? '__SDD_PLAYWRIGHT_HTML_RESULT__' : '__SDD_TEST_RESULT__';
  const lines = receipt.stdout.split(/\r?\n/).filter(line => line.startsWith(marker));
  if (lines.length !== 1) throw new Error('TEST_RUNNER_RESULT_MISSING');
  const result = JSON.parse(lines[0].slice(marker.length));
  const fields = (artifact.runner ?? 'python_unittest') === 'playwright_html'
    ? ['tests_run', 'failures', 'errors']
    : ['tests_run', 'failures', 'errors', 'skipped', 'expected_failures', 'unexpected_successes'];
  if (!result || fields.some(key => !Number.isInteger(result[key]) || result[key] < 0)
    || result.tests_run < 1 || result.errors || result.skipped || result.expected_failures
    || result.unexpected_successes) throw new Error('TEST_RUNNER_INVALID_OR_INCONCLUSIVE');
  const passed = result.failures === 0;
  if ((passed ? 0 : 1) !== receipt.exitCode || (passed ? 'passed' : 'failed') !== receipt.outcome) {
    throw new Error('TEST_RUNNER_EXIT_MISMATCH');
  }
  return { test_revision_id: artifact.test_revision_id, origin: 'host_script',
    outcome: passed ? 'passed' : 'failed', classification: passed ? 'existing_behavior' : 'functional',
    tests_run: result.tests_run, receipt_id: receipt.runId,
    workspace_snapshot_sha256: receipt.workspaceSnapshotSha256,
    stdout_sha256: receipt.stdoutSha256, stderr_sha256: receipt.stderrSha256 };
}

export const preparedRunnerDigest = createHash('sha256')
  .update(RUNNER).update(playwrightHtmlRunnerDigest).digest('hex');
