/* Authentication, session and role-based access E2E suite. Synthetic accounts only. */
const fs = require('fs');
const path = require('path');
const { open, go, signIn, account, API, BASE, SHOTS, RESULTS } = require('./lib');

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
const NEW_USER = `onboarding.${RUN.toLowerCase()}@example.test`;

(async () => {
  // ---- signed-out visitor ------------------------------------------------------------------
  {
    const { browser, page } = await open({ signIn: false });
    global.__PAGE = page;
    const requested = [];
    page.on('request', (r) => requested.push(r.url()));
    await page.reload(); await page.waitForLoadState('networkidle');
    await t('AUTH-01', 'Authentication', 'Security', 'Signed-out visitor sees only the sign-in page; no QA data is requested', async () => {
      await page.getByRole('heading', { name: 'Sign in' }).waitFor();
      assert(await page.getByRole('navigation', { name: 'Primary navigation' }).count() === 0, 'navigation visible');
      // API requests only: in production the API shares the site's origin, which also serves the page and assets.
      const apiCalls = requested.filter((u) => u.startsWith(API)).map((u) => new URL(u).pathname)
        .filter((p) => p.startsWith('/api/') || p.startsWith('/health'));
      assert(apiCalls.every((p) => p === '/api/v1/auth/me'), `unexpected API calls ${apiCalls}`);
      assert(await page.getByText(/sign up|register/i).count() === 0, 'public sign-up offered');
    });
    await t('AUTH-02', 'Authentication', 'Negative', 'Wrong password shows a generic error and clears the password field', async () => {
      await page.getByLabel('Email').fill(account('Viewer').email);
      await page.getByLabel('Password').fill('Not-The-Right-Password-1');
      await page.getByRole('button', { name: 'Sign in' }).click();
      await page.getByRole('alert').filter({ hasText: 'Email or password is incorrect.' }).waitFor();
      assert(await page.getByLabel('Password').inputValue() === '', 'password not cleared');
      const unknown = await (await fetch(`${API}/api/v1/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'nobody@example.test', password: 'Not-The-Right-Password-1' }) })).json();
      assert(unknown.detail === 'Email or password is incorrect.', 'unknown email reveals existence');
    });
    await browser.close();
  }

  // ---- session cookie and persistence -----------------------------------------------------------
  {
    const { browser, context, page } = await open({ role: 'QA Tester' });
    global.__PAGE = page;
    await t('AUTH-03', 'Authentication', 'Security', 'Session cookie is HttpOnly, SameSite=Lax, and invisible to page scripts', async () => {
      const cookie = (await context.cookies(API)).find((c) => c.name === 'qa_session');
      assert(cookie, 'no session cookie');
      state.testerCookie = cookie.value; // captured first so AUTH-05 does not depend on this test's assertions
      // What the server sends (identical for every engine).
      const login = await fetch(`${API}/api/v1/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(account('Viewer')) });
      const header = login.headers.get('set-cookie') || '';
      assert(/HttpOnly/i.test(header) && /SameSite=lax/i.test(header) && /Path=\//i.test(header), `server header: ${header.replace(/qa_session=[^;]+/, 'qa_session=<redacted>')}`);
      // What the browser stored. Playwright's Windows WebKit build does not record SameSite at all.
      const engineRecordsSameSite = process.env.BROWSER !== 'webkit';
      assert(cookie.httpOnly && cookie.path === '/', JSON.stringify({ ...cookie, value: '<redacted>' }));
      if (engineRecordsSameSite) assert(cookie.sameSite === 'Lax', `stored sameSite=${cookie.sameSite}`);
      assert(!(await page.evaluate(() => document.cookie)).includes('qa_session'), 'session readable by JavaScript');
      assert(!(await page.evaluate(() => JSON.stringify(localStorage) + JSON.stringify(sessionStorage))).match(/csrf|session|password/i), 'auth data in web storage');
      return engineRecordsSameSite
        ? `httpOnly=${cookie.httpOnly} sameSite=${cookie.sameSite} secure=${cookie.secure} (Secure is enabled for HTTPS deployments)`
        : 'server sends HttpOnly; SameSite=lax; stored HttpOnly; this WebKit build does not record SameSite (engine limitation)';
    });
    await t('AUTH-04', 'Authentication', 'Positive', 'Session survives a page reload', async () => {
      await page.reload(); await page.waitForLoadState('networkidle');
      await page.getByRole('navigation', { name: 'Primary navigation' }).waitFor({ timeout: 10000 });
      await page.getByRole('button', { name: /Account: Review QA Tester \(Member\)/ }).waitFor();
    });
    await t('AUTH-05', 'Authentication', 'Security', 'Sign out returns to sign-in and the old session cookie is rejected', async () => {
      await page.getByRole('button', { name: /Account:/ }).click();
      await page.getByRole('menuitem', { name: 'Sign out' }).click();
      await page.getByRole('heading', { name: 'Sign in' }).waitFor();
      await page.reload(); await page.waitForLoadState('networkidle');
      await page.getByRole('heading', { name: 'Sign in' }).waitFor();
      const replay = await globalThis.fetch.call(null, `${API}/api/v1/auth/me`, { headers: { Cookie: `qa_session=${state.testerCookie}` } });
      assert(replay.status === 401, `old cookie accepted (${replay.status})`);
    }, ['testerCookie']);
    await browser.close();
  }

  // ---- Viewer is read-only --------------------------------------------------------------------
  {
    const { browser, page, errors } = await open({ role: 'Viewer' });
    global.__PAGE = page;
    const m = page.locator('main');
    await t('AUTH-06', 'Authorization', 'Security', 'Viewer UI is read-only across modules', async () => {
      const nav = await page.getByRole('navigation', { name: 'Primary navigation' }).innerText();
      assert(!/AI Test Case Generator|AI Bug Report Generator|Users/.test(nav), `nav: ${nav}`);
      await go(page, 'Test Cases');
      assert(await m.getByRole('button', { name: 'Create test case' }).count() === 0, 'create visible');
      assert(await m.getByRole('button', { name: /^(Edit|Archive) TC-/ }).count() === 0, 'edit/archive visible');
      await go(page, 'Test Execution');
      assert(await m.getByRole('button', { name: 'Start execution' }).count() === 0, 'start execution visible');
      await go(page, 'Bug Tracker');
      assert(await m.getByRole('button', { name: 'New Bug' }).count() === 0, 'new bug visible');
      await go(page, 'Voice Agent Analyzer');
      assert(await m.getByRole('button', { name: 'Analyze transcript' }).isDisabled(), 'analyze enabled');
      await go(page, 'Settings');
      await m.getByText("Only this workspace's Managers can change its settings.").waitFor();
      assert(await m.getByRole('button', { name: 'Reset to Defaults' }).isDisabled(), 'reset enabled');
      await go(page, 'Reports');
      await m.getByRole('heading', { name: 'Reports and analytics' }).waitFor();
      return 'generators/Users hidden; create/edit/execute hidden; analyze/settings disabled; reports readable';
    });
    await t('AUTH-07', 'Authorization', 'Security', 'Viewer write attempts are rejected by the server even when the UI is bypassed', async () => {
      const outcome = await page.evaluate(async (api) => {
        const me = await (await fetch(`${api}/api/v1/auth/me`, { credentials: 'include' })).json();
        const post = (url, body) => fetch(`${api}${url}`, { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': me.csrf_token }, body: JSON.stringify(body) }).then((r) => r.status);
        return {
          create: await post('/api/v1/test-cases', { test_case_id: 'TC-VIEWER-X', module_name: 'X', test_scenario: 'X', test_case_title: 'X', test_case_description: 'X', preconditions: 'X', test_steps: 'X', test_data: 'X', expected_result: 'X', actual_result: '', testing_type: 'Functional', priority: 'Low', status: 'Not Executed' }),
          ai: await post('/api/v1/ai/test-cases/generate', { feature_name: 'F', feature_description: 'D', acceptance_criteria: 'A', testing_type: 'Functional', number_of_cases: 1 }),
          users: await fetch(`${api}/api/v1/users`, { credentials: 'include' }).then((r) => r.status),
          read: await fetch(`${api}/api/v1/reports/summary`, { credentials: 'include' }).then((r) => r.status),
        };
      }, API);
      assert(outcome.create === 403 && outcome.ai === 403 && outcome.users === 403 && outcome.read === 200, JSON.stringify(outcome));
      return JSON.stringify(outcome);
    });
    await t('AUTH-08', 'Authorization', 'Positive', 'Viewer can export CSV (read access)', async () => {
      await go(page, 'Test Cases');
      const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 10000 }), m.getByRole('button', { name: 'Export CSV' }).click()]);
      return dl.suggestedFilename();
    });
    // AUTH-07 deliberately triggers 403s; the browser logs them in two forms.
    const unexpected = errors.filter((e) => !/HTTP 403|status of 403/.test(e));
    await t('AUTH-09', 'Authorization', 'UI', 'Viewer session produces no unexpected console or HTTP errors', async () => {
      assert(unexpected.length === 0, unexpected.join(' | ').slice(0, 300));
    });
    await browser.close();
  }

  // ---- QA Tester can work but not administer ------------------------------------------------------
  {
    const { browser, page } = await open({ role: 'QA Tester' });
    global.__PAGE = page;
    const m = page.locator('main');
    await t('AUTH-10', 'Authorization', 'Positive', 'QA Tester creates a test case and records an execution; Settings is read-only; no Users page', async () => {
      const nav = await page.getByRole('navigation', { name: 'Primary navigation' }).innerText();
      assert(nav.includes('AI Test Case Generator') && !nav.includes('Users'), `nav: ${nav}`);
      await go(page, 'Test Cases');
      await m.getByRole('button', { name: 'Create test case' }).click();
      const form = page.locator('form').last();
      for (const [l, v] of [['Test Case ID', `TC-TESTER-${RUN}`], ['Module Name', 'Auth'], ['Test Scenario', 'S'], ['Test Case Title', 'Tester created case'], ['Test Case Description', 'D'], ['Preconditions', 'P'], ['Test Steps', '1'], ['Test Data', 'X'], ['Expected Result', 'E']]) await form.getByLabel(l, { exact: true }).fill(v);
      await form.getByRole('button', { name: 'Save test case' }).click();
      await m.getByText(`TC-TESTER-${RUN}`).first().waitFor({ timeout: 8000 });
      await go(page, 'Test Execution');
      await m.getByRole('row').filter({ hasText: `TC-TESTER-${RUN}` }).getByRole('button', { name: 'Start execution' }).click();
      await m.getByLabel('Execution status').selectOption('Pass');
      if (!(await m.getByLabel('Tester name').inputValue())) await m.getByLabel('Tester name').fill('Review QA Tester');
      await m.getByLabel('Actual result').fill('Works');
      await m.getByLabel('Evidence').fill('Synthetic ref');
      await m.getByRole('button', { name: 'Record execution' }).click();
      await m.getByText('Execution recorded.').waitFor({ timeout: 8000 });
      await go(page, 'Settings');
      await m.getByText("Only this workspace's Managers can change its settings.").waitFor();
    });
    await browser.close();
  }

  // ---- Admin onboarding, deactivation, reset, brute force -------------------------------------------
  {
    const admin = await open({ role: 'Admin' });
    global.__PAGE = admin.page;
    const am = admin.page.locator('main');
    await t('AUTH-11', 'User management', 'Positive', 'Admin adds a Viewer with a generated temporary password (shown once)', async () => {
      await go(admin.page, 'Users');
      await am.getByLabel('Email').fill(NEW_USER);
      await am.getByLabel('Display name').fill('Onboarding Viewer');
      const addUser = am.locator('form').filter({ hasText: 'Add a user' });
      await addUser.getByLabel(/^Account role/).selectOption('Member');
      await addUser.getByLabel(/^Workspace role/).selectOption('Viewer');
      await am.getByRole('button', { name: 'Generate temporary password' }).click();
      await am.getByRole('button', { name: 'Add user' }).click();
      state.temp = (await am.getByTestId('temporary-password').innerText()).trim();
      assert(state.temp.length === 16, 'temporary password not shown');
      await am.getByRole('region', { name: 'Users table' }).getByText(NEW_USER).waitFor();
    });

    const newcomer = await open({ signIn: false });
    global.__PAGE = newcomer.page;
    const np = newcomer.page;
    await t('AUTH-12', 'User management', 'Positive', 'New user must replace the temporary password (weak choice rejected) before using the app', async () => {
      await np.getByLabel('Email').fill(NEW_USER);
      await np.getByLabel('Password').fill(state.temp);
      await np.getByRole('button', { name: 'Sign in' }).click();
      await np.getByRole('heading', { name: 'Choose a new password' }).waitFor();
      const fill = async (next) => {
        await np.getByLabel('Current password').fill(state.temp);
        await np.getByLabel('New password', { exact: true }).fill(next);
        await np.getByLabel('Confirm new password').fill(next);
        await np.getByRole('button', { name: 'Save new password' }).click();
      };
      await fill('short');
      await np.getByRole('alert').waitFor();
      state.newPassword = `Onboard-${RUN}-Passphrase!`;
      await fill(state.newPassword);
      await np.getByRole('navigation', { name: 'Primary navigation' }).waitFor({ timeout: 10000 });
      await np.getByRole('button', { name: /Account: Onboarding Viewer \(Member\)/ }).waitFor();
    }, ['temp']);
    await t('AUTH-13', 'User management', 'Security', 'Deactivating a user ends their live session', async () => {
      const row = am.getByRole('row').filter({ hasText: NEW_USER });
      await row.getByRole('button', { name: 'Deactivate' }).click();
      await row.getByText('Deactivated').waitFor();
      await go(np, 'Reports');
      await np.getByRole('heading', { name: 'Sign in' }).waitFor({ timeout: 10000 });
      await np.getByText('Your session has ended. Sign in again.').waitFor();
      const retry = await fetch(`${API}/api/v1/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: NEW_USER, password: state.newPassword }) });
      assert(retry.status === 401, `deactivated user signed in (${retry.status})`);
    }, ['newPassword']);
    await t('AUTH-14', 'User management', 'Security', 'Admin password reset invalidates the old password', async () => {
      const row = am.getByRole('row').filter({ hasText: NEW_USER });
      await row.getByRole('button', { name: 'Reactivate' }).click();
      await row.getByRole('button', { name: 'Deactivate' }).waitFor();
      await row.getByRole('button', { name: `Reset password for ${NEW_USER}` }).click();
      const temp2 = (await am.getByTestId('temporary-password').innerText()).trim();
      const old = await fetch(`${API}/api/v1/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: NEW_USER, password: state.newPassword }) });
      const fresh = await fetch(`${API}/api/v1/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: NEW_USER, password: temp2 }) });
      assert(old.status === 401 && fresh.status === 200 && (await fresh.json()).user.must_change_password === true, `old=${old.status} fresh=${fresh.status}`);
    }, ['newPassword']);
    await t('AUTH-15', 'Authentication', 'Security', 'Repeated wrong passwords lock sign-in for that account (HTTP 429 message)', async () => {
      await np.reload(); await np.waitForLoadState('networkidle');
      for (let i = 0; i < 6; i++) {
        await np.getByLabel('Email').fill(NEW_USER);
        await np.getByLabel('Password').fill(`Wrong-Guess-${i}-xxxx`);
        await np.getByRole('button', { name: 'Sign in' }).click();
        await np.getByRole('alert').waitFor();
      }
      await np.getByRole('alert').filter({ hasText: 'Too many sign-in attempts' }).waitFor({ timeout: 5000 });
    });
    await newcomer.browser.close();

    await t('AUTH-16', 'Authentication', 'Security', 'Other websites cannot read API data with the user\'s session', async () => {
      const foreign = await admin.context.newPage();
      await foreign.goto('data:text/html,<title>foreign</title>');
      const outcome = await foreign.evaluate(async (api) => {
        try { const r = await fetch(`${api}/api/v1/reports/summary`, { credentials: 'include' }); return `readable:${r.status}`; }
        catch (e) { return 'blocked'; }
      }, API);
      await foreign.close();
      assert(outcome === 'blocked', outcome);
      return 'cross-origin read blocked by CORS';
    });
    await t('AUTH-17', 'Authentication', 'UI', 'Sign-in and Users pages pass axe-core WCAG 2.1 A/AA (no serious/critical)', async () => {
      const axe = fs.readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');
      const scan = async (page) => { await page.evaluate(axe); /* not an inline <script>: works under the strict production CSP */ return page.evaluate(async () => (await window.axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] } })).violations.filter((v) => ['serious', 'critical'].includes(v.impact)).map((v) => `${v.id} x${v.nodes.length}`)); };
      const users = await scan(admin.page);
      const login = await open({ signIn: false });
      const signin = await scan(login.page);
      await login.page.screenshot({ path: path.join(SHOTS, 'auth-sign-in.png') });
      await login.browser.close();
      // Reload first so the one-time temporary-password banner is not captured in evidence.
      await admin.page.reload(); await admin.page.waitForLoadState('networkidle');
      await go(admin.page, 'Users');
      await admin.page.screenshot({ path: path.join(SHOTS, 'auth-users-page.png'), fullPage: true });
      assert(users.length === 0 && signin.length === 0, `users: ${users} | sign-in: ${signin}`);
    });
    await admin.browser.close();
  }

  fs.writeFileSync(path.join(RESULTS, `results-auth-${process.env.BROWSER || 'edge'}.json`), JSON.stringify({ results }, null, 2));
  const c = (s) => results.filter((r) => r.status === s).length;
  console.log(`\nTOTAL ${results.length}  PASS ${c('PASS')}  FAIL ${c('FAIL')}  BLOCKED ${c('BLOCKED')}`);
})();
