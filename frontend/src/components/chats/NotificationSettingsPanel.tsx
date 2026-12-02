import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Alert from 'react-bootstrap/Alert';
import Badge from 'react-bootstrap/Badge';
import Button from 'react-bootstrap/Button';
import Col from 'react-bootstrap/Col';
import Form from 'react-bootstrap/Form';
import Row from 'react-bootstrap/Row';
import Spinner from 'react-bootstrap/Spinner';
import {
    CHAT_PREFS_KEY,
    fetchNotificationPreferences,
    registerPushSubscription,
    sendTestPushNotification,
    unregisterPushSubscription,
    updateNotificationPreferences,
    type ChatEmailMode,
    type UpdateNotificationPreferencesPayload,
} from '../../api/chats';
import { ApiError } from '../../api/client';
import {
    getCurrentBrowserSubscription,
    getWebPushPermission,
    isSecureContextForWebPush,
    isWebPushSupported,
    subscribeBrowserToWebPush,
    unsubscribeBrowserFromWebPush,
} from '../../utils/webPush';

const INSTANT_DELAY_OPTIONS = [
    { value: 0, label: 'Одразу (0 хв)' },
    { value: 1, label: 'Через 1 хв' },
    { value: 2, label: 'Через 2 хв (рекомендовано)' },
    { value: 5, label: 'Через 5 хв' },
    { value: 15, label: 'Через 15 хв' },
    { value: 30, label: 'Через 30 хв' },
];

const DIGEST_INTERVAL_OPTIONS = [
    { value: 3, label: 'Кожні 3 години' },
    { value: 6, label: 'Кожні 6 годин' },
    { value: 12, label: 'Кожні 12 годин (рекомендовано)' },
    { value: 24, label: 'Раз на добу (24 години)' },
];

const HOURS = Array.from({ length: 24 }, (_, hour) => ({
    value: hour,
    label: `${String(hour).padStart(2, '0')}:00`,
}));

export default function NotificationSettingsPanel() {
    const queryClient = useQueryClient();
    const { data: prefs, isPending, isError, error } = useQuery({
        queryKey: CHAT_PREFS_KEY,
        queryFn: fetchNotificationPreferences,
    });

    const [deviceSubscribed, setDeviceSubscribed] = useState(false);
    const [browserPermission, setBrowserPermission] = useState<NotificationPermission | 'unsupported'>(() =>
        getWebPushPermission(),
    );
    const [pushBusy, setPushBusy] = useState(false);
    const [feedback, setFeedback] = useState<{ variant: 'success' | 'danger' | 'info'; text: string } | null>(null);

    const secureContext = isSecureContextForWebPush();
    const webPushSupported = isWebPushSupported();

    useEffect(() => {
        if (!webPushSupported) return;
        let cancelled = false;
        void getCurrentBrowserSubscription().then((sub) => {
            if (!cancelled) {
                setDeviceSubscribed(Boolean(sub));
                setBrowserPermission(getWebPushPermission());
            }
        });
        return () => {
            cancelled = true;
        };
    }, [webPushSupported]);

    const updateMutation = useMutation({
        mutationFn: (payload: UpdateNotificationPreferencesPayload) =>
            updateNotificationPreferences(payload),
        onSuccess: (next) => {
            queryClient.setQueryData(CHAT_PREFS_KEY, next);
            setFeedback({ variant: 'success', text: 'Налаштування сповіщень збережено.' });
        },
        onError: (err) => {
            setFeedback({
                variant: 'danger',
                text: err instanceof ApiError ? err.message : 'Не вдалося оновити налаштування.',
            });
        },
    });

    const testPushMutation = useMutation({
        mutationFn: sendTestPushNotification,
        onSuccess: (res) => {
            if (res.delivered > 0) {
                setFeedback({
                    variant: 'success',
                    text: `Тестове push-сповіщення надіслано (доставлено пристроям: ${res.delivered}).`,
                });
            } else {
                setFeedback({
                    variant: 'info',
                    text: 'Не вдалося доставити push на жоден пристрій. Спробуйте перепідключити цей браузер.',
                });
            }
        },
        onError: (err) => {
            setFeedback({
                variant: 'danger',
                text: err instanceof ApiError ? err.message : 'Не вдалося надіслати тестовий push.',
            });
        },
    });

    const handleToggleDevicePush = async () => {
        if (!prefs) return;
        setFeedback(null);
        setPushBusy(true);
        try {
            if (deviceSubscribed) {
                const endpoint = await unsubscribeBrowserFromWebPush();
                if (endpoint) {
                    const res = await unregisterPushSubscription(endpoint);
                    queryClient.setQueryData(CHAT_PREFS_KEY, {
                        ...prefs,
                        activePushSubscriptionsCount: res.activePushSubscriptionsCount,
                    });
                }
                setDeviceSubscribed(false);
                setBrowserPermission(getWebPushPermission());
                setFeedback({
                    variant: 'info',
                    text: 'Web Push вимкнено для цього браузера.',
                });
            } else {
                if (!prefs.vapidPublicKey) {
                    setFeedback({
                        variant: 'danger',
                        text: 'Сервер не налаштований для Web Push (відсутні VAPID-ключі).',
                    });
                    return;
                }
                const serialized = await subscribeBrowserToWebPush(prefs.vapidPublicKey);
                const res = await registerPushSubscription(serialized);
                setDeviceSubscribed(true);
                setBrowserPermission(getWebPushPermission());
                queryClient.setQueryData(CHAT_PREFS_KEY, {
                    ...prefs,
                    webPushEnabled: true,
                    activePushSubscriptionsCount: res.activePushSubscriptionsCount,
                });
                if (!prefs.webPushEnabled) {
                    await updateNotificationPreferences({ webPushEnabled: true });
                }
                setFeedback({
                    variant: 'success',
                    text: 'Web Push активовано для цього браузера! Тепер ви отримуватимете сповіщення навіть із закритою вкладкою.',
                });
            }
        } catch (err) {
            setBrowserPermission(getWebPushPermission());
            setFeedback({
                variant: 'danger',
                text:
                    err instanceof ApiError || err instanceof Error
                        ? err.message
                        : 'Не вдалося змінити підписку Web Push.',
            });
        } finally {
            setPushBusy(false);
        }
    };

    if (isPending) {
        return (
            <div className="py-4 text-center">
                <Spinner size="sm" />
            </div>
        );
    }

    if (isError || !prefs) {
        return (
            <Alert variant="danger" className="mb-0">
                {error instanceof ApiError
                    ? error.message
                    : 'Не вдалося завантажити налаштування сповіщень.'}
            </Alert>
        );
    }

    const busy = updateMutation.isPending || pushBusy;

    return (
        <div className="d-flex flex-column gap-4">
            {feedback && (
                <Alert
                    variant={feedback.variant}
                    dismissible
                    onClose={() => setFeedback(null)}
                    className="py-2 mb-0 small"
                >
                    {feedback.text}
                </Alert>
            )}

            {/* 1. Сповіщення в застосунку */}
            <div>
                <h6 className="fw-semibold mb-1">
                    <i className="bi bi-app-indicator text-primary me-2" />
                    Сповіщення в інтерфейсі (In-App)
                </h6>
                <p className="small text-muted mb-2">
                    Лічильники непрочитаних у шапці (чати та дзвіночок подій) і на вкладці браузера
                    завжди активні. Додатково можна налаштувати спливаючі сповіщення та звук.
                </p>
                <div className="d-flex flex-column gap-2">
                    <Form.Check
                        type="switch"
                        id="notif-inapp-toasts"
                        label="Показувати спливаючі сповіщення (toast) про нові повідомлення та важливі події кампаній"
                        checked={prefs.inAppToastsEnabled}
                        disabled={busy}
                        onChange={(e) =>
                            updateMutation.mutate({ inAppToastsEnabled: e.target.checked })
                        }
                    />
                    <Form.Check
                        type="switch"
                        id="notif-sound"
                        label="Короткий звуковий сигнал при отриманні нового повідомлення або сповіщення"
                        checked={prefs.soundEnabled}
                        disabled={busy}
                        onChange={(e) =>
                            updateMutation.mutate({ soundEnabled: e.target.checked })
                        }
                    />
                </div>
            </div>

            <hr className="my-0" />

            {/* 2. Web Push (Service Worker + VAPID) */}
            <div>
                <div className="d-flex flex-wrap align-items-center justify-content-between gap-2 mb-1">
                    <h6 className="fw-semibold mb-0">
                        <i className="bi bi-bell-fill text-primary me-2" />
                        Системні Push-сповіщення (Web Push)
                    </h6>
                    <Badge bg={deviceSubscribed ? 'success' : 'secondary'}>
                        {deviceSubscribed ? 'Підключено на цьому пристрої' : 'Не підключено тут'}
                    </Badge>
                </div>
                <p className="small text-muted mb-2">
                    Надходять у центр сповіщень Windows/macOS/Android про повідомлення в чатах і
                    важливі події кампаній, коли вкладку <strong>Thesis Hub</strong> закрито або
                    згорнуто. Поки сайт відкритий і видимий на екрані, системні push-сповіщення
                    автоматично не дублюються.
                </p>

                {!webPushSupported ? (
                    <Alert variant="secondary" className="py-2 small mb-2">
                        {!secureContext
                            ? "Web Push-сповіщення доступні лише через захищене з'єднання (HTTPS або localhost)."
                            : 'Ваш браузер не підтримує Web Push або сторінку відкрито в режимі без Service Worker (наприклад, у приватному вікні).'}
                    </Alert>
                ) : !prefs.webPushConfigured ? (
                    <Alert variant="warning" className="py-2 small mb-2">
                        На сервері ще не налаштовані VAPID-ключі для Web Push.
                    </Alert>
                ) : (
                    <div className="d-flex flex-column gap-2">
                        <Form.Check
                            type="switch"
                            id="notif-webpush-enabled"
                            label="Дозволити надсилання Web Push на всі підключені пристрої"
                            checked={prefs.webPushEnabled}
                            disabled={busy}
                            onChange={(e) =>
                                updateMutation.mutate({ webPushEnabled: e.target.checked })
                            }
                        />

                        {browserPermission === 'denied' && (
                            <Alert variant="warning" className="py-2 small mb-0">
                                Дозвіл на сповіщення заблоковано в браузері. Натисніть іконку
                                замка біля адресного рядка та дозвольте «Сповіщення».
                            </Alert>
                        )}

                        <div className="d-flex flex-wrap align-items-center gap-2 mt-1">
                            <Button
                                size="sm"
                                variant={deviceSubscribed ? 'outline-danger' : 'primary'}
                                disabled={busy}
                                onClick={() => void handleToggleDevicePush()}
                            >
                                {pushBusy && <Spinner size="sm" className="me-2" />}
                                <i
                                    className={`bi ${deviceSubscribed ? 'bi-bell-slash' : 'bi-bell'} me-1`}
                                />
                                {deviceSubscribed
                                    ? 'Вимкнути на цьому пристрої'
                                    : 'Увімкнути на цьому пристрої'}
                            </Button>

                            {prefs.activePushSubscriptionsCount > 0 && (
                                <Button
                                    size="sm"
                                    variant="outline-secondary"
                                    disabled={busy || testPushMutation.isPending}
                                    onClick={() => testPushMutation.mutate()}
                                >
                                    {testPushMutation.isPending && (
                                        <Spinner size="sm" className="me-1" />
                                    )}
                                    Надіслати тестовий push
                                </Button>
                            )}

                            <span className="small text-muted">
                                Підключених браузерів/пристроїв:{' '}
                                <strong>{prefs.activePushSubscriptionsCount}</strong>
                            </span>
                        </div>
                    </div>
                )}
            </div>

            <hr className="my-0" />

            {/* 3. Email-сповіщення */}
            <div>
                <h6 className="fw-semibold mb-1">
                    <i className="bi bi-envelope-paper text-primary me-2" />
                    Сповіщення на електронну пошту (Email)
                </h6>
                <p className="small text-muted mb-3">
                    Email-сповіщення для ключових подій кампаній та для повідомлень у чатах
                    налаштовуються незалежно.
                </p>

                <div className="mb-3 pb-3 border-bottom">
                    <Form.Check
                        type="switch"
                        id="notif-system-events-email"
                        checked={prefs.systemEventsEmailEnabled}
                        disabled={busy}
                        onChange={(e) =>
                            updateMutation.mutate({
                                systemEventsEmailEnabled: e.target.checked,
                            })
                        }
                        label={
                            <span>
                                <span className="fw-medium">
                                    Ключові події кампаній та заявок на керівництво
                                </span>
                                <span className="d-block small text-muted">
                                    Нові заявки на керівництво, рішення керівників, автоматичне
                                    скасування заявки через квоту, призначення або зняття роботи та
                                    фінальні результати захисту.
                                </span>
                            </span>
                        }
                    />
                </div>

                <Form.Group className="mb-3">
                    <Form.Label className="small fw-medium">
                        Режим Email-сповіщень для чатів
                    </Form.Label>
                    <p className="small text-muted mb-2">
                        При появі першого непрочитаного повідомлення в чаті система надсилає один
                        лист (після короткої затримки, якщо чат не відкрито). Подальші повідомлення
                        не дублюються окремими листами до моменту прочитання, а за потреби
                        надсилається зведений дайджест-нагадування.
                    </p>
                    <div className="d-flex flex-column gap-2">
                        {(
                            [
                                {
                                    value: 'instant_and_digest' as ChatEmailMode,
                                    title: 'Перше непрочитане + періодичний дайджест',
                                    desc: 'Один лист після першого непрочитаного повідомлення в чаті, без повторних листів до прочитання, плюс періодичний дайджест.',
                                },
                                {
                                    value: 'digest_only' as ChatEmailMode,
                                    title: 'Лише періодичний дайджест',
                                    desc: 'Без миттєвих листів — лише зведене нагадування про всі непрочитані чати.',
                                },
                                {
                                    value: 'off' as ChatEmailMode,
                                    title: 'Вимкнено',
                                    desc: 'Не надсилати листи про нові повідомлення в чатах.',
                                },
                            ] as const
                        ).map((opt) => (
                            <Form.Check
                                key={opt.value}
                                type="radio"
                                name="chat-email-mode"
                                id={`email-mode-${opt.value}`}
                                checked={prefs.emailMode === opt.value}
                                disabled={busy}
                                onChange={() =>
                                    updateMutation.mutate({ emailMode: opt.value })
                                }
                                label={
                                    <span>
                                        <span className="fw-medium">{opt.title}</span>
                                        <span className="d-block small text-muted">
                                            {opt.desc}
                                        </span>
                                    </span>
                                }
                            />
                        ))}
                    </div>
                </Form.Group>

                {prefs.emailMode !== 'off' && (
                    <Row className="g-3">
                        {prefs.emailMode === 'instant_and_digest' && (
                            <Col sm={6}>
                                <Form.Group>
                                    <Form.Label className="small fw-medium">
                                        Затримка перед першим листом
                                    </Form.Label>
                                    <Form.Select
                                        size="sm"
                                        value={prefs.emailInstantDelayMinutes}
                                        disabled={busy}
                                        onChange={(e) =>
                                            updateMutation.mutate({
                                                emailInstantDelayMinutes: Number(e.target.value),
                                            })
                                        }
                                    >
                                        {INSTANT_DELAY_OPTIONS.map((opt) => (
                                            <option key={opt.value} value={opt.value}>
                                                {opt.label}
                                            </option>
                                        ))}
                                    </Form.Select>
                                    <Form.Text className="text-muted">
                                        Якщо ви прочитаєте повідомлення за цей час — лист не
                                        надсилатиметься.
                                    </Form.Text>
                                </Form.Group>
                            </Col>
                        )}
                        <Col sm={prefs.emailMode === 'instant_and_digest' ? 6 : 12}>
                            <Form.Group>
                                <Form.Label className="small fw-medium">
                                    Інтервал нагадувань (дайджест)
                                </Form.Label>
                                <Form.Select
                                    size="sm"
                                    value={prefs.emailDigestIntervalHours}
                                    disabled={busy}
                                    onChange={(e) =>
                                        updateMutation.mutate({
                                            emailDigestIntervalHours: Number(e.target.value),
                                        })
                                    }
                                >
                                    {DIGEST_INTERVAL_OPTIONS.map((opt) => (
                                        <option key={opt.value} value={opt.value}>
                                            {opt.label}
                                        </option>
                                    ))}
                                </Form.Select>
                            </Form.Group>
                        </Col>
                    </Row>
                )}
            </div>

            <hr className="my-0" />

            {/* 4. Тихі години */}
            <div>
                <h6 className="fw-semibold mb-1">
                    <i className="bi bi-moon-stars text-primary me-2" />
                    Тихі години (за київським часом)
                </h6>
                <p className="small text-muted mb-2">
                    У зазначений проміжок Web Push та Email-сповіщення ставляться на паузу.
                </p>
                <Form.Check
                    type="switch"
                    id="notif-quiet-hours"
                    label="Увімкнути тихі години"
                    checked={prefs.quietHoursEnabled}
                    disabled={busy}
                    className="mb-2"
                    onChange={(e) =>
                        updateMutation.mutate({ quietHoursEnabled: e.target.checked })
                    }
                />
                {prefs.quietHoursEnabled && (
                    <Row className="g-2 align-items-center" style={{ maxWidth: 360 }}>
                        <Col xs={6}>
                            <Form.Label className="small text-muted mb-1">Початок</Form.Label>
                            <Form.Select
                                size="sm"
                                value={prefs.quietHoursStart}
                                disabled={busy}
                                onChange={(e) =>
                                    updateMutation.mutate({
                                        quietHoursStart: Number(e.target.value),
                                    })
                                }
                            >
                                {HOURS.map((h) => (
                                    <option key={h.value} value={h.value}>
                                        {h.label}
                                    </option>
                                ))}
                            </Form.Select>
                        </Col>
                        <Col xs={6}>
                            <Form.Label className="small text-muted mb-1">Завершення</Form.Label>
                            <Form.Select
                                size="sm"
                                value={prefs.quietHoursEnd}
                                disabled={busy}
                                onChange={(e) =>
                                    updateMutation.mutate({
                                        quietHoursEnd: Number(e.target.value),
                                    })
                                }
                            >
                                {HOURS.map((h) => (
                                    <option key={h.value} value={h.value}>
                                        {h.label}
                                    </option>
                                ))}
                            </Form.Select>
                        </Col>
                    </Row>
                )}
            </div>
        </div>
    );
}
