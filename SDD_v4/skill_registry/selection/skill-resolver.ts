import { createHash } from "node:crypto";
import { inferSkillNeeds } from "@sdd-v4/domain/skill-intent";
import type { Candidate, Catalog, DiscoveryNeed, Operation, ProjectContextAgent, SkillResolution, SkillResolver as SkillResolverPort, SkillScope, SkillSelectionAgent } from "../ports.js";
import { buildSpecialistGraph, runSpecialistGraph, SpecialistGraphExecutionError } from "./specialist-graph.js";

function normalizeSkillDomain(domain: string): string {
  const name = domain.trim().toLowerCase();
  return /^(power\s*bi|dax)$/.test(name) ? "powerbi" : name;
}

export class SkillResolver implements SkillResolverPort {
  private readonly specialistGraph;

  constructor(
    private readonly catalog: Catalog,
    private readonly enabled: (scope: SkillScope) => boolean,
    private readonly tokenizer: string,
    private readonly contextAgent?: ProjectContextAgent,
    private readonly skillAgent?: SkillSelectionAgent,
  ) {
    this.specialistGraph = buildSpecialistGraph(catalog, contextAgent, skillAgent);
  }

  async resolve(scope: SkillScope, operation: Operation): Promise<SkillResolution | undefined> {
    if (!this.enabled(scope)) return undefined;
    const { node, goal } = operation;
    const needs = inferSkillNeeds(scope.phase, goal);
    const decision: SkillResolution = {
      node,
      inputFingerprint:createHash("sha256").update(JSON.stringify([scope.projectId,scope.phase,node,goal])).digest("hex"),
      policy: "observe-v1",
      delivery: "simulated",
      status: "none",
      revision: null,
      domains: [...new Set(needs.map(need => normalizeSkillDomain(need.domain)))],
      needs: needs.map((n) => n.capability),
      versions: [],
    };
    if (!needs.length && !this.contextAgent && !this.skillAgent) return decision;
    try {
      // Do not pass session, goal or worktree references to the catalog.
      const { projectId, phase } = scope;
      const terms = [...new Set(goal.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "")
        .split(/[^a-z0-9]+/).filter(term => term.length >= 4))].slice(0,5);
      const discoveryNeeds: DiscoveryNeed[] = [
        ...needs.map(n => ({...n,terms})),
        ...["frontend","backend","databricks","powerbi","transversal"].map(domain =>
          ({domain,capability:"__context_search__",terms})),
      ];
      const flow = await runSpecialistGraph(this.specialistGraph, {
        scope,
        operation,
        needs: discoveryNeeds,
        skillNeeds: decision.needs,
        tokenizer: this.tokenizer,
      });
      decision.revision = flow.revision;
      decision.contextSummary = flow.contextSummary.trim().slice(0,8000);
      if (flow.contextSessionId) decision.contextAgentSessionId = flow.contextSessionId;
      if (flow.contextToolsUsed.length) decision.contextToolsUsed = flow.contextToolsUsed;
      decision.preparationGraph = {
        runId: flow.graphRunId,
        parentSessionId: flow.parentSessionId,
        nodes: flow.nodeTrace,
      };
      const selected = validateContextSelection(flow.selectedIds,flow.candidates,1500);
      decision.selector = this.skillAgent ? "skill-registry-agent" : "deterministic-test";
      if(flow.skillSessionId)decision.skillAgentSessionId = flow.skillSessionId;
      decision.candidatesConsidered = flow.candidates.map(candidate=>candidate.id);
      decision.status = selected.length ? "selected" : needs.length ? "unresolved" : "none";
      decision.domains = [...new Set(selected.flatMap(candidate => candidate.domains ?? []))];
      decision.versions = selected.map(candidate => ({id:candidate.id,digest:candidate.digest}));
    } catch (error) {
      if (error instanceof SpecialistGraphExecutionError) {
        decision.preparationFailureNode = error.failedNode;
        decision.preparationGraph = {
          runId: error.graphRunId,
          parentSessionId: error.parentSessionId,
          nodes: error.nodeTrace,
        };
      }
      decision.status = "unavailable";
    }
    return decision;
  }
}

export function validateContextSelection(ids: string[], candidates: Candidate[], budget: number): Candidate[] {
  if (!Array.isArray(ids) || ids.length > 3 || new Set(ids).size !== ids.length) {
    throw new Error("El agente de skills devolvió un grupo inválido.");
  }
  const byId = new Map(candidates.map(candidate => [candidate.id,candidate]));
  const group = ids.map(id => byId.get(id));
  if (group.some(candidate => !candidate)) throw new Error("El agente de skills eligió skills fuera del catálogo consultado.");
  const selected = group as Candidate[];
  const selectedIds = new Set(ids);
  if (selected.some(candidate => !Number.isSafeInteger(candidate.tokens) || candidate.tokens! < 0) ||
      selected.reduce((sum,candidate)=>sum+candidate.tokens!,0)>budget ||
      selected.some(candidate => (candidate.requires ?? []).some(id => !selectedIds.has(id))) ||
      selected.some(candidate => (candidate.conflicts ?? []).some(id => selectedIds.has(id)))) {
    throw new Error("El grupo elegido incumple presupuesto, dependencias o conflictos.");
  }
  return selected.sort((a,b)=>a.id.localeCompare(b.id));
}

