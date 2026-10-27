const CACHE = 'habitual-shell-v17';
const APP_SHELL = ['/offline.html', '/legacy/index.html', '/legacy/app.js', '/legacy/reminders.js', '/legacy/backup.js', '/legacy/habit-engine.js', '/legacy/display-preferences.js', '/legacy/autopsy.js', '/legacy/elastic-insurance.js', '/legacy/correlation.js', '/legacy/styles.css', '/legacy/pages.css', '/legacy/settings.css', '/legacy/settings-pro.css', '/legacy/journal-pro.css', '/legacy/sidebar.css', '/legacy/profile-settings.css', '/legacy/check-states.css', '/legacy/add-habit.css', '/legacy/motion.css', '/legacy/profile-menu.css', '/legacy/palette.css', '/legacy/typography.css', '/legacy/habit-filter.css', '/legacy/schedule.css', '/legacy/insights.css', '/legacy/workspaces.css', '/legacy/autopsy.css', '/legacy/elastic-habit.css', '/legacy/chain-correlation.css', '/icons/icon-192.svg', '/icons/icon-512.svg', '/manifest.webmanifest'];
self.addEventListener('install', (event) => { event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(APP_SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', (event) => { event.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((key) => key.startsWith('habitual-shell-') && key !== CACHE).map((key) => caches.delete(key)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', (event) => {
  const request = event.request, url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;
  if (request.mode === 'navigate') {
    event.respondWith(fetch(request).then((response) => { if (response.ok) { const copy = response.clone(); caches.open(CACHE).then((cache) => cache.put(request, copy)); } return response; }).catch(async () => (await caches.match(request)) || (await caches.match('/offline.html'))));
    return;
  }
  if (url.pathname.startsWith('/legacy/') || url.pathname.startsWith('/icons/') || url.pathname === '/manifest.webmanifest' || url.pathname.startsWith('/_next/static/')) {
    event.respondWith(fetch(request).then((response) => { if (response.ok) { const copy = response.clone(); caches.open(CACHE).then((cache) => cache.put(request, copy)); } return response; }).catch(() => caches.match(request)));
  }
});
self.addEventListener('notificationclick', (event) => {
  const data = event.notification.data || {}, action = event.action || 'open';
  event.notification.close();
  const query = new URLSearchParams({ quickAction: action, habitId: data.habitId || '', date: data.date || '' });
  const target = new URL(data.url || '/legacy/index.html', self.location.origin);
  if (data.habitId) target.search = query.toString();
  event.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async (clients) => {
    const sameOrigin = clients.find((client) => new URL(client.url).origin === self.location.origin);
    if (sameOrigin) { sameOrigin.postMessage({ type: 'habitual-notification-action', action, habitId: data.habitId, date: data.date }); await sameOrigin.focus(); }
    else await self.clients.openWindow(target.href);
  }));
});
