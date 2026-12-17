// Nightly leaderboard: runs Privacy Check in each browser engine with a fresh
// profile and default settings, including a real restart for the wipe test,
// and writes results/latest.json for the Leaderboard tab.
//   node tools/leaderboard/run.mjs [siteUrl]
import { chromium, firefox, webkit } from 'playwright';
import { mkdtempSync, writeFileSync, mkdirSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const SITE = process.argv[2] || 'https://markhydar-code.github.io/PrivacyCheck/';
// Playwright switches off some privacy features to make testing easier. Put the
// browsers' real defaults back, so the leaderboard shows browsers as people get them.
const CHROMIUM_RESTORE = ['ThirdPartyStoragePartitioning', 'HttpsUpgrades'];
async function chromiumOpts(channel) {
  // Find Playwright's own --disable-features switch, then swap it for one without the privacy features.
  const b = await chromium.launchServer({ channel });
  const args = readFileSync(`/proc/${b.process().pid}/cmdline`, 'utf8').split('\0');
  await b.close();
  const orig = args.find(a => a.startsWith('--disable-features='));
  if (!orig) throw new Error('Could not find Playwright’s --disable-features switch');
  const kept = orig.slice('--disable-features='.length).split(',').filter(f => !CHROMIUM_RESTORE.includes(f));
  return { channel, ignoreDefaultArgs: [orig], args: ['--disable-features=' + kept.join(',')] };
}
// Firefox's shipping defaults (Enhanced Tracking Protection “Standard”, Total Cookie Protection).
const FIREFOX_DEFAULTS = {
  'browser.contentblocking.category': 'standard',
  'network.cookie.cookieBehavior': 5,
  'privacy.partition.network_state': true,
  'privacy.partition.serviceWorkers': true,
  'privacy.partition.always_partition_third_party_non_cookie_storage': true,
  'privacy.trackingprotection.enabled': false,
  'privacy.trackingprotection.pbmode.enabled': true,
  'privacy.trackingprotection.socialtracking.enabled': true,
  'privacy.socialtracking.block_cookies.enabled': true,
  'privacy.trackingprotection.cryptomining.enabled': true,
  'privacy.trackingprotection.fingerprinting.enabled': true,
};
const BROWSERS = [
  { label: 'Chrome', type: chromium, opts: () => chromiumOpts('chrome'), pick: 'Chrome' },
  { label: 'Edge', type: chromium, opts: () => chromiumOpts('msedge'), pick: 'Edge' },
  { label: 'Firefox (Playwright build)', type: firefox, opts: async () => ({ firefoxUserPrefs: FIREFOX_DEFAULTS }), pick: 'Firefox' },
  { label: 'Safari engine (WebKit on Linux)', type: webkit, opts: async () => ({}), pick: 'Safari' },
];

// For a quick local try: PC_ONLY=chromium uses Playwright's own Chromium only.
const LIST = process.env.PC_ONLY === 'chromium' ? [{ label: 'Chromium', type: chromium, opts: () => chromiumOpts(undefined), pick: 'Chrome' }] : BROWSERS;

async function open(b, dir) {
  if (!b.resolved) b.resolved = await b.opts();
  const ctx = await b.type.launchPersistentContext(dir, { ...b.resolved, headless: !!process.env.PC_HEADLESS, viewport: { width: 1280, height: 900 } });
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
