// Privacy Check test server (Cloudflare Worker).
// Gives the Privacy Check page the tests a static site can't do:
//   /tls                  TLS + header fingerprint of the connection
//   /fav/page/<token>     top-level page with a per-token favicon (write or read)
//   /fav/i/<token>.ico    the favicon itself; every request for it is logged
//   /fav/result/<token>   when that favicon was requested
// It stores nothing but favicon request times per marker word, kept 2 days.

const ALLOWED_ORIGINS = [
  'https://markhydar-code.github.io',
  'http://localhost:8787',
  'http://localhost:8788',
];
const TOKEN_RE = /^[a-z]+-[a-z]+-\d{4}$/;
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

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    const p = url.pathname;
    if (req.method === 'OPTIONS') {
      return new Response(null, { headers: cors(req, { 'Access-Control-Allow-Methods': 'GET', 'Access-Control-Max-Age': '86400' }) });
    }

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
