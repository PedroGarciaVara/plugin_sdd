import { expect, test } from "@playwright/test";
import { execFile } from "node:child_process";
import { mkdtemp, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

const exec = promisify(execFile);

type ProjectDto = {
  id: string;
  name: string;
  workspaceRoot: string;
  mode?: "new" | "existing";
};

type GitSnapshot = {
  head: string;
  status: string;
  commitCount: string;
};

async function git(root: string, args: string[]): Promise<string> {
  const result = await exec("git", args, { cwd: root });
  return result.stdout.trim();
}

async function createCommittedRepo(root: string): Promise<void> {
  await writeFile(join(root, "tracked.txt"), "base\n", "utf8");
  await git(root, ["init", "-q"]);
  await git(root, ["add", "tracked.txt"]);
  await git(root, [
    "-c",
    "user.name=SDD E2E",
    "-c",
    "user.email=sdd-e2e@localhost",
    "commit",
    "-q",
    "-m",
    "test: initial commit",
  ]);
}

async function gitSnapshot(root: string): Promise<GitSnapshot> {
  return {
    head: await git(root, ["rev-parse", "HEAD"]),
    status: await git(root, ["status", "--porcelain=v1", "--untracked-files=all"]),
    commitCount: await git(root, ["rev-list", "--count", "HEAD"]),
  };
}

function projectFromCreate(body: unknown): ProjectDto {
  if (typeof body !== "object" || body === null) {
    throw new Error("La respuesta de creación no es un objeto.");
  }
  const envelope = body as Record<string, unknown>;
  const project = (typeof envelope.project === "object" && envelope.project !== null
    ? envelope.project
    : envelope) as ProjectDto;
  return project;
}

test.describe.serial("project API contracts", () => {
  let suiteRoot = "";

  test.beforeAll(async () => {
    suiteRoot = await mkdtemp(join(tmpdir(), "sdd-v4-projects-"));
  });

  test.afterAll(async () => {
    await rm(suiteRoot, { recursive: true, force: true });
  });

  test("mode new creates and registers a project and initializes git", async ({ page }) => {
    const workspaceRoot = await mkdtemp(join(suiteRoot, "new-project-"));
    const name = "Proyecto API nuevo";

    const response = await page.request.post("/api/projects", {
      data: {
        name,
        workspaceRoot,
        mode: "new",
      },
    });

    expect([200, 201], await response.text()).toContain(response.status());
    const project = projectFromCreate(await response.json());
    expect(project.name).toBe(name);
    expect(project.workspaceRoot).toBe(workspaceRoot);
    expect(project.id).toMatch(/^project-/);

    const gitDirectory = await stat(join(workspaceRoot, ".git"));
    expect(gitDirectory.isDirectory()).toBe(true);
    expect(await git(workspaceRoot, ["rev-parse", "--verify", "HEAD"]))
      .not.toBe("");
    expect((await page.request.delete(`/api/projects/${project.id}`, {
      data: { confirmName: project.name },
    })).ok()).toBe(true);
  });

  test("mode existing attaches to git without mutating HEAD or working tree", async ({ page }) => {
    const workspaceRoot = await mkdtemp(join(suiteRoot, "existing-project-"));
    await createCommittedRepo(workspaceRoot);
    await writeFile(join(workspaceRoot, "tracked.txt"), "dirty working tree\n", "utf8");
    await writeFile(join(workspaceRoot, "untracked.txt"), "leave me untouched\n", "utf8");
    const before = await gitSnapshot(workspaceRoot);

    await page.goto("/");
    await page.getByRole("button", { name: "Crear proyecto" }).first().click();
    await page.getByLabel("Modo del proyecto").selectOption("existing");
    await page.getByLabel("Nombre del proyecto").fill("Proyecto API existente");
    await page.getByLabel("Ruta del proyecto").fill(workspaceRoot);
    await page.getByRole("button", { name: "Registrar existente" }).click();
    await expect(page.getByLabel("Proyecto activo").locator("option:checked")).toHaveText("Proyecto API existente");
    const project = { id: await page.getByLabel("Proyecto activo").inputValue(), name: "Proyecto API existente" };

    const after = await gitSnapshot(workspaceRoot);
    expect(after.head).toBe(before.head);
    expect(after.status).toBe(before.status);
    expect(after.commitCount).toBe(before.commitCount);
    expect((await page.request.delete(`/api/projects/${project.id}`, {
      data: { confirmName: project.name },
    })).ok()).toBe(true);
  });

  test("rejects relative and file workspaceRoot routes", async ({ page }) => {
    const relativeResponse = await page.request.post("/api/projects", {
      data: {
        name: "Ruta relativa inválida",
        workspaceRoot: "relative/project",
        mode: "new",
      },
    });
    expect(relativeResponse.status()).toBe(400);

    const fileRoot = join(suiteRoot, "not-a-directory.txt");
    await writeFile(fileRoot, "not a directory\n", "utf8");
    const fileResponse = await page.request.post("/api/projects", {
      data: {
        name: "Ruta archivo inválida",
        workspaceRoot: fileRoot,
        mode: "new",
      },
    });
    expect(fileResponse.status()).toBe(400);
  });

  test("delete archives logically with confirmation and preserves the git repository", async ({ page }) => {
    const workspaceRoot = await mkdtemp(join(suiteRoot, "archive-project-"));
    await createCommittedRepo(workspaceRoot);
    await writeFile(join(workspaceRoot, "tracked.txt"), "preserved dirty state\n", "utf8");
    await writeFile(join(workspaceRoot, "untracked.txt"), "preserved untracked state\n", "utf8");
    const before = await gitSnapshot(workspaceRoot);
    const name = "Proyecto API a archivar";

    const createResponse = await page.request.post("/api/projects", {
      data: {
        name,
        workspaceRoot,
        mode: "existing",
      },
    });
    expect([200, 201]).toContain(createResponse.status());
    const project = projectFromCreate(await createResponse.json());

    const wrongConfirm = await page.request.delete(`/api/projects/${encodeURIComponent(project.id)}`, {
      data: { confirmName: "Nombre incorrecto" },
    });
    expect(wrongConfirm.status()).toBe(409);

    const archiveResponse = await page.request.delete(`/api/projects/${encodeURIComponent(project.id)}`, {
      data: { confirmName: name },
    });
    expect(archiveResponse.status()).toBe(200);
    expect(await archiveResponse.json()).toEqual({ archived: true });

    const listResponse = await page.request.get("/api/projects");
    expect(listResponse.ok()).toBe(true);
    const listBody = await listResponse.json() as { projects: ProjectDto[] };
    expect(listBody.projects.some((item) => item.id === project.id)).toBe(false);
    expect(listBody.projects.some((item) => item.name === name)).toBe(false);

    const gitDirectory = await stat(join(workspaceRoot, ".git"));
    expect(gitDirectory.isDirectory()).toBe(true);
    const after = await gitSnapshot(workspaceRoot);
    expect(after.head).toBe(before.head);
    expect(after.status).toBe(before.status);
    expect(after.commitCount).toBe(before.commitCount);
  });
});
