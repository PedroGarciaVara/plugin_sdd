import { expect, test } from "@playwright/test";
import { execFile } from "node:child_process";
import { access, mkdir, rm, appendFile, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { promisify } from "node:util";

const projectPath = `/tmp/sdd-v4-e2e-project-parent-${process.pid}`;
const projectName = "Proyecto E2E V4";
const projectRoot = join(projectPath, projectName);
const exec = promisify(execFile);

test.describe.serial("SDD V4 local", () => {
  test.beforeAll(async () => {
    await rm(projectPath, { recursive: true, force: true });
    await mkdir(projectPath, { recursive: true });
    await writeFile(join(projectPath, "archivo-del-padre.txt"), "preservar\n", "utf8");
  });

  test("E2E-01: la aplicación renderiza y conecta SSE", async ({ page }) => {
    const consoleErrors: string[] = [];
    page.on("console", (message) => {
      if (message.type() === "error") consoleErrors.push(message.text());
    });
    await page.goto("/");
    await expect(page.getByRole("heading", { name: /SDD Local/ })).toBeVisible();
    await expect(page.getByText("SSE conectado")).toBeVisible({ timeout: 15_000 });
    await expect(page.getByRole("heading", { name: "Sin proyectos" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Crear proyecto" }).first()).toBeVisible();
    await page.getByRole("button", { name: "Crear proyecto" }).first().click();
    await page.getByLabel("Nombre del proyecto").fill("<img src=x onerror=alert(1)>");
    await expect(page.locator("img")).toHaveCount(0);
    await expect(page.getByRole("navigation", { name: "Menús SDD v4" })).toContainText("Sesiones");
    await expect(page.getByRole("navigation", { name: "Menús SDD v4" })).toContainText("Subagentes");
    expect(consoleErrors).toEqual([]);
  });

  test("E2E-02: crea un nuevo proyecto desde cero", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("button", { name: "Crear proyecto" }).first().click();
    await page.getByLabel("Nombre del proyecto").fill(projectName);
    await page.getByLabel("Ruta del proyecto").fill(projectPath);
    await page.getByRole("button", { name: "Crear y registrar" }).click();
    await expect(page.getByText("Proyecto creado desde cero y persistido en SQLite.")).toBeVisible({ timeout: 15_000 });
    await expect(page.getByLabel("Proyecto activo")).toHaveValue(/project-/);
    await expect(page.getByText("Sin requerimientos")).toBeVisible();
    await expect.poll(async () => {
      const response = await page.request.get("/api/projects");
      const body = await response.json() as { projects: Array<{ name: string }> };
      return body.projects.filter((project) => project.name === projectName).length;
    }).toBe(1);
    await access(join(projectRoot, ".git"));
    await expect.poll(async () => (await readFile(join(projectPath, "archivo-del-padre.txt"), "utf8")).trim())
      .toBe("preservar");
    const duplicate = await page.request.post("/api/projects", {
      data: { name: projectName, workspaceRoot: projectRoot, initializeGit: true },
    });
    expect(duplicate.status()).toBe(200);
  });

  test("E2E-03: añade, valida e inicia el flujo LangGraph", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByLabel("Proyecto activo")).toHaveValue(/project-/);
    await page.getByLabel("Título del requerimiento").fill("calculadora");
    await page.getByLabel("Texto del requerimiento").fill("CREAR CALCULADORA CIENTIFICA");
    await page.getByRole("button", { name: "Añadir requerimiento" }).click();
    await expect(page.getByText("Requerimiento añadido. Valídalo antes de iniciar LangGraph.")).toBeVisible();
    const activeId = await page.getByLabel("Proyecto activo").inputValue();
    const earlyArchive = await page.request.delete(`/api/projects/${activeId}`, { data: { confirmName: projectName } });
    expect(earlyArchive.status()).toBe(409);
    await page.getByRole("button", { name: "Validar requerimiento" }).click();
    await expect(page.getByText("Validación aprobada. Ya puedes arrancar el flujo SDD.")).toBeVisible();
    await page.getByRole("button", { name: "Iniciar flujo SDD" }).click();
    await expect(page.getByText("Flujo SDD iniciado con LangGraph; esperando aprobación humana.")).toBeVisible();
    await expect(page.locator(".status.awaiting_approval")).toBeVisible();
    await expect(page.getByRole("button", { name: "Aprobar SPEC" })).toBeVisible();
    await expect(page.locator(".artifact")).toContainText("Calculadora científica local");
    await page.getByLabel("Feedback de rechazo").fill("Añade trazabilidad de la versión SPEC.");
    await page.getByRole("button", { name: "Reject & Re-run Agent" }).click();
    await expect(page.getByText("Feedback aplicado. El agente ha repetido el ciclo y solicita una nueva revisión.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Aprobar SPEC" })).toBeVisible();
    const rejectedSpec = await (await page.request.get("/api/requirements")).json();
    expect(rejectedSpec.requirements.find((item: { title: string }) => item.title === "calculadora")
      .mcpTrace.specificationVersion).toBe(2);
    await page.getByRole("button", { name: "Aprobar SPEC" }).click();
    await expect(page.getByRole("button", { name: "Aprobar plan" })).toBeVisible();
    await page.getByRole("button", { name: "task_plan.md" }).click();
    await expect(page.locator(".artifact")).toContainText("Crear el módulo puro");
    await page.getByLabel("Feedback de rechazo").fill("Añade dependencia del gate de SPEC.");
    await page.getByRole("button", { name: "Reject & Re-run Agent" }).click();
    await expect(page.getByText("Feedback aplicado. El agente ha repetido el ciclo y solicita una nueva revisión.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Aprobar plan" })).toBeVisible();
    const rejectedPlan = await (await page.request.get("/api/requirements")).json();
    expect(rejectedPlan.requirements.find((item: { title: string }) => item.title === "calculadora")
      .mcpTrace.taskPlanRevision).toBe(2);
    await page.getByRole("button", { name: "Aprobar plan" }).click();
    await expect(page.getByRole("button", { name: "Approve & Commit" })).toBeVisible();
    await expect(page.getByText("Checks deterministas locales")).toBeVisible();
    await expect(page.getByText("validate_runtime", { exact: true }).first()).toBeVisible();
    await expect(page.locator(".artifact")).toContainText("Calculadora científica local");
    await page.getByRole("button", { name: "task_plan.md" }).click();
    await expect(page.locator(".artifact")).toContainText("Crear el módulo puro");
    await page.getByRole("button", { name: "Git Diff" }).click();
    await expect(page.locator(".artifact")).toContainText("src/calculator.mjs");

    await page.reload();
    await expect(page.locator(".status.awaiting_approval")).toBeVisible();
    await page.getByLabel("Feedback de rechazo").fill("Añade trazabilidad del intento de revisión.");
    await page.getByRole("button", { name: "Reject & Re-run Agent" }).click();
    await expect(page.getByText("Feedback aplicado. El agente ha repetido el ciclo y solicita una nueva revisión.")).toBeVisible();
    await expect(page.locator(".status.awaiting_approval")).toBeVisible();
    const pending = await (await page.request.get("/api/requirements")).json();
    const reviewed = pending.requirements.find((item: { title: string }) => item.title === "calculadora");
    const file = join(reviewed.worktreePath, "src", "calculator.mjs");
    const original = await readFile(file);
    try {
      await appendFile(file, "\n// modificación posterior al control\n");
      const response = page.waitForResponse(r => r.url().endsWith("/approve"));
      await page.getByRole("button", { name: "Approve & Commit" }).click();
      expect((await response).status()).toBe(409);
      await expect(page.getByText("El contenido ha cambiado desde la verificación.")).toBeVisible();
      await expect(page.locator(".status.awaiting_approval")).toBeVisible();
    } finally {
      await writeFile(file, original);
    }
    await page.getByRole("button", { name: "Approve & Commit" }).click();
    await expect(page.locator(".status.completed")).toBeVisible();

    const response = await page.request.get("/api/requirements");
    const body = await response.json() as {
      requirements: Array<{
        id: string;
        title: string;
        stage: string;
        status: string;
        attempt: number;
        worktreePath: string;
        checks: unknown[];
        specMarkdown: string;
        taskPlanMarkdown: string;
      }>;
    };
    const requirement = body.requirements.find((item) => item.title === "calculadora");
    expect(requirement?.stage).toBe("terminal");
    expect(requirement?.status).toBe("completed");
    expect(requirement?.attempt).toBe(2);
    expect(requirement?.checks.length).toBeGreaterThanOrEqual(8);
    expect(requirement?.specMarkdown).toContain("Calculadora científica local");
    expect(requirement?.taskPlanMarkdown).toContain("Crear el módulo puro");
    expect(requirement?.worktreePath).toBeTruthy();
    await access(join(requirement!.worktreePath, "src", "calculator.mjs"));
    const testRun = await exec("npm", ["test"], { cwd: requirement!.worktreePath });
    expect(testRun.stdout).toContain("pass 3");
    const commit = await exec("git", ["log", "-1", "--pretty=%s"], { cwd: requirement!.worktreePath });
    expect(commit.stdout.trim()).toMatch(/^feat: implementar req-/);

    await page.getByRole("button", { name: "Canvas Req → Test" }).click();
    await expect(page.getByRole("heading", { name: "1 · Requisitos" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "2 · Especificaciones" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "3 · Planes de tareas" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "4 · Tareas" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "5 · Tests" })).toBeVisible();

    await page.getByRole("button", { name: "Sesiones", exact: true }).click();
    await expect(page.locator(".session-card")).toHaveCount(26);
    await expect(page.locator(".session-card").filter({ hasText: "requirements-agent" }).first()).toBeVisible();
    await expect(page.locator(".session-card").filter({ hasText: "plan-task-agent" }).first()).toBeVisible();
    await expect(page.locator(".session-card").filter({ hasText: "execute-agent" }).first()).toBeVisible();
    await expect(page.locator(".session-card").filter({ hasText: "test-agent" }).first()).toBeVisible();
    await expect(page.locator(".session-card").filter({ hasText: "T-01" }).first()).toBeVisible();
    await expect(page.locator(".timeline-entry").first()).toBeVisible();

    await page.getByRole("button", { name: "Subagentes", exact: true }).click();
    await expect(page.getByRole("heading", { name: /Configurar requirements-agent/ })).toBeVisible();
    await expect(page.getByText("planning · auto", { exact: true })).toBeVisible();

    await page.getByRole("button", { name: "LangGraph Studio", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Inspector del flujo de agentes" })).toBeVisible();
    await expect(page.getByText("Servidor Studio a nivel de proyecto")).toBeVisible();
    await expect(page.locator(".workflow-node")).toHaveCount(23);
    await expect(page.locator(".workflow-node.agent")).toHaveCount(5);
    await expect(page.locator(".workflow-node.current")).toContainText("Estado terminal");
    await page.getByRole("button", { name: /Generar especificación/ }).click();
    await expect(page.getByRole("heading", { name: "Generar especificación" })).toBeVisible();
    await expect(page.getByText(/Produce spec\.md mediante el subagente/)).toBeVisible();

    const topologyResponse = await page.request.get("/api/langgraph/topology");
    expect(topologyResponse.ok()).toBe(true);
    const topology = await topologyResponse.json() as {
      graph: { nodes: unknown[]; edges: unknown[]; mermaid: string };
      studio: { command: string; apiUrl: string };
    };
    expect(topology.graph.nodes).toHaveLength(23);
    expect(topology.graph.edges).toHaveLength(33);
    expect(topology.graph.mermaid).toContain("human_approval");
    expect(topology.studio.command).toBe("npm run studio");
    expect(topology.studio.apiUrl).toBe("http://127.0.0.1:2024");

    // The test MCP returns an empty canvas. Never claim these tasks were closed.
    const accepted = await page.request.post(`/api/requirements/${requirement!.id}/accept-final`, { data: {} });
    expect(accepted.status()).toBe(409);
    const final = await accepted.json();
    expect(final.error).toBe("TASKS_NOT_CLOSED");
    expect(final.message).toContain("T-01");
  });

  test("E2E-04: archivar conserva el commit y bloquea escrituras posteriores", async ({ page }) => {
    await page.goto("/");
    const selector = page.getByLabel("Proyecto activo");
    await expect(selector).toHaveValue(/project-/);
    const id = await selector.inputValue();
    const head = await exec("git", ["rev-parse", "HEAD"], { cwd: projectPath });
    await page.getByRole("button", { name: "Archivar proyecto" }).click();
    const confirm = page.getByRole("button", { name: "Confirmar archivo" });
    await expect(confirm).toBeDisabled();
    await page.getByLabel("Confirmación del nombre").fill(projectName);
    await confirm.click();
    await expect(page.getByRole("heading", { name: "Sin proyectos" })).toBeVisible();
    await page.reload();
    await expect(page.getByRole("heading", { name: "Sin proyectos" })).toBeVisible();
    expect((await exec("git", ["rev-parse", "HEAD"], { cwd: projectPath })).stdout).toBe(head.stdout);
    expect((await page.request.post("/api/requirements", {
      data: { projectId: id, title: "nuevo", text: "nuevo" },
    })).status()).toBe(409);
    expect((await page.request.post("/api/projects", {
      data: { name: projectName, workspaceRoot: projectPath, mode: "existing" },
    })).status()).toBe(409);
    expect((await (await page.request.get("/api/requirements")).json()).requirements).toHaveLength(0);
  });

  test.afterAll(async () => {
    await rm(resolve(process.env.SDD_E2E_DATA_DIR ?? "../artifact_session_agent/.playwright-artifacts/data"), {
      recursive: true,
      force: true,
    });
    await rm(projectPath, { recursive: true, force: true });
  });
});
