import { parse as parseYaml } from "yaml";

export type ParsedSkillDocument = {
  slug: string;
  description: string;
  body: string;
};

const MAX_DOCUMENT_LENGTH = 256_000;
const MAX_FRONTMATTER_LENGTH = 16_000;
const MAX_SLUG_LENGTH = 64;
const MAX_DESCRIPTION_LENGTH = 500;

/** Parse a skill document's required YAML frontmatter and return its Markdown body. */
export function parseSkillDocument(markdown: string): ParsedSkillDocument {
  if (typeof markdown !== "string") throw new Error("El documento debe ser texto.");
  if (markdown.length > MAX_DOCUMENT_LENGTH) throw new Error("El documento supera el límite de tamaño.");
  const normalized = markdown.replace(/^\uFEFF/, "");
  const opening = normalized.match(/^(?:---)\r?\n/);
  if (!opening) throw new Error("El documento debe comenzar con YAML frontmatter delimitado por ---.");
  const start = opening[0].length;
  const closing = /^(?:---|\.\.\.)[ \t]*\r?$/gm;
  closing.lastIndex = start;
  const match = closing.exec(normalized);
  if (!match) throw new Error("El frontmatter YAML no tiene cierre.");
  if (match.index - start > MAX_FRONTMATTER_LENGTH) throw new Error("El frontmatter supera el límite de tamaño.");

  let metadata: unknown;
  try {
    metadata = parseYaml(normalized.slice(start, match.index), { maxAliasCount: 0 });
  } catch {
    throw new Error("El frontmatter contiene YAML no válido.");
  }
  if (!metadata || typeof metadata !== "object" || Array.isArray(metadata)) throw new Error("El frontmatter debe ser un objeto YAML.");
  const fields = metadata as Record<string, unknown>;
  const slug = fields.name;
  const description = fields.description;
  if (typeof slug !== "string" || slug.length > MAX_SLUG_LENGTH || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug))
    throw new Error("El campo name debe ser un slug en minúsculas (letras, números y guiones), de hasta 64 caracteres.");
  if (typeof description !== "string" || !description.trim() || description.length > MAX_DESCRIPTION_LENGTH)
    throw new Error("El campo description es obligatorio y debe tener hasta 500 caracteres.");
  const bodyStart = match.index + match[0].length;
  const body = normalized.slice(bodyStart).replace(/^\r?\n/, "");
  if (!body.trim()) throw new Error("El cuerpo de la skill está vacío.");
  return { slug, description, body };
}
