// Nightly leaderboard: runs Privacy Check in each browser engine with a fresh
// profile and default settings, including a real restart for the wipe test,
// and writes results/latest.json for the Leaderboard tab.
//   node tools/leaderboard/run.mjs [siteUrl]
import { chromium, firefox, webkit } from 'playwright';
import { mkdtempSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const SITE = process.argv[2] || 'https://markhydar-code.github.io/PrivacyCheck/';
const BROWSERS = [
  { label: 'Chrome', type: chromium, opts: { channel: 'chrome' }, pick: 'Chrome' },
  { label: 'Edge', type: chromium, opts: { channel: 'msedge' }, pick: 'Edge' },
  { label: 'Firefox', type: firefox, opts: {}, pick: 'Firefox' },
  { label: 'Safari engine (WebKit)', type: webkit, opts: {}, pick: 'Safari' },
];

// For a quick local try: PC_ONLY=chromium uses Playwright's own Chromium only.
const LIST = process.env.PC_ONLY === 'chromium' ? [{ label: 'Chromium', type: chromium, opts: {}, pick: 'Chrome' }] : BROWSERS;

async function open(b, dir) {
  const ctx = await b.type.launchPersistentContext(dir, { ...b.opts, headless: !!process.env.PC_HEADLESS, viewport: { width: 1280, height: 900 } });
  const page = ctx.pages()[0] || await ctx.newPage();
  return { ctx, page };
}
const url = (extra = '') => SITE + (SITE.includes('?') ? '&' : '?') + 'auto=1' + extra;

async function runOne(b) {
  const dir = mkdtempSync(join(tmpdir(), 'pc-'));
  try {
    // 1. Plant the wipe markers, then quit the browser.
    let { ctx, page } = await open(b, dir);
    await page.goto(url(), { waitUntil: 'load' });
    await page.selectOption('#browser', b.pick);
    await page.click('button[data-tab=wipe]');
    await page.click('#plant');
    await page.waitForSelector('#planted:not(.hidden)', { timeout: 20000 });
    await page.waitForTimeout(3000);
    await ctx.close();

    // 2. Start it again with the same profile and look for leftovers, then run everything else.
    ({ ctx, page } = await open(b, dir));
    await page.goto(url(), { waitUntil: 'load' });
    await page.selectOption('#browser', b.pick);
    await page.click('button[data-tab=wipe]');
    await page.click('#check');
    await page.waitForTimeout(6000);
    await page.click('#runAll');
    await page.waitForFunction(() => /^Done/.test(document.getElementById('runState').textContent), null, { timeout: 180000 });
    await page.click('button[data-tab=tracking]');
    await page.click('#runXs');
    await page.waitForFunction(() => !document.getElementById('runXs').disabled, null, { timeout: 30000 }).catch(() => {});
    const report = await page.evaluate(() => report());
    await ctx.close();
    report.browser = b.label;
    report.version = (report.userAgent.match(/(Chrome|Edg|Firefox|Version)\/([\d.]+)/) || [])[2] || '';
    return report;
  } catch (e) {
    console.error(b.label, e.message);
    return { browser: b.label, error: e.message.split('\n')[0] };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const out = [];
for (const b of LIST) { console.log('Running', b.label); out.push(await runOne(b)); }
mkdirSync('results', { recursive: true });
writeFileSync('results/latest.json', JSON.stringify({ date: new Date().toISOString(), site: SITE, runs: out }, null, 1));
console.log(out.map(r => `${r.browser}: ${r.score ?? r.error}`).join('\n'));
