/* Final E2E suite for QA Smart AI. Synthetic data only; isolated DB behind 127.0.0.1:8120. */
const fs = require('fs');
const path = require('path');
const { open, go, API, SHOTS, RESULTS, DOWNLOADS } = require('./lib');

fs.mkdirSync(SHOTS, { recursive: true });
const results = [];
const state = {};
const OUT = path.join(RESULTS, `results-ui-${process.env.BROWSER || 'edge'}.json`);

async function t(id, module, type, name, fn, needs = []) {
  const missing = needs.filter((k) => !state[k]);
  if (missing.length) { results.push({ id, module, type, name, status: 'BLOCKED', detail: `prerequisite failed: ${missing.join(', ')}` }); console.log(`BLOCKED ${id} ${name}`); return; }
  try {
    const detail = await fn();
    results.push({ id, module, type, name, status: 'PASS', detail: detail || '' });
    console.log(`PASS    ${id} ${name}`);
  } catch (e) {
    if (global.__PAGE) await global.__PAGE.screenshot({ path: path.join(SHOTS, `fail-${id}-${process.env.BROWSER || 'edge'}.png`) }).catch(() => {});
    results.push({ id, module, type, name, status: 'FAIL', detail: String(e.message || e).split('\n')[0].slice(0, 300) });
    console.log(`FAIL    ${id} ${name}\n        ${String(e.message || e).split('\n')[0].slice(0, 300)}`);
  }
}
const assert = (c, m) => { if (!c) throw new Error(m); };
const api = async (p, init) => { const r = await fetch(API + p, init); return { status: r.status, body: await r.json().catch(() => null) }; };
const json = (method, body) => ({ method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
async function download(page, trigger) {
  const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 10000 }), trigger()]);
  const file = path.join(DOWNLOADS, dl.suggestedFilename());
  fs.mkdirSync(path.dirname(file), { recursive: true });
  await dl.saveAs(file);
  return { name: dl.suggestedFilename(), text: fs.readFileSync(file, 'utf8') };
}
const closeOverlays = async (page) => {
  for (const name of ['Close dialog', 'Close form', 'Close details', 'Close execution form']) {
    const b = page.getByRole('button', { name, exact: true });
    if (await b.count() && await b.first().isVisible()) await b.first().click();
  }
};

(async () => {
  const { browser, page, errors, context } = await open();
  global.__PAGE = page;
  const m = page.locator('main');
  const PAGES = { Dashboard: 'Quality overview', 'AI Test Case Generator': 'Generate AI test cases', 'AI Bug Report Generator': 'Generate AI bug reports', 'Test Cases': 'Test Cases', 'Test Execution': 'Test Execution', 'Bug Tracker': 'Bug Tracker', 'Voice Agent Analyzer': 'Voice Agent Analyzer', Reports: 'Reports and analytics', Settings: 'Settings' };

  // ---------------- Navigation / Dashboard (empty) ----------------
  await t('NAV-01', 'Dashboard', 'UI', 'Sidebar navigates to all 9 modules with correct headings', async () => {
    for (const [nav, heading] of Object.entries(PAGES)) {
      await go(page, nav);
      await m.getByRole('heading', { name: heading, exact: true }).first().waitFor({ timeout: 5000 });
    }
  });
  await t('DASH-01', 'Dashboard', 'Positive', 'Empty database shows zero counts (no hardcoded sample data)', async () => {
    await go(page, 'Dashboard');
    const txt = await m.innerText();
    for (const label of ['Total test cases', 'Passed tests', 'Failed tests', 'Open bugs']) assert(new RegExp(label + '\\s*0', 'i').test(txt.replace(/\n/g, ' ')), `${label} not 0`);
  });
  await t('DASH-02', 'Dashboard', 'UI', 'Sidebar collapse and expand', async () => {
    await page.locator('aside').getByRole('button', { name: 'Collapse sidebar' }).first().click();
    await page.waitForTimeout(300);
    const expand = page.getByRole('button', { name: /Expand sidebar/i }).first();
    assert(await expand.count(), 'no expand control after collapse');
    await expand.click();
  });
  await t('DASH-03', 'Dashboard', 'UI', '"Open AI test case generator" and "New test case" buttons navigate', async () => {
    await go(page, 'Dashboard');
    await m.getByRole('button', { name: 'Open AI test case generator' }).click();
    await m.getByRole('heading', { name: 'Generate AI test cases' }).waitFor({ timeout: 4000 });
    await go(page, 'Dashboard');
    await m.getByRole('button', { name: 'New test case' }).click();
    await page.waitForTimeout(500);
    assert(!(await m.getByRole('heading', { name: 'Quality overview' }).isVisible()), 'stayed on dashboard');
  });

  // ---------------- Settings first: defaults that later tests depend on ----------------
  await go(page, 'Settings');
  await t('SET-01', 'Settings', 'Positive', 'Save workspace + QA defaults and persist after browser reload', async () => {
    await m.getByLabel('Workspace name').fill('E2E Synthetic Workspace');
    await m.getByLabel('Default tester name').fill('Synthetic Tester');
    await m.getByLabel('Default project name').fill('E2E Synthetic Project');
    await m.getByLabel('Date format').selectOption('DD/MM/YYYY');
    await m.getByLabel('Default testing environment').selectOption('UAT');
    await m.getByLabel('Default test case priority').selectOption('High');
    await m.getByLabel('Default bug severity suggestion').selectOption('High');
    await m.getByLabel('Default bug priority suggestion').selectOption('P1');
    await m.getByRole('button', { name: 'Save Settings' }).click();
    await m.getByText('Workspace settings saved.').waitFor({ timeout: 5000 });
    await page.reload(); await page.waitForLoadState('networkidle');
    await go(page, 'Settings');
    await page.waitForTimeout(500);
    assert(await m.getByLabel('Workspace name').inputValue() === 'E2E Synthetic Workspace', 'workspace name not persisted');
    assert(await m.getByLabel('Default testing environment').inputValue() === 'UAT', 'environment not persisted');
    assert(await m.getByLabel('Date format').inputValue() === 'DD/MM/YYYY', 'date format not persisted');
    state.settings = true;
  });
  await t('SET-02', 'Settings', 'Negative', 'Invalid time zone is rejected with a visible error and not saved', async () => {
    await m.getByLabel('Time zone').fill('Mars/Olympus');
    await m.getByRole('button', { name: 'Save Settings' }).click();
    await m.getByRole('alert').first().waitFor({ timeout: 4000 });
    const s = await api('/api/v1/settings');
    assert(s.body.settings.timezone === 'UTC', 'invalid timezone persisted');
    await m.getByLabel('Time zone').fill('UTC');
  });
  await t('SET-03', 'Settings', 'Positive', 'Mock AI Test Connection reports no external call', async () => {
    await m.getByRole('button', { name: 'Test Connection' }).click();
    await m.getByText('No external connection was made', { exact: false }).waitFor({ timeout: 4000 });
  });
  await t('SET-04', 'Settings', 'UI', 'OpenAI-compatible reveals explicit external-call consent; no credential field exists', async () => {
    await m.getByLabel('AI provider').selectOption('openai-compatible');
    await m.getByText('Allow external AI requests').waitFor();
    const pw = await m.locator('input[type=password], input[name*=key i], input[aria-label*=key i]').count();
    assert(pw === 0, 'a credential input exists in the UI');
    await m.getByLabel('AI provider').selectOption('mock');
  });
  await t('SET-05', 'Settings', 'UI', 'Dark theme applies and persists across reload; Light and System selectable', async () => {
    await m.getByLabel('Theme preference').selectOption('dark');
    assert(await page.evaluate(() => document.documentElement.classList.contains('dark') || document.documentElement.dataset.theme === 'dark'), 'dark not applied');
    await page.reload(); await page.waitForLoadState('networkidle');
    assert(await page.evaluate(() => document.documentElement.dataset.theme === 'dark'), 'dark not persisted');
    await go(page, 'Settings');
    await m.getByLabel('Theme preference').selectOption('light');
    assert(await page.evaluate(() => document.documentElement.dataset.theme === 'light'), 'light not applied');
    await m.getByLabel('Theme preference').selectOption('system');
  });

  // ---------------- AI Test Case Generator ----------------
  await t('GEN-01', 'AI Test Case Generator', 'Negative', 'Generate is blocked when required fields are empty (no API call)', async () => {
    await go(page, 'AI Test Case Generator');
    let called = false;
    const h = (r) => { if (r.url().includes('/ai/test-cases/generate')) called = true; };
    page.on('request', h);
    await m.getByRole('button', { name: 'Generate test cases' }).click();
    await page.waitForTimeout(800);
    page.off('request', h);
    assert(!called, 'request sent with empty required fields');
  });
  await t('GEN-02', 'AI Test Case Generator', 'Positive', 'Generate 3 mock test cases with Settings default priority', async () => {
    await m.getByLabel('Feature name').fill('E2E Login');
    await m.getByLabel('Feature description or user story').fill('As a synthetic user I can sign in with email and password.');
    await m.getByLabel('Acceptance criteria').fill('Valid credentials sign in. Invalid credentials show an error.');
    await m.getByLabel('Number of test cases').selectOption('3');
    await m.getByRole('button', { name: 'Generate test cases' }).click();
    await m.getByText('3 drafts').waitFor({ timeout: 8000 });
    const prios = await m.locator('select').evaluateAll((s) => s.filter((x) => [...x.options].some((o) => o.value === 'Critical')).map((x) => x.value));
    assert(prios.length >= 3 && prios.every((p) => p === 'High'), `priorities ${prios}`);
    state.generated = true;
  });
  await t('GEN-03', 'AI Test Case Generator', 'Positive', 'Edit a generated draft before saving', async () => {
    const title = m.locator('table textarea, table input').filter({ hasNot: page.locator('[disabled]') });
    const inputs = await m.locator('tbody tr').first().locator('input:not([disabled]):not([readonly]), textarea:not([disabled]):not([readonly])').all();
    assert(inputs.length > 2, 'no editable cells');
    await inputs[2].fill('E2E edited title before save');
    state.editedTitle = 'E2E edited title before save';
  }, ['generated']);
  await t('GEN-04', 'AI Test Case Generator', 'Integration', 'Save generated cases into Test Cases module (edits preserved, Not Executed)', async () => {
    await m.getByRole('button', { name: 'Save test cases' }).click();
    await m.getByText('Saved 3 test cases.').waitFor({ timeout: 6000 });
    const list = await api('/api/v1/test-cases');
    const items = Array.isArray(list.body) ? list.body : list.body.items;
    assert(items.length === 3, `expected 3 saved, got ${items.length}`);
    assert(items.every((c) => c.status === 'Not Executed' && c.actual_result === ''), 'saved cases not Not Executed/blank actual');
    assert(items.some((c) => Object.values(c).includes(state.editedTitle)), 'edited value not persisted');
    state.saved = items.map((c) => c.test_case_id);
  }, ['generated']);
  await t('GEN-05', 'AI Test Case Generator', 'Negative', 'Saving the same drafts twice does not create duplicates', async () => {
    await m.getByRole('button', { name: 'Save test cases' }).click();
    await page.waitForTimeout(1500);
    const list = await api('/api/v1/test-cases');
    const items = Array.isArray(list.body) ? list.body : list.body.items;
    assert(items.length === 3, `duplicate save produced ${items.length} cases`);
    const alerts = await page.locator('[role=alert],[role=status]').allInnerTexts();
    return 'UI message: ' + alerts.filter((a) => a !== 'API connected').join(' | ').slice(0, 150);
  }, ['saved']);
  await t('GEN-06', 'AI Test Case Generator', 'Positive', 'Export generated drafts to CSV', async () => {
    const f = await download(page, () => m.getByRole('button', { name: 'Export CSV' }).click());
    assert(/Test Case ID/i.test(f.text.split('\n')[0]), 'missing header');
    assert(f.text.trim().split('\n').length >= 4, 'too few rows');
    return f.name;
  }, ['generated']);
  await t('GEN-07', 'AI Test Case Generator', 'Boundary', 'Generate the maximum (20) test cases', async () => {
    await m.getByLabel('Number of test cases').selectOption('20');
    await m.getByRole('button', { name: /Regenerate|Generate test cases/ }).first().click();
    await m.getByText('20 drafts').waitFor({ timeout: 8000 });
  }, ['generated']);

  // ---------------- Test Cases ----------------
  await go(page, 'Test Cases');
  await t('TC-01', 'Test Cases', 'Positive', 'Saved AI cases are listed', async () => {
    for (const id of state.saved) await m.getByText(id, { exact: true }).first().waitFor({ timeout: 4000 });
  }, ['saved']);
  await t('TC-02', 'Test Cases', 'Positive', 'Create a manual test case (default priority prefilled, status locked to Not Executed)', async () => {
    await m.getByRole('button', { name: 'Create test case' }).click();
    const d = page.locator('form').last();
    assert(await d.getByLabel('Priority', { exact: true }).inputValue() === 'High', 'priority default not applied');
    await d.getByLabel('Test Case ID').fill('TC-E2E-MANUAL-1');
    await d.getByLabel('Module Name').fill('E2E Checkout');
    await d.getByLabel('Test Scenario').fill('Manual scenario');
    await d.getByLabel('Test Case Title').fill('Manual checkout total updates');
    await d.getByLabel('Test Case Description').fill('Synthetic description');
    await d.getByLabel('Preconditions').fill('Cart has 2 items');
    await d.getByLabel('Test Steps').fill('1. Remove item');
    await d.getByLabel('Test Data').fill('Synthetic cart');
    await d.getByLabel('Expected Result').fill('Total updates');
    await d.getByRole('button', { name: 'Save test case' }).click();
    await m.getByText('TC-E2E-MANUAL-1').first().waitFor({ timeout: 5000 });
    state.manual = true;
  });
  await t('TC-03', 'Test Cases', 'Negative', 'Duplicate Test Case ID is rejected with an error', async () => {
    await closeOverlays(page);
    await m.getByRole('button', { name: 'Create test case' }).click();
    const d = page.locator('form').last();
    for (const [l, v] of [['Test Case ID', 'tc-e2e-manual-1'], ['Module Name', 'X'], ['Test Scenario', 'X'], ['Test Case Title', 'X'], ['Test Case Description', 'X'], ['Preconditions', 'X'], ['Test Steps', 'X'], ['Test Data', 'X'], ['Expected Result', 'X']]) await d.getByLabel(l, { exact: true }).fill(v);
    await d.getByRole('button', { name: 'Save test case' }).click();
    await page.locator('[role=alert]').first().waitFor({ timeout: 4000 });
    const txt = await page.locator('[role=alert]').first().innerText();
    await d.getByRole('button', { name: 'Cancel' }).click();
    return txt.slice(0, 120);
  }, ['manual']);
  await t('TC-04', 'Test Cases', 'Negative', 'Required-field validation blocks an empty manual test case', async () => {
    await m.getByRole('button', { name: 'Create test case' }).click();
    let posted = false; const h = (r) => { if (r.method() === 'POST' && r.url().endsWith('/api/v1/test-cases')) posted = true; };
    page.on('request', h);
    await page.locator('form').last().getByRole('button', { name: 'Save test case' }).click();
    await page.waitForTimeout(700); page.off('request', h);
    await page.locator('form').last().getByRole('button', { name: 'Cancel' }).click();
    assert(!posted, 'empty form was submitted');
  });
  await t('TC-05', 'Test Cases', 'Positive', 'Search finds a case by title text', async () => {
    await m.getByLabel('Search test cases').fill('Manual checkout');
    await page.waitForTimeout(900);
    const rows = await m.locator('tbody tr').count();
    assert(rows === 1, `expected 1 row, got ${rows}`);
    await m.getByLabel('Search test cases').fill('zzz-no-match-zzz');
    await page.waitForTimeout(900);
    assert(await m.getByText(/No .*test cases|No saved test cases|match/i).count() > 0, 'no empty-state for no match');
    await m.getByLabel('Search test cases').fill('');
    await page.waitForTimeout(900);
  }, ['manual']);
  await t('TC-06', 'Test Cases', 'Positive', 'Filters by module, priority, type, status', async () => {
    const mod = m.getByLabel('Filter by module');
    if ((await mod.evaluate((e) => e.tagName)) === 'SELECT') await mod.selectOption({ label: 'E2E Checkout' }); else await mod.fill('E2E Checkout');
    await page.waitForTimeout(900);
    assert(await m.locator('tbody tr').count() === 1, 'module filter');
    if ((await mod.evaluate((e) => e.tagName)) === 'SELECT') await mod.selectOption(''); else await mod.fill('');
    await m.getByLabel('Filter by status').selectOption('Fail');
    await page.waitForTimeout(900);
    assert(await m.locator('tbody tr').filter({ hasText: 'TC-' }).count() === 0, 'status Fail should be empty now');
    await m.getByLabel('Filter by status').selectOption('');
    await m.getByLabel('Filter by priority').selectOption('High');
    await page.waitForTimeout(900);
    assert(await m.locator('tbody tr').filter({ hasText: 'TC-' }).count() === 4, 'priority High should give 4');
    await m.getByLabel('Filter by priority').selectOption('');
    await m.getByLabel('Filter by testing type').selectOption('API');
    await page.waitForTimeout(900);
    assert(await m.locator('tbody tr').filter({ hasText: 'TC-' }).count() === 0, 'type API should be empty');
    await m.getByLabel('Filter by testing type').selectOption('');
    await page.waitForTimeout(700);
  }, ['manual']);
  await t('TC-07', 'Test Cases', 'Positive', 'View and edit a test case; edit persists', async () => {
    await page.waitForLoadState('networkidle');
    await m.getByRole('button', { name: 'View TC-E2E-MANUAL-1' }).waitFor({ timeout: 10000 });
    await m.getByRole('button', { name: 'View TC-E2E-MANUAL-1' }).click();
    // Wait for the details dialog itself (the title text is also in the table row).
    await page.getByRole('dialog').getByText('Manual checkout total updates').waitFor();
    await page.getByRole('button', { name: 'Close details', exact: true }).click();
    await page.getByRole('dialog').waitFor({ state: 'detached' });
    await m.getByRole('button', { name: 'Edit TC-E2E-MANUAL-1' }).click();
    await page.locator('form').last().getByLabel('Test Case Title').fill('Manual checkout total updates (edited)');
    await page.locator('form').last().getByRole('button', { name: /Save/ }).click();
    await page.waitForTimeout(1000);
    const r = await api('/api/v1/test-cases/TC-E2E-MANUAL-1');
    assert(r.body.test_case_title === 'Manual checkout total updates (edited)', 'edit not persisted');
  }, ['manual']);
  await t('TC-08', 'Test Cases', 'Positive', 'Archive hides the case; Show archived lists it; Restore returns it', async () => {
    await closeOverlays(page);
    await m.getByRole('button', { name: 'Archive TC-E2E-MANUAL-1' }).click();
    await page.waitForTimeout(1000);
    assert(await m.getByRole('button', { name: 'View TC-E2E-MANUAL-1' }).count() === 0, 'still listed after archive');
    await m.getByRole('button', { name: 'Show archived test cases' }).click();
    await page.waitForTimeout(800);
    await m.getByText('TC-E2E-MANUAL-1').first().waitFor({ timeout: 3000 });
    await m.getByRole('button', { name: /Restore/ }).first().click();
    await page.waitForTimeout(1000);
    const r = await api('/api/v1/test-cases/TC-E2E-MANUAL-1');
    assert(!r.body.is_archived, 'not restored');
    const back = m.getByRole('button', { name: /Show active|Hide archived|Show archived/ }).first();
    if (await back.count()) await back.click();
    await page.waitForTimeout(600);
  }, ['manual']);
  await t('TC-09', 'Test Cases', 'Positive', 'Export Test Cases CSV', async () => {
    const f = await download(page, () => m.getByRole('button', { name: 'Export CSV' }).click());
    assert(f.text.includes('TC-E2E-MANUAL-1'), 'manual case missing from CSV');
    return `${f.name}, ${f.text.trim().split('\n').length - 1} rows`;
  }, ['manual']);

  await t('TC-10', 'Test Cases', 'UI', 'Escape closes the create-test-case dialog', async () => {
    await closeOverlays(page);
    await m.getByRole('button', { name: 'Create test case' }).click();
    await page.getByRole('dialog').waitFor();
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
    assert(await page.getByRole('dialog').count() === 0, 'dialog still open');
  });

  // ---------------- Test Execution ----------------
  const [c1, c2, c3] = state.saved || [];
  async function execute(id, status, actual, tester) {
    await m.getByRole('row').filter({ hasText: id }).getByRole('button', { name: 'Start execution' }).click();
    await m.getByLabel('Execution status').selectOption(status);
    if (tester !== undefined) await m.getByLabel('Tester name').fill(tester);
    await m.getByLabel('Actual result').fill(actual);
    await m.getByLabel('Evidence').fill(`Synthetic evidence ${status}`);
    await m.getByRole('button', { name: 'Record execution' }).click();
    await m.getByText('Execution recorded.').waitFor({ timeout: 5000 });
  }
  await go(page, 'Test Execution');
  await t('EX-01', 'Test Execution', 'Integration', 'Execution form prefills Settings tester name and environment', async () => {
    await m.getByRole('row').filter({ hasText: c1 }).getByRole('button', { name: 'Start execution' }).click();
    assert(await m.getByLabel('Tester name').inputValue() === 'Synthetic Tester', 'tester default not applied');
    assert(await m.getByLabel('Environment', { exact: true }).inputValue() === 'UAT', 'env default not applied');
    await m.getByRole('button', { name: 'Cancel' }).click();
  }, ['saved', 'settings']);
  await t('EX-02', 'Test Execution', 'Negative', 'Execution without status/actual result/evidence is not recorded', async () => {
    await m.getByRole('row').filter({ hasText: c1 }).getByRole('button', { name: 'Start execution' }).click();
    let posted = false; const h = (r) => { if (r.method() === 'POST' && r.url().includes('/executions')) posted = true; };
    page.on('request', h);
    await m.getByRole('button', { name: 'Record execution' }).click();
    await page.waitForTimeout(700); page.off('request', h);
    await m.getByRole('button', { name: 'Cancel' }).click();
    assert(!posted, 'invalid execution submitted');
  }, ['saved']);
  for (const [i, st] of [['03', 'Pass'], ['04', 'Fail'], ['05', 'Blocked'], ['06', 'UTR']]) {
    const target = { Pass: c1, Fail: c2, Blocked: c3, UTR: 'TC-E2E-MANUAL-1' }[st];
    await t(`EX-${i}`, 'Test Execution', 'Positive', `Record ${st} execution; latest status updates`, async () => {
      await execute(target, st, `Synthetic ${st} result`);
      const r = await api(`/api/v1/test-cases/${target}`);
      assert(r.body.status === st, `latest status ${r.body.status}`);
      state['exec' + st] = true;
    }, ['saved']);
  }
  await t('EX-07', 'Test Execution', 'Regression', 'Retest Pass → Fail → Pass keeps full history; latest = Pass', async () => {
    await execute(c1, 'Fail', 'Retest 1 failed');
    await execute(c1, 'Pass', 'Retest 2 passed');
    const h = await api(`/api/v1/test-cases/${c1}/executions`);
    const items = Array.isArray(h.body) ? h.body : h.body.items;
    const seq = items.map((e) => e.status);
    assert(items.length === 3, `history length ${items.length}`);
    assert(JSON.stringify([...seq].sort()) === JSON.stringify(['Fail', 'Pass', 'Pass']), `seq ${seq}`);
    const tc = await api(`/api/v1/test-cases/${c1}`);
    assert(tc.body.status === 'Pass', 'latest not Pass');
    state.retest = true;
    return `history: ${seq.join(', ')}`;
  }, ['execPass']);
  await t('EX-08', 'Test Execution', 'Positive', 'Execution history filters by status and environment', async () => {
    await m.getByLabel('Filter executions by status').selectOption('Fail');
    await page.waitForTimeout(900);
    const failRows = await m.getByRole('button', { name: /Create bug from execution/ }).count();
    assert(failRows === 2, `expected 2 failed executions, got ${failRows}`);
    await m.getByLabel('Filter executions by status').selectOption('');
    await m.getByLabel('Filter by environment').selectOption('Production');
    await page.waitForTimeout(900);
    assert(/0 executions|No executions/i.test(await m.innerText()), 'Production filter not empty');
    await m.getByLabel('Filter by environment').selectOption('');
    await page.waitForTimeout(600);
  }, ['retest']);
  await t('EX-09', 'Test Execution', 'Positive', 'Export execution CSV contains all historical runs', async () => {
    const f = await download(page, () => m.getByRole('button', { name: 'Export execution CSV' }).click());
    const rows = f.text.trim().split('\n').length - 1;
    assert(rows === 6, `expected 6 execution rows, got ${rows}`);
    return f.name;
  }, ['retest']);
  await t('EX-10', 'Test Execution', 'Positive', 'Search test cases on execution page', async () => {
    await m.getByLabel('Search test cases').fill('MANUAL');
    await page.waitForTimeout(900);
    assert(await m.getByRole('button', { name: 'Start execution' }).count() === 1, 'search did not narrow');
    await m.getByLabel('Search test cases').fill('');
    await page.waitForTimeout(700);
  });

  const dlg = () => page.getByRole('dialog').last();
  // ---------------- Failed execution -> Bug ----------------
  await t('BUG-01', 'Bug Tracker', 'Integration', 'Failed execution creates a prefilled, linked bug', async () => {
    const failBtn = m.getByRole('row').filter({ hasText: c2 }).getByRole('button', { name: /Create bug from execution/ });
    const label = await failBtn.getAttribute('aria-label');
    state.failedExecId = Number(label.match(/(\d+)$/)[1]);
    await failBtn.click();
    await dlg().getByRole('button', { name: 'Save Bug Report' }).waitFor();
    assert(await dlg().getByLabel('Linked Test Case ID', { exact: true }).inputValue() === c2, 'test case not linked');
    assert(await dlg().getByLabel('Severity', { exact: true }).inputValue() === 'High', 'severity default not applied');
    assert(await dlg().getByLabel('Priority', { exact: true }).inputValue() === 'P1', 'priority default not applied');
    await dlg().getByLabel('Assigned to', { exact: true }).fill('Synthetic Dev');
    await dlg().getByRole('button', { name: 'Save Bug Report' }).click();
    const notice = page.getByText(/BUG-[0-9A-F]+ saved\./);
    await notice.waitFor({ timeout: 5000 });
    state.bugId = (await notice.innerText()).match(/BUG-[0-9A-F]+/)[0];
    const b = await api(`/api/v1/bugs/${state.bugId}`);
    assert(b.body.linked_execution_id === state.failedExecId && b.body.status === 'Open', 'link/status wrong');
    return state.bugId;
  }, ['execFail']);
  async function transition(to) {
    await dlg().getByLabel('Next bug status').selectOption(to);
    await dlg().getByLabel('Status changed by').fill('Synthetic Lead');
    await dlg().getByLabel('Transition note').fill(`Move to ${to}`);
    await dlg().getByRole('button', { name: 'Update status' }).click();
    await page.waitForTimeout(1000);
    const b = await api(`/api/v1/bugs/${state.bugId}`);
    assert(b.body.status === to, `expected ${to}, got ${b.body.status}`);
  }
  async function retest(result) {
    await dlg().getByRole('button', { name: 'Record retest' }).click();
    await dlg().getByLabel('Retest result').selectOption(result);
    if (!(await dlg().getByLabel('Retest tester name').inputValue())) await dlg().getByLabel('Retest tester name').fill('Synthetic Tester');
    await dlg().getByLabel('Retest actual result').fill(`Retest ${result}`);
    await dlg().getByLabel('Retest evidence').fill(`Synthetic retest evidence ${result}`);
    await dlg().getByRole('button', { name: 'Save retest' }).click();
    await page.waitForTimeout(1200);
  }
  await t('BUG-02', 'Bug Tracker', 'Negative', 'Invalid transitions are not offered / rejected (Open → Closed)', async () => {
    const opts = await dlg().getByLabel('Next bug status').locator('option').allInnerTexts();
    assert(!opts.includes('Closed'), `Closed offered from Open: ${opts}`);
    const r = await api(`/api/v1/bugs/${state.bugId}/transition`, json('POST', { status: 'Closed', changed_by: 'x', notes: '' }));
    assert(r.status === 409, `API allowed Open→Closed (${r.status})`);
  }, ['bugId']);
  await t('BUG-03', 'Bug Tracker', 'Positive', 'Lifecycle Open → In Progress → Fixed → Retest', async () => {
    await transition('In Progress'); await transition('Fixed'); await transition('Retest');
    state.inRetest = true;
  }, ['bugId']);
  await t('BUG-04', 'Bug Tracker', 'Negative', 'Closing without a passing retest is rejected', async () => {
    const r = await api(`/api/v1/bugs/${state.bugId}/transition`, json('POST', { status: 'Closed', changed_by: 'x', notes: '' }));
    assert(r.status === 409, `close without retest allowed (${r.status})`);
  }, ['inRetest']);
  await t('BUG-05', 'Bug Tracker', 'Positive', 'Passing retest with evidence then Close', async () => {
    await retest('Pass');
    await transition('Closed');
    state.closed = true;
  }, ['inRetest']);
  await t('BUG-06', 'Bug Tracker', 'Positive', 'Reopen a closed bug and re-run to Retest', async () => {
    await transition('Reopened'); await transition('In Progress'); await transition('Fixed'); await transition('Retest');
  }, ['closed']);
  await t('BUG-07', 'Bug Tracker', 'Positive', 'Failed retest automatically reopens the bug', async () => {
    await retest('Fail');
    const b = await api(`/api/v1/bugs/${state.bugId}`);
    assert(b.body.status === 'Reopened', `status ${b.body.status}`);
  }, ['closed']);
  await t('BUG-08', 'Bug Tracker', 'Regression', 'Status history and retests are preserved', async () => {
    const b = await api(`/api/v1/bugs/${state.bugId}`);
    const hist = b.body.status_history || b.body.history || [];
    assert(b.body.retests.length === 2, `retests ${b.body.retests.length}`);
    assert(hist.length >= 10, `history entries ${hist.length}`);
    return `${hist.length} status events, ${b.body.retests.length} retests`;
  }, ['closed']);
  await t('BUG-09', 'Bug Tracker', 'Positive', 'Create a manual bug via New Bug', async () => {
    await closeOverlays(page);
    await m.getByRole('button', { name: 'New Bug' }).click();
    for (const [l, v] of [['Module name', 'E2E Payments'], ['Bug title', 'Manual synthetic payment bug'], ['Bug description', 'Synthetic description']]) await dlg().getByLabel(l, { exact: true }).fill(v);
    await dlg().getByLabel('Severity', { exact: true }).selectOption('Low');
    await dlg().getByRole('button', { name: 'Save Bug Report' }).click();
    await page.getByText(/BUG-[0-9A-F]+ saved\./).waitFor({ timeout: 5000 });
    await closeOverlays(page);
    state.manualBug = true;
  });
  await t('BUG-10', 'Bug Tracker', 'Negative', 'New bug with empty required fields is not saved', async () => {
    await m.getByRole('button', { name: 'New Bug' }).click();
    await dlg().getByLabel('Project name', { exact: true }).fill('');
    let posted = false; const h = (r) => { if (r.method() === 'POST' && r.url().includes('/bugs/manual')) posted = true; };
    page.on('request', h);
    await dlg().getByRole('button', { name: 'Save Bug Report' }).click();
    await page.waitForTimeout(700); page.off('request', h);
    await dlg().getByRole('button', { name: 'Cancel' }).click();
    assert(!posted, 'invalid bug submitted');
  });
  await t('BUG-11', 'Bug Tracker', 'Positive', 'Search and severity/status filters', async () => {
    await m.getByLabel('Search bugs').fill('payment');
    await page.waitForTimeout(900);
    assert(await m.getByRole('button', { name: /^View BUG/ }).count() === 1, 'search');
    await m.getByLabel('Search bugs').fill('');
    await m.getByLabel('Filter by status').selectOption('Reopened');
    await page.waitForTimeout(900);
    assert(await m.getByRole('button', { name: /^View BUG/ }).count() === 1, 'status filter');
    await m.getByLabel('Filter by status').selectOption('');
    await m.getByLabel('Filter by severity').selectOption('Low');
    await page.waitForTimeout(900);
    assert(await m.getByRole('button', { name: /^View BUG/ }).count() === 1, 'severity filter');
    await m.getByLabel('Filter by severity').selectOption('');
    await page.waitForTimeout(700);
  }, ['manualBug']);
  await t('BUG-12', 'Bug Tracker', 'Positive', 'Summary cards reflect database counts', async () => {
    const s = await api('/api/v1/bugs/summary');
    const txt = (await m.innerText()).replace(/\s+/g, ' ');
    assert(txt.includes(`Total Bugs ${s.body.total_bugs ?? s.body.total}`), `total mismatch: ${JSON.stringify(s.body)}`);
    assert(txt.includes(`Open Bugs ${s.body.open_bugs}`), 'open mismatch');
    return JSON.stringify(s.body).slice(0, 150);
  }, ['manualBug']);
  await t('BUG-13', 'Bug Tracker', 'Positive', 'Archive and restore a bug', async () => {
    await m.getByRole('button', { name: /^Archive BUG/ }).last().click();
    await page.waitForTimeout(1000);
    assert(await m.getByRole('button', { name: /^View BUG/ }).count() === 1, 'archive did not hide');
    await m.getByLabel('Show archived bugs').check();
    await page.waitForTimeout(900);
    await m.getByRole('button', { name: /Restore/ }).first().click();
    await page.waitForTimeout(900);
    await m.getByLabel('Show archived bugs').uncheck();
    await page.waitForTimeout(900);
    assert(await m.getByRole('button', { name: /^View BUG/ }).count() === 2, 'restore failed');
  }, ['manualBug']);
  await t('BUG-14', 'Bug Tracker', 'Positive', 'Export bugs CSV', async () => {
    const f = await download(page, () => m.getByRole('button', { name: 'Export CSV' }).click());
    assert(f.text.includes(state.bugId), 'bug missing');
    return f.name;
  }, ['bugId']);

  await t('BUG-15', 'Bug Tracker', 'UI', 'Escape closes the bug dialog', async () => {
    await closeOverlays(page);
    await m.getByRole('button', { name: 'New Bug' }).click();
    await dlg().waitFor();
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
    assert(await page.getByRole('dialog').count() === 0, 'dialog still open');
  });

  // ---------------- AI Bug Report Generator ----------------
  await go(page, 'AI Bug Report Generator');
  await t('BRG-01', 'AI Bug Report Generator', 'Negative', 'Generate blocked with empty required fields', async () => {
    let called = false; const h = (r) => { if (r.url().includes('/ai/bug-reports/generate')) called = true; };
    page.on('request', h);
    await m.getByRole('button', { name: 'Generate Bug Report' }).click();
    await page.waitForTimeout(700); page.off('request', h);
    assert(!called, 'request sent');
  });
  await t('BRG-02', 'AI Bug Report Generator', 'Positive', 'Generate a mock bug report draft with project/environment defaults', async () => {
    assert(await m.getByLabel('Project name', { exact: true }).inputValue() === 'E2E Synthetic Project', 'project default not applied');
    await m.getByLabel('Module name', { exact: true }).fill('E2E Cart');
    await m.getByLabel('Bug description', { exact: true }).fill('Synthetic cart total does not update.');
    await m.getByLabel('Steps to reproduce', { exact: true }).fill('1. Remove an item.');
    await m.getByLabel('Expected result', { exact: true }).fill('Total updates.');
    await m.getByLabel('Actual result', { exact: true }).fill('Total unchanged.');
    await m.getByRole('button', { name: 'Generate Bug Report' }).click();
    await page.waitForTimeout(2000);
    const btns = await m.getByRole('button').allInnerTexts();
    state.brgButtons = btns;
    assert(btns.some((b) => /save/i.test(b)), `no save button after generation: ${btns}`);
    state.brg = true;
    return btns.join(' | ').slice(0, 200);
  });
  await t('BRG-03', 'AI Bug Report Generator', 'Integration', 'Save generated report into Bug Tracker', async () => {
    const before = (await api('/api/v1/bugs/summary')).body;
    await m.getByRole('button', { name: /save/i }).first().click();
    await page.waitForTimeout(1500);
    const after = (await api('/api/v1/bugs/summary')).body;
    const tb = (x) => x.total_bugs ?? x.total;
    assert(tb(after) === tb(before) + 1, `bug count ${tb(before)} -> ${tb(after)}`);
  }, ['brg']);
  await t('BRG-04', 'AI Bug Report Generator', 'Positive', 'Export generated bug report CSV', async () => {
    const btn = m.getByRole('button', { name: /export|csv/i }).first();
    assert(await btn.count(), 'no export button');
    const f = await download(page, () => btn.click());
    return f.name;
  }, ['brg']);

  // ---------------- Voice Agent Analyzer ----------------
  await go(page, 'Voice Agent Analyzer');
  async function fillVoice(callId, transcript) {
    await m.getByLabel('Project name', { exact: true }).fill('E2E Voice Project');
    await m.getByLabel('Campaign name', { exact: true }).fill('Synthetic Renewal');
    await m.getByLabel('Call ID', { exact: true }).fill(callId);
    await m.getByLabel('Test scenario', { exact: true }).fill('Agent verifies identity before account details.');
    await m.getByLabel('Expected behavior or business rules', { exact: true }).fill('Greet, verify identity, offer renewal.');
    await m.getByLabel('Call transcript', { exact: true }).fill(transcript);
  }
  await t('VA-01', 'Voice Agent Analyzer', 'Negative', 'Analyze blocked without a transcript', async () => {
    await fillVoice('CALL-E2E-NEG', '');
    let called = false; const h = (r) => { if (r.url().includes('/voice-analyses/analyze')) called = true; };
    page.on('request', h);
    await m.getByRole('button', { name: 'Analyze transcript' }).click();
    await page.waitForTimeout(700); page.off('request', h);
    assert(!called, 'request sent without transcript');
  });
  await t('VA-02', 'Voice Agent Analyzer', 'Positive', 'Mock analysis returns an Unverified, Mock-labelled draft', async () => {
    await fillVoice('CALL-E2E-001', '00:01 Agent: Hello.\n00:05 Customer: I want to renew.\n00:09 Agent: Your plan renews today.');
    await m.getByLabel('Link test case').selectOption(c1);
    await m.getByRole('button', { name: 'Analyze transcript' }).click();
    await m.getByText('Mock-generated').waitFor({ timeout: 6000 });
    await m.getByText('Unverified').first().waitFor();
    state.analyzed = true;
  }, ['saved']);
  await t('VA-03', 'Voice Agent Analyzer', 'Negative', 'Transcript retention opt-in is disabled while Settings forbids storage', async () => {
    const cb = m.getByLabel(/Save the original transcript/);
    assert(await cb.isDisabled(), 'checkbox enabled although Settings disallows storage');
  });
  await t('VA-04', 'Voice Agent Analyzer', 'Positive', 'Add a finding, save analysis; appears in saved list', async () => {
    await m.getByRole('button', { name: 'Add finding' }).click();
    await m.getByLabel('Finding title').last().fill('Identity not verified');
    await m.getByLabel('Finding description').last().fill('Agent discussed renewal without verifying identity.');
    await m.getByLabel('Evidence quote (exact transcript words)').last().fill('Your plan renews today.');
    await m.getByRole('button', { name: 'Save analysis' }).click();
    await page.waitForTimeout(1500);
    const list = await api('/api/v1/voice-analyses/manage');
    assert((list.body.total ?? list.body.items.length) === 1, `saved count ${JSON.stringify(list.body).slice(0, 100)}`);
    const rec = list.body.items[0];
    assert(!rec.transcript && !rec.call?.transcript, 'transcript stored without consent');
    state.voiceSaved = rec.analysis_id;
  }, ['analyzed']);
  await t('VA-05', 'Voice Agent Analyzer', 'Integration', 'Create Bug Tracker draft from finding and save; finding links to bug', async () => {
    await m.getByRole('button', { name: 'Create Bug Tracker draft' }).click();
    await dlg().getByRole('button', { name: 'Save Bug Report' }).waitFor({ timeout: 5000 });
    await dlg().getByRole('button', { name: 'Save Bug Report' }).click();
    const notice = page.getByText(/BUG-[0-9A-F]+ saved\./);
    await notice.waitFor({ timeout: 5000 });
    const bugId = (await notice.innerText()).match(/BUG-[0-9A-F]+/)[0];
    await page.waitForTimeout(800);
    const a = await api(`/api/v1/voice-analyses/${state.voiceSaved}`);
    const linked = a.body.result.identified_defects.some((f) => f.linked_bug_id === bugId);
    assert(linked, `finding not linked to ${bugId}`);
    await closeOverlays(page);
    return bugId;
  }, ['voiceSaved']);
  await t('VA-06', 'Voice Agent Analyzer', 'Positive', 'Mark saved analysis reviewed → Verified', async () => {
    await go(page, 'Voice Agent Analyzer');
    await m.getByRole('listitem').filter({ hasText: 'CALL-E2E-001' }).first().click().catch(async () => m.getByText('CALL-E2E-001').first().click());
    await page.waitForTimeout(800);
    const reviewer = m.getByLabel('Reviewer name');
    if (!(await reviewer.inputValue())) await reviewer.fill('Synthetic Reviewer');
    await m.getByRole('button', { name: 'Mark reviewed' }).click();
    await page.waitForTimeout(1200);
    const a = await api(`/api/v1/voice-analyses/${state.voiceSaved}`);
    assert(a.body.review_status === 'Verified', `review ${a.body.review_status}`);
    state.verified = true;
  }, ['voiceSaved']);
  await t('VA-07', 'Voice Agent Analyzer', 'Positive', 'Search saved analyses and export CSV (transcript excluded)', async () => {
    await m.getByLabel('Search analyses').fill('CALL-E2E-001');
    await page.waitForTimeout(900);
    assert(/1 saved record/.test(await m.innerText()), 'search count');
    const f = await download(page, () => m.getByRole('button', { name: 'Export analyses to CSV' }).click());
    assert(f.text.includes('CALL-E2E-001'), 'record missing');
    assert(!f.text.includes('I want to renew'), 'raw transcript leaked into CSV');
    await m.getByLabel('Search analyses').fill('');
    return f.name;
  }, ['voiceSaved']);
  await t('VA-08', 'Voice Agent Analyzer', 'Integration', 'Transcript retained only with Settings consent + per-analysis opt-in', async () => {
    const cur = (await api('/api/v1/settings')).body.settings;
    await api('/api/v1/settings', json('PUT', { ...cur, store_original_transcripts: true }));
    await page.reload(); await page.waitForLoadState('networkidle');
    await go(page, 'Voice Agent Analyzer');
    await fillVoice('CALL-E2E-KEEP', '00:01 Agent: Hello and welcome.');
    await m.getByRole('button', { name: 'Analyze transcript' }).click();
    await m.getByText('Mock-generated').waitFor({ timeout: 6000 });
    const cb = m.getByLabel(/Save the original transcript/);
    assert(await cb.isEnabled(), 'opt-in still disabled');
    await cb.check();
    await m.getByRole('button', { name: 'Save analysis' }).click();
    await page.waitForTimeout(1500);
    const list = await api('/api/v1/voice-analyses/manage?query=CALL-E2E-KEEP');
    const rec = list.body.items.find((x) => (x.call?.call_id || x.call_id) === 'CALL-E2E-KEEP');
    assert(rec, 'not saved');
    const full = await api(`/api/v1/voice-analyses/${rec.analysis_id}`);
    assert((full.body.call?.transcript || full.body.transcript || '').includes('Hello and welcome'), 'transcript not retained with consent');
    await api('/api/v1/settings', json('PUT', { ...cur, store_original_transcripts: false }));
  }, ['voiceSaved']);

  // ---------------- Dashboard & Reports with data ----------------
  await page.reload(); await page.waitForLoadState('networkidle');
  const summary = (await api('/api/v1/reports/summary')).body.summary;
  await t('DASH-04', 'Dashboard', 'Integration', 'Dashboard counts equal database-derived report summary', async () => {
    await go(page, 'Dashboard');
    const txt = (await m.innerText()).replace(/\s+/g, ' ');
    const want = { 'Total test cases': summary.total_test_cases, 'Passed tests': summary.passed_tests, 'Failed tests': summary.failed_tests, 'Open bugs': summary.open_bugs };
    for (const [k, v] of Object.entries(want)) assert(txt.includes(`${k} ${v}`), `${k} expected ${v}`);
    assert(summary.total_test_cases === 4 && summary.passed_tests === 1 && summary.failed_tests === 1, `unexpected db summary ${JSON.stringify(summary)}`);
    return JSON.stringify(want);
  });
  await t('DASH-05', 'Dashboard', 'Integration', 'Recent activity and chart come from real records', async () => {
    const txt = await m.innerText();
    assert(/E2E|TC-|BUG-|CALL-E2E/.test(txt), 'no synthetic record shown in activity');
  });
  await t('DASH-06', 'Dashboard', 'Integration', 'Clicking Failed tests opens Reports filtered to the failed case(s)', async () => {
    await m.getByRole('button', { name: /^Failed tests/ }).click();
    await m.getByRole('heading', { name: 'Reports and analytics' }).waitFor({ timeout: 5000 });
    await page.waitForTimeout(1200);
    assert(await m.getByLabel(/^Test status/).inputValue() === 'Fail', 'filter not applied');
    const tbl = (await m.innerText());
    assert(tbl.includes(c2), `failed case ${c2} not shown`);
    for (const id of [c1, c3]) {
      const execSection = await m.getByRole('heading', { name: 'Test case execution report' }).locator('xpath=ancestor::section[1]').innerText().catch(() => '');
      assert(!execSection.includes(id), `non-failed ${id} shown in execution report`);
    }
    state.failedNav = true;
  }, ['execFail']);
  await t('REP-01', 'Reports', 'Integration', 'Report summary cards match database totals', async () => {
    await m.getByRole('button', { name: 'Clear Filters' }).click();
    await page.waitForTimeout(1200);
    const s = (await api('/api/v1/reports/summary')).body.summary;
    const txt = (await m.innerText()).replace(/\s+/g, ' ');
    for (const [k, v] of [['Total test cases', s.total_test_cases], ['Passed test cases', s.passed_tests], ['Failed test cases', s.failed_tests], ['Blocked test cases', s.blocked_tests], ['UTR', s.utr_tests], ['Verified analyses', s.verified_analyses], ['Unverified analyses', s.unverified_analyses]]) {
      if (v === undefined) continue;
      assert(txt.includes(`${k} ${v}`), `${k} expected ${v}`);
    }
    return `blocked=${s.blocked_tests} utr=${s.utr_tests} verified=${s.verified_analyses} unverified=${s.unverified_analyses}`;
  });
  await t('REP-02', 'Reports', 'Positive', 'Applying filters (Severity = Low) narrows bug report', async () => {
    await m.getByLabel(/^Severity/).selectOption('Low');
    await m.getByRole('button', { name: 'Apply Filters' }).click();
    await page.waitForTimeout(1200);
    const r = await api('/api/v1/reports/summary?severity=Low');
    const txt = (await m.innerText()).replace(/\s+/g, ' ');
    assert(txt.includes('Manual synthetic payment bug'), 'low bug missing');
    assert(!txt.includes('Failed execution'), 'non-low bug shown');
    await m.getByRole('button', { name: 'Clear Filters' }).click();
    await page.waitForTimeout(900);
  }, ['manualBug']);
  await t('REP-03', 'Reports', 'Negative', 'Invalid date range (end before start) is handled', async () => {
    await m.getByLabel('Start date').fill('2026-12-31');
    await m.getByLabel('End date').fill('2026-01-01');
    await m.getByRole('button', { name: 'Apply Filters' }).click();
    await page.waitForTimeout(1200);
    const alert = await page.locator('[role=alert]').allInnerTexts();
    await m.getByRole('button', { name: 'Clear Filters' }).click();
    await page.waitForTimeout(900);
    assert(alert.length > 0, 'no validation message for inverted dates');
    return alert.join(' | ').slice(0, 150);
  });
  await t('REP-04', 'Reports', 'Positive', 'Historical execution records include every run', async () => {
    const sec = await m.getByRole('heading', { name: 'Historical execution records' }).locator('xpath=ancestor::section[1]').innerText();
    const n = (sec.match(/Synthetic (Pass|Fail|Blocked|UTR) result|Retest [12]/g) || []).length;
    assert(n >= 6, `only ${n} runs listed`);
  }, ['retest']);
  await t('REP-05', 'Reports', 'Positive', 'Voice verified vs unverified shown separately', async () => {
    const sec = await m.getByRole('heading', { name: 'Voice agent analysis reports' }).locator('xpath=ancestor::section[1]').innerText();
    assert(/Verified/.test(sec) && /Unverified/.test(sec), 'verification states missing');
  }, ['verified']);
  await t('REP-06', 'Reports', 'Positive', 'Report CSV export downloads; sensitive columns excluded by default', async () => {
    const f = await download(page, () => m.getByRole('link', { name: /CSV|Export/i }).first().click());
    assert(f.text.length > 50, 'empty csv');
    assert(!/Synthetic Tester|Synthetic Dev/.test(f.text), 'names present although exclusion is on');
    return f.name;
  });
  await t('REP-07', 'Reports', 'UI', 'Print / Save PDF invokes browser print', async () => {
    await page.evaluate(() => { window.__printed = false; window.print = () => { window.__printed = true; }; });
    await m.getByRole('button', { name: 'Print / Save PDF' }).click();
    assert(await page.evaluate(() => window.__printed), 'print not called');
  });
  await t('REP-08', 'Reports', 'Integration', 'Date format setting (DD/MM/YYYY) applied in reports', async () => {
    const txt = await m.innerText();
    assert(/\b\d{2}\/\d{2}\/20\d{2}\b/.test(txt), 'no DD/MM/YYYY date found');
    assert(!/\b20\d{2}-\d{2}-\d{2}\b/.test(txt.replace(/value=.*/g, '')), 'ISO date still shown');
  }, ['settings']);

  // ---------------- XSS / content safety ----------------
  await t('SEC-01', 'Cross-module', 'Security', 'HTML/script in user input is rendered as text, not executed', async () => {
    const payload = '<img src=x onerror="window.__xss=1">';
    const r = await api('/api/v1/test-cases', json('POST', { test_case_id: 'TC-E2E-XSS', module_name: 'XSS', test_scenario: payload, test_case_title: payload, test_case_description: payload, preconditions: 'x', test_steps: 'x', test_data: 'x', expected_result: 'x', actual_result: '', testing_type: 'Functional', priority: 'Low', status: 'Not Executed' }));
    assert(r.status === 201, `create ${r.status}`);
    await go(page, 'Test Cases'); await page.waitForTimeout(800);
    await go(page, 'Reports'); await page.waitForTimeout(800);
    assert(!(await page.evaluate(() => window.__xss)), 'script executed');
    assert(await m.locator('img[src=x]').count() === 0, 'img injected');
    await api('/api/v1/test-cases/TC-E2E-XSS/archive', { method: 'POST' });
  });

  // ---------------- Settings reset ----------------
  await t('SET-06', 'Settings', 'Positive', 'Reset to defaults (confirmed) keeps all QA records', async () => {
    const before = (await api('/api/v1/reports/summary')).body.summary;
    await go(page, 'Settings');
    await m.getByRole('button', { name: 'Reset to Defaults' }).click();
    await m.getByText('Settings were reset. Your QA records were not changed.').waitFor({ timeout: 5000 });
    const s = (await api('/api/v1/settings')).body.settings;
    assert(s.workspace_name === 'QA Smart AI' && s.default_environment === 'QA' && s.date_format === 'YYYY-MM-DD', 'not reset');
    const after = (await api('/api/v1/reports/summary')).body.summary;
    assert(JSON.stringify(before) === JSON.stringify(after), 'records changed by reset');
  });

  fs.writeFileSync(OUT, JSON.stringify({ results, consoleErrors: errors.filter((e) => !e.includes('favicon')), favicon404: errors.some((e) => e.includes('favicon')) }, null, 2));
  const c = (s) => results.filter((r) => r.status === s).length;
  console.log(`\nTOTAL ${results.length}  PASS ${c('PASS')}  FAIL ${c('FAIL')}  BLOCKED ${c('BLOCKED')}`);
  console.log('Console/HTTP errors:', JSON.stringify(errors.filter((e) => !e.includes('favicon'))).slice(0, 1500));
  await browser.close();
})();
