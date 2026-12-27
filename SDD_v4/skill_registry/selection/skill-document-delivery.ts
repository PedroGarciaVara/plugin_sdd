import { Pool } from "pg";
import type { SkillDocumentDelivery } from "../ports.js";

/** Load pinned, digested documents only after selection and before prompt construction. */
export function postgresSkillDocumentDelivery(pool: Pool): SkillDocumentDelivery {
  return {
    async read(decision, scope) {
      if (decision.status !== "selected" || decision.revision === null || !decision.versions.length) return [];
      const { readPinnedDocuments } = await import("../catalog/documents.js");
      return readPinnedDocuments(pool, scope, decision.node, {
        revision: decision.revision,
        domains: decision.domains,
        versions: decision.versions,
      });
    },
  };
}

