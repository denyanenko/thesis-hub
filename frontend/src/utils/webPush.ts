export function isSecureContextForWebPush(): boolean {
    return typeof window !== 'undefined' && window.isSecureContext;
}

export function isWebPushSupported(): boolean {
    return (
        typeof window !== 'undefined' &&
        window.isSecureContext &&
        'serviceWorker' in navigator &&
        'PushManager' in window &&
        'Notification' in window
    );
}

export function getWebPushPermission(): NotificationPermission | 'unsupported' {
    if (!isWebPushSupported()) return 'unsupported';
    return Notification.permission;
}

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
    const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
    const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
    const rawData = window.atob(base64);
    const buffer = new ArrayBuffer(rawData.length);
    const outputArray = new Uint8Array(buffer);
    for (let i = 0; i < rawData.length; i += 1) {
        outputArray[i] = rawData.charCodeAt(i);
    }
    return outputArray;
}

async function getServiceWorkerRegistration(): Promise<ServiceWorkerRegistration> {
    const existing = await navigator.serviceWorker.getRegistration('/sw.js');
    if (existing) {
        await navigator.serviceWorker.ready;
        return existing;
    }
    const registered = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
    await navigator.serviceWorker.ready;
    return registered;
}

export async function getCurrentBrowserSubscription(): Promise<PushSubscription | null> {
    if (!isWebPushSupported()) return null;
    try {
        const reg = await navigator.serviceWorker.getRegistration('/sw.js');
        if (!reg) return null;
        return await reg.pushManager.getSubscription();
    } catch {
        return null;
    }
}

export interface SerializedPushSubscription {
    endpoint: string;
    keys: {
        p256dh: string;
        auth: string;
    };
}

export function serializePushSubscription(
    subscription: PushSubscription,
): SerializedPushSubscription {
    const json = subscription.toJSON();
    const p256dh = json.keys?.p256dh;
    const auth = json.keys?.auth;
    if (!json.endpoint || !p256dh || !auth) {
        throw new Error('Браузер повернув неповну підписку Web Push');
    }
    return {
        endpoint: json.endpoint,
        keys: { p256dh, auth },
    };
}

export async function subscribeBrowserToWebPush(
    vapidPublicKey: string,
): Promise<SerializedPushSubscription> {
    if (!isWebPushSupported()) {
        throw new Error('Ваш браузер не підтримує Web Push-сповіщення');
    }

    const permission = await Notification.requestPermission();
    if (permission !== 'granted') {
        throw new Error(
            permission === 'denied'
                ? 'Сповіщення заблоковано в налаштуваннях браузера. Дозвольте їх біля адресного рядка.'
                : 'Запит на показ сповіщень було скасовано.',
        );
    }

    const registration = await getServiceWorkerRegistration();
    let subscription = await registration.pushManager.getSubscription();
    if (!subscription) {
        subscription = await registration.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: urlBase64ToUint8Array(vapidPublicKey),
        });
    }

    return serializePushSubscription(subscription);
}

export async function unsubscribeBrowserFromWebPush(): Promise<string | null> {
    const subscription = await getCurrentBrowserSubscription();
    if (!subscription) return null;
    const endpoint = subscription.endpoint;
    await subscription.unsubscribe();
    return endpoint;
}

/**
 * Короткий ненав'язливий звуковий сигнал через Web Audio API (без зовнішніх mp3-файлів).
 */
export function playSoftNotificationSound(): void {
    try {
        const AudioCtx =
            window.AudioContext ||
            (window as unknown as { webkitAudioContext?: typeof AudioContext })
                .webkitAudioContext;
        if (!AudioCtx) return;

        const ctx = new AudioCtx();
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(880, ctx.currentTime);
        osc.frequency.exponentialRampToValueAtTime(660, ctx.currentTime + 0.12);

        gain.gain.setValueAtTime(0.001, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.07, ctx.currentTime + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.18);

        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start();
        osc.stop(ctx.currentTime + 0.2);

        osc.onended = () => {
            void ctx.close();
        };
    } catch {
        // Автозапуск звуку може бути заблокований браузером до першої взаємодії
    }
}
