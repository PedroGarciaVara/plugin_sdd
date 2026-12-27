import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdir, opendir, realpath, stat } from "node:fs/promises";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { promisify } from "node:util";
import { initializeProject } from "../flujo_SDD/adapters/git-adapter.js";
import type { Project } from "@sdd-v4/domain";
import type { ProjectMcpIdentity } from "../flujo_SDD/ports/traceability.js";

const exec = promisify(execFile);

export type ProjectRegistrationMode = "new" | "existing";

export class ProjectRegistrationError extends Error {
  constructor(
    readonly statusCode: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

type ProjectStorePort = {
  listProjects(): Project[];
  saveProject(project: Project): void;
};

type ProjectMcpPort = {
  registerProject(name: string, localPath: string): Promise<ProjectMcpIdentity>;
};

export type RegisterProjectInput = {
  name: string;
  workspaceRoot: string;
  body: Record<string, unknown>;
};

export type RegisterProjectResult = {
  project: Project;
  idempotent: boolean;
};

export async function registerProject(
  input: RegisterProjectInput,
  dependencies: {
    store: ProjectStorePort;
    mcp: ProjectMcpPort;
    pendingProjectCreations: Map<string, Promise<RegisterProjectResult>>;
  },
): Promise<RegisterProjectResult> {
  if (!isAbsolute(input.workspaceRoot)) {
    throw new ProjectRegistrationError(400, "INVALID_WORKSPACE_ROOT", "workspaceRoot debe ser una ruta absoluta.");
  }
  const mode = parseMode(input.body);
  const root = resolve(input.workspaceRoot);
  const workspace = await resolveWorkspace(root, mode);
  const creationKey = `${input.name}\0${workspace}`;
  let creation = dependencies.pendingProjectCreations.get(creationKey);
  if (!creation) {
    for (const key of dependencies.pendingProjectCreations.keys()) {
      const [name, path] = key.split("\0");
      if (name === input.name || path === workspace) {
        throw new ProjectRegistrationError(409, "REGISTRATION_BUSY", "El nombre o la ruta están en proceso de registro.");
      }
    }
    creation = createOrRecoverProject(
      { ...input, workspaceRoot: workspace, mode },
      dependencies.store,
      dependencies.mcp,
    );
    dependencies.pendingProjectCreations.set(creationKey, creation);
  }
  try {
    return await creation;
  } finally {
    if (dependencies.pendingProjectCreations.get(creationKey) === creation) {
      dependencies.pendingProjectCreations.delete(creationKey);
    }
  }
}

function parseMode(body: Record<string, unknown>): ProjectRegistrationMode {
  if (body.mode === "new" || body.mode === "existing") return body.mode;
  if (body.mode !== undefined) throw new ProjectRegistrationError(400, "INVALID_MODE", "Elige un proyecto nuevo o existente.");
  if (body.initializeGit === true) return "new";
  if (body.initializeGit === false || body.initializeGit === undefined) return "existing";
  throw new ProjectRegistrationError(400, "INVALID_MODE", "mode debe ser 'new' o 'existing'.");
}

async function resolveWorkspace(path: string, mode: ProjectRegistrationMode): Promise<string> {
  if (mode === "existing") {
    return ensureExistingWorkspace(path);
  }
  const info = await stat(path).catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return null;
    throw error;
  });
  if (info === null) return canonicalForMissingPath(path);
  if (!info.isDirectory()) {
    throw new ProjectRegistrationError(400, "WORKSPACE_NOT_DIRECTORY", "workspaceRoot no es un directorio.");
  }
  return realpath(path);
}

async function ensureNewWorkspace(path: string): Promise<string> {
  const existingDirectory = await stat(path)
    .then((entry) => entry.isDirectory())
    .catch((error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") return false;
      throw error;
    });
  if (existingDirectory) {
    const empty = await isDirectoryEmpty(path);
    if (!empty) {
      throw new ProjectRegistrationError(
        409,
        "WORKSPACE_NOT_EMPTY",
        "mode=new solo permite crear proyectos en directorios vacíos.",
      );
    }
  } else {
    await mkdir(path, { recursive: true });
  }
  const canonical = await realpath(path);
  await initializeProject(canonical, true);
  return canonical;
}

async function ensureExistingWorkspace(path: string): Promise<string> {
  const info = await stat(path).catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") {
      throw new ProjectRegistrationError(
        400,
        "WORKSPACE_NOT_FOUND",
        "mode=existing requiere un directorio ya existente.",
      );
    }
    throw error;
  });
  if (!info.isDirectory()) {
    throw new ProjectRegistrationError(400, "WORKSPACE_NOT_DIRECTORY", "workspaceRoot no es un directorio.");
  }
  const canonical = await realpath(path);
  await assertGitRootWithHead(canonical);
  return canonical;
}

async function createOrRecoverProject(
  input: RegisterProjectInput & { mode: ProjectRegistrationMode },
  store: ProjectStorePort,
  mcp: ProjectMcpPort,
): Promise<RegisterProjectResult> {
  const projects = store.listProjects();
  const duplicate = projects.find((project) =>
    project.name === input.name && project.workspaceRoot === input.workspaceRoot
  );
  if (projects.some(project => project !== duplicate && project.mcpStatus !== "pending" &&
    (project.name === input.name || project.workspaceRoot === input.workspaceRoot))) {
    throw new ProjectRegistrationError(409, "PROJECT_CONFLICT", "El nombre o la ruta ya pertenecen a otro proyecto.");
  }
  if (duplicate) {
    if (duplicate.mcpStatus === "archived") {
      throw new ProjectRegistrationError(409, "PROJECT_ARCHIVED", "El proyecto está archivado y no puede reactivarse.");
    }
    await assertGitRootWithHead(input.workspaceRoot);
    if (duplicate.mcpProjectId && duplicate.mcpStatus && duplicate.mcpVersion > 0) {
      return { project: duplicate, idempotent: true };
    }
    const recovered = await assignMcpIdentity(duplicate, mcp);
    store.saveProject(recovered);
    return { project: recovered, idempotent: true };
  }
  let projectRoot = input.workspaceRoot;
  if (input.mode === "new") {
    projectRoot = await ensureNewWorkspace(projectRoot);
  }
  const createdAt = new Date().toISOString();
  const pending: Project = {
    id: `project-${randomUUID()}`,
    name: input.name,
    workspaceRoot: projectRoot,
    repoRoot: projectRoot,
    createdAt,
    mcpProjectId: "",
    mcpStatus: "pending",
    mcpVersion: 0,
  };
  store.saveProject(pending);
  const completed = await assignMcpIdentity(pending, mcp);
  store.saveProject(completed);
  return { project: completed, idempotent: false };
}

async function assignMcpIdentity(project: Project, mcp: ProjectMcpPort): Promise<Project> {
  const identity = await mcp.registerProject(project.name, project.workspaceRoot);
  if (identity.status !== "active") {
    throw new ProjectRegistrationError(409, "PROJECT_ARCHIVED", "El proyecto no está activo en MCP-SDD.");
  }
  return {
    ...project,
    mcpProjectId: identity.projectId,
    mcpStatus: identity.status,
    mcpVersion: identity.version,
  };
}

async function isDirectoryEmpty(path: string): Promise<boolean> {
  const directory = await opendir(path);
  try {
    const item = await directory.read();
    return item === null;
  } finally {
    await directory.close();
  }
}

async function canonicalForMissingPath(path: string): Promise<string> {
  const parts: string[] = [];
  let candidate = path;
  while (true) {
    const info = await stat(candidate).catch((error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") return null;
      throw error;
    });
    if (info) {
      if (!info.isDirectory()) {
        throw new ProjectRegistrationError(400, "WORKSPACE_NOT_DIRECTORY", "workspaceRoot no es un directorio.");
      }
      const canonicalAncestor = await realpath(candidate);
      return resolve(canonicalAncestor, ...parts.reverse());
    }
    const parent = dirname(candidate);
    if (parent === candidate) {
      throw new ProjectRegistrationError(400, "WORKSPACE_NOT_FOUND", "No se pudo resolver workspaceRoot.");
    }
    parts.push(candidate.slice(parent.length + 1));
    candidate = parent;
  }
}

async function assertGitRootWithHead(path: string): Promise<void> {
  const topLevel = await exec("git", ["rev-parse", "--show-toplevel"], { cwd: path }).catch(() => null);
  if (!topLevel?.stdout.trim()) {
    throw new ProjectRegistrationError(409, "GIT_ROOT_REQUIRED", "mode=existing requiere un repositorio git inicializado.");
  }
  const gitRoot = await realpath(topLevel.stdout.trim());
  if (gitRoot !== path) {
    throw new ProjectRegistrationError(409, "GIT_ROOT_REQUIRED", "workspaceRoot debe apuntar a la raíz del repositorio.");
  }
  const hasHead = await exec("git", ["rev-parse", "--verify", "HEAD"], { cwd: path })
    .then(() => true)
    .catch(() => false);
  if (!hasHead) {
    throw new ProjectRegistrationError(409, "GIT_HEAD_REQUIRED", "mode=existing requiere al menos un commit (HEAD).");
  }
}
