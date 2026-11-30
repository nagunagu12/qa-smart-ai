/* Extended E2E: copy, regenerate, pagination, print/PDF, edits, favicon, accessibility. Synthetic data only. */
const fs = require('fs');
const path = require('path');
const { open, go, API, BASE, SHOTS, RESULTS, DOWNLOADS } = require('./lib');

const results = [];
const state = {};
async function t(id, module, type, name, fn, needs = []) {
  const missing = needs.filter((k) => !state[k]);
  if (missing.length) { results.push({ id, module, type, name, status: 'BLOCKED', detail: `prerequisite failed: ${missing.join(', ')}` }); console.log(`BLOCKED ${id} ${name}`); return; }
  try { const detail = await fn(); results.push({ id, module, type, name, status: 'PASS', detail: detail || '' }); console.log(`PASS    ${id} ${name}${detail ? '  [' + String(detail).slice(0, 120) + ']' : ''}`); }
  catch (e) { const msg = String(e.message || e).split('\n')[0].slice(0, 300); results.push({ id, module, type, name, status: 'FAIL', detail: msg }); console.log(`FAIL    ${id} ${name}\n        ${msg}`); }
}
const assert = (c, m) => { if (!c) throw new Error(m); };
const api = async (p, init) => { const r = await fetch(API + p, init); return { status: r.status, body: await r.json().catch(() => null) }; };
const json = (method, body) => ({ method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
const RUN = Date.now().toString(36).toUpperCase().slice(-5);

async function seed() {
  for (let i = 1; i <= 12; i++) {
    const id = `TC-PG-${RUN}-${String(i).padStart(2, '0')}`;
    await api('/api/v1/test-cases', json('POST', { test_case_id: id, module_name: `Paging ${RUN}`, test_scenario: 'Pagination', test_case_title: `Paging case ${i}`, test_case_description: 'Synthetic', preconditions: 'None', test_steps: '1. x', test_data: 'x', expected_result: 'x', actual_result: '', testing_type: 'Functional', priority: 'Low', status: 'Not Executed' }));
    await api(`/api/v1/test-cases/${id}/executions`, json('POST', { status: i % 3 === 0 ? 'Fail' : 'Pass', actual_result: `Paging run ${i}`, tester_name: 'Synthetic Tester', environment: 'QA', evidence: 'Synthetic ref' }));
    await api('/api/v1/bugs/manual', json('POST', { project_name: 'Paging Project', module_name: `Paging ${RUN}`, bug_title: `Paging bug ${i}`, bug_description: 'Synthetic' }));
  }
  const call = { project_name: 'Paging Voice', campaign_name: `Paging ${RUN}`, call_date: '2026-11-27', language: 'English', test_scenario: 'S', expected_behavior_or_business_rules: 'R', transcript: '00:01 Agent: hello' };
  for (let i = 1; i <= 11; i++) {
    const d = (await api('/api/v1/voice-analyses/analyze', json('POST', { ...call, call_id: `CALL-PG-${RUN}-${i}` }))).body;
    await api('/api/v1/voice-analyses', json('POST', { analysis_id: d.analysis_id, call: d.call, result: d.result, provider: d.provider, is_mock: d.is_mock }));
  }
}

(async () => {
  await seed();
  const { browser, page, errors } = await open();
  const m = page.locator('main');
  const clip = () => page.evaluate(() => navigator.clipboard.readText());

  // ---- D-06 regression
  await t('FAV-01', 'Cross-module', 'Regression', 'Favicon is served and no page load produces a 4xx/5xx response', async () => {
    for (const p of ['Dashboard', 'Test Cases', 'Reports', 'Settings']) await go(page, p);
    const r = await page.request.get(new URL('favicon.svg', BASE).href);
    assert(r.status() === 200, `favicon ${r.status()}`);
    const bad = errors.filter((e) => /HTTP [45]\d\d|Failed to load resource/.test(e));
    assert(bad.length === 0, bad.join(' | '));
    assert(await page.locator('link[rel=icon]').count() === 1, 'no <link rel=icon>');
  });

  // ---- Copy & Regenerate
  await go(page, 'AI Test Case Generator');
  await t('COPY-01', 'AI Test Case Generator', 'Positive', 'Copy test cases writes the drafts to the clipboard', async () => {
    await m.getByLabel('Feature name').fill('Copy Feature');
    await m.getByLabel('Feature description or user story').fill('Synthetic copy feature.');
    await m.getByLabel('Acceptance criteria').fill('Copy works.');
    await m.getByLabel('Number of test cases').selectOption('2');
    await m.getByRole('button', { name: 'Generate test cases' }).click();
    await m.getByText('2 drafts').waitFor({ timeout: 8000 });
    state.genIds = (await m.locator('tbody tr').allInnerTexts()).map((t) => (t.match(/TC-[0-9A-F]{8}/) || [])[0]);
    await m.getByRole('button', { name: 'Copy test cases' }).click();
    await page.waitForTimeout(500);
    const text = await clip();
    assert(state.genIds.every((id) => text.includes(id)), `clipboard missing IDs: ${text.slice(0, 120)}`);
    return `${text.split('\n').length} lines copied`;
  });
  await t('REGEN-01', 'AI Test Case Generator', 'Positive', 'Regenerate replaces drafts with new IDs and keeps the requested count', async () => {
    await m.getByRole('button', { name: 'Regenerate' }).click();
    await page.waitForTimeout(1500);
    const ids = (await m.locator('tbody tr').allInnerTexts()).map((t) => (t.match(/TC-[0-9A-F]{8}/) || [])[0]);
    assert(ids.length === 2, `count ${ids.length}`);
    assert(ids.every((id) => !state.genIds.includes(id)), 'IDs not regenerated');
  });
  await go(page, 'AI Bug Report Generator');
  await t('COPY-02', 'AI Bug Report Generator', 'Positive', 'Copy Bug Report writes the draft to the clipboard', async () => {
    await m.getByLabel('Module name', { exact: true }).fill('Copy Module');
    await m.getByLabel('Bug description', { exact: true }).fill('Synthetic copy bug description.');
    await m.getByLabel('Steps to reproduce', { exact: true }).fill('1. Copy');
    await m.getByLabel('Expected result', { exact: true }).fill('Copied');
    await m.getByLabel('Actual result', { exact: true }).fill('Not copied');
    await m.getByRole('button', { name: 'Generate Bug Report' }).click();
    await m.getByRole('button', { name: 'Copy Bug Report' }).waitFor({ timeout: 8000 });
    state.bugDraftId = (await m.innerText()).match(/BUG-[0-9A-F]{8,}/)[0];
    await m.getByRole('button', { name: 'Copy Bug Report' }).click();
    await page.getByText('Bug report copied to the clipboard.').waitFor({ timeout: 3000 });
    const text = await clip();
    assert(text.includes(state.bugDraftId) && text.includes('Not copied'), `clipboard: ${text.slice(0, 120)}`);
  });
  await t('REGEN-02', 'AI Bug Report Generator', 'Positive', 'Regenerate produces a new bug report draft', async () => {
    await m.getByRole('button', { name: 'Regenerate' }).click();
    await page.waitForTimeout(1500);
    const id = (await m.innerText()).match(/BUG-[0-9A-F]{8,}/)[0];
    assert(id !== state.bugDraftId, 'draft not regenerated');
  });
  await go(page, 'Voice Agent Analyzer');
  await t('COPY-03', 'Voice Agent Analyzer', 'Positive', 'Copy writes the analysis to the clipboard', async () => {
    await m.getByLabel('Project name', { exact: true }).fill('Copy Voice');
    await m.getByLabel('Campaign name', { exact: true }).fill('Copy Campaign');
    await m.getByLabel('Call ID', { exact: true }).fill(`CALL-COPY-${RUN}`);
    await m.getByLabel('Test scenario', { exact: true }).fill('S');
    await m.getByLabel('Expected behavior or business rules', { exact: true }).fill('R');
    await m.getByLabel('Call transcript', { exact: true }).fill('00:01 Agent: hello');
    await m.getByRole('button', { name: 'Analyze transcript' }).click();
    await m.getByRole('button', { name: 'Copy', exact: true }).waitFor({ timeout: 8000 });
    await m.getByRole('button', { name: 'Copy', exact: true }).click();
    await page.getByText('Analysis copied to the clipboard.').waitFor({ timeout: 3000 });
    const text = await clip();
    assert(text.includes(`CALL-COPY-${RUN}`) && /Unverified/.test(text), `clipboard: ${text.slice(0, 120)}`);
    state.voiceDraft = true;
  });

  // ---- Edit saved voice analysis
  await t('EDIT-VA-01', 'Voice Agent Analyzer', 'Positive', 'Edit a saved, verified analysis: changes persist and verification resets to Unverified', async () => {
    await m.getByRole('button', { name: 'Save analysis' }).click();
    await m.getByRole('button', { name: 'Save changes' }).waitFor({ timeout: 5000 });
    await m.getByLabel('Reviewer name').fill('Synthetic Reviewer');
    await m.getByRole('button', { name: 'Mark reviewed' }).click();
    await page.waitForTimeout(1200);
    let rec = (await api(`/api/v1/voice-analyses/manage?query=CALL-COPY-${RUN}`)).body.items[0];
    assert(rec.review_status === 'Verified', `not verified first (${rec.review_status})`);
    await m.getByLabel('Observations').fill('Edited synthetic observation after review.');
    await m.getByRole('button', { name: 'Save changes' }).click();
    await page.waitForTimeout(1200);
    const full = (await api(`/api/v1/voice-analyses/${rec.analysis_id}`)).body;
    assert(full.result.observations === 'Edited synthetic observation after review.', 'edit not persisted');
    assert(full.review_status === 'Unverified', `review status ${full.review_status}`);
  }, ['voiceDraft']);

  // ---- Pagination
  async function paging(nav, search, rowLocator, next, prev, expectedTotal) {
    await go(page, nav);
    if (search) { await search(); await page.waitForTimeout(1000); }
    const first = await rowLocator().count();
    await m.getByRole('button', { name: next }).click();
    await page.waitForTimeout(1000);
    const second = await rowLocator().count();
    assert(await m.getByRole('button', { name: next }).isDisabled(), 'Next still enabled on last page');
    await m.getByRole('button', { name: prev }).click();
    await page.waitForTimeout(1000);
    const back = await rowLocator().count();
    assert(first === 10 && second === expectedTotal - 10 && back === 10, `rows ${first}/${second}/${back}`);
    return `page1=${first} page2=${second}`;
  }
  await t('PAGE-01', 'Test Cases', 'Positive', 'Test Cases pagination (12 records: 10 + 2)', () => paging('Test Cases',
    () => m.getByLabel('Search test cases').fill(`TC-PG-${RUN}`), () => m.getByRole('button', { name: /^View TC-PG/ }), 'Next page', 'Previous page', 12));
  await t('PAGE-02', 'Test Execution', 'Positive', 'Execution history pagination (12 runs: 10 + 2)', async () => {
    await go(page, 'Test Execution');
    await m.getByLabel('Search test cases').fill(`TC-PG-${RUN}`);
    await page.waitForTimeout(1000);
    const rows = () => m.locator('section').filter({ hasText: 'Execution history' }).locator('tbody tr').filter({ hasText: 'Paging run' });
    const first = await rows().count();
    await m.getByRole('button', { name: 'Next execution history page' }).click(); await page.waitForTimeout(1000);
    const second = await rows().count();
    await m.getByRole('button', { name: 'Previous execution history page' }).click(); await page.waitForTimeout(1000);
    assert(first === 10 && second === 2 && await rows().count() === 10, `rows ${first}/${second}`);
    const cases1 = await m.getByRole('button', { name: 'Start execution' }).count();
    await m.getByRole('button', { name: 'Next test case page' }).click(); await page.waitForTimeout(1000);
    const cases2 = await m.getByRole('button', { name: 'Start execution' }).count();
    assert(cases1 === 10 && cases2 === 2, `case rows ${cases1}/${cases2}`);
    return `history ${first}+${second}, cases ${cases1}+${cases2}`;
  });
  await t('PAGE-03', 'Bug Tracker', 'Positive', 'Bug Tracker pagination (12 bugs: 10 + 2)', () => paging('Bug Tracker',
    () => m.getByLabel('Filter by module').fill(`Paging ${RUN}`), () => m.getByRole('button', { name: /^View BUG/ }), 'Next bug page', 'Previous bug page', 12));
  await t('PAGE-04', 'Voice Agent Analyzer', 'Positive', 'Saved analyses pagination (11 records: 10 + 1)', () => paging('Voice Agent Analyzer',
    () => m.getByLabel('Filter campaign').fill(`Paging ${RUN}`), () => m.locator('section[aria-label="Saved analyses"] li').filter({ hasText: `CALL-PG-${RUN}` }), 'Next analyses page', 'Previous analyses page', 11));

  // ---- Edit bug
  await t('EDIT-BUG-01', 'Bug Tracker', 'Positive', 'Edit a bug from the list: fields persist, status and history unchanged', async () => {
    await go(page, 'Bug Tracker');
    await m.getByLabel('Search bugs').fill('Paging bug 1');
    await page.waitForTimeout(1000);
    const btn = m.getByRole('button', { name: /^Edit BUG/ }).first();
    const bugId = (await btn.getAttribute('aria-label')).replace('Edit ', '');
    const before = (await api(`/api/v1/bugs/${bugId}`)).body;
    await btn.click();
    const d = page.getByRole('dialog').last();
    await d.getByLabel('Bug title', { exact: true }).fill('Paging bug edited title');
    await d.getByLabel('Severity', { exact: true }).selectOption('Critical');
    await d.getByLabel('Assigned to', { exact: true }).fill('Synthetic Dev');
    await d.getByRole('button', { name: /Save/ }).click();
    await page.waitForTimeout(1200);
    const after = (await api(`/api/v1/bugs/${bugId}`)).body;
    assert(after.bug_title === 'Paging bug edited title' && after.severity === 'Critical' && after.assigned_to === 'Synthetic Dev', 'edit not persisted');
    assert(after.status === before.status, 'status changed by edit');
    state.editedBug = bugId;
    return bugId;
  });
  await t('EDIT-BUG-02', 'Bug Tracker', 'Positive', 'Edit a bug from the detail dialog ("Edit bug")', async () => {
    await page.keyboard.press('Escape');
    await m.getByLabel('Search bugs').fill('edited title');
    await page.waitForTimeout(1000);
    await m.getByRole('button', { name: `View ${state.editedBug}` }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Edit bug' }).click();
    const d = page.getByRole('dialog').last();
    await d.getByLabel('Business impact', { exact: true }).fill('Synthetic impact after edit');
    await d.getByRole('button', { name: /Save/ }).click();
    await page.waitForTimeout(1200);
    const after = (await api(`/api/v1/bugs/${state.editedBug}`)).body;
    assert(after.business_impact === 'Synthetic impact after edit', 'detail edit not persisted');
  }, ['editedBug']);
  await t('EDIT-BUG-03', 'Bug Tracker', 'Negative', 'Editing a bug with an empty title is rejected', async () => {
    await page.keyboard.press('Escape');
    await m.getByLabel('Search bugs').fill('edited title');
    await page.waitForTimeout(1000);
    await m.getByRole('button', { name: `Edit ${state.editedBug}` }).click();
    const d = page.getByRole('dialog').last();
    await d.getByLabel('Bug title', { exact: true }).fill('');
    let sent = false; const h = (r) => { if (r.method() === 'PUT' && r.url().includes('/api/v1/bugs/')) sent = true; };
    page.on('request', h);
    await d.getByRole('button', { name: /Save/ }).click();
    await page.waitForTimeout(700); page.off('request', h);
    await page.keyboard.press('Escape');
    const after = (await api(`/api/v1/bugs/${state.editedBug}`)).body;
    assert(!sent && after.bug_title === 'Paging bug edited title', 'empty title accepted');
  }, ['editedBug']);

  // ---- Print / PDF
  await go(page, 'Reports');
  await t('PRINT-01', 'Reports', 'UI', 'Print layout hides navigation, header, actions and filters; report content remains', async () => {
    const content = m.getByRole('heading', { name: 'Test case execution report' });
    await content.waitFor({ timeout: 10000 });
    await page.emulateMedia({ media: 'print' });
    await page.waitForTimeout(400);
    const vis = {
      sidebar: await page.locator('aside').isVisible(),
      header: await page.locator('header').first().isVisible(),
      printButton: await m.getByRole('button', { name: 'Print / Save PDF' }).isVisible(),
      filters: await m.getByRole('heading', { name: 'Report filters' }).isVisible(),
      content: await content.isVisible(),
    };
    await page.screenshot({ path: path.join(SHOTS, 'print-reports.png'), fullPage: false });
    await page.emulateMedia({ media: 'screen' });
    assert(!vis.sidebar && !vis.header && !vis.printButton && !vis.filters && vis.content, JSON.stringify(vis));
  });
  await t('PRINT-02', 'Reports', 'Positive', 'Save as PDF produces a multi-page A4 PDF of the report', async () => {
    const file = path.join(DOWNLOADS, 'report.pdf');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    await page.pdf({ path: file, format: 'A4', printBackground: true });
    const buf = fs.readFileSync(file);
    const pages = (buf.toString('latin1').match(/\/Type\s*\/Page[^s]/g) || []).length;
    assert(buf.slice(0, 5).toString() === '%PDF-' && buf.length > 20000 && pages >= 2, `size ${buf.length} pages ${pages}`);
    return `${pages} pages, ${Math.round(buf.length / 1024)} KB`;
  });

  // ---- Automated accessibility scan (axe-core, WCAG 2.1 A/AA)
  const axeSrc = fs.readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');
  const a11y = {};
  for (const p of ['Dashboard', 'AI Test Case Generator', 'AI Bug Report Generator', 'Test Cases', 'Test Execution', 'Bug Tracker', 'Voice Agent Analyzer', 'Reports', 'Settings']) {
    await t(`A11Y-${p.replace(/\s+/g, '')}`, p, 'Accessibility', 'axe-core WCAG 2.1 A/AA: no critical/serious violations (colour contrast reported separately)', async () => {
      await go(page, p);
      await page.waitForTimeout(600);
      await page.evaluate(axeSrc); // not an inline <script>: works under the strict production CSP
      const r = await page.evaluate(async () => (await window.axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] } })).violations.map((v) => ({ id: v.id, impact: v.impact, n: v.nodes.length, sample: v.nodes[0]?.target?.join(' ') })));
      a11y[p] = r;
      const severe = r.filter((v) => (v.impact === 'critical' || v.impact === 'serious') && v.id !== 'color-contrast');
      assert(severe.length === 0, severe.map((v) => `${v.id}(${v.impact}) x${v.n} e.g. ${v.sample}`).join('; '));
      return r.length ? `minor/moderate: ${r.map((v) => v.id).join(', ')}` : 'no violations';
    });
  }

  await t('A11Y-CONTRAST', 'Cross-module', 'Accessibility', 'axe-core WCAG 2.1 AA colour contrast (1.4.3) on all nine pages', async () => {
    const offenders = Object.entries(a11y).map(([p, r]) => [p, (r.find((v) => v.id === 'color-contrast') || { n: 0 }).n]).filter(([, n]) => n > 0);
    assert(Object.keys(a11y).length === 9, 'not all pages scanned');
    assert(offenders.length === 0, `${offenders.reduce((a, [, n]) => a + n, 0)} low-contrast elements: ${offenders.map(([p, n]) => `${p} ${n}`).join(', ')}`);
  });

  fs.writeFileSync(path.join(RESULTS, `results-extra-${process.env.BROWSER || 'edge'}.json`), JSON.stringify({ results, a11y, consoleErrors: errors }, null, 2));
  const c = (s) => results.filter((r) => r.status === s).length;
  console.log(`\nTOTAL ${results.length}  PASS ${c('PASS')}  FAIL ${c('FAIL')}  BLOCKED ${c('BLOCKED')}`);
  await browser.close();
})();
