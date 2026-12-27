import { resolve } from "node:path";
import type { ProjectMcpIdentity } from "../ports/traceability.js";
import type { PostgresProjectRepository } from "./postgres-project-repository.js";
import type { PostgresRequirementApprovalRepository } from "./postgres-requirement-approval-repository.js";

export async function registerMcpProject(
  projects: PostgresProjectRepository,
  name: string,
  localPath: string,
): Promise<ProjectMcpIdentity> {
  const project = await projects.register(name, localPath, await repositoryUrl(localPath));
  if (project.name !== name || project.localPath !== localPath) {
    throw new Error(
      "MCP-SDD devolvió una identidad distinta al registro solicitado: "
      + `esperado ${JSON.stringify({ name, localPath })}; `
      + `recibido ${JSON.stringify({ name: project.name, localPath: project.localPath })}.`,
    );
  }
  if (project.status !== "active") throw new Error("El proyecto no está activo en MCP-SDD.");
  return { projectId: project.projectId, status: project.status, version: project.version };
}

export async function archiveMcpProject(
  host: PostgresRequirementApprovalRepository,
  hostApprovalReady: boolean,
  id: string,
  name: string,
  root: string,
): Promise<void> {
  if (!hostApprovalReady) {
    throw new Error("Configura el rol host de MCP-SDD para dar de baja proyectos.");
  }
  const result = await host.archiveProject(id, name, root);
  if (result.archived !== true) {
    throw new Error(result.reason === "open_changes"
      ? "Quedan cambios abiertos en MCP-SDD. Completa la validación final antes de archivar."
      : "MCP-SDD no ha confirmado la identidad o el estado del proyecto.");
  }
}

async function repositoryUrl(path: string): Promise<string> {
  try {
    const { execFile } = await import("node:child_process");
    const { promisify } = await import("node:util");
    const result = await promisify(execFile)(
      "git",
      ["remote", "get-url", "origin"],
      { cwd: path },
    );
    const remote = result.stdout.trim();
    if (/^https?:\/\//i.test(remote)) {
      const url = new URL(remote);
      url.username = "";
      url.password = "";
      url.search = "";
      url.hash = "";
      return url.href;
    }
    if (remote) return remote;
  } catch {
    // A newly initialized local-only project has no remote.
  }
  return `file://${resolve(path)}`;
}
