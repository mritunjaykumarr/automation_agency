// The Dev Scales service worker: lets the app be installed and shows a page
// when there is no connection. Data always comes live from the server.
const CACHE = 'devscales-shell-v3';
const OFFLINE = '/offline.html';

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll([OFFLINE, '/icons/icon-192.png', '/icons/badge-96.png', '/sounds/notify.mp3'])));
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()),
  );
});

// Only page loads are handled: they go to the network, and show the offline page when it fails.
self.addEventListener('fetch', (event) => {
  if (event.request.mode !== 'navigate') return;
  event.respondWith(fetch(event.request).catch(() => caches.match(OFFLINE)));
});

// ---------------------------------------------------------------------------
// Phone notifications. The server sends {title, body, url, tag}.
// When the app is open in front, the notification is silent and the app
// plays its own tone instead, so the sound never plays twice.
self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { body: event.data ? event.data.text() : '' };
  }
  const title = data.title || 'The Dev Scales';
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      const open = windows.find((w) => w.visibilityState === 'visible');
      // Progress updates ("quiet") replace the last one without sound; the end of a step plays the tone.
      if (open && !data.quiet) open.postMessage({ type: 'play-tone', title, body: data.body || '' });
      await self.registration.showNotification(title, {
        body: data.body || '',
        icon: '/icons/icon-192.png',
        badge: '/icons/badge-96.png',
        tag: data.tag || undefined,
        renotify: Boolean(data.tag) && !data.quiet,
        ...(data.quiet ? {} : { vibrate: [180, 80, 180] }),
        silent: Boolean(open) || Boolean(data.quiet),
        data: { url: data.url || '/?source=notification' },
      });
    })(),
  );
});

// Tapping a notification opens the app (or brings it to the front).
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = new URL((event.notification.data && event.notification.data.url) || '/', self.location.origin).href;
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      const same = windows.find((w) => new URL(w.url).origin === self.location.origin);
      if (same) {
        await same.focus();
        // Opens the page the notification is about, such as Campaigns.
        const tab = new URL(url).searchParams.get('tab');
        if (tab) same.postMessage({ type: 'open-tab', tab });
        return;
      }
      await self.clients.openWindow(url);
    })(),
  );
});
