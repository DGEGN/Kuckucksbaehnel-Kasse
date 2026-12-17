// Minimaler Service Worker: macht die Kassenapp installierbar. Es wird bewusst nichts zwischengespeichert,
// damit nach Updates immer der aktuelle Stand geladen wird.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));
self.addEventListener("fetch", () => {});
