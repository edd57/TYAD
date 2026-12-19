// TYAD service worker: shows push notifications for staff and opens the right admin tab on tap.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data.json(); } catch { d = { title: 'TYAD', body: e.data ? e.data.text() : '' }; }
  e.waitUntil((async () => {
    // iOS requires a visible notification for every push, so always show one
    await self.registration.showNotification(d.title || 'TYAD', {
      body: d.body || '',
      icon: '/assets/favicon/android-chrome-192x192.png',
      badge: '/assets/favicon/favicon-32x32.png',
      tag: d.tag || 'tyad',
      renotify: true,
      dir: 'rtl',
      lang: 'ar',
      data: { url: d.url || '/admin' },
    });
    // tell any open admin tab to refresh its red badges
    for (const c of await self.clients.matchAll({ type: 'window', includeUncontrolled: true })) c.postMessage({ type: 'push' });
  })());
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = new URL((e.notification.data && e.notification.data.url) || '/admin', self.location.origin);
  e.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const open = wins.find((c) => new URL(c.url).pathname.replace(/\/$/, '').endsWith('/admin'));
    if (open) { await open.focus(); open.postMessage({ type: 'open', hash: url.hash }); return; }
    await self.clients.openWindow(url.href);
  })());
});
