import { readdir, readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import type { AgentSession } from "@sdd-v4/domain";

export async function readSessionArtifact(session: AgentSession, relativePath: string): Promise<string> {
  if (!session.workingDirectory) throw new Error("La sesión no tiene worktree.");
  const root = session.workingDirectory;
  try { return await readFile(resolve(root, relativePath), "utf8"); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
  const candidates = await findFiles(root, relativePath, 5);
  if (candidates.length !== 1) {
    throw new Error(`No se encontró un único ${relativePath} producido por la sesión (${candidates.length} coincidencias).`);
  }
  return readFile(candidates[0]!, "utf8");
}

async function findFiles(root: string, fileName: string, maxDepth: number): Promise<string[]> {
  const matches: string[] = [];
  async function visit(directory: string, depth: number): Promise<void> {
    if (depth > maxDepth) return;
    const entries = await readdir(directory, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.name === ".git" || entry.name === "node_modules") continue;
      const path = join(directory, entry.name);
      if (entry.isDirectory()) await visit(path, depth + 1);
      else if (entry.name === fileName) matches.push(path);
    }
  }
  await visit(root, 0);
  return matches;
}
