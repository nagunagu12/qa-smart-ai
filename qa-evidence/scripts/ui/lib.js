const path0 = require('path');
process.env.PLAYWRIGHT_BROWSERS_PATH = process.env.PLAYWRIGHT_BROWSERS_PATH || path0.join(__dirname, '..', '..', 'tools', 'pw-browsers');
const { chromium, firefox, webkit } = require('playwright-core');
const BROWSER = process.env.BROWSER || 'edge';
function launchBrowser() {
  if (BROWSER === 'chrome') return chromium.launch({ channel: 'chrome' });
  if (BROWSER === 'firefox') return firefox.launch();
  if (BROWSER === 'webkit') return webkit.launch();
  return chromium.launch({ channel: 'msedge' });
}
const path = require('path');

// Defaults: the local dev servers. Phase 4 runs the same suites against a production simulation
// (BASE_URL=https://localhost:5190/ through the Vercel-like proxy; API_URL for Node-side checks).
const BASE = process.env.BASE_URL || 'http://127.0.0.1:5183/';
const API = process.env.API_URL || 'http://127.0.0.1:8120';
const IGNORE_HTTPS_ERRORS = process.env.IGNORE_HTTPS_ERRORS === '1'; // local self-signed certificate only
const SHOTS = path.join(__dirname, '..', '..', 'screenshots');
const RESULTS = path.join(__dirname, '..', '..', 'results');
const DOWNLOADS = path.join(__dirname, '..', '..', 'downloads');
const ACCOUNTS_FILE = path.join(__dirname, '..', '..', 'review-accounts.local.json');

/** Synthetic review account for a role (written by seed_accounts.py; git-ignored). */
function account(role = 'Admin') {
  return JSON.parse(require('fs').readFileSync(ACCOUNTS_FILE, 'utf8'))[role];
}

// Node-side requests to the API (used by suites to verify results) carry an Admin session.
const nodeFetch = globalThis.fetch;
let apiSession = null;
async function signInForApi() {
  const response = await nodeFetch(`${API}/api/v1/auth/login`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(account(process.env.API_ROLE || 'Admin')),
  });
  if (!response.ok) throw new Error(`API sign-in failed: HTTP ${response.status}`);
  const cookie = response.headers.get('set-cookie').split(';')[0];
  return { cookie, csrf: (await response.json()).csrf_token };
}
globalThis.fetch = async (input, init = {}) => {
  const url = String(input);
  if (!url.startsWith(API) || url.includes('/api/v1/auth/')) return nodeFetch(input, init);
  apiSession = apiSession || await signInForApi();
  const headers = new Headers(init.headers);
  headers.set('Cookie', apiSession.cookie);
  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes((init.method || 'GET').toUpperCase())) headers.set('X-CSRF-Token', apiSession.csrf);
  // A deadline, so a request the server never answers fails visibly instead of hanging the suite.
  const started = Date.now();
  try {
    return await nodeFetch(input, { ...init, headers, signal: init.signal || AbortSignal.timeout(30000) });
  } catch (error) {
    if (error.name === 'TimeoutError') {
      const line = `${new Date().toISOString()} STALL ${(init.method || 'GET').toUpperCase()} ${url.replace(API, '')} no response after ${Date.now() - started} ms\n`;
      require('fs').appendFileSync(path.join(__dirname, '..', '..', 'logs', 'request-stalls.log'), line);
      throw new Error(`API request stalled: ${line.trim()}`);
    }
    throw error;
  }
};

/** Signs in through the real sign-in page. */
async function signIn(page, role = 'Admin') {
  const { email, password } = account(role);
  await page.getByRole('heading', { name: 'Sign in' }).waitFor({ timeout: 15000 });
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(password);
  const login = page.waitForResponse((r) => r.url().endsWith('/api/v1/auth/login'), { timeout: 15000 }).catch(() => null);
  await page.getByRole('button', { name: 'Sign in' }).click();
  try {
    await page.getByRole('navigation', { name: 'Primary navigation' }).waitFor({ timeout: 15000 });
  } catch (error) {
    // Diagnostics for a sign-in that does not reach the app (no secrets: the body is summarised).
    const response = await login;
    let summary = 'no login response';
    if (response) {
      const body = await response.json().catch(() => ({}));
      summary = `login HTTP ${response.status()} workspace=${body.workspace ? body.workspace.id : 'none'} role=${body.effective_role || '-'}`;
    }
    const text = (await page.locator('body').innerText().catch(() => '')).replace(/\s+/g, ' ').slice(0, 200);
    await page.screenshot({ path: path.join(SHOTS, `signin-stall-${process.env.BROWSER || 'edge'}-${Date.now()}.png`) }).catch(() => {});
    throw new Error(`Sign-in did not reach the app (${summary}); page shows: "${text}"`);
  }
  await page.waitForLoadState('networkidle');
}

async function open(opts = {}) {
  const browser = await launchBrowser();
  const context = await browser.newContext({ viewport: opts.viewport || { width: 1440, height: 900 }, acceptDownloads: true, colorScheme: opts.colorScheme || 'light', ignoreHTTPSErrors: IGNORE_HTTPS_ERRORS });
  if (BROWSER === 'edge' || BROWSER === 'chrome') await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(BASE).origin });
  const page = await context.newPage();
  const errors = [];
  page.on('console', (m) => {
    if (m.type() !== 'error') return;
    const text = m.text() + ' @ ' + (m.location()?.url || '');
    // WebKit's automation inspector (web-inspector://bootstrap.js) injects its own <style>; the strict CSP
    // blocks it. That is the test driver, not the app: drop it and WebKit's paired generic message.
    if (/web-inspector:\/\//.test(text)) {
      const paired = errors.findIndex((e) => e.startsWith('Refused to apply a stylesheet because its hash'));
      if (paired !== -1) errors.splice(paired, 1);
      return;
    }
    errors.push(text);
  });
  page.on('pageerror', (e) => errors.push('PAGEERROR ' + e.message));
  page.on('response', (r) => { if (r.status() >= 400) errors.push(`HTTP ${r.status()} ${r.request().method()} ${r.url()}`); });
  page.on('dialog', (d) => d.accept());
  // Content-Security-Policy violations are reported with their source (Phase 4: strict production CSP).
  await context.addInitScript(() => document.addEventListener('securitypolicyviolation', (e) => console.error(
    `CSP violation: ${e.violatedDirective} blocked ${e.blockedURI || '(inline)'} at ${e.sourceFile || location.href}:${e.lineNumber} sample=${(e.sample || '').slice(0, 80)}`)));
  await page.goto(opts.url || BASE);
  await page.waitForLoadState('networkidle');
  if (opts.signIn !== false) {
    await signIn(page, opts.role || process.env.ROLE || 'Admin');
    errors.length = 0; // the pre-sign-in session check returns 401 by design
  }
  return { browser, context, page, errors };
}

async function go(page, name) {
  for (const n of ['Close dialog', 'Close form', 'Close details', 'Close execution form']) {
    const b = page.getByRole('button', { name: n, exact: true });
    if (await b.count() && await b.first().isVisible()) await b.first().click();
  }
  const btn = page.locator('aside').getByRole('button', { name, exact: true }).first();
  const box = await btn.boundingBox();
  const vw = page.viewportSize().width;
  if (box && box.x >= 0 && box.x + box.width <= vw && await btn.isVisible()) await btn.click();
  else {
    await page.getByRole('button', { name: /open navigation/i }).first().click();
    await page.locator('aside').getByRole('button', { name, exact: true }).first().click();
  }
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(400);
}

async function dump(page, label = '') {
  const info = await page.evaluate(() => {
    const main = document.querySelector('main') || document.body;
    const txt = (e) => (e.getAttribute('aria-label') || e.innerText || '').trim().replace(/\s+/g, ' ').slice(0, 60);
    return {
      buttons: [...main.querySelectorAll('button')].filter((b) => b.offsetParent).map(txt),
      fields: [...main.querySelectorAll('label')].filter((b) => b.offsetParent).map((l) => l.innerText.split('\n')[0].trim().slice(0, 40)),
      alerts: [...document.querySelectorAll('[role=alert],[role=status]')].map(txt),
      dialogs: [...document.querySelectorAll('[role=dialog]')].map((d) => txt(d).slice(0, 200)),
      text: main.innerText.replace(/\s+/g, ' ').slice(0, 1500),
    };
  });
  console.log(`\n--- ${label} ---\nBTN ${JSON.stringify(info.buttons)}\nFIELDS ${JSON.stringify(info.fields)}\nALERTS ${JSON.stringify(info.alerts)}\nDIALOGS ${JSON.stringify(info.dialogs)}\nTEXT ${info.text}`);
}

module.exports = { open, go, dump, signIn, account, BASE, API, SHOTS, RESULTS, DOWNLOADS, BROWSER };
