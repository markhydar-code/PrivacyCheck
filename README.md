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
| Wipe on exit | Plants a marker in 9 storage areas (2 kinds of cookie, local/session storage, IndexedDB, Cache Storage, private file system, service worker, web cache). You restart the browser; it reports which markers survived. Plus a by-hand history check. |
| Cookie spoofing | Tries known tricks to fake trusted `__Host-`/`__Secure-` cookies: nameless cookies, missing Secure, Domain on __Host-, lower-case prefix, hidden Unicode space, shared-domain cookies, third-party cookies in frames. |
| History | Visited-link sniffing, referrer leak, opener link, tab history length, session restore. |
| Trackers & leaks | Whether 14 tracker/ad hosts (Google, Meta, Microsoft, TikTok, ExoClick, TrafficJunky and more) are blocked, WebRTC IP leak, GPC/DNT signals, pre-granted permissions, battery API. |
| Fingerprinting | Canvas, WebGL graphics card, audio, fonts, Client Hints, device details, cameras/mics. Detects noise-injection protection and shows a fingerprint ID to compare between windows. |
| Compare | Download a report in each browser/window and load them together for a side-by-side table. |

## Notes

- The page loads nothing from other sites. The only outside requests are the tracker
  probes (no tracker code is ever run) and one WebRTC STUN request to Google, and both
  happen only when you press a test button.
- Third-party cookie blocking needs two different websites, so from one page it is
  only reported, not tested.
- Results inside a frame (for example a preview on another site) are not accurate;
  the page warns when that happens.
