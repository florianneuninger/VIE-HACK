/* Shows notifications and opens the right page. It does not cache anything. */
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("push", (event) => {
  const notice = event.data?.json() ?? {};
  event.waitUntil(
    (async () => {
      const pages = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      // Someone who is looking at it already knows. Browsers still insist on a notification sometimes.
      if (pages.some((page) => page.visibilityState === "visible" && page.focused && new URL(page.url).pathname === notice.url)) return;
      await self.registration.showNotification(notice.title ?? "Crowd Controll", { body: notice.body, tag: notice.tag, icon: "/icon-192.png", badge: "/badge.png", data: { url: notice.url ?? "/" } });
    })(),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = new URL(event.notification.data?.url ?? "/", self.location.origin);
  event.waitUntil(
    (async () => {
      const pages = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      const page = pages.find((item) => new URL(item.url).origin === url.origin);
      if (!page) return self.clients.openWindow(url.href);
      await page.focus();
      return page.navigate(url.href);
    })(),
  );
});
