import { defineConfig } from "@playwright/test";
import { resolve } from "node:path";

const artifactRoot = resolve("../artifact_session_agent/.playwright-artifacts");
const dataRoot = resolve(artifactRoot, `data-${process.pid}-${Date.now()}`);
const uiPort = Number(process.env.SDD_E2E_UI_PORT ?? 5194);
const backendPort = Number(process.env.SDD_E2E_BACKEND_PORT ?? 4294);
const serverLog = process.env.SDD_E2E_SERVER_LOG;

process.env.SDD_E2E_DATA_DIR = dataRoot;

export default defineConfig({
  testDir: "../tests/e2e",
  timeout: 45_000,
  workers: 1,
  fullyParallel: false,
  reporter: [["list"]],
  outputDir: `${artifactRoot}/results`,
  use: {
    baseURL: `http://127.0.0.1:${uiPort}`,
    headless: true,
    trace: "off",
    ...(process.env.SDD_REAL_E2E_BROWSERS_PATH ? {
      launchOptions: { env: { ...process.env, PLAYWRIGHT_BROWSERS_PATH: process.env.SDD_REAL_E2E_BROWSERS_PATH } },
    } : {}),
  },
  webServer: {
    command: serverLog ? `npm run dev > ${JSON.stringify(serverLog)} 2>&1` : "npm run dev",
    url: `http://127.0.0.1:${uiPort}`,
    timeout: 120_000,
    reuseExistingServer: false,
    env: {
      ...process.env,
      SDD_DATA_DIR: dataRoot,
      SDD_PORT: String(backendPort),
      SDD_UI_PORT: String(uiPort),
      SDD_MCP_TEST_MODE: "1",
      SDD_AGENT_RUNTIME: process.env.SDD_TEST_REAL_AGENTS === "1" ? "copilot" : "fixture",
      ...(process.env.SDD_TEST_REAL_AGENTS === "1" ? {
        SDD_TEST_REAL_AGENTS: "1",
        SDD_SKILL_MODE: process.env.SDD_SKILL_MODE ?? "active",
        SDD_SKILL_PROJECT: process.env.SDD_SKILL_PROJECT ?? "*",
        SDD_SKILL_PHASES: process.env.SDD_SKILL_PHASES ?? "requirements,planning,execution,testing,documentation",
        SDD_SKILL_TOKENIZER: process.env.SDD_SKILL_TOKENIZER ?? "fixture-v1",
        SDD_SKILL_DATABASE_URL: process.env.SDD_SKILL_DATABASE_URL ?? "",
      } : {}),
      SDD_RESUME_EVENT_TOKEN: "isolated-playwright-resume-fixture",
    },
  },
});
