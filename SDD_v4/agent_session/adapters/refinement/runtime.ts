import type { ExecutionTask, GraphState } from "@sdd-v4/domain";
import { runPythonRefinement } from "./python-bridge.js";
import { factoryConfiguration } from "../../../project_configuration/runtime/index.js";
import type { RefinementRuntimePort, RefinementResult } from "../../../flujo_SDD/ports/refinement.js";

/** Keeps the Python Copilot refinement process behind an explicit optional port. */
export class PythonRefinementRuntime implements RefinementRuntimePort {
  constructor(
    private readonly hostDatabaseUrl: () => string,
    private readonly configuration = factoryConfiguration(),
  ) {}

  get available(): boolean {
    return Boolean(this.hostDatabaseUrl() && this.configuration.runtime.executionDatabaseUrl);
  }

  refineTask(state: GraphState, task: ExecutionTask): Promise<RefinementResult> {
    const hostUrl = this.hostDatabaseUrl();
    if (!hostUrl || !this.configuration.runtime.executionDatabaseUrl) {
      throw new Error("Python refinement runtime is not configured.");
    }
    return runPythonRefinement(state, task, hostUrl, undefined, this.configuration);
  }
}
