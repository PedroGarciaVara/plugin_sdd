import { lstat, mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Increment } from "./increment-store.js";
import type { SddAgentRuntimePort } from "./flow_sdd/ports/agents.js";

const MAX_TEXT_CHARS = 12_000;
const MAX_CRITERIA_CHARS = 4_000;
const MAX_PARENT_CHARS = 4_000;
const MAX_SPEC_BYTES = 64 * 1024;

export async function enrichDraft(
  agents: Pick<SddAgentRuntimePort, "launch">,
  item: Increment,
  parentText: string,
): Promise<{ text: string; criteria: string }> {
  const temporaryRoot = await mkdtemp(join(tmpdir(), "sdd-v4-enrich-draft-"));
  const worktree = join(temporaryRoot, ".sdd-worktrees", "draft");

  try {
    await mkdir(worktree, { recursive: true });

    const title = limit(item.title, 500);
    const text = limit(item.text, MAX_TEXT_CHARS);
    const criteria = limit(item.criteria, MAX_CRITERIA_CHARS);
    const parent = limit(parentText, MAX_PARENT_CHARS);

    await agents.launch({
      projectId: item.projectId,
      requirementId: `draft-${item.id}`,
      operation: { node: "enrichDraft", goal: [title, text, criteria].join("\n") },
      phase: "requirements",
      workingDirectory: worktree,
      prompt: [
        "Enriquece esta propuesta como requerimiento editable en español.",
        "Conserva el alcance original, distingue explícitamente las ambigüedades",
        "y no inventes datos, decisiones ni necesidades que no estén en el contexto.",
        "",
        `Título: ${title}`,
        `Texto: ${text}`,
        `Criterios existentes: ${criteria || "(ninguno)"}`,
        `Texto del padre: ${parent || "(ninguno)"}`,
        "",
        "Escribe únicamente spec.md en la raíz del worktree.",
        "Incluye de forma exacta la sección ## Criterios de aceptación",
        "para separar la especificación narrativa de los criterios verificables.",
      ].join("\n"),
    });

    const specPath = join(worktree, "spec.md");
    const specStat = await lstat(specPath);
    if (!specStat.isFile() || specStat.isSymbolicLink()) {
      throw new Error("spec.md debe ser un archivo regular en la raíz del worktree.");
    }
    if (specStat.size > MAX_SPEC_BYTES) {
      throw new Error("spec.md excede el tamaño máximo permitido.");
    }

    const specification = await readFile(specPath, "utf8");
    const extracted = extractAcceptanceCriteria(specification);
    const mergedCriteria = mergeCriteria(criteria, extracted.criteria);

    return {
      text: limit(extracted.text, MAX_TEXT_CHARS),
      criteria: limit(mergedCriteria, MAX_CRITERIA_CHARS),
    };
  } finally {
    await rm(temporaryRoot, { recursive: true, force: true });
  }
}

function extractAcceptanceCriteria(specification: string): { text: string; criteria: string } {
  const lines = specification.replace(/\r\n?/g, "\n").split("\n");
  const exactHeading = "## Criterios de aceptación";
  const headingIndex = lines.findIndex((line) => line.trim() === exactHeading);

  if (headingIndex < 0) {
    return { text: limit(specification.trim(), MAX_TEXT_CHARS), criteria: "" };
  }

  let sectionEnd = lines.length;
  for (let index = headingIndex + 1; index < lines.length; index += 1) {
    if (/^##(?:\s+|$)/.test(lines[index] ?? "")) {
      sectionEnd = index;
      break;
    }
  }

  const criteria = lines.slice(headingIndex + 1, sectionEnd).join("\n").trim();
  const text = [
    ...lines.slice(0, headingIndex),
    ...lines.slice(sectionEnd),
  ].join("\n").trim();

  return { text, criteria };
}

function mergeCriteria(existing: string, generated: string): string {
  if (!existing && !generated) return "";
  if (!existing) return generated;
  if (!generated) return existing;

  const existingLines = existing.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const generatedLines = generated.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const merged = [...existingLines];
  for (const line of generatedLines) {
    if (!existingLines.includes(line)) merged.push(line);
  }
  return merged.join("\n");
}

function limit(value: string, maximum: number): string {
  return value.length <= maximum ? value : value.slice(0, maximum);
}
