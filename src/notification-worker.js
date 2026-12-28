import { rememberTaskDone } from './database.js';

self.addEventListener('install', (event) => event.waitUntil(self.skipWaiting()));

self.addEventListener('notificationclick', (event) => {
  const detail = event.notification.data;
  if (!detail?.daymark) return;
  event.waitUntil((async () => {
    const done = event.action === 'done';
    if (done) await rememberTaskDone(detail);
    const pages = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const page = pages.find((client) => new URL(client.url).pathname === '/');
    if (page) {
      page.postMessage({ type: 'daymark-alert-action', action: done ? 'done' : 'tap' });
      await page.focus();
    } else {
      await self.clients.openWindow(done ? '/#reminders' : '/#alerts');
    }
  })());
});
