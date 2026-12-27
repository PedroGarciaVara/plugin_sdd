import { Pool } from "pg";
import { PostgresArtifactReadRepository } from "./postgres-artifact-read-repository.js";
import { PostgresArtifactWriteRepository } from "./postgres-artifact-write-repository.js";
import { PostgresTestCatalogRepository } from "./postgres-test-catalog-repository.js";
import { postgresConnectionString } from "./postgres-repository-support.js";

export class PostgresArtifactRepository {
  private readonly pool: Pool;
  private readonly reads: PostgresArtifactReadRepository;
  private readonly writes: PostgresArtifactWriteRepository;
  private readonly tests: PostgresTestCatalogRepository;

  constructor(databaseUrl?: string) {
    if (!databaseUrl) throw new Error("Configura DATABASE_URL para usar el dominio MCP-SDD interno.");
    this.pool = new Pool({ connectionString: postgresConnectionString(databaseUrl), max: 4 });
    this.reads = new PostgresArtifactReadRepository(this.pool);
    this.writes = new PostgresArtifactWriteRepository(this.pool);
    this.tests = new PostgresTestCatalogRepository(this.pool);
  }

  createChange(input: Parameters<PostgresArtifactWriteRepository["createChange"]>[0]) {
    return this.writes.createChange(input);
  }
  createVerificationReport(input: Parameters<PostgresArtifactWriteRepository["createVerificationReport"]>[0]) {
    return this.writes.createVerificationReport(input);
  }
  listTaskTests(projectName: string, changeId: string, taskId: string) {
    return this.tests.listTaskTests(projectName, changeId, taskId);
  }
  proposeTaskTest(input: Parameters<PostgresTestCatalogRepository["proposeTaskTest"]>[0]) {
    return this.tests.proposeTaskTest(input);
  }
  createRequirement(input: Parameters<PostgresArtifactWriteRepository["createRequirement"]>[0]) {
    return this.writes.createRequirement(input);
  }
  createSpecification(input: Parameters<PostgresArtifactWriteRepository["createSpecification"]>[0]) {
    return this.writes.createSpecification(input);
  }
  reviseSpecification(input: Parameters<PostgresArtifactWriteRepository["reviseSpecification"]>[0]) {
    return this.writes.reviseSpecification(input);
  }
  createTaskPlan(input: Parameters<PostgresArtifactWriteRepository["createTaskPlan"]>[0]) {
    return this.writes.createTaskPlan(input);
  }
  approveSpecification(input: Parameters<PostgresArtifactWriteRepository["approveSpecification"]>[0]) {
    return this.writes.approveSpecification(input);
  }
  approveTaskPlan(input: Parameters<PostgresArtifactWriteRepository["approveTaskPlan"]>[0]) {
    return this.writes.approveTaskPlan(input);
  }
  createTask(input: Parameters<PostgresArtifactReadRepository["createTask"]>[0]) {
    return this.reads.createTask(input);
  }
  listTasks(projectName: string, changeId: string, specificationId: string) {
    return this.reads.listTasks(projectName, changeId, specificationId);
  }
  getChangeContext(projectName: string, changeId: string) {
    return this.reads.getChangeContext(projectName, changeId);
  }
  listCanvasEntities(projectName: string, changeId: string) {
    return this.reads.listCanvasEntities(projectName, changeId);
  }
  updateChangePhase(input: Parameters<PostgresArtifactReadRepository["updateChangePhase"]>[0]) {
    return this.reads.updateChangePhase(input);
  }

  close(): Promise<void> { return this.pool.end(); }
}
