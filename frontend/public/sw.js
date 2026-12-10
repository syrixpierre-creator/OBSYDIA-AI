const VERSION = "obsydia-v1";
const SHELL = "/__shell";
const OFFLINE_HTML = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta name="theme-color" content="#09090B"><title>OBSYDIA AI · Offline</title></head><body style="margin:0;min-height:100vh;display:grid;place-items:center;background:#09090B;color:#FAFAFA;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;text-align:center;padding:24px"><div><img src="/icon-192.png" width="64" height="64" style="border-radius:16px" alt=""><h1 style="font-size:20px;margin:18px 0 6px">You're offline</h1><p style="color:#A1A1AA;margin:0 0 18px">Check your connection — OBSYDIA AI will reload automatically.</p><button onclick="location.reload()" style="background:#FAFAFA;color:#09090B;border:0;border-radius:10px;padding:10px 18px;font-weight:600">Retry</button></div><script>addEventListener("online",()=>location.reload())</script></body></html>`;

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(VERSION).then((cache) =>
      Promise.all([
        cache.addAll(["/icon-192.png", "/icon-512.png", "/favicon.png", "/obsydia-avatar.png", "/manifest.webmanifest"]).catch(() => undefined),
        cache.put(SHELL, new Response(OFFLINE_HTML, { headers: { "content-type": "text/html; charset=utf-8" } }))
      ])
    )
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/api/") || url.pathname.startsWith("/preview/") || url.pathname === "/health") return;
  if (req.mode === "navigate") {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(VERSION).then((c) => c.put("/__index", copy)).catch(() => undefined);
          }
          return res;
        })
        .catch(async () => (await caches.match("/__index")) || (await caches.match(SHELL)))
    );
    return;
  }
  if (url.pathname.startsWith("/assets/")) {
    event.respondWith(
      caches.match(req).then(
        (hit) =>
          hit ||
          fetch(req).then((res) => {
            if (res.ok) {
              const copy = res.clone();
              caches.open(VERSION).then((c) => c.put(req, copy)).catch(() => undefined);
            }
            return res;
          })
      )
    );
    return;
  }
  if (/\.(png|jpg|jpeg|webp|svg|ico|woff2?)$/.test(url.pathname)) {
    event.respondWith(caches.match(req).then((hit) => hit || fetch(req)));
  }
});

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { title: "OBSYDIA AI", body: event.data ? event.data.text() : "" };
  }
  const title = data.title || "OBSYDIA AI";
  event.waitUntil(
    self.registration.showNotification(title, {
      body: data.body || "",
      icon: "/icon-192.png",
      badge: "/icon-maskable-192.png",
      tag: data.tag || undefined,
      renotify: Boolean(data.tag),
      data: { url: data.url || "/app" }
    })
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = new URL((event.notification.data && event.notification.data.url) || "/app", self.location.origin).href;
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
      for (const c of list) {
        if (c.url.startsWith(self.location.origin) && "focus" in c) {
          c.navigate(target).catch(() => undefined);
          return c.focus();
        }
      }
      return self.clients.openWindow(target);
    })
  );
});
