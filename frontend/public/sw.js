/* Service Worker для Web Push-сповіщень Thesis Hub */

self.addEventListener('install', () => {
    self.skipWaiting();
});

self.addEventListener('activate', (event) => {
    event.waitUntil(self.clients.claim());
});

self.addEventListener('push', (event) => {
    if (!event.data) return;

    let payload = {
        title: 'Thesis Hub',
        body: 'У вас нове повідомлення у чаті',
        url: '/chats',
        tag: 'thesis-hub-chat',
    };

    try {
        const parsed = event.data.json();
        payload = {
            title: parsed.title || payload.title,
            body: parsed.body || payload.body,
            url: parsed.url || payload.url,
            tag: parsed.tag || payload.tag,
        };
    } catch {
        const text = event.data.text();
        if (text) payload.body = text;
    }

    event.waitUntil(
        (async () => {
            const isTestPush = payload.tag === 'thesis-hub-test';
            if (!isTestPush) {
                const windowClients = await self.clients.matchAll({
                    type: 'window',
                    includeUncontrolled: true,
                });
                // Не дублюємо системний push, якщо відкрита видима вкладка застосунку
                const hasVisibleClient = windowClients.some(
                    (client) => client.visibilityState === 'visible' || client.focused,
                );
                if (hasVisibleClient) {
                    return;
                }
            }

            await self.registration.showNotification(payload.title, {
                body: payload.body,
                tag: payload.tag,
                renotify: true,
                data: { url: payload.url },
            });
        })(),
    );
});

self.addEventListener('notificationclick', (event) => {
    event.notification.close();
    const targetUrl =
        (event.notification.data && event.notification.data.url) || '/chats';

    event.waitUntil(
        self.clients
            .matchAll({ type: 'window', includeUncontrolled: true })
            .then((windowClients) => {
                for (const client of windowClients) {
                    if ('focus' in client) {
                        return client.focus().then((focused) => {
                            if (focused && 'navigate' in focused) {
                                return focused.navigate(targetUrl);
                            }
                            return focused;
                        });
                    }
                }
                if (self.clients.openWindow) {
                    return self.clients.openWindow(targetUrl);
                }
                return undefined;
            }),
    );
});
