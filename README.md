# Privacy Check

A one-page test of how well a browser protects your privacy. Built to compare
Edge, Chrome and DuckDuckGo, and it works in any browser (including BarkBrowse).

## Run it on your Mac

1. Download this whole folder.
2. Double-click **Start Privacy Check.command**. The first time, macOS may block it:
   right-click it, choose **Open**, then **Open** again.
3. It opens http://localhost:8787 in Edge, Chrome and DuckDuckGo.

It must be opened through that address (not by double-clicking index.html), because
browsers switch off several storage features for files opened straight from disk.

## What it tests

| Tab | What it checks |
| --- | --- |
| Wipe on exit | Plants a marker in 11 storage areas (2 kinds of cookie, local/session storage, IndexedDB, Cache Storage, private file system, service worker, tab name, web cache, and an ETag supercookie on a third-party server). You restart the browser; it reports which markers survived. Plus a by-hand history check. |
| Cookie spoofing | Tries known tricks to fake trusted `__Host-`/`__Secure-` cookies: nameless cookies, missing Secure, Domain on __Host-, lower-case prefix, hidden Unicode space, shared-domain cookies, and a real third-party cookie test using httpbin.org as the second site. |
| History | Visited-link sniffing, referrer leak, opener link, tab history length, session restore. |
| Trackers & leaks | Whether 14 tracker/ad hosts (Google, Meta, Microsoft, TikTok, ExoClick, TrafficJunky and more) are blocked, WebRTC IP leak, GPC/DNT signals, pre-granted permissions, battery API, link tracking-tag stripping, Chrome/Edge built-in ad tracking (Topics, Protected Audience, Attribution Reporting), timer precision. |
| Fingerprinting | Canvas, WebGL graphics card, audio, fonts, Client Hints, device details, cameras/mics, WebGPU, speech voices, keyboard layout, codecs, and CreepJS-style detection of contradictory (spoofed) values. Detects noise-injection protection and shows a fingerprint ID to compare between windows. |
| Network & VPN | Public IP, IPv6 leak, WebRTC IP vs normal IP, time zone vs IP country (VPN giveaway), TLS version, and whether the site name is hidden from your ISP (Encrypted Client Hello). Also a DNS leak test (bash.ws) and the headers it sends every site (httpbin.org). Uses these public test servers only when you press the button. |
| Forms & payments | Hidden-field autofill phishing test (values wiped instantly, never sent), Apple Pay exposure, Payment Request, passkeys. |
| Compare | Download a report in each browser/window and load them together for a side-by-side table. |

## Notes

- The page loads nothing from other sites. The only outside requests are the tracker
  probes (no tracker code is ever run) and one WebRTC STUN request to Google, and both
  happen only when you press a test button.
- Own test server: `server/` is a Cloudflare Worker (privacycheck.barksecurityprivacytest.workers.dev, plus test addresses on yieldloop.net) for the TLS fingerprint, favicon and HSTS supercookies, the cross-site tracking test and the opt-in uniqueness counts. Needs the FAV KV namespace and the privacycheck D1 database; deploy with `npx wrangler deploy`.
- Not covered: HSTS supercookies (need a custom domain with many subdomains).
- Results inside a frame (for example a preview on another site) are not accurate;
  the page warns when that happens.

## Nightly leaderboard
`.github/workflows/leaderboard.yml` runs `tools/leaderboard/run.mjs` every night at 07:17 UTC. It tests Chrome, Edge, Firefox and the Safari engine (WebKit) with fresh profiles and default settings, including a real restart for the wipe test, and commits `results/latest.json`, which the Leaderboard tab shows. Run it by hand from the Actions tab ("Run workflow").
