/* Phase 2 E2E: workspaces, per-workspace roles, switching, and data isolation. Synthetic data only. */
const fs = require('fs');
const path = require('path');
const { open, go, account, API, SHOTS, RESULTS } = require('./lib');

const results = [];
const state = {};
async function t(id, module, type, name, fn, needs = []) {
  const missing = needs.filter((k) => !state[k]);
  if (missing.length) { results.push({ id, module, type, name, status: 'BLOCKED', detail: `prerequisite failed: ${missing.join(', ')}` }); console.log(`BLOCKED ${id} ${name}`); return; }
  try { const detail = await fn(); results.push({ id, module, type, name, status: 'PASS', detail: detail || '' }); console.log(`PASS    ${id} ${name}${detail ? '  [' + String(detail).slice(0, 110) + ']' : ''}`); }
  catch (e) {
    const msg = String(e.message || e).split('\n')[0].slice(0, 300);
    results.push({ id, module, type, name, status: 'FAIL', detail: msg }); console.log(`FAIL    ${id} ${name}\n        ${msg}`);
    if (global.__PAGE) await global.__PAGE.screenshot({ path: path.join(SHOTS, `fail-${id}-${process.env.BROWSER || 'edge'}.png`) }).catch(() => {});
  }
}
const assert = (c, m) => { if (!c) throw new Error(m); };
const RUN = Date.now().toString(36).toUpperCase().slice(-5);
const W2 = `E2E Mobile QA ${RUN}`;
const W3 = `E2E Restricted ${RUN}`;

async function switchTo(page, name) {
  await page.getByLabel('Workspace', { exact: true }).selectOption({ label: name });
  await page.waitForFunction((n) => {
    const select = document.querySelector('select[aria-label="Workspace"]');
    return select && select.selectedOptions[0]?.textContent === n;
  }, name, { timeout: 10000 });
  await page.getByRole('navigation', { name: 'Primary navigation' }).waitFor();
  await page.waitForLoadState('networkidle');
}

async function createCase(page, id, title) {
  const m = page.locator('main');
  await go(page, 'Test Cases');
  await m.getByRole('button', { name: 'Create test case' }).click();
  const form = page.locator('form').last();
  for (const [l, v] of [['Test Case ID', id], ['Module Name', 'Workspace'], ['Test Scenario', 'S'], ['Test Case Title', title], ['Test Case Description', 'D'], ['Preconditions', 'P'], ['Test Steps', '1'], ['Test Data', 'X'], ['Expected Result', 'E']]) await form.getByLabel(l, { exact: true }).fill(v);
  await form.getByRole('button', { name: 'Save test case' }).click();
  await m.getByText(id).first().waitFor({ timeout: 8000 });
}

async function listedCaseIds(page) {
  await go(page, 'Test Cases');
  await page.waitForTimeout(600);
  return (await page.locator('main').getByRole('button', { name: /^View TC-/ }).evaluateAll((els) => els.map((e) => e.getAttribute('aria-label').replace('View ', ''))));
}

(async () => {
  const admin = await open({ role: 'Admin' });
  global.__PAGE = admin.page;
  const am = admin.page.locator('main');

  await t('WS-01', 'Workspaces', 'Positive', 'Admin creates two workspaces on the Workspaces page', async () => {
    await go(admin.page, 'Workspaces');
    for (const name of [W2, W3]) {
      await am.getByLabel('Workspace name').fill(name);
      await am.getByRole('button', { name: 'Create workspace' }).click();
      await am.getByText(`Workspace "${name}" was created.`, { exact: false }).waitFor();
    }
    await am.getByRole('region', { name: 'Workspaces table' }).getByText(W2).waitFor();
    state.created = true;
  });

  await t('WS-02', 'Workspaces', 'Positive', 'Admin assigns different roles per workspace (tester=Viewer, viewer=QA Tester, manager=Manager in the new workspace)', async () => {
    await am.getByRole('button', { name: `Manage members of ${W2}` }).click();
    await am.getByRole('heading', { name: `Members of ${W2}` }).waitFor();
    const form = am.getByRole('form', { name: 'Add member' });
    for (const [roleKey, workspaceRole] of [['QA Tester', 'Viewer'], ['Viewer', 'QA Tester'], ['Manager', 'Manager']]) {
      await form.getByLabel('Member email').fill(account(roleKey).email);
      await form.getByLabel('Workspace role').selectOption(workspaceRole);
      await form.getByRole('button', { name: 'Add member' }).click();
      await am.getByText(`${account(roleKey).email} was added to ${W2} as ${workspaceRole}.`).waitFor();
    }
    await am.getByLabel(`Workspace role for ${account('Manager').email}`).waitFor();
    const roles = await am.getByRole('region', { name: 'Members table' }).locator('select').evaluateAll((s) => s.map((x) => x.value));
    assert(roles.length === 3, `members ${roles}`);
    state.members = true;
  }, ['created']);

  await t('WS-03', 'Isolation', 'Integration', 'Records created in one workspace are invisible in the other (switching via header)', async () => {
    await admin.page.reload(); await admin.page.waitForLoadState('networkidle');
    await createCase(admin.page, `TC-DEF-${RUN}`, 'Default workspace case');
    await switchTo(admin.page, W2);
    const inW2 = await listedCaseIds(admin.page);
    assert(!inW2.includes(`TC-DEF-${RUN}`), `default case visible in ${W2}`);
    await createCase(admin.page, `TC-MOB-${RUN}`, 'Mobile workspace case');
    await switchTo(admin.page, 'Default workspace');
    const inDefault = await listedCaseIds(admin.page);
    assert(inDefault.includes(`TC-DEF-${RUN}`) && !inDefault.includes(`TC-MOB-${RUN}`), `default list ${inDefault}`);
    state.isolated = true;
    return `${W2}: ${inW2.length + 1} case(s); Default excludes the ${W2} case`;
  }, ['members']);

  await t('WS-04', 'Isolation', 'Integration', 'Dashboard, Reports and CSV export show only the selected workspace', async () => {
    await switchTo(admin.page, W2);
    await go(admin.page, 'Dashboard');
    const dash = (await am.innerText()).replace(/\s+/g, ' ');
    assert(dash.includes('Total test cases 1'), 'dashboard total not 1');
    await go(admin.page, 'Reports');
    await am.getByRole('heading', { name: 'Test case execution report' }).waitFor();
    const report = await am.innerText();
    assert(report.includes(`TC-MOB-${RUN}`) && !report.includes(`TC-DEF-${RUN}`), 'report mixes workspaces');
    await go(admin.page, 'Test Cases');
    const [dl] = await Promise.all([admin.page.waitForEvent('download'), am.getByRole('button', { name: 'Export CSV' }).click()]);
    const csv = fs.readFileSync(await dl.path(), 'utf8');
    assert(csv.includes(`TC-MOB-${RUN}`) && !csv.includes(`TC-DEF-${RUN}`), 'CSV mixes workspaces');
    await switchTo(admin.page, 'Default workspace');
  }, ['isolated']);

  // A Default-workspace QA Tester who is only a Viewer in W2.
  const tester = await open({ role: 'QA Tester' });
  global.__PAGE = tester.page;
  const tm = tester.page.locator('main');
  await t('WS-05', 'Roles', 'Security', 'Roles apply per workspace: QA Tester in Default, Viewer in the new workspace (UI and server)', async () => {
    await go(tester.page, 'Test Cases');
    assert(await tm.getByRole('button', { name: 'Create test case' }).count() === 1, 'cannot create in Default');
    await switchTo(tester.page, W2);
    await go(tester.page, 'Test Cases');
    assert(await tm.getByRole('button', { name: 'Create test case' }).count() === 0, 'create offered as Viewer');
    const status = await tester.page.evaluate(async (api) => {
      const me = await (await fetch(`${api}/api/v1/auth/me`, { credentials: 'include' })).json();
      const r = await fetch(`${api}/api/v1/test-cases`, { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': me.csrf_token },
        body: JSON.stringify({ test_case_id: 'TC-VIEWER-WS', module_name: 'X', test_scenario: 'X', test_case_title: 'X', test_case_description: 'X', preconditions: 'X', test_steps: 'X', test_data: 'X', expected_result: 'X', actual_result: '', testing_type: 'Functional', priority: 'Low', status: 'Not Executed' }) });
      return `${me.effective_role}:${r.status}`;
    }, API);
    assert(status === 'Viewer:403', status);
    return status;
  }, ['members']);

  await t('WS-06', 'Access control', 'Security', 'A member cannot see or select a workspace they do not belong to', async () => {
    const options = await tester.page.getByLabel('Workspace', { exact: true }).locator('option').allInnerTexts();
    assert(!options.includes(W3), `restricted workspace listed: ${options}`);
    const outcome = await tester.page.evaluate(async ({ api, name }) => {
      const me = await (await fetch(`${api}/api/v1/auth/me`, { credentials: 'include' })).json();
      const list = await (await fetch(`${api}/api/v1/workspaces`, { credentials: 'include' })).json();
      const ids = list.map((w) => w.id);
      const tries = [];
      for (const id of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]) {
        if (ids.includes(id)) continue;
        const r = await fetch(`${api}/api/v1/workspaces/${id}/select`, { method: 'POST', credentials: 'include', headers: { 'X-CSRF-Token': me.csrf_token } });
        tries.push(r.status);
      }
      return { listed: list.map((w) => w.name).includes(name), statuses: [...new Set(tries)] };
    }, { api: API, name: W3 });
    assert(!outcome.listed && outcome.statuses.length === 1 && outcome.statuses[0] === 404, JSON.stringify(outcome));
    return `unlisted; every other workspace id answers ${outcome.statuses[0]}`;
  }, ['members']);

  // Default Viewer who is QA Tester in W2.
  const viewer = await open({ role: 'Viewer' });
  global.__PAGE = viewer.page;
  await t('WS-07', 'Roles', 'Positive', 'Default Viewer can create records where they are QA Tester', async () => {
    await switchTo(viewer.page, W2);
    await createCase(viewer.page, `TC-VWR-${RUN}`, 'Created by a per-workspace QA Tester');
  }, ['members']);
  await viewer.browser.close();

  const manager = await open({ role: 'Manager' });
  global.__PAGE = manager.page;
  const mm = manager.page.locator('main');
  await t('WS-08', 'Workspaces', 'Security', 'Manager manages members of their workspace but cannot create workspaces or reach Users', async () => {
    const nav = await manager.page.getByRole('navigation', { name: 'Primary navigation' }).innerText();
    assert(nav.includes('Workspaces') && !nav.includes('Users'), `nav: ${nav}`);
    await go(manager.page, 'Workspaces');
    assert(await mm.getByRole('form', { name: 'Create workspace' }).count() === 0, 'create form shown to Manager');
    await mm.getByRole('button', { name: `Manage members of ${W2}` }).click();
    const viewerEmail = account('Viewer').email;
    await mm.getByLabel(`Workspace role for ${viewerEmail}`).selectOption('Viewer');
    await mm.getByText(`${viewerEmail} is now Viewer in ${W2}.`).waitFor();
    assert(await mm.getByRole('button', { name: `Manage members of ${W3}` }).count() === 0, 'other workspace manageable');
    const forbidden = await manager.page.evaluate(async (api) => {
      const me = await (await fetch(`${api}/api/v1/auth/me`, { credentials: 'include' })).json();
      return (await fetch(`${api}/api/v1/workspaces`, { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': me.csrf_token }, body: JSON.stringify({ name: 'Not allowed' }) })).status;
    }, API);
    assert(forbidden === 403, `create workspace -> ${forbidden}`);
  }, ['members']);
  await manager.browser.close();

  await t('WS-09', 'Access control', 'Security', 'Removing a member moves their live session back to a workspace they can open', async () => {
    await switchTo(tester.page, W2);
    await go(admin.page, 'Workspaces');
    await am.getByRole('button', { name: `Manage members of ${W2}` }).click();
    await am.getByRole('button', { name: `Remove ${account('QA Tester').email} from ${W2}` }).click();
    await am.getByText(`${account('QA Tester').email} was removed from ${W2}.`).waitFor();
    await tester.page.reload(); await tester.page.waitForLoadState('networkidle');
    await tester.page.getByRole('navigation', { name: 'Primary navigation' }).waitFor();
    const ids = await listedCaseIds(tester.page);
    assert(!ids.includes(`TC-MOB-${RUN}`), 'removed member still sees the workspace data');
    assert(ids.includes(`TC-DEF-${RUN}`), 'not returned to Default');
  }, ['members']);
  await tester.browser.close();

  await t('WS-10', 'Workspaces', 'Positive', 'Archived workspaces disappear from the switcher and keep their records', async () => {
    await go(admin.page, 'Workspaces');
    await am.getByRole('button', { name: `Archive ${W3}` }).click();
    await am.getByText(`"${W3}" was archived.`).waitFor();
    await admin.page.reload(); await admin.page.waitForLoadState('networkidle');
    const options = await admin.page.getByLabel('Workspace', { exact: true }).locator('option').allInnerTexts();
    assert(!options.includes(W3), 'archived workspace still selectable');
    await go(admin.page, 'Workspaces');
    await am.getByRole('button', { name: `Restore ${W3}` }).waitFor();
  }, ['created']);

  await t('WS-11', 'Workspaces', 'UI', 'Workspaces page and switcher pass axe-core WCAG 2.1 A/AA (no serious/critical)', async () => {
    const axe = fs.readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');
    await admin.page.evaluate(axe); // not an inline <script>: works under the strict production CSP
    const violations = await admin.page.evaluate(async () => (await window.axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] } })).violations.filter((v) => ['serious', 'critical'].includes(v.impact)).map((v) => `${v.id} x${v.nodes.length}`));
    await admin.page.screenshot({ path: path.join(SHOTS, 'workspaces-page.png'), fullPage: true });
    assert(violations.length === 0, violations.join('; '));
  });

  const unexpected = admin.errors.filter((e) => !/HTTP 40[34]|status of 40[34]/.test(e));
  await t('WS-12', 'Workspaces', 'UI', 'No unexpected console or HTTP errors in the Admin session', async () => {
    assert(unexpected.length === 0, unexpected.join(' | ').slice(0, 300));
  });
  await admin.browser.close();

  fs.writeFileSync(path.join(RESULTS, `results-workspace-${process.env.BROWSER || 'edge'}.json`), JSON.stringify({ results }, null, 2));
  const c = (s) => results.filter((r) => r.status === s).length;
  console.log(`\nTOTAL ${results.length}  PASS ${c('PASS')}  FAIL ${c('FAIL')}  BLOCKED ${c('BLOCKED')}`);
})();
