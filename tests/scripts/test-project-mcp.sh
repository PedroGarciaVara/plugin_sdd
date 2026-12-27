#!/usr/bin/env bash
# Run only against a fresh PostgreSQL cluster on a private Unix socket.
set -euo pipefail
cd "$(dirname "$0")/../../SDD_v4"
export PATH="$(pg_config --bindir):$PATH"
export SDD_PYTHON_DOMAIN_PATH="$(realpath mcp_sdd/python)"
export PYTHONPATH="$SDD_PYTHON_DOMAIN_PATH${PYTHONPATH:+:$PYTHONPATH}"
export SDD_HOST_PYTHON="${SDD_HOST_PYTHON:-$HOME/.cache/sdd-v4/refinement/venv/bin/python}"
export PGHOST="$(mktemp -d /tmp/sdd-mcp-test.XXXXXXXX)"
unset PGSERVICE PGHOSTADDR PGDATABASE PGUSER PGPORT
export DATABASE_URL="postgresql+psycopg:///mcp_sdd?host=$PGHOST"
export EMBEDDING_PROVIDER=local
export MCP_SDD_HOST_DATABASE_URL="postgresql+psycopg://mcp_sdd_host@/mcp_sdd?host=$PGHOST"
initdb -D "$PGHOST/db" -A trust --no-locale -E UTF8 >/dev/null
pg_ctl -D "$PGHOST/db" -l "$PGHOST/log" -o "-k $PGHOST -c listen_addresses=''" start
cleanup() {
  pg_ctl -D "$PGHOST/db" stop && rm -r -- "$PGHOST"
}
trap cleanup EXIT
psql -X -v ON_ERROR_STOP=1 postgres <<'SQL'
CREATE ROLE mcp_sdd_host LOGIN;
CREATE DATABASE mcp_sdd;
SQL
export PGDATABASE=mcp_sdd
(cd "$SDD_PYTHON_DOMAIN_PATH" && "$SDD_HOST_PYTHON" -m alembic -c alembic.ini upgrade head)
psql -X -v ON_ERROR_STOP=1 <<'SQL'
GRANT USAGE ON SCHEMA core TO mcp_sdd_host;
GRANT USAGE ON SCHEMA spec TO mcp_sdd_host;
GRANT USAGE ON SCHEMA tasks TO mcp_sdd_host;
GRANT SELECT ON core.project, core.change TO mcp_sdd_host;
GRANT SELECT ON spec.requirement TO mcp_sdd_host;
GRANT SELECT, INSERT ON core.human_validation_event TO mcp_sdd_host;
GRANT UPDATE(status, updated_at) ON core.project TO mcp_sdd_host;
GRANT UPDATE(status) ON core.change TO mcp_sdd_host;
GRANT INSERT, SELECT(created_at) ON core.audit_log TO mcp_sdd_host;
SQL
node --import tsx --input-type=module <<'JS'
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { McpSddTraceability } from "./mcp_sdd/index.ts";
import { PostgresArtifactRepository } from "./mcp_sdd/adapters/postgres-artifact-repository.ts";
import { factoryConfiguration } from "./project_configuration/runtime/index.ts";
const mcp = new McpSddTraceability(factoryConfiguration().mcpSdd);
const sql = query => execFileSync("psql", ["-X", "-At", "-v", "ON_ERROR_STOP=1", "-c", query],
  { encoding: "utf8" }).trim();
try {
  assert.ok((await mcp.health()).healthy);
  assert.deepEqual(await mcp.testHostDatabase(process.env.MCP_SDD_HOST_DATABASE_URL), {
    user: "mcp_sdd_host", database: "mcp_sdd",
  });
  const name = "Calculadora";
  const path = process.env.PGHOST + "/repo";
  execFileSync("git", ["init", "-q", path]);
  const { projectId } = await mcp.registerProject(name, path);
  const registeredAgain = await mcp.registerProject(name, path);
  assert.equal(registeredAgain.projectId, projectId, "project registration must be idempotent");
  const archive = () => mcp.archiveProject(projectId, name, path);
  await assert.rejects(mcp.archiveProject(projectId, name, path + "-wrong"), /identidad/);
  const project = {name, workspaceRoot:path};
  const parentInput = { id:"req-" + crypto.randomUUID(), title:"Sumar", text:"Sumar dos enteros." };
  const parent = await mcp.registerRequirement(project, parentInput);
  const hashPayload = {
    project_name: name,
    change_id: parent.changeId,
    requirement_key: `FR-${parentInput.id}`,
    title: parentInput.title,
    description: parentInput.text,
    idempotency_key: `requirement-${parentInput.id}`,
  };
  const pythonHash = execFileSync(process.env.SDD_HOST_PYTHON, ["-c",
    "import sys,json,hashlib; p=json.load(sys.stdin); print(hashlib.sha256(json.dumps(p,sort_keys=True,separators=(',',':')).encode()).hexdigest())"],
    { input: JSON.stringify(hashPayload), encoding: "utf8" }).trim();
  assert.equal(sql(`SELECT payload_hash FROM core.idempotency_record
                    WHERE project_id='${projectId}' AND tool_name='create_requirement'
                    AND idempotency_key='requirement-${parentInput.id}'`), pythonHash,
  "TypeScript idempotency hash must match MCP-SDD's Python canonical hash");
  const increment = {
    id:"req-" + crypto.randomUUID(), title:"Precisión decimal",
    text:`Sumar decimales. Criterio: 0.1+0.2=0.3. Requisito de origen en MCP-SDD: ${parent.requirementId}`,
  };
  const child = await mcp.registerRequirement(project, increment);
  assert.notEqual(child.changeId, parent.changeId);
  assert.notEqual(child.requirementId, parent.requirementId);
  const approvedRequirements = await mcp.approveRequirements(child, name);
  assert.equal(approvedRequirements.requirementStatus, "approved");
  const specification = await mcp.createSpecification(child, name, "# SPEC\n\nCriterio verificable.");
  assert.equal(specification.specificationStatus, "draft");
  const specificationRetry = await mcp.createSpecification(child, name, "# SPEC\n\nCriterio verificable.");
  assert.equal(specificationRetry.specificationId, specification.specificationId);
  await assert.rejects(mcp.createSpecification(child, name, "Contenido distinto."), /IDEMPOTENCY_CONFLICT/);
  const rejectedSpec = await mcp.rejectSpecification(specification, name, "Falta concretar el criterio.");
  const revisedSpec = await mcp.createSpecification(rejectedSpec, name, "# SPEC\n\nCriterio verificable y concreto.");
  assert.equal(revisedSpec.specificationVersion, 2);
  const approvedSpec = await mcp.approveSpecification(revisedSpec, name);
  assert.equal(approvedSpec.specificationStatus, "approved");
  assert.equal(sql(`SELECT current_version FROM spec.specification
                    WHERE specification_id='${specification.specificationId}'`), "3");
  const plan = await mcp.createTaskPlan(approvedSpec, name, "Implementar el cálculo y sus pruebas.");
  assert.equal(plan.taskPlanStatus, "draft");
  const planRetry = await mcp.createTaskPlan(approvedSpec, name, "Implementar el cálculo y sus pruebas.");
  assert.equal(planRetry.taskPlanId, plan.taskPlanId);
  const approvedPlan = await mcp.approveTaskPlan(plan, name);
  assert.equal(approvedPlan.taskPlanStatus, "approved");
  assert.equal(sql(`SELECT current_version FROM tasks.task_plan
                    WHERE task_plan_id='${plan.taskPlanId}'`), "2");
  const artifacts = new PostgresArtifactRepository(process.env.DATABASE_URL);
  const reportInput = {
    projectName: name,
    changeId: approvedPlan.changeId,
    taskPlanId: approvedPlan.taskPlanId,
    reportKey: `VERIFY-${approvedPlan.requirementId}`,
    title: `Verificación ${approvedPlan.requirementId}`,
    summary: "Suite PostgreSQL de integración superada.",
    status: "passed",
    verifiedBy: "sdd-v4-integration",
    metadata: { source: "integration-test" },
    idempotencyKey: `verification-report-${approvedPlan.requirementId}`,
  };
  try {
    const report = await artifacts.createVerificationReport(reportInput);
    const reportRetry = await artifacts.createVerificationReport(reportInput);
    const reportId = report.artifacts[0].artifact_id;
    assert.equal(reportRetry.artifacts[0].artifact_id, reportId);
    assert.equal(sql(`SELECT count(*) FROM verify.verification_report
                      WHERE verification_report_id='${reportId}'`), "1");
  } finally {
    await artifacts.close();
  }
  const taskPlanMarkdown = "1. Implementar la suma de enteros. [src/suma.ts]";
  const tasks = await mcp.materializeTasks(approvedPlan, name, taskPlanMarkdown);
  assert.equal(tasks.length, 1);
  const tasksRetry = await mcp.materializeTasks(approvedPlan, name, taskPlanMarkdown);
  assert.equal(tasksRetry[0]?.id, tasks[0]?.id);
  assert.equal(sql(`SELECT count(*) FROM tasks.task WHERE task_plan_id='${plan.taskPlanId}'`), "1");
  const catalog = new PostgresArtifactRepository(process.env.DATABASE_URL);
  const testDefinition = {
    description: "Verifica la tarea implementada.",
    mode: "script",
    runner: "python_unittest",
    expected_result: "PASS con evidencia de pruebas.",
    acceptance_checks: tasks[0].acceptanceChecks,
    required: true,
    procedure: ["Ejecutar la suite de regresión."],
    additional_task_ids: [],
    execution_stage: "task",
  };
  try {
    const proposedTest = await catalog.proposeTaskTest({
      projectName: name, changeId: approvedPlan.changeId, taskId: tasks[0].id,
      testKey: "TEST-01-INTEGRATION", expectedRevision: 0,
      idempotencyKey: `test-${tasks[0].id}`, definition: testDefinition,
    });
    const proposedTestRetry = await catalog.proposeTaskTest({
      projectName: name, changeId: approvedPlan.changeId, taskId: tasks[0].id,
      testKey: "TEST-01-INTEGRATION", expectedRevision: 0,
      idempotencyKey: `test-${tasks[0].id}`, definition: testDefinition,
    });
    assert.equal(proposedTestRetry.metadata.test_revision_id, proposedTest.metadata.test_revision_id);
    const listedTests = await catalog.listTaskTests(name, approvedPlan.changeId, tasks[0].id);
    assert.equal(listedTests.metadata.tests.length, 1);
    assert.equal(listedTests.metadata.tests[0].readiness, "not_assessed");
    assert.equal(sql(`SELECT count(*) FROM verify.test_revision WHERE test_id='${listedTests.metadata.tests[0].test_id}'`), "1");
    const storedContent = JSON.parse(sql(`SELECT content::text FROM verify.test_revision
      WHERE test_revision_id='${listedTests.metadata.tests[0].test_revision_id}'`));
    const pythonDigests = JSON.parse(execFileSync(process.env.SDD_HOST_PYTHON, ["-c",
      "import sys,json; from uuid import UUID; from sqlalchemy import create_engine; from sqlalchemy.orm import Session; from mcp_sdd.db.models import Task,Specification; from mcp_sdd.verification_catalog import task_contract_digest; from mcp_sdd.planning import specification_digest; from mcp_sdd.db.models.verification_catalog import TestRevision; e=create_engine(sys.argv[1].replace('+psycopg','')); s=Session(e); t=s.get(Task,UUID(sys.argv[2])); p=s.get(Specification,UUID(sys.argv[3])); r=s.query(TestRevision).filter(TestRevision.test_revision_id==UUID(sys.argv[4])).one(); print(json.dumps({'spec':specification_digest(p),'task':task_contract_digest(t),'stored_spec':r.content['specification_digest'],'stored_task':r.content['task_contract_digest']}))",
      process.env.DATABASE_URL, tasks[0].id, approvedPlan.specificationId,
      listedTests.metadata.tests[0].test_revision_id], { encoding: "utf8" }).trim());
    assert.equal(pythonDigests.stored_spec, pythonDigests.spec, "specification digest must match SQLAlchemy's canonical snapshot");
    assert.equal(pythonDigests.stored_task, pythonDigests.task, "task contract digest must match SQLAlchemy's canonical snapshot");
    const pythonCatalog = execFileSync(process.env.SDD_HOST_PYTHON, ["-c",
      "import sys; from uuid import UUID; from sqlalchemy import create_engine; from sqlalchemy.orm import Session; from mcp_sdd.verification_catalog import TestCatalogService; e=create_engine(sys.argv[1].replace('+psycopg','')); s=Session(e); r=TestCatalogService(s).verify_change(UUID(sys.argv[2]),UUID(sys.argv[3]),UUID(sys.argv[4])); assert r['test_count']==1; print(r['catalog_status'])",
      process.env.DATABASE_URL, projectId, approvedPlan.changeId, approvedPlan.specificationId],
      { encoding: "utf8" }).trim();
    assert.equal(pythonCatalog, "verified", "host must accept the TypeScript catalog digest and coverage");
  } finally {
    await catalog.close();
  }
  const phaseInput = {
    projectName: name,
    changeId: approvedPlan.changeId,
    phase: "apply",
    status: "completed",
    outputArtifacts: [{artifact_id: tasks[0].id, artifact_type: "task", current_version: 1}],
    idempotencyKey: `phase-${approvedPlan.changeId}-apply-completed`,
  };
  await mcp.updateChangePhase(phaseInput);
  assert.equal(sql(`SELECT status FROM core.change_phase
                    WHERE change_id='${approvedPlan.changeId}' AND phase='apply'`), "completed");
  const context = await mcp.getChangeContext(approvedPlan, name);
  assert.equal(context.change.change_id, approvedPlan.changeId);
  assert.equal(context.phases.length, 9);
  const canvas = await mcp.getCanvas(approvedPlan, name);
  assert.deepEqual(canvas.map(item => item.type), ["requirement", "specification", "task_plan", "task", "test"]);
  const retry = await mcp.registerRequirement(project, increment);
  assert.equal(retry.requirementId, child.requirementId);
  await assert.rejects(mcp.registerRequirement(project, {
    ...increment, text: increment.text + " Cambio incompatible.",
  }), /IDEMPOTENCY_CONFLICT/);
  assert.equal(sql(`SELECT count(*) FROM core.change WHERE project_id='${projectId}'`), "2");
  assert.equal(sql(`SELECT count(*) FROM core.change_phase WHERE project_id='${projectId}'`), "18");
  assert.equal(sql(`SELECT count(*) FROM core.idempotency_record WHERE project_id='${projectId}'
                    AND tool_name IN ('create_change', 'create_requirement')`), "4");
  await assert.rejects(archive(), /abiertos/);
  sql(`UPDATE core.change SET status='archived' WHERE project_id='${projectId}'`);
  await archive();
  await archive();
  assert.equal(sql(`SELECT status FROM core.project WHERE project_id='${projectId}'`), "archived");
  assert.equal(sql(`SELECT count(*) FROM core.audit_log
                    WHERE project_id='${projectId}' AND tool='archive_project'`), "1");
  await assert.rejects(mcp.registerProject(name, path), /activo/);
  const populatedCounts = {
    projects: sql(`SELECT count(*) FROM core.project`),
    changes: sql(`SELECT count(*) FROM core.change`),
    artifacts: sql(`SELECT count(*) FROM core.artifact`),
    tasks: sql(`SELECT count(*) FROM tasks.task`),
  };
  execFileSync(process.env.SDD_HOST_PYTHON, ["-m", "alembic", "-c", "alembic.ini", "upgrade", "head"], {
    cwd: process.env.SDD_PYTHON_DOMAIN_PATH,
  });
  assert.deepEqual({
    projects: sql(`SELECT count(*) FROM core.project`),
    changes: sql(`SELECT count(*) FROM core.change`),
    artifacts: sql(`SELECT count(*) FROM core.artifact`),
    tasks: sql(`SELECT count(*) FROM tasks.task`),
  }, populatedCounts, "reapplying internal Alembic head must preserve populated data");
  console.log("MCP-SDD y PostgreSQL · ciclo de artefactos, tarea, contexto, fase y host verificados");
} finally {
  await mcp.close();
}
JS
