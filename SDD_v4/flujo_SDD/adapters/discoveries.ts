import { createHash } from "node:crypto";
import type { GraphState } from "@sdd-v4/domain";
import { humanSessionView } from "../../agent_session/index.js";
import { IncrementStore } from "./increment-store.js";
import type { SqliteStore } from "../../packages/backend/src/infrastructure/sqlite-store.js";

export const discoveryPrompt = [
  "Si descubres una necesidad funcional fuera de alcance, no la implementes.",
  'Propón hasta tres borradores en la respuesta final, uno por línea con formato exacto:',
  'SDD_DISCOVERY {"title":"Título","text":"Necesidad y evidencia","criteria":"Resultado verificable"}',
  "Omite estas líneas si no hay hallazgos. No incluyas secretos ni datos personales.",
].join("\n");

export function collectDiscoveries(store: SqliteStore, state: GraphState, phase: "execution" | "testing") {
  const drafts = new IncrementStore(store.database);
  const seen = new Set<string>();
  let invalid = 0;
  for (const id of state.discoverySessions ?? []) {
    const session = store.getAgentSession(id);
    if (!session || session.requirementId !== state.requirementId || session.projectId !== state.projectId
      || session.phase !== phase || session.status !== "completed") continue;
    const message = humanSessionView(session).humanMessages.at(-1) ?? "";
    for (const line of message.split(/\r?\n/).filter(s => s.startsWith("SDD_DISCOVERY ")).slice(0, 3)) {
      let proposal: {title:string; text:string; criteria:string};
      try {
        proposal = JSON.parse(line.slice("SDD_DISCOVERY ".length));
        if (!proposal || [proposal.title, proposal.text, proposal.criteria].some(
          (v,i) => typeof v !== "string" || !v.trim() || v.length > [160,12000,4000][i]!,
        )) throw Error();
      } catch {
        invalid++;
        continue;
      }
      const {title,text,criteria} = proposal;
      const key = createHash("sha256").update(JSON.stringify([
        state.requirementId, title.trim().toLowerCase(), text.trim(), criteria.trim(),
      ])).digest("hex");
      const draft = drafts.create(state.projectId, {parentId:state.requirementId,title,text,criteria},
        phase === "testing" ? "testing" : "implementation", key);
      seen.add(draft.id);
    }
  }
  return `Propuestas detectadas: ${seen.size}. Formato inválido: ${invalid}. El alcance aprobado se conserva.`;
}
