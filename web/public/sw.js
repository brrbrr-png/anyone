// Runs in the background on the phone. It shows alerts, and opens the right screen when someone taps one.
addEventListener('install', () => skipWaiting());
addEventListener('activate', (event) => event.waitUntil(clients.claim()));

addEventListener('push', (event) => {
  const { title, body, tag, silent = false } = event.data.json();
  // Alerts with the same tag replace each other, so "Sorted" takes the place of the question.
  event.waitUntil(registration.showNotification(title, { body, tag, silent, renotify: !silent, icon: '/icon-192.png', badge: '/badge.png' }));
});

addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = `/open/${event.notification.tag}`;
  event.waitUntil((async () => {
    const [open] = await clients.matchAll({ type: 'window' });
    if (!open) return clients.openWindow(url);
    await open.focus();
    open.postMessage({ open: url });
  })());
});
