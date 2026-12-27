import assert from "node:assert/strict";
import test from "node:test";
import { DEFAULT_AGENT_PROFILES, copilotMcpServers, sdkSessionToolFilters, validateAgentToolPolicy } from "../../SDD_v4/agent_session/index.js";
import { canAgentPermissionBeAutoApproved, isAgentToolAllowed, isPermissionAllowed } from "../../SDD_v4/agent_session/definitions/tool-policy.js";

test("tool policies compile to exact per-session SDK filters and MCP config", () => {
  const testPolicy = DEFAULT_AGENT_PROFILES.find((profile) => profile.phase === "testing")!.toolPolicy;
  assert.ok(sdkSessionToolFilters(testPolicy).includes("builtin:rg"));
  assert.deepEqual(sdkSessionToolFilters(testPolicy, {
    playwright: ["browser_navigate", "browser_snapshot"],
    "computer-use": ["exec_js"],
  }).slice(-3), [
    "mcp:playwright-browser_navigate",
    "mcp:playwright-browser_snapshot",
    "mcp:computer-use-exec_js",
  ]);
  const computerUse = { type: "local" as const, command: "/copilot/plugins/computer-use/computer-use-mcp", args: [], tools: ["*"] };
  assert.deepEqual(Object.keys(copilotMcpServers(testPolicy, undefined, { "computer-use": computerUse })), ["playwright", "computer-use"]);
  assert.throws(() => copilotMcpServers(testPolicy), /definición builtin/);
  const planPolicy = DEFAULT_AGENT_PROFILES.find((profile) => profile.phase === "planning")!.toolPolicy;
  assert.deepEqual(copilotMcpServers(planPolicy), {});
  assert.ok(sdkSessionToolFilters(planPolicy).includes("builtin:rg"));
});

test("tool policy validation fails closed for unknown tools and MCP servers", () => {
  assert.throws(() => validateAgentToolPolicy({ tools: ["view", "desktop-control"], allow: [], deny: [], mcpServers: [] }), /fuera del catálogo/);
  assert.throws(() => validateAgentToolPolicy({ tools: ["playwright/*"], allow: [], deny: [], mcpServers: [] }), /requiere el servidor/);
  assert.throws(() => validateAgentToolPolicy({ tools: [], allow: ["missing-server(*)"], deny: [], mcpServers: [] }), /fuera del catálogo/);
});

test("SDK hook permits only assigned tools and applies deny rules over shell allows", () => {
  const planning = DEFAULT_AGENT_PROFILES.find((profile) => profile.phase === "planning")!.toolPolicy;
  const testing = DEFAULT_AGENT_PROFILES.find((profile) => profile.phase === "testing")!.toolPolicy;

  assert.equal(isAgentToolAllowed(planning, "view"), true);
  assert.equal(isAgentToolAllowed(planning, "rg"), true);
  assert.equal(isAgentToolAllowed(planning, "bash"), false);
  assert.equal(isAgentToolAllowed(planning, "playwright-browser_navigate"), false);
  assert.equal(isAgentToolAllowed(testing, "playwright-browser_navigate"), true);
  assert.equal(isAgentToolAllowed(testing, "computer-use-exec_js"), true);
  assert.equal(isAgentToolAllowed(testing, "mcp:unknown-tool"), false);

  assert.equal(isPermissionAllowed(testing, { kind: "shell", fullCommandText: "npm test" }), true);
  assert.equal(isPermissionAllowed(testing, {
    kind: "shell",
    fullCommandText: "git status --short && node --version && npm --version",
    commandSegments: [
      { fullCommandText: "git status --short" },
      { fullCommandText: "node --version" },
      { fullCommandText: "npm --version" },
    ],
  }), true);
  assert.equal(isPermissionAllowed(
    DEFAULT_AGENT_PROFILES.find((profile) => profile.phase === "execution")!.toolPolicy,
    {
      kind: "shell",
      fullCommandText: "git status --short && ls -la && ls -la src 2>/dev/null || true",
      commandSegments: [
        { fullCommandText: "git status --short" },
        { fullCommandText: "ls -la" },
        { fullCommandText: "ls -la src 2>/dev/null" },
        { fullCommandText: "true" },
      ],
    },
  ), true);
  assert.equal(isPermissionAllowed(
    DEFAULT_AGENT_PROFILES.find((profile) => profile.phase === "execution")!.toolPolicy,
    {
      kind: "shell",
      fullCommandText: "npm ci --no-audit --no-fund && npm test && npm run test:ui && git diff --check && test -f package.json && test -f src/calculator.js && test -f src/index.html && test -f README.md",
      commandSegments: [
        { fullCommandText: "npm ci --no-audit --no-fund" },
        { fullCommandText: "npm test" },
        { fullCommandText: "npm run test:ui" },
        { fullCommandText: "git diff --check" },
        { fullCommandText: "test -f package.json" },
        { fullCommandText: "test -f src/calculator.js" },
        { fullCommandText: "test -f src/index.html" },
        { fullCommandText: "test -f README.md" },
      ],
    },
  ), true);
  assert.equal(isPermissionAllowed(
    DEFAULT_AGENT_PROFILES.find((profile) => profile.phase === "testing")!.toolPolicy,
    {
      kind: "shell",
      fullCommandText: "ls -la && git status --short && rg --files -g '*playwright*' -g 'package*.json' -g '!node_modules' && npx playwright install chromium && npm run test:ui",
      commandSegments: [
        { fullCommandText: "ls -la" },
        { fullCommandText: "git status --short" },
        { fullCommandText: "rg --files -g '*playwright*' -g 'package*.json' -g '!node_modules'" },
        { fullCommandText: "npx playwright install chromium" },
        { fullCommandText: "npm run test:ui" },
      ],
    },
  ), true);
  assert.equal(isPermissionAllowed(
    DEFAULT_AGENT_PROFILES.find((profile) => profile.phase === "testing")!.toolPolicy,
    {
      kind: "shell",
      fullCommandText: 'node --version && npm --version && command -v chromium || true; ls -d node_modules 2>/dev/null || true; ls -d "$HOME"/.cache/ms-playwright/* 2>/dev/null | head',
      commandSegments: [
        { fullCommandText: "node --version" },
        { fullCommandText: "npm --version" },
        { fullCommandText: "command -v chromium" },
        { fullCommandText: "true" },
        { fullCommandText: "ls -d node_modules 2>/dev/null" },
        { fullCommandText: "true" },
        { fullCommandText: 'ls -d "$HOME"/.cache/ms-playwright/* 2>/dev/null' },
        { fullCommandText: "head" },
      ],
    },
  ), true);
  assert.equal(isPermissionAllowed(
    DEFAULT_AGENT_PROFILES.find((profile) => profile.phase === "testing")!.toolPolicy,
    {
      kind: "shell",
      fullCommandText: "ls -la tests node_modules/@playwright/test 2>/dev/null; printenv PLAYWRIGHT_BROWSERS_PATH; ls -la .sdd-agent",
      commandSegments: [
        { fullCommandText: "ls -la tests node_modules/@playwright/test 2>/dev/null" },
        { fullCommandText: "printenv PLAYWRIGHT_BROWSERS_PATH" },
        { fullCommandText: "ls -la .sdd-agent" },
      ],
    },
  ), true);
  assert.equal(isPermissionAllowed(
    DEFAULT_AGENT_PROFILES.find((profile) => profile.phase === "execution")!.toolPolicy,
    {
      kind: "shell",
      fullCommandText: "node --version && npm --version && command -v chromium || command -v chromium-browser || command -v google-chrome || true",
      commandSegments: [
        { fullCommandText: "node --version" },
        { fullCommandText: "npm --version" },
        { fullCommandText: "command -v chromium" },
        { fullCommandText: "command -v chromium-browser" },
        { fullCommandText: "command -v google-chrome" },
        { fullCommandText: "true" },
      ],
    },
  ), true);
  assert.equal(isPermissionAllowed(testing, {
    kind: "shell",
    fullCommandText: 'for browser in chromium; do command -v "$browser" || true; done; node --version',
    commandSegments: [
      { fullCommandText: 'command -v "$browser"' },
      { fullCommandText: "true" },
      { fullCommandText: "node --version" },
    ],
  }), true);
  assert.equal(isPermissionAllowed(testing, {
    kind: "shell",
    fullCommandText: "pwd && git status --short && ls -la && find . -name AGENTS.md",
    commandSegments: [
      { fullCommandText: "pwd" },
      { fullCommandText: "git status --short" },
      { fullCommandText: "ls -la" },
      { fullCommandText: "find . -name AGENTS.md" },
    ],
  }), true);
  assert.equal(isPermissionAllowed(testing, {
    kind: "shell",
    fullCommandText: "git status --short && git push origin main",
    commandSegments: [
      { fullCommandText: "git status --short" },
      { fullCommandText: "git push origin main" },
    ],
  }), false);
  assert.equal(isPermissionAllowed(testing, {
    kind: "shell",
    fullCommandText: "node --version && rm -rf /tmp/demo",
    commandSegments: [
      { fullCommandText: "node --version" },
      { fullCommandText: "rm -rf /tmp/demo" },
    ],
  }), false);
  assert.equal(isPermissionAllowed(testing, { kind: "shell", fullCommandText: "git push origin main" }), false);
  assert.equal(isPermissionAllowed(testing, { kind: "shell", fullCommandText: "git push origin main" }), false);
});

test("permission approval requires profile policy, no managed hold, and a host or outer sandbox", () => {
  const execution = DEFAULT_AGENT_PROFILES.find((profile) => profile.phase === "execution")!.toolPolicy;
  const request = { kind: "shell", fullCommandText: "npm test" };

  assert.equal(canAgentPermissionBeAutoApproved(execution, request, {}, false), false);
  assert.equal(canAgentPermissionBeAutoApproved(execution, request, {}, true), true);
  assert.equal(canAgentPermissionBeAutoApproved(execution, request, { hostAutoApprovalAllowed: true }, false), true);
  assert.equal(canAgentPermissionBeAutoApproved(
    execution,
    { ...request, managedApprovalRequired: true },
    { hostAutoApprovalAllowed: true },
    true,
  ), false);
  assert.equal(canAgentPermissionBeAutoApproved(execution, {
    kind: "shell",
    fullCommandText: "git push origin main",
  }, {}, true), false);
});

