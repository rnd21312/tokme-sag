// Web Push notification handler imported by Workbox SW
self.addEventListener('push', (event) => {
  let payload = {
    title: 'یادآوری برنامه',
    body: 'یک وظیفه نیازمند بررسی شماست.',
    url: '/',
    taskId: null,
    tag: 'life-os-reminder',
  };

  if (event.data) {
    try {
      const parsed = event.data.json();
      payload = { ...payload, ...parsed };
    } catch {
      payload.body = event.data.text() || payload.body;
    }
  }

  const options = {
    body: payload.body,
    icon: '/pwa-192x192.png',
    badge: '/pwa-192x192.png',
    tag: payload.tag || (payload.taskId ? `task-${payload.taskId}` : 'life-os-reminder'),
    renotify: true,
    dir: 'rtl',
    lang: 'fa',
    vibrate: [150, 75, 150],
    data: {
      url: payload.url || '/',
      taskId: payload.taskId || null,
    },
    actions: payload.taskId
      ? [
          { action: 'done', title: 'انجام شد' },
          { action: 'snooze10', title: '۱۰ دقیقه تعویق' },
        ]
      : [],
  };

  event.waitUntil(self.registration.showNotification(payload.title, options));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const data = event.notification.data || {};
  const targetUrl = data.url || '/';

  if (event.action === 'done' && data.taskId) {
    event.waitUntil(
      self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
        if (clients.length > 0) {
          clients[0].postMessage({ type: 'NOTIFICATION_TASK_ACTION', action: 'done', taskId: data.taskId });
          return clients[0].focus();
        }
        return self.clients.openWindow(`/?taskAction=done&taskId=${data.taskId}`);
      })
    );
    return;
  }

  if (event.action === 'snooze10' && data.taskId) {
    event.waitUntil(
      self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
        if (clients.length > 0) {
          clients[0].postMessage({ type: 'NOTIFICATION_TASK_ACTION', action: 'snooze10', taskId: data.taskId });
          return clients[0].focus();
        }
        return self.clients.openWindow(`/?taskAction=snooze10&taskId=${data.taskId}`);
      })
    );
    return;
  }

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async (clients) => {
      const target = new URL(targetUrl, self.location.origin);
      if (target.origin !== self.location.origin) return;

      const existing = clients.find((client) => client.url === target.href);
      if (existing) return existing.focus();

      const client = clients[0];
      if (client) {
        const navigated = await client.navigate(target.href).catch(() => null);
        if (navigated) return navigated.focus();
      }
      return self.clients.openWindow(target.href);
    })
  );
});
