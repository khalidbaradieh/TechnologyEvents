// sw.js — Shows the site's breaking-news notifications (sent by api/push.js) and
// opens the story when one is tapped. It does nothing else: no caching.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));

self.addEventListener('push', e => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (_) { d = { title: e.data?.text() }; }
  e.waitUntil(self.registration.showNotification(d.title || 'العلوم والتقنية', {
    body: d.body || '', tag: d.tag || 'news', data: { url: d.url || '/' },
    icon: '/assets/img/icon-192.png', badge: '/assets/img/icon-192.png', dir: 'rtl', lang: 'ar',
  }));
});

self.addEventListener('notificationclick', e => {
  e.notification.close();
  const url = new URL(e.notification.data?.url || '/', self.location.origin);
  if (url.origin !== self.location.origin) return; // only the site's own pages
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
    const open = list.find(c => new URL(c.url).origin === url.origin);
    return open ? open.focus().then(c => c.navigate(url.href)) : self.clients.openWindow(url.href);
  }));
});
