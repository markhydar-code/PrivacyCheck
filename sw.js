// BarkBrowse Privacy Check: marker service worker.
// It does nothing except exist. If its registration survives a browser
// restart, the browser kept service workers between sessions.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
