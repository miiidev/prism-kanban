const APP_CACHE = "prism-kanban-shell-v3";
const SHARE_CACHE = "prism-share-v1";
const CORE_ASSETS = ["/", "/index.html", "/manifest.webmanifest", "/icon-192.png", "/icon-512.png"];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(APP_CACHE).then((cache) => cache.addAll(CORE_ASSETS).catch(() => {}))
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((k) => k !== APP_CACHE && k !== SHARE_CACHE)
          .map((k) => caches.delete(k))
      )
    )
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);

  // Intercept Android/iOS Web Share Target POSTs
  if (event.request.method === "POST" && url.pathname === "/share-target") {
    event.respondWith(
      (async () => {
        try {
          const formData = await event.request.formData();
          const file = formData.get("brief");
          if (file && typeof file === "object" && "arrayBuffer" in file && file.size > 0) {
            const cache = await caches.open(SHARE_CACHE);
            const buf = await file.arrayBuffer();
            await cache.put(
              "/__shared_file__",
              new Response(buf, {
                headers: {
                  "Content-Type": file.type || "application/octet-stream",
                  "X-Shared-Filename": encodeURIComponent(file.name || "shared-brief"),
                },
              })
            );
            return Response.redirect("/?shared=file", 303);
          }

          const title = formData.get("title") || "";
          const text = formData.get("text") || "";
          const sharedUrl = formData.get("url") || "";
          const combined = [title, text, sharedUrl].filter(Boolean).join("\n").trim();
          const cache = await caches.open(SHARE_CACHE);
          await cache.put(
            "/__shared_brief__",
            new Response(combined, { headers: { "Content-Type": "text/plain" } })
          );
        } catch {
          // Ignore malformed share payload
        }
        return Response.redirect("/?shared=1", 303);
      })()
    );
    return;
  }

  if (event.request.method !== "GET" || url.origin !== self.location.origin) {
    return;
  }

  // Network-first for navigation with offline index.html fallback
  if (event.request.mode === "navigate") {
    event.respondWith(
      fetch(event.request)
        .then((res) => {
          const copy = res.clone();
          caches.open(APP_CACHE).then((c) => c.put(event.request, copy));
          return res;
        })
        .catch(() => caches.match("/index.html"))
    );
    return;
  }

  // Stale-while-revalidate for static assets
  event.respondWith(
    caches.match(event.request).then((cached) => {
      const networkFetch = fetch(event.request)
        .then((res) => {
          if (res && res.status === 200) {
            const copy = res.clone();
            caches.open(APP_CACHE).then((c) => c.put(event.request, copy));
          }
          return res;
        })
        .catch(() => cached);
      return cached || networkFetch;
    })
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const data = event.notification.data || {};

  if (event.action === "snooze" && data.reminder) {
    event.waitUntil(
      self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clientsList) => {
        for (const client of clientsList) {
          client.postMessage({ type: "PRISM_SNOOZE_REMINDER", reminder: data.reminder });
        }
      })
    );
    return;
  }

  const targetUrl = typeof data.url === "string" && data.url.startsWith("/") ? data.url : "/";
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(async (clientsList) => {
      for (const client of clientsList) {
        if ("focus" in client) {
          await client.focus();
          if ("navigate" in client && targetUrl !== "/") {
            await client.navigate(targetUrl).catch(() => {});
          }
          return;
        }
      }
      if (self.clients.openWindow) {
        await self.clients.openWindow(targetUrl);
      }
    })
  );
});
