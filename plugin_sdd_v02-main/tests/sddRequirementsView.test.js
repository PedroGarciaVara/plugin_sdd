const assert = require('node:assert/strict');
const fs = require('node:fs');
const Module = require('node:module');
const path = require('node:path');
const test = require('node:test');
const { chromium } = require('@playwright/test');
const { Client } = require('@modelcontextprotocol/sdk/client/index.js');
const { StdioClientTransport } = require('@modelcontextprotocol/sdk/client/stdio.js');
const { shouldApplyCascadeResponse } = require('../dist/ui/cascadeGeneration');
const { renderMarkdown } = require('../dist/ui/markdownRenderer');
const panels = [];
const vscodeStub = {
  ViewColumn: { One: 1, Beside: 2 },
  window: {
    createWebviewPanel: () => {
      const listeners = [];
      const panel = {
        title: '',
        webview: {
          html: '',
          messages: [],
          postMessage: async (message) => panel.webview.messages.push(message),
          onDidReceiveMessage: (listener) => {
            listeners.push(listener);
            return { dispose: () => {} };
          },
          receive: async (message) => listeners.forEach((listener) => listener(message)),
        },
        onDidDispose: () => {},
        reveal: () => {},
      };
      panels.push(panel);
      return panel;
    },
  },
};
const originalLoad = Module._load;
Module._load = function loadWithVscodeStub(request, parent, isMain) {
  return request === 'vscode' ? vscodeStub : originalLoad.call(this, request, parent, isMain);
};
const { SddRequirementsView, requirementsHtml } = require('../dist/ui/sddRequirementsView');
Module._load = originalLoad;
let browserPromise;

test.after(async () => {
  if (browserPromise) await (await browserPromise).close();
});

async function createRequirementsPage() {
  browserPromise ??= chromium.launch({
    headless: true,
    ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE
      ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE } : {}),
  });
  const page = await (await browserPromise).newPage({ viewport: { width: 1280, height: 850 } });
  page.setDefaultTimeout(3000);
  const html = requirementsHtml();
  const nonce = /<script nonce="([^"]+)"/.exec(html)[1];
  const bridge = '<script nonce="' + nonce + '"> window.testMessages=[];window.acquireVsCodeApi=()=>({postMessage:message=>window.testMessages.push(message)});window.deliver=message=>window.dispatchEvent(new MessageEvent("message",{data:message}));</script>';
  await page.setContent(html.replace('<script nonce=', `${bridge}<script nonce=`));
  await page.evaluate(() => window.testMessages.splice(0));
  return page;
}

function deliver(page, message) {
  return page.evaluate((value) => window.deliver(value), message);
}

test('Playwright DOM clicks preserve cascade IDs and render full Markdown safely', async () => {
  const page = await createRequirementsPage();
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));
  await page.evaluate(() => window.postMessage({
    type: 'requirements', state: 'ready', columns: ['title'], rows: [
      { requirement_id: 'req-05', title: 'REQ-05', description: 'summary only' },
    ],
  }, '*'));

  await page.locator('#requirements tbody tr').click();
  assert.equal(await page.locator('.detail-body').textContent(), 'Cargando detalle...');
  const requirementMessages = await page.evaluate(() => window.testMessages.splice(0));
  const correlation_id = requirementMessages[0].correlation_id;
  assert.deepEqual(requirementMessages.map(({ type }) => type), [
    'selection_start', 'load_detail', 'list_specifications',
  ]);
  assert.equal(requirementMessages[0].artifact_type, 'requirement');
  assert.equal(requirementMessages[1].artifact_id, 'req-05');
  assert.equal(requirementMessages[2].requirement_id, 'req-05');
  assert.ok(requirementMessages.every((message) => message.correlation_id === correlation_id));
  await deliver(page, { type: 'cascade_loading', target: 'specifications' });
  assert.equal(await page.locator('#message').textContent(), 'Cargando...');
  assert.equal(await page.locator('#specifications').isVisible(), false);
  await deliver(page, {
    type: 'detail_loaded', request_id: 1, artifact_type: 'requirement', artifact_id: 'req-05',
    description_text: '**detalle completo** <img src=x onerror="window.xss=true"> <script>window.xss=true</script>',
  });
  assert.equal(await page.locator('.detail-body').textContent(),
    '**detalle completo** <img src=x onerror="window.xss=true"> <script>window.xss=true</script>');
  assert.equal(await page.locator('.detail-body strong').count(), 0);
  assert.equal(await page.locator('.detail-body img').count(), 0);
  assert.equal(await page.evaluate(() => window.xss), undefined);

  await page.evaluate(() => window.postMessage({
    type: 'specifications', state: 'ready', columns: ['title'], rows: [
      { specification_id: 'spec-05-04', requirement_id: 'req-05', title: 'SPEC-05-04', description: 'summary' },
    ],
  }, '*'));
  assert.equal(await page.locator('#specifications tbody tr').count(), 1);
  await page.locator('#specifications tbody tr').click();
  const specificationMessages = await page.evaluate(() => window.testMessages.splice(0));
  assert.deepEqual(specificationMessages.map(({ type }) => type), [
    'selection_start', 'load_detail', 'list_task_plans', 'list_tasks',
  ]);
  assert.equal(specificationMessages[1].artifact_id, 'spec-05-04');
  assert.equal(specificationMessages[2].specification_id, 'spec-05-04');
  assert.equal(specificationMessages[3].specification_id, 'spec-05-04');
  assert.ok(specificationMessages.every((message) => message.correlation_id === correlation_id));
  await deliver(page, { type: 'cascade_loading', target: 'task-plans' });
  assert.equal(await page.locator('#message').textContent(), 'Cargando...');
  assert.equal(await page.locator('#task-plans').isVisible(), false);
  await deliver(page, {
    type: 'detail_loaded', request_id: 2, artifact_type: 'specification', artifact_id: 'spec-05-04',
    markdown_html: renderMarkdown('# SPEC-05-04\n\n**detalle íntegro spec**'),
  });
  assert.equal(await page.locator('.detail-body strong').textContent(), 'detalle íntegro spec');

  await page.evaluate(() => window.postMessage({
    type: 'task_plans', state: 'ready', columns: ['title'], rows: [
      { task_plan_id: 'task-05-04-01', specification_id: 'spec-05-04', title: 'Tarea 01', objective: 'summary' },
    ],
  }, '*'));
  await page.waitForFunction(() => document.querySelectorAll('#task-plans tbody tr').length === 1);
  assert.equal(await page.locator('#task-plans tbody tr').count(), 1);
  await page.locator('#task-plans tbody tr').click();
  const taskMessages = await page.evaluate(() => window.testMessages.splice(0));
  assert.deepEqual(taskMessages.map(({ type }) => type), ['selection_start', 'load_detail']);
  assert.equal(taskMessages[1].artifact_id, 'task-05-04-01');
  assert.ok(taskMessages.every((message) => message.correlation_id === correlation_id));
  await deliver(page, {
    type: 'detail_loaded', request_id: 3, artifact_type: 'task_plan', artifact_id: 'task-05-04-01',
    markdown_html: renderMarkdown('# Task plan 05-04\n\n- Tarea fixture verificada\n- **Solo lectura**'),
  });
  assert.equal(await page.locator('.detail-body h1').textContent(), 'Task plan 05-04');
  assert.equal(await page.locator('.detail-body strong').textContent(), 'Solo lectura');
  await deliver(page, {
    type: 'detail_loaded', request_id: 2, artifact_type: 'specification', artifact_id: 'spec-05-04',
    markdown_html: '<h1>Respuesta obsoleta</h1>',
  });
  assert.equal(await page.locator('.detail-body h1').textContent(), 'Task plan 05-04');
  fs.mkdirSync(path.join(__dirname, '..', 'test-results'), { recursive: true });
  await page.screenshot({
    path: path.join(__dirname, '..', 'test-results', 'sdd-requirements-fixture.png'),
    fullPage: true,
  });

  await deliver(page, {
    type: 'detail_error', request_id: 3, artifact_type: 'task_plan', artifact_id: 'task-05-04-01',
    message: '<b>lectura fallida</b>',
  });
  assert.equal(await page.locator('.detail-body').textContent(), '<b>lectura fallida</b>');
  assert.equal(await page.locator('.detail-body b').count(), 0);
  await deliver(page, { type: 'loading' });
  assert.equal(await page.locator('#detail').textContent(), 'DetalleCargando...');
  assert.deepEqual(pageErrors, []);
  await page.close();
});

test('real MCP fixture renders one requirement, two specs and three tasks per spec in the UI', async (t) => {
  const databaseUrl = process.env.MCP_SDD_TEST_DATABASE_URL;
  const fixturePath = process.env.SDD_CRUD_FIXTURE_PATH;
  if (!databaseUrl || !fixturePath) return t.skip('set disposable DB and SDD_CRUD_FIXTURE_PATH');
  const backend = path.resolve(__dirname, '../../../mcp_sdd');
  const python = path.join(backend, '.venv/bin/python');
  const fixture = JSON.parse(fs.readFileSync(fixturePath, 'utf8'));
  assert.match(new URL(databaseUrl.replace('postgresql+psycopg:', 'postgresql:')).pathname,
    /^\/mcp_sdd_test_[a-z0-9_]+$/i);
  const transport = new StdioClientTransport({
    command: python, args: ['-m', 'mcp_sdd.server'], cwd: backend,
    env: { ...process.env, DATABASE_URL: databaseUrl, PYTHONPATH: path.join(backend, 'src') },
  });
  const mcp = new Client({ name: 'plugin-sdd-real-ui-test', version: '1' });
  await mcp.connect(transport);
  const { RequirementsMcpClient } = require('../dist/mcp/requirementsMcpClient');
  const uiClient = new RequirementsMcpClient(async (name, payload) => {
    const result = await mcp.callTool({ name, arguments: { payload } });
    assert.equal(result.isError, false, `${name} returned an MCP error`);
    return JSON.parse(result.content.find(item => item.type === 'text').text);
  });
  const page = await createRequirementsPage();
  try {
    const locator = { project_name: fixture.project_name, change_id: fixture.change_id };
    const requirements = await uiClient.listRequirements(locator);
    assert.equal(requirements.state, 'ready', requirements.message);
    assert.equal(requirements.rows.length, 1);
    await deliver(page, { type: 'requirements', state: 'ready',
      columns: ['requirement_key', 'title'], rows: requirements.rows });
    await page.locator('#requirements tbody tr').click();
    const requirement = requirements.rows[0];
    const specs = await uiClient.listSpecifications(locator, requirement.requirement_id);
    assert.equal(specs.state, 'ready', specs.message);
    assert.equal(specs.rows.length, 2);
    await deliver(page, { type: 'specifications', state: 'ready',
      columns: ['spec_key', 'title'], rows: specs.rows });
    assert.equal(await page.locator('#specifications tbody tr').count(), 2);
    for (const spec of specs.rows) {
      await page.locator(`#specifications tbody tr[data-id="${spec.specification_id}"]`).click();
      const detail = await uiClient.getSpecification(locator, spec.specification_id);
      assert.match(detail.text_markdown, /Contenido original [12]/);
      const request = await page.evaluate(() => window.testMessages.filter(
        message => message.type === 'load_detail').at(-1));
      await deliver(page, { type: 'detail_loaded', request_id: request.request_id,
        artifact_type: 'specification', artifact_id: spec.specification_id,
        markdown_html: renderMarkdown(detail.text_markdown), fields: detail });
      assert.match(await page.locator('.detail-body').textContent(), /Contenido original [12]/);
      const plans = await uiClient.listTaskPlans(locator, spec.specification_id);
      assert.equal(plans.state, 'ready', plans.message);
      assert.equal(plans.rows.length, 1);
      await deliver(page, { type: 'task_plans', state: 'ready',
        columns: ['plan_key', 'title'], rows: plans.rows });
      assert.equal(await page.locator('#task-plans tbody tr').count(), 1);
      assert.equal(await page.locator(`#task-plans tbody tr[data-id="${plans.rows[0].task_plan_id}"]`).count(), 1);
      const tasks = await uiClient.listTasks(locator, spec.specification_id);
      assert.equal(tasks.state, 'ready', tasks.message);
      assert.equal(tasks.rows.length, 3);
      await deliver(page, { type: 'tasks', state: 'ready',
        columns: ['task_key', 'title'], rows: tasks.rows });
      assert.equal(await page.locator('#tasks tbody tr').count(), 3);
      for (const task of tasks.rows) {
        assert.equal(await page.locator(`#tasks tbody tr[data-id="${task.task_id}"]`).count(), 1);
        await page.locator(`#tasks tbody tr[data-id="${task.task_id}"]`).click();
        const persisted = await uiClient.getTask(locator, task.task_id);
        const taskRequest = await page.evaluate(() => window.testMessages.filter(
          message => message.type === 'load_detail').at(-1));
        await deliver(page, { type: 'detail_loaded', request_id: taskRequest.request_id,
          artifact_type: 'task', artifact_id: task.task_id,
          markdown_html: renderMarkdown(persisted.objective), fields: persisted });
        assert.match(await page.locator('.detail-fields').textContent(), /acceptance_checks/);
      }
    }
    fs.mkdirSync(path.join(__dirname, '..', 'test-results'), { recursive: true });
    await page.screenshot({ path: path.join(__dirname, '..', 'test-results', 'sdd-real-crud-ui.png'), fullPage: true });
  } finally {
    await page.close();
    await mcp.close();
  }
});

test('extension calls the existing get_* operations and drops a late detail response', async () => {
  panels.length = 0;
  const reads = [];
  const logLines = [];
  let resolveOld;
  const client = {
    createCorrelationId: () => 'corr-view-test',
    listRequirements: async () => ({ state: 'empty', rows: [] }),
    getRequirement: async (_locator, id) => {
      reads.push(['requirement', id]);
      if (id === 'req-old') return new Promise((resolve) => { resolveOld = resolve; });
      return { title: 'REQ-05', description: 'fallback', text_markdown: '# Requerimiento\n\n**completo**' };
    },
    getSpecification: async (_locator, id) => {
      reads.push(['specification', id]);
      return { title: 'SPEC-05-04', description: 'fallback', text_markdown: '# Especificación\n\n**completa**' };
    },
    getTaskPlan: async (_locator, id) => {
      reads.push(['task_plan', id]);
      return { title: 'TASK-01', objective: 'fallback', text_markdown: '# Task plan\n\n**completo**' };
    },
    listTaskPlans: async () => ({ state: 'empty', rows: [] }),
  };
  new SddRequirementsView(client, { appendLine: (line) => logLines.push(line) }).open({ project_name: 'mcp_sdd' });
  const panel = panels[0];
  await panel.webview.receive({ type: 'ready' });
  await new Promise((resolve) => setImmediate(resolve));
  panel.webview.messages.length = 0;

  for (const request of [
    { artifact_type: 'requirement', artifact_id: 'req-05', request_id: 1 },
    { artifact_type: 'specification', artifact_id: 'spec-05-04', request_id: 2 },
    { artifact_type: 'task_plan', artifact_id: 'task-05-04-01', request_id: 3 },
  ]) {
    await panel.webview.receive({ type: 'load_detail', ...request });
    await new Promise((resolve) => setImmediate(resolve));
    const response = panel.webview.messages.at(-1);
    assert.equal(response.type, 'detail_loaded');
    assert.equal(response.artifact_type, request.artifact_type);
    assert.equal(response.artifact_id, request.artifact_id);
    if (request.artifact_type === 'requirement') {
      assert.equal(response.description_text, 'fallback');
      assert.equal(response.markdown_html, undefined);
    } else {
      assert.match(response.markdown_html, /<strong>/);
    }
  }

  await panel.webview.receive({
    type: 'load_detail', request_id: 4, artifact_type: 'requirement', artifact_id: 'req-old',
  });
  await panel.webview.receive({
    type: 'load_detail', request_id: 5, artifact_type: 'requirement', artifact_id: 'req-05',
  });
  await new Promise((resolve) => setImmediate(resolve));
  const responseCount = panel.webview.messages.length;
  resolveOld({ title: 'Old', description: 'old', text_markdown: '# Old response' });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(panel.webview.messages.length, responseCount);
  assert.deepEqual(reads, [
    ['requirement', 'req-05'], ['specification', 'spec-05-04'], ['task_plan', 'task-05-04-01'],
    ['requirement', 'req-old'], ['requirement', 'req-05'],
  ]);

  await panel.webview.receive({
    type: 'selection_start', artifact_type: 'specification', correlation_id: 'corr-view-test',
  });
  await panel.webview.receive({
    type: 'list_task_plans', specification_id: 'spec-05-04', correlation_id: 'corr-view-test',
  });
  await new Promise((resolve) => setImmediate(resolve));
  const cascadeLoading = panel.webview.messages.findLast((message) => message.type === 'cascade_loading');
  assert.equal(cascadeLoading.target, 'task-plans');
  assert.equal(panel.webview.messages.at(-1).type, 'task_plans');
  assert.match(logLines.join('\n'), /"correlation_id":"corr-view-test"/);
  assert.doesNotMatch(logLines.join('\n'), /fallback|mcp_sdd|spec-05-04/);
});

test('cascade generation check accepts only the current response', () => {
  assert.equal(shouldApplyCascadeResponse(4, 4), true);
  assert.equal(shouldApplyCascadeResponse(3, 4), false);
});

test('parallel plan and task reads both reach the view for one specification', async () => {
  panels.length = 0;
  let resolvePlans;
  let resolveTasks;
  const client = {
    createCorrelationId: () => 'corr-parallel',
    listRequirements: async () => ({ state: 'empty', rows: [] }),
    listTaskPlans: () => new Promise((resolve) => { resolvePlans = resolve; }),
    listTasks: () => new Promise((resolve) => { resolveTasks = resolve; }),
  };
  new SddRequirementsView(client).open({ project_name: 'mcp_sdd', change_id: 'change-1' });
  const panel = panels[0];
  await panel.webview.receive({ type: 'ready' });
  await new Promise((resolve) => setImmediate(resolve));
  panel.webview.messages.length = 0;
  await panel.webview.receive({ type: 'list_task_plans', specification_id: 'spec-1' });
  await panel.webview.receive({ type: 'list_tasks', specification_id: 'spec-1' });
  await new Promise((resolve) => setImmediate(resolve));
  resolveTasks({ state: 'ready', rows: [{ task_id: 'task-1' }] });
  resolvePlans({ state: 'ready', rows: [{ task_plan_id: 'plan-1' }] });
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(
    panel.webview.messages.filter((message) => ['task_plans', 'tasks'].includes(message.type)).map((message) => message.type).sort(),
    ['task_plans', 'tasks'],
  );
});

test('UI navigates one requirement, two specifications and three tasks per specification', async () => {
  const page = await createRequirementsPage();
  await deliver(page, {
    type: 'requirements', state: 'ready', columns: ['requirement_key', 'title'],
    rows: [{ requirement_id: 'req-1', requirement_key: 'REQ-1', title: 'Requerimiento probado' }],
  });
  await page.locator('#requirements tbody tr').click();
  await deliver(page, {
    type: 'specifications', state: 'ready', columns: ['spec_key', 'title'],
    rows: [1, 2].map((number) => ({
      specification_id: `spec-${number}`, requirement_id: 'req-1',
      spec_key: `SPEC-${number}`, title: `Especificación ${number}`,
    })),
  });
  assert.equal(await page.locator('#specifications tbody tr').count(), 2);

  for (const specification of [1, 2]) {
    await page.locator(`#specifications tbody tr[data-id="spec-${specification}"]`).click();
    const tasks = [1, 2, 3].map((number) => ({
      task_id: `task-${specification}-${number}`,
      specification_id: `spec-${specification}`,
      task_key: `TASK-${specification}-${number}`,
      title: `Tarea ${specification}.${number}`,
      current_version: 2,
    }));
    await deliver(page, { type: 'tasks', state: 'ready', columns: ['task_key', 'title'], rows: tasks });
    assert.equal(await page.locator('#tasks tbody tr').count(), 3);
    for (const task of tasks) {
      assert.equal(await page.locator(`#tasks tbody tr[data-id="${task.task_id}"] td:last-child`).textContent(), task.title);
    }
    await page.locator(`#tasks tbody tr[data-id="${tasks[0].task_id}"]`).click();
    const request = await page.evaluate(() => window.testMessages.filter((message) => message.type === 'load_detail').at(-1));
    await deliver(page, {
      type: 'detail_loaded', request_id: request.request_id, artifact_type: 'task',
      artifact_id: tasks[0].task_id, markdown_html: '<p>Objetivo actualizado</p>',
      fields: {
        task_id: tasks[0].task_id,
        objective: 'Objetivo actualizado',
        acceptance_checks: ['check A', 'check B'],
        implementation_notes: '<img src=x onerror="window.xss=true">',
      },
    });
    assert.equal(await page.locator('.detail-body').textContent(), 'Objetivo actualizado');
    assert.equal(await page.locator('.detail-fields dt').count(), 4);
    assert.match(await page.locator('.detail-fields').textContent(), /check A/);
    assert.equal(await page.locator('.detail-fields img').count(), 0);
  }
  await page.close();
});
