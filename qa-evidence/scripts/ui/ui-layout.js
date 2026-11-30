/* Responsive layout + dark mode checks across all 9 modules. Appends to results-layout.json */
const fs = require('fs');
const path = require('path');
const { open, go, SHOTS, RESULTS } = require('./lib');
const PAGES = ['Dashboard', 'AI Test Case Generator', 'AI Bug Report Generator', 'Test Cases', 'Test Execution', 'Bug Tracker', 'Voice Agent Analyzer', 'Reports', 'Settings'];
const results = [];
const rec = (id, module, type, name, status, detail = '') => { results.push({ id, module, type, name, status, detail }); console.log(`${status.padEnd(7)} ${id} ${name} ${detail}`); };

(async () => {
  fs.mkdirSync(SHOTS, { recursive: true });
  // Mobile + tablet: overflow and nav
  for (const [label, vp] of [['Mobile 375px', { width: 375, height: 812 }], ['Tablet 768px', { width: 768, height: 1024 }]]) {
    const { browser, page } = await open({ viewport: vp });
    const tag = label.split(' ')[0].toUpperCase();
    // Nav: sidebar should be hidden off-canvas initially on small screens
    const navToggle = page.getByRole('button', { name: /open navigation/i }).first();
    const hasToggle = await navToggle.count() && await navToggle.isVisible();
    let escOk = false;
    if (hasToggle) {
      await navToggle.click(); await page.waitForTimeout(300);
      const before = (await page.locator('aside').boundingBox()).x;
      await page.keyboard.press('Escape'); await page.waitForTimeout(400);
      const after = (await page.locator('aside').boundingBox()).x;
      escOk = before >= 0 && after < 0;
    }
    rec(`RESP-${tag}-NAV`, 'Cross-module', 'UI', `${label}: navigation menu opens, navigates, and closes with Escape`, hasToggle && escOk ? 'PASS' : 'FAIL', hasToggle ? (escOk ? '' : 'Escape did not close drawer') : 'no visible menu toggle');
    for (const p of PAGES) {
      try {
        await go(page, p);
        await page.waitForTimeout(500);
        const m = await page.evaluate(() => {
          const vw = document.documentElement.clientWidth;
          const offenders = [...document.querySelectorAll('main *')].filter((e) => {
            const r = e.getBoundingClientRect();
            if (r.width === 0 || r.right <= vw + 1) return false;
            // ignore content inside intentional horizontal scrollers
            for (let a = e.parentElement; a; a = a.parentElement) { const ox = getComputedStyle(a).overflowX; if (ox === 'auto' || ox === 'scroll' || ox === 'hidden') return false; }
            return true;
          }).slice(0, 3).map((e) => `${e.tagName}.${(e.className || '').toString().slice(0, 40)}`);
          const mainEl = document.querySelector('main'); const h = mainEl.querySelector('h1,h2');
          return { docOverflow: document.documentElement.scrollWidth - vw, offenders, inset: Math.round(h.getBoundingClientRect().left - mainEl.getBoundingClientRect().left) };
        });
        const ok = m.docOverflow <= 1 && m.offenders.length === 0 && m.inset >= 12;
        rec(`RESP-${tag}-${PAGES.indexOf(p) + 1}`, p, 'UI', `${label}: no horizontal overflow; content inset from edges`, ok ? 'PASS' : 'FAIL', ok ? '' : JSON.stringify(m));
        if (p === 'Dashboard' || p === 'Test Execution' || p === 'Reports') await page.screenshot({ path: path.join(SHOTS, `${tag.toLowerCase()}-${p.replace(/\s+/g, '-').toLowerCase()}.png`), fullPage: false });
      } catch (e) {
        rec(`RESP-${tag}-${PAGES.indexOf(p) + 1}`, p, 'UI', `${label}: no page-level horizontal overflow`, 'FAIL', e.message.split('\n')[0]);
      }
    }
    await browser.close();
  }

  // Dark mode: every page renders with dark backgrounds and readable text
  const { browser, page, errors } = await open();
  // Switch theme the way a user does, then reload to confirm it persists.
  await page.getByRole('button', { name: 'Switch to dark mode' }).click();
  await page.waitForFunction(() => document.documentElement.dataset.theme === 'dark');
  await page.reload(); await page.waitForLoadState('networkidle');
  await page.getByRole('navigation', { name: 'Primary navigation' }).waitFor({ timeout: 15000 });
  await page.waitForFunction(() => document.documentElement.dataset.theme === 'dark', null, { timeout: 10000 });
  for (const p of PAGES) {
    try {
      await go(page, p);
      await page.waitForTimeout(500);
      const r = await page.evaluate(() => {
        const cv = document.createElement('canvas').getContext('2d', { willReadFrequently: true }); const rgba = (c) => { cv.clearRect(0, 0, 1, 1); cv.fillStyle = '#000'; cv.fillStyle = c; cv.fillRect(0, 0, 1, 1); return [...cv.getImageData(0, 0, 1, 1).data]; }; const lum = (c) => { const v = rgba(c); const f = (x) => { x /= 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(v[0]) + 0.7152 * f(v[1]) + 0.0722 * f(v[2]); };
        const bgOf = (el) => { for (let e = el; e; e = e.parentElement) { const b = getComputedStyle(e).backgroundColor; cv.clearRect(0, 0, 1, 1); cv.fillStyle = b; cv.fillRect(0, 0, 1, 1); if (cv.getImageData(0, 0, 1, 1).data[3] > 128) return b; } return getComputedStyle(document.body).backgroundColor; };
        const lightSurfaces = [...document.querySelectorAll('main section, main article, main table, main form, main [class*=rounded-2xl]')].filter((e) => e.offsetParent && lum(bgOf(e)) > 0.6).length;
        const texts = [...document.querySelectorAll('main h1, main h2, main h3, main p, main td, main label span, main button')].filter((e) => e.offsetParent && e.innerText.trim());
        const low = texts.filter((e) => { const L1 = lum(getComputedStyle(e).color), L2 = lum(bgOf(e)); const cr = (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05); return cr < 3; }).slice(0, 4).map((e) => e.tagName + ':' + e.innerText.trim().slice(0, 30));
        return { dark: document.documentElement.dataset.theme === 'dark', lightSurfaces, low };
      });
      const ok = r.dark && r.lightSurfaces === 0 && r.low.length === 0;
      rec(`DARK-${PAGES.indexOf(p) + 1}`, p, 'UI', 'Dark mode: dark surfaces, text contrast ≥ 3:1', ok ? 'PASS' : 'FAIL', ok ? '' : JSON.stringify(r));
      await page.screenshot({ path: path.join(SHOTS, `dark-${p.replace(/\s+/g, '-').toLowerCase()}.png`) });
    } catch (e) { rec(`DARK-${PAGES.indexOf(p) + 1}`, p, 'UI', 'Dark mode: dark surfaces, text contrast ≥ 3:1', 'FAIL', e.message.split('\n')[0]); }
  }
  await page.evaluate(() => localStorage.setItem('qa-smart-ai-theme', 'system'));
  await browser.close();
  fs.writeFileSync(path.join(RESULTS, `results-layout-${process.env.BROWSER || 'edge'}.json`), JSON.stringify({ results, consoleErrors: errors.filter((e) => !e.includes('favicon')) }, null, 2));
  const c = (s) => results.filter((r) => r.status === s).length;
  console.log(`\nTOTAL ${results.length} PASS ${c('PASS')} FAIL ${c('FAIL')}`);
})();
