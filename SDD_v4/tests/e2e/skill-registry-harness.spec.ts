import { expect, test, type APIRequestContext } from "@playwright/test";
import { access, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";

const root = `/tmp/sdd-v4-test_harness_4-${process.pid}`;
const exec = promisify(execFile);

async function waitForRequirement(
  request: APIRequestContext,
  requirementId: string,
  matches: (requirement: {status:string;stage:string}) => boolean,
  timeoutMs: number,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const body = await (await request.get("/api/requirements")).json() as {
      requirements: Array<{id:string;status:string;stage:string;summary:string}>;
    };
    const requirement = body.requirements.find((item) => item.id === requirementId);
    if (requirement?.status === "blocked") {
      throw new Error(`El flujo SDD quedó bloqueado en ${requirement.stage}: ${requirement.summary}`);
    }
    if (requirement && matches(requirement)) return;
    await new Promise((resolve) => setTimeout(resolve, 1_000));
  }
  throw new Error(`El requisito ${requirementId} no alcanzó la etapa esperada antes del timeout.`);
}

test("test_harness_4 crea proyecto y ejecuta la calculadora científica web por el flujo SDD", async ({request}) => {
  test.setTimeout(process.env.SDD_TEST_REAL_AGENTS === "1" ? 30 * 60_000 : 45_000);
  const health=await (await request.get("/api/health")).json() as {agentRuntime:string;mcp:string};
  expect(health.mcp).toBe("test");
  expect(health.agentRuntime).toBe(process.env.SDD_TEST_REAL_AGENTS === "1" ? "copilot" : "fixture");
  await rm(root,{recursive:true,force:true});
  try {
    const created=await request.post("/api/projects",{data:{name:"test_harness_4",workspaceRoot:root,mode:"new"}});
    expect(created.status()).toBe(201);
    const project=(await created.json()).project as {id:string;name:string};
    expect(project.name).toBe("test_harness_4");
    const requirementResponse=await request.post("/api/requirements",{data:{
      projectId:project.id,title:"Calculadora científica web",
      text:"Crear una calculadora científica web accesible desde teclado. Incluye +, -, *, /, paréntesis, potencia, raíz cuadrada, sin, cos, tan, ln, log10 y las constantes pi y e; las funciones trigonométricas usan radianes y se respeta la precedencia matemática. Acepta expresiones escritas y botones, muestra errores de sintaxis, dominio y división por cero, conserva el historial de resultados y ofrece diseño adaptable. Separa el módulo de cálculo de la interfaz. Usa Node.js sin dependencias de runtime, node:test para las pruebas unitarias y Playwright para las pruebas de interfaz. Documenta instalación, ejecución y pruebas en README. La etapa de ejecución debe crear el producto completo, incluyendo package.json, src/calculator.js, src/index.html y README.md; la etapa de pruebas comprobará y ejecutará esos artefactos. El parser debe rechazar 1e3 con error de sintaxis y terminar sin bloquear.",
    }});
    expect(requirementResponse.status()).toBe(201);
    const requirement=(await requirementResponse.json()).requirement as {id:string};
    expect((await request.post(`/api/requirements/${requirement.id}/validate`)).status()).toBe(200);
    const started=await request.post(`/api/requirements/${requirement.id}/start`,{data:{}});
    expect(started.status(),await started.text()).toBe(200);
    const completionTimeout=process.env.SDD_TEST_REAL_AGENTS === "1" ? 25 * 60_000 : 20_000;
    await waitForRequirement(request,requirement.id,(item)=>item.stage==="specification_approval",20_000);
    const planApproval=await request.post(`/api/requirements/${requirement.id}/approve`,{data:{}});
    expect(planApproval.status(),(await planApproval.text()).slice(0,500)).toBe(202);
    await waitForRequirement(request,requirement.id,(item)=>item.stage==="task_plan_approval",completionTimeout);
    const executionApproval=await request.post(`/api/requirements/${requirement.id}/approve`,{data:{}});
    expect(executionApproval.status(),(await executionApproval.text()).slice(0,500)).toBe(202);
    await waitForRequirement(request,requirement.id,(item)=>item.status==="awaiting_approval",completionTimeout);
    const requirements=await (await request.get("/api/requirements")).json();
    const result=requirements.requirements.find((item:{id:string})=>item.id===requirement.id) as {
      stage:string;worktreePath:string;specMarkdown:string;taskPlanMarkdown:string;checks:unknown[];
    };
    expect(result.stage).toBe("human_approval");
    expect(result.specMarkdown).toMatch(/calculadora científica/i);
    if(process.env.SDD_TEST_REAL_AGENTS !== "1") expect(result.taskPlanMarkdown).toContain("módulo puro");
    expect(result.checks.length).toBeGreaterThanOrEqual(6);
    if(process.env.SDD_TEST_REAL_AGENTS === "1") {
      await access(join(result.worktreePath,"src","calculator.js"));
      const testFiles=await readdir(join(result.worktreePath,"tests"));
      expect(testFiles.some(file=>/\.(?:test|spec)\.[cm]?js$/i.test(file))).toBe(true);
      await access(join(result.worktreePath,"test-results.md"));
    } else await access(join(result.worktreePath,"src","calculator.mjs"));
    await access(join(result.worktreePath,"README.md"));
    const sessions=(await (await request.get(`/api/sessions?requirementId=${requirement.id}`)).json()).sessions;
    expect(sessions.map((s:{phase:string})=>s.phase)).toEqual(expect.arrayContaining(["requirements","planning","execution","testing","documentation"]));
    if (process.env.SDD_TEST_REAL_AGENTS === "1") {
      const expected = JSON.parse(await readFile(process.env.SDD_REAL_SKILL_SEED_MANIFEST!,"utf8")) as Record<string,string>;
      const realSessions = sessions as Array<{id:string;phase:string;runtime:string;skillDecision?:{
        selector?:string;status:string;delivery:string;revision:number|null;contextAgentSessionId?:string;skillAgentSessionId?:string;
        candidatesConsidered?:string[];versions:Array<{id:string}>;
      }}>;
      expect(realSessions.length).toBeGreaterThanOrEqual(5);
      for (const phase of ["requirements","planning","execution","testing","documentation"]) {
        const phaseSessions=realSessions.filter(session=>session.phase===phase);
        expect(phaseSessions.length,`sessions for ${phase}`).toBeGreaterThan(0);
        for(const session of phaseSessions) {
          expect(session.runtime).toBe("copilot");
          expect(session.skillDecision?.selector).toBe("skill-registry-agent");
          expect(session.skillDecision?.status).toBe("selected");
          expect(session.skillDecision?.delivery).toBe("confirmed");
          expect(session.skillDecision?.contextAgentSessionId).toBeTruthy();
          expect(session.skillDecision?.skillAgentSessionId).toBeTruthy();
          expect(session.skillDecision?.revision).toBeGreaterThan(0);
          expect(session.skillDecision?.candidatesConsidered).toContain(expected[phase]);
          expect(session.skillDecision?.versions.map(version=>version.id)).toEqual([expected[phase]]);
        }
      }
      for(const [phase,versionId] of Object.entries(expected)) {
        const marker=`SKILLREGISTRY_${phase.toUpperCase()}`;
        await exec("rg",["--hidden","--fixed-strings","--quiet",marker,result.worktreePath]);
        expect(versionId).toBeTruthy();
      }
      if(process.env.SDD_REAL_SKILL_REPORT) await writeFile(process.env.SDD_REAL_SKILL_REPORT,JSON.stringify({
        project,requirement,result:{stage:result.stage,checks:result.checks.length},sessions:realSessions.map(session=>({
          id:session.id,phase:session.phase,runtime:session.runtime,decision:session.skillDecision,
        })),
      },null,2));
    } else {
      for (const session of sessions as Array<{phase:string;skillDecision?:unknown}>) {
        expect(session.skillDecision).toBeUndefined();
      }
    }
    const verified=await exec("npm",["test"],{cwd:result.worktreePath});
    if(process.env.SDD_TEST_REAL_AGENTS === "1") expect(verified.stdout).toMatch(/# pass\s+[1-9]\d*/);
    else expect(verified.stdout).toContain("pass 3");
  } finally {
    await rm(root,{recursive:true,force:true});
  }
});
