/* Push-only worker: deliberately no fetch handler, response cache, or offline account pages. */
'use strict';
function appPath(value) {
  // These exact same-origin screens still enforce authenticated ADMIN access.
  if (value === '/admin/profile-links' || value === '/admin/participants' || value === '/admin/inbox' || value === '/admin/external-achievements' || value === '/admin/partners?section=usd-pro') return value;
  // Only these exact application/cabinet links, never an arbitrary redirect or applicant identifier.
  if (value === '/usd-pro?view=studios&cabinet=1' || value === '/usd-pro?view=studios&apply=1') return value;
  if (typeof value !== 'string' || value.length > 300 || /[\\\x00-\x20]/.test(value) || (value !== '/' && !/^\/(?:participant|stages|news)(?:[/?#]|$)/.test(value))) return '/';
  try {
    const url = new URL(value, self.location.origin);
    return url.origin === self.location.origin && (url.pathname === '/' || /^\/(?:participant|stages|news)(?:\/|$)/.test(url.pathname)) ? url.pathname + url.search + url.hash : '/';
  } catch { return '/'; }
}
self.addEventListener('install', event => event.waitUntil(self.skipWaiting()));
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));
self.addEventListener('push', event => {
  let data = {};
  try { data = event.data?.json() ?? {}; } catch { /* Show a safe visible fallback for malformed messages. */ }
  if (!data || typeof data !== 'object') data = {};
  event.waitUntil(self.registration.showNotification(typeof data.title === 'string' ? data.title.slice(0, 80) : 'USD', {
    body: typeof data.body === 'string' ? data.body.slice(0, 240) : 'Новое уведомление USD. Откройте приложение.',
    icon: '/usd/pwa-192.png', tag: typeof data.tag === 'string' ? data.tag.slice(0, 100) : 'usd',
    data: { path: appPath(data.path) },
  }));
});
self.addEventListener('notificationclick', event => {
  event.notification.close();
  const target = new URL(appPath(event.notification.data?.path), self.location.origin).href;
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const client of windows) {
      if (new URL(client.url).origin !== self.location.origin) continue;
      await client.navigate(target); await client.focus(); return;
    }
    await self.clients.openWindow(target);
  })());
});
