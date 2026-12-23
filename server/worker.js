// Privacy Check test server (Cloudflare Worker).
// Gives the Privacy Check page the tests a static site can't do:
//   /tls                  TLS + header fingerprint of the connection
//   /fav/page/<token>     top-level page with a per-token favicon (write or read)
//   /fav/i/<token>.ico    the favicon itself; every request for it is logged
//   /fav/result/<token>   when that favicon was requested
//   /geo                  rough location of the visitor's IP (from Cloudflare), not stored
//   /xs/frame             third-party frame for the cross-site tracking test
//   /fp/submit            opt-in, anonymous fingerprint counts (D1)
// On yieldloop.net (test-only domain):
//   pc.yieldloop.net      /hsts/set (plants the HSTS marker), /xs/top (second site)
//   pcr.yieldloop.net     /hsts/read over plain http (reads the HSTS marker)
//   hsts-N.yieldloop.net  one bit of the HSTS marker each (N = 0..15)
// It stores favicon request times per marker word (2 days) and, only when a
// visitor opts in, counts of hashed fingerprint values. No IPs, no times.

const ALLOWED_ORIGINS = [
  'https://markhydar-code.github.io',
  'http://localhost:8787',
  'http://localhost:8788',
];
const TOKEN_RE = /^[a-z]+-[a-z]+-\d{4}$/;
const WD = 'https://privacycheck.barksecurityprivacytest.workers.dev';
const ZONE = 'yieldloop.net';
const PC = 'https://pc.' + ZONE;
const HSTS_BITS = 16;
const HSTS_AGE = 60 * 60 * 24 * 7;
const RUN_RE = /^x[a-z0-9]{6,12}$/;
const FP_KEYS = ['canvas','webgl','audio','fonts','uach','env','media','webgpu','voices','kbd','codecs','math'];
const HEX_RE = /^[0-9a-f]{8,16}$/;
const TTL = 60 * 60 * 48;

// 16x16 transparent ICO
const ICO = Uint8Array.from(atob('AAABAAEAEBAAAAEAIABoBAAAFgAAACgAAAAQAAAAIAAAAAEAIAAAAAAAQAQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=='), c => c.charCodeAt(0));

function cors(req, extra = {}) {
  const o = req.headers.get('Origin');
  const h = { 'Vary': 'Origin', 'Cache-Control': 'no-store', ...extra };
  if (o && ALLOWED_ORIGINS.includes(o)) h['Access-Control-Allow-Origin'] = o;
  return h;
}
function json(req, obj) {
  return new Response(JSON.stringify(obj), { headers: cors(req, { 'Content-Type': 'application/json' }) });
}
async function sha(s) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(d)].slice(0, 8).map(b => b.toString(16).padStart(2, '0')).join('');
}
function safeBack(u) {
  try {
    const url = new URL(u);
    if (ALLOWED_ORIGINS.includes(url.origin)) return url.toString();
  } catch (e) {}
  return ALLOWED_ORIGINS[0] + '/PrivacyCheck/';
}

function html(body, title, extraHead = '') {
  return new Response(`<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="robots" content="noindex">
<meta name="referrer" content="no-referrer"><title>${title}</title>${extraHead}
<style>body{font:16px -apple-system,Segoe UI,sans-serif;background:#f6efe0;color:#1f3d2b;display:grid;place-items:center;min-height:100vh;margin:0;text-align:center;padding:0 20px}</style>
</head><body>${body}</body></html>`, { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } });
}
const okOrigin = (o) => ALLOWED_ORIGINS.includes(o) || o === PC;

// ---------- cross-site frame: the same "tracker" (this workers.dev host) embedded on two sites
function xsFrame(url) {
  const run = url.searchParams.get('run') || '';
  const mode = url.searchParams.get('mode') === 'write' ? 'write' : 'read';
  const o = url.searchParams.get('o') || '';
  if (!RUN_RE.test(run) || !okOrigin(o)) return new Response('Bad request', { status: 400 });
  return html(`<script>
(async function(){
  const run = ${JSON.stringify(run)}, mode = ${JSON.stringify(mode)}, o = ${JSON.stringify(o)};
  const res = {};
  const t = (p, ms) => Promise.race([p, new Promise(r => setTimeout(() => r(null), ms || 2500))]);
  function idb(){ return new Promise((ok, no) => { const q = indexedDB.open('pc_xs', 1); q.onupgradeneeded = () => q.result.createObjectStore('k'); q.onsuccess = () => ok(q.result); q.onerror = () => no(q.error); }); }
  async function idbPut(v){ const db = await idb(); await new Promise((ok, no) => { const tx = db.transaction('k', 'readwrite'); tx.objectStore('k').put(v, 'run'); tx.oncomplete = ok; tx.onerror = () => no(tx.error); }); }
  async function idbGet(){ const db = await idb(); return await new Promise((ok, no) => { const q = db.transaction('k').objectStore('k').get('run'); q.onsuccess = () => ok(q.result || null); q.onerror = () => no(q.error); }); }
  const readCookie = () => { const m = document.cookie.match(/(?:^|; )pc_xs=([^;]*)/); return m ? m[1] : null; };
  if (mode === 'write'){
    try { document.cookie = 'pc_xs=' + run + '; Max-Age=3600; Path=/; SameSite=None; Secure'; } catch (e) {}
    try { localStorage.setItem('pc_xs', run); } catch (e) {}
    try { await t(idbPut(run)); } catch (e) {}
    try { const c = await t(caches.open('pc_xs')); if (c) await t(c.put('/xs/c', new Response(run))); } catch (e) {}
  }
  try { res.cookie = readCookie(); } catch (e) { res.cookie = null; }
  try { res.storage = localStorage.getItem('pc_xs'); } catch (e) { res.storage = null; }
  try { res.idb = await t(idbGet()); } catch (e) { res.idb = null; }
  try { const c = await t(caches.open('pc_xs')); const r = c && await t(c.match('/xs/c')); res.cache = r ? await r.text() : null; } catch (e) { res.cache = null; }
  try { res.access = document.hasStorageAccess ? await t(document.hasStorageAccess()) : null; } catch (e) { res.access = null; }
  parent.postMessage({ pcxs: 1, mode: mode, run: run, res: res }, o);
})();
</script>`, 'Privacy Check');
}

// ---------- the second site for the cross-site test (opened as a small window)
function xsTop(url) {
  const run = url.searchParams.get('run') || '';
  const o = url.searchParams.get('o') || '';
  if (!RUN_RE.test(run) || !ALLOWED_ORIGINS.includes(o)) return new Response('Bad request', { status: 400 });
  const frame = WD + '/xs/frame?mode=read&run=' + run + '&o=' + encodeURIComponent(PC);
  return html(`<div>Privacy Check: cross-site test.<br><small>This window closes by itself.</small></div>
<iframe src="${frame}" style="display:none"></iframe>
<script>
addEventListener('message', function(e){
  if (e.origin !== ${JSON.stringify(WD)} || !e.data || !e.data.pcxs) return;
  if (window.opener) { window.opener.postMessage(e.data, ${JSON.stringify(o)}); setTimeout(function(){ window.close(); }, 300); }
});
</script>`, 'Privacy Check: cross-site test');
}

// ---------- HSTS supercookie
function safeBits(b) { return /^[01]{16}$/.test(b || '') ? b : null; }
function hstsSet(url) {
  const bits = safeBits(url.searchParams.get('b'));
  const t = url.searchParams.get('t') || '';
  const back = safeBack(url.searchParams.get('back') || '');
  if (!bits || !TOKEN_RE.test(t)) return new Response('Bad request', { status: 400 });
  const read = 'http:' + '//pcr.' + ZONE + '/hsts/read?verify=1&t=' + t + '&back=' + encodeURIComponent(back);
  return html(`<div>Planting the HSTS marker… you'll be sent back in a moment.</div>
<script>
(async function(){
  const bits = ${JSON.stringify(bits)};
  await Promise.all(bits.split('').map(function(b, i){
    return fetch('https://hsts-' + i + '.${ZONE}/hsts/set?on=' + b + '&n=' + Date.now(), { mode: 'no-cors', cache: 'no-store', credentials: 'omit' }).catch(function(){});
  }));
  location.replace(${JSON.stringify(read)});
})();
</script>`, 'Privacy Check: HSTS test');
}
function hstsRead(url) {
  const t = url.searchParams.get('t') || '';
  const back = safeBack(url.searchParams.get('back') || '');
  const verify = url.searchParams.get('verify') === '1' ? '1' : '0';
  if (!TOKEN_RE.test(t)) return new Response('Bad request', { status: 400 });
  return html(`<div>Reading the HSTS marker… you'll be sent back in a moment.</div>
<script>
(async function(){
  var out = '';
  if (location.protocol !== 'http:') out = 'x';
  else {
    var r = await Promise.all(Array.from({ length: ${HSTS_BITS} }, function(_, i){
      return fetch('http:' + '//hsts-' + i + '.${ZONE}/hsts/probe?n=' + Date.now(), { cache: 'no-store', credentials: 'omit' })
        .then(function(x){ return x.json(); }).then(function(j){ return j.https ? '1' : '0'; }).catch(function(){ return 'e'; });
    }));
    out = r.join('');
  }
  var back = ${JSON.stringify(back)};
  location.replace(back + (back.indexOf('?') < 0 ? '?' : '&') + 'bc_hsts=' + out + '&t=${t}&verify=${verify}');
})();
</script>`, 'Privacy Check: HSTS test');
}
function hstsBit(req, url) {
  const https = url.protocol === 'https:';
  if (url.pathname === '/hsts/set') {
    const h = { 'Cache-Control': 'no-store', 'Content-Type': 'text/plain' };
    if (https) h['Strict-Transport-Security'] = 'max-age=' + (url.searchParams.get('on') === '1' ? HSTS_AGE : 0);
    return new Response('ok', { headers: h });
  }
  if (url.pathname === '/hsts/probe') {
    return new Response(JSON.stringify({ https }), { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': '*' } });
  }
  return new Response('Not found', { status: 404 });
}

// ---------- opt-in fingerprint counts
let dbReady = false;
async function ensureDb(env) {
  if (dbReady) return;
  await env.DB.batch([
    env.DB.prepare('CREATE TABLE IF NOT EXISTS fps (fp TEXT PRIMARY KEY, n INTEGER NOT NULL)'),
    env.DB.prepare('CREATE TABLE IF NOT EXISTS attrs (k TEXT NOT NULL, v TEXT NOT NULL, n INTEGER NOT NULL, PRIMARY KEY (k, v))'),
  ]);
  dbReady = true;
}
async function fpSubmit(req, env) {
  if (!env.DB) return json(req, { error: 'not set up' });
  let body;
  try { body = JSON.parse(await req.text()); } catch (e) { return json(req, { error: 'bad json' }); }
  const fp = String(body.fp || '');
  const a = body.a && typeof body.a === 'object' ? body.a : {};
  const keys = Object.keys(a).filter(k => FP_KEYS.includes(k) && HEX_RE.test(String(a[k])));
  if (!HEX_RE.test(fp) || !keys.length) return json(req, { error: 'bad input' });
  await ensureDb(env);
  const st = [];
  if (body.add) {
    st.push(env.DB.prepare('INSERT INTO fps (fp, n) VALUES (?, 1) ON CONFLICT(fp) DO UPDATE SET n = n + 1').bind(fp));
    for (const k of keys) st.push(env.DB.prepare('INSERT INTO attrs (k, v, n) VALUES (?, ?, 1) ON CONFLICT(k, v) DO UPDATE SET n = n + 1').bind(k, String(a[k])));
  }
  st.push(env.DB.prepare('SELECT COALESCE(SUM(n), 0) AS total FROM fps'));
  st.push(env.DB.prepare('SELECT COALESCE(MAX(n), 0) AS same FROM fps WHERE fp = ?').bind(fp));
  for (const k of keys) st.push(env.DB.prepare('SELECT COALESCE(MAX(n), 0) AS n FROM attrs WHERE k = ? AND v = ?').bind(k, String(a[k])));
  const r = await env.DB.batch(st);
  const off = body.add ? keys.length + 1 : 0;
  const total = r[off].results[0].total;
  const same = r[off + 1].results[0].same;
  const attrs = {};
  keys.forEach((k, i) => { attrs[k] = r[off + 2 + i].results[0].n; });
  return json(req, { total, same, attrs });
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    const p = url.pathname;
    if (req.method === 'OPTIONS') {
      return new Response(null, { headers: cors(req, { 'Access-Control-Allow-Methods': 'GET, POST', 'Access-Control-Max-Age': '86400' }) });
    }

    // Test-only domain
    const host = url.hostname;
    if (host === ZONE || host.endsWith('.' + ZONE)) {
      if (/^hsts-([0-9]|1[0-5])\./.test(host)) return hstsBit(req, url);
      if (host === 'pcr.' + ZONE && p === '/hsts/read') {
        // Must load over plain http. Browsers that try https first fall back when sent back to http.
        if (url.protocol === 'https:') { const u = new URL(url); u.protocol = 'http:'; return Response.redirect(u.toString(), 302); }
        return hstsRead(url);
      }
      if (host === 'pc.' + ZONE && url.protocol === 'https:') {
        if (p === '/hsts/set') return hstsSet(url);
        if (p === '/xs/top') return xsTop(url);
      }
      return new Response('Privacy Check test address.', { status: 404, headers: { 'Content-Type': 'text/plain' } });
    }

    if (p === '/geo') {
      const cf = req.cf || {};
      const num = (v) => (v === undefined || v === null || v === '' ? null : Math.round(parseFloat(v) * 100) / 100);
      return json(req, { country: cf.country || null, region: cf.region || null, city: cf.city || null,
        latitude: num(cf.latitude), longitude: num(cf.longitude), timezone: cf.timezone || null, asOrganization: cf.asOrganization || null });
    }
    if (p === '/xs/frame') return xsFrame(url);
    if (p === '/fp/submit' && req.method === 'POST') return fpSubmit(req, env);

    if (p === '/tls') {
      const cf = req.cf || {};
      const tls = {
        version: cf.tlsVersion, cipher: cf.tlsCipher,
        ciphersSha1: cf.tlsClientCiphersSha1, extensionsSha1: cf.tlsClientExtensionsSha1,
        helloLength: cf.tlsClientHelloLength, keyExchange: cf.tlsClientKeyExchangeGroup,
        http: cf.httpProtocol,
      };
      const fingerprint = await sha([tls.ciphersSha1, tls.extensionsSha1, tls.helloLength, tls.keyExchange].join('|'));
      const pick = ['accept-language', 'user-agent', 'sec-gpc', 'dnt', 'accept-encoding', 'sec-ch-ua', 'sec-ch-ua-platform', 'sec-ch-ua-mobile'];
      const headers = {};
      for (const k of pick) { const v = req.headers.get(k); if (v) headers[k] = v; }
      return json(req, { tls, fingerprint, headers, country: cf.country || null, asOrganization: cf.asOrganization || null });
    }

    let m = p.match(/^\/fav\/i\/([a-z0-9-]+)\.ico$/);
    if (m && TOKEN_RE.test(m[1])) {
      const key = 'fav:' + m[1];
      const list = JSON.parse((await env.FAV.get(key)) || '[]');
      list.push(Date.now());
      await env.FAV.put(key, JSON.stringify(list.slice(-50)), { expirationTtl: TTL });
      return new Response(ICO, { headers: { 'Content-Type': 'image/x-icon', 'Cache-Control': 'public, max-age=31536000, immutable' } });
    }

    m = p.match(/^\/fav\/page\/([a-z0-9-]+)$/);
    if (m && TOKEN_RE.test(m[1])) {
      const token = m[1];
      const back = safeBack(url.searchParams.get('back') || '');
      const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="robots" content="noindex">
<meta name="referrer" content="no-referrer"><title>Privacy Check: favicon test</title>
<link rel="icon" href="/fav/i/${token}.ico">
<style>body{font:16px -apple-system,Segoe UI,sans-serif;background:#f6efe0;color:#1f3d2b;display:grid;place-items:center;height:100vh;margin:0}</style>
</head><body><div>Running the favicon test… you'll be sent back in a moment.</div>
<script>setTimeout(function(){ location.replace(${JSON.stringify(back)}); }, 3000);</script></body></html>`;
      return new Response(html, { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } });
    }

    m = p.match(/^\/fav\/result\/([a-z0-9-]+)$/);
    if (m && TOKEN_RE.test(m[1])) {
      const list = JSON.parse((await env.FAV.get('fav:' + m[1])) || '[]');
      return json(req, { requests: list });
    }

    if (p === '/') return new Response('Privacy Check test server. See https://markhydar-code.github.io/PrivacyCheck/', { headers: { 'Content-Type': 'text/plain' } });
    return new Response('Not found', { status: 404 });
  }
};
