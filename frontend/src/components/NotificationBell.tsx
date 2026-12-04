import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate } from 'react-router-dom';
import Badge from 'react-bootstrap/Badge';
import Button from 'react-bootstrap/Button';
import Dropdown from 'react-bootstrap/Dropdown';
import Spinner from 'react-bootstrap/Spinner';
import {
    NOTIFICATIONS_LIST_KEY,
    NOTIFICATIONS_UNREAD_KEY,
    fetchNotifications,
    markAllNotificationsRead,
    markNotificationRead,
    type SystemNotificationItem,
    type SystemNotificationsListResponse,
    type SystemNotificationType,
    type SystemNotificationUnreadCountResponse,
} from '../api/notifications';
import { useChatRealtime } from '../chats/ChatRealtimeContext';

interface NotificationBellProps {
    onNavigate?: () => void;
}

const TYPE_VISUALS: Record<
    SystemNotificationType,
    { icon: string; toneClass: string }
> = {
    supervision_request_received: {
        icon: 'bi-inbox-fill',
        toneClass: 'text-primary bg-primary-subtle',
    },
    supervision_request_accepted: {
        icon: 'bi-check-circle-fill',
        toneClass: 'text-success bg-success-subtle',
    },
    supervision_request_rejected: {
        icon: 'bi-x-circle-fill',
        toneClass: 'text-danger bg-danger-subtle',
    },
    supervision_request_expired: {
        icon: 'bi-clock-history',
        toneClass: 'text-warning bg-warning-subtle',
    },
    supervision_request_withdrawn: {
        icon: 'bi-arrow-return-left',
        toneClass: 'text-secondary bg-secondary-subtle',
    },
    thesis_assigned: {
        icon: 'bi-mortarboard-fill',
        toneClass: 'text-success bg-success-subtle',
    },
    thesis_unassigned: {
        icon: 'bi-person-dash-fill',
        toneClass: 'text-warning bg-warning-subtle',
    },
    thesis_status_updated: {
        icon: 'bi-journal-check',
        toneClass: 'text-info bg-info-subtle',
    },
    campaign_student_override: {
        icon: 'bi-person-check-fill',
        toneClass: 'text-primary bg-primary-subtle',
    },
    campaign_supervisor_updated: {
        icon: 'bi-sliders',
        toneClass: 'text-secondary bg-secondary-subtle',
    },
    campaign_status_changed: {
        icon: 'bi-flag-fill',
        toneClass: 'text-info bg-info-subtle',
    },
    topic_submitted: {
        icon: 'bi-file-earmark-text-fill',
        toneClass: 'text-primary bg-primary-subtle',
    },
    topic_approved: {
        icon: 'bi-patch-check-fill',
        toneClass: 'text-success bg-success-subtle',
    },
    topic_rejected: {
        icon: 'bi-pencil-square',
        toneClass: 'text-warning bg-warning-subtle',
    },
    deadline_created: {
        icon: 'bi-calendar-plus-fill',
        toneClass: 'text-primary bg-primary-subtle',
    },
    deadline_submitted: {
        icon: 'bi-clipboard-check-fill',
        toneClass: 'text-info bg-info-subtle',
    },
    deadline_reviewed: {
        icon: 'bi-check2-circle',
        toneClass: 'text-success bg-success-subtle',
    },
    deadline_reminder: {
        icon: 'bi-alarm-fill',
        toneClass: 'text-danger bg-danger-subtle',
    },
    defense_graded: {
        icon: 'bi-award-fill',
        toneClass: 'text-success bg-success-subtle',
    },
    supervisor_review_reminder: {
        icon: 'bi-star-fill',
        toneClass: 'text-warning bg-warning-subtle',
    },
};

const TIME_FORMAT = new Intl.DateTimeFormat('uk-UA', {
    hour: '2-digit',
    minute: '2-digit',
});

const DATE_TIME_FORMAT = new Intl.DateTimeFormat('uk-UA', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
});

function formatRelativeTime(iso: string): string {
    const date = new Date(iso);
    const diffMs = Date.now() - date.getTime();
    if (Number.isNaN(diffMs)) return '';

    const diffMin = Math.floor(diffMs / 60_000);
    if (diffMin < 1) return 'щойно';
    if (diffMin < 60) return `${diffMin} хв тому`;

    const diffHours = Math.floor(diffMin / 60);
    if (diffHours < 24) return `${diffHours} год тому`;

    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    if (
        date.getDate() === yesterday.getDate() &&
        date.getMonth() === yesterday.getMonth() &&
        date.getFullYear() === yesterday.getFullYear()
    ) {
        return `вчора о ${TIME_FORMAT.format(date)}`;
    }

    return DATE_TIME_FORMAT.format(date);
}

export default function NotificationBell({ onNavigate }: NotificationBellProps) {
    const navigate = useNavigate();
    const queryClient = useQueryClient();
    const { systemUnreadCount } = useChatRealtime();

    const [isOpen, setIsOpen] = useState(false);
    const [unreadOnly, setUnreadOnly] = useState(false);
    const [olderItems, setOlderItems] = useState<SystemNotificationItem[]>([]);
    const [hasMoreOlder, setHasMoreOlder] = useState<boolean | null>(null);
    const [loadingMore, setLoadingMore] = useState(false);

    const { data, isPending, isError, refetch } = useQuery({
        queryKey: NOTIFICATIONS_LIST_KEY,
        queryFn: () => fetchNotifications({ limit: 20 }),
        enabled: isOpen,
        staleTime: 15_000,
    });

    const markOneMutation = useMutation({
        mutationFn: (notificationId: number) => markNotificationRead(notificationId),
        onSuccess: (res) => {
            queryClient.setQueryData<SystemNotificationUnreadCountResponse>(
                NOTIFICATIONS_UNREAD_KEY,
                { unreadCount: res.unreadCount },
            );
            queryClient.setQueryData<SystemNotificationsListResponse>(
                NOTIFICATIONS_LIST_KEY,
                (prev) => {
                    if (!prev) return prev;
                    return {
                        ...prev,
                        unreadCount: res.unreadCount,
                        items: prev.items.map((item) =>
                            item.id === res.notification.id ? res.notification : item,
                        ),
                    };
                },
            );
            setOlderItems((prev) =>
                prev.map((item) =>
                    item.id === res.notification.id ? res.notification : item,
                ),
            );
        },
    });

    const markAllMutation = useMutation({
        mutationFn: markAllNotificationsRead,
        onSuccess: () => {
            const nowIso = new Date().toISOString();
            queryClient.setQueryData<SystemNotificationUnreadCountResponse>(
                NOTIFICATIONS_UNREAD_KEY,
                { unreadCount: 0 },
            );
            queryClient.setQueryData<SystemNotificationsListResponse>(
                NOTIFICATIONS_LIST_KEY,
                (prev) => {
                    if (!prev) return prev;
                    return {
                        ...prev,
                        unreadCount: 0,
                        items: prev.items.map((item) =>
                            item.isRead ? item : { ...item, isRead: true, readAt: nowIso },
                        ),
                    };
                },
            );
            setOlderItems((prev) =>
                prev.map((item) =>
                    item.isRead ? item : { ...item, isRead: true, readAt: nowIso },
                ),
            );
        },
    });

    const allItems = useMemo(() => {
        const primary = data?.items ?? [];
        if (olderItems.length === 0) return primary;
        const seen = new Set(primary.map((item) => item.id));
        const merged = [...primary];
        for (const item of olderItems) {
            if (!seen.has(item.id)) {
                seen.add(item.id);
                merged.push(item);
            }
        }
        return merged;
    }, [data?.items, olderItems]);

    const visibleItems = useMemo(
        () => (unreadOnly ? allItems.filter((item) => !item.isRead) : allItems),
        [allItems, unreadOnly],
    );

    const canLoadMore = hasMoreOlder ?? data?.hasMore ?? false;

    const handleToggle = (nextShow: boolean) => {
        setIsOpen(nextShow);
        if (!nextShow) {
            setOlderItems([]);
            setHasMoreOlder(null);
        }
    };

    const handleLoadMore = async () => {
        if (loadingMore || allItems.length === 0) return;
        const lastId = allItems[allItems.length - 1].id;
        setLoadingMore(true);
        try {
            const page = await fetchNotifications({ limit: 20, beforeId: lastId });
            setOlderItems((prev) => [...prev, ...page.items]);
            setHasMoreOlder(page.hasMore);
        } finally {
            setLoadingMore(false);
        }
    };

    const handleSelectItem = (item: SystemNotificationItem) => {
        if (!item.isRead) {
            markOneMutation.mutate(item.id);
        }
        setIsOpen(false);
        onNavigate?.();
        if (item.actionUrl) {
            void navigate(item.actionUrl);
        }
    };

    return (
        <Dropdown
            align="end"
            show={isOpen}
            onToggle={handleToggle}
            className="notification-bell-dropdown"
        >
            <Dropdown.Toggle
                variant="outline-secondary"
                className="notification-bell-toggle position-relative d-inline-flex align-items-center justify-content-center"
                aria-label={
                    systemUnreadCount > 0
                        ? `Сповіщення (непрочитаних: ${systemUnreadCount})`
                        : 'Сповіщення'
                }
                title="Сповіщення"
            >
                <i
                    className={`bi ${systemUnreadCount > 0 ? 'bi-bell-fill' : 'bi-bell'} fs-5`}
                    aria-hidden="true"
                />
                {systemUnreadCount > 0 && (
                    <Badge
                        pill
                        bg="danger"
                        className="notification-bell-badge"
                    >
                        {systemUnreadCount > 99 ? '99+' : systemUnreadCount}
                    </Badge>
                )}
            </Dropdown.Toggle>

            <Dropdown.Menu className="notification-bell-menu p-0 shadow-lg border">
                <div className="d-flex align-items-center justify-content-between gap-2 px-3 py-2 border-bottom bg-body-tertiary rounded-top">
                    <div className="d-flex align-items-center gap-2">
                        <span className="fw-semibold">Сповіщення</span>
                        {systemUnreadCount > 0 && (
                            <Badge pill bg="danger" className="fw-semibold">
                                {systemUnreadCount > 99 ? '99+' : systemUnreadCount}
                            </Badge>
                        )}
                    </div>
                    <div className="d-flex align-items-center gap-1">
                        {systemUnreadCount > 0 && (
                            <Button
                                size="sm"
                                variant="link"
                                className="text-decoration-none px-2 py-0 small"
                                disabled={markAllMutation.isPending}
                                onClick={() => markAllMutation.mutate()}
                            >
                                Прочитати всі
                            </Button>
                        )}
                        <Link
                            to="/profile"
                            onClick={() => {
                                setIsOpen(false);
                                onNavigate?.();
                            }}
                            className="btn btn-sm btn-link text-muted p-1"
                            title="Налаштування сповіщень"
                            aria-label="Налаштування сповіщень"
                        >
                            <i className="bi bi-gear" aria-hidden="true" />
                        </Link>
                    </div>
                </div>

                <div className="d-flex align-items-center gap-1 px-3 py-2 border-bottom">
                    <Button
                        size="sm"
                        variant={!unreadOnly ? 'primary' : 'outline-secondary'}
                        className="py-0 px-2 small"
                        onClick={() => setUnreadOnly(false)}
                    >
                        Усі
                    </Button>
                    <Button
                        size="sm"
                        variant={unreadOnly ? 'primary' : 'outline-secondary'}
                        className="py-0 px-2 small"
                        onClick={() => setUnreadOnly(true)}
                    >
                        Непрочитані
                    </Button>
                </div>

                <div className="notification-bell-list">
                    {isPending ? (
                        <div className="py-4 text-center text-muted small">
                            <Spinner size="sm" className="me-2" />
                            Завантаження…
                        </div>
                    ) : isError ? (
                        <div className="p-3 text-center">
                            <div className="small text-danger mb-2">
                                Не вдалося завантажити сповіщення.
                            </div>
                            <Button
                                size="sm"
                                variant="outline-primary"
                                onClick={() => void refetch()}
                            >
                                Спробувати ще раз
                            </Button>
                        </div>
                    ) : visibleItems.length === 0 ? (
                        <div className="py-4 px-3 text-center text-muted small">
                            <i
                                className="bi bi-bell-slash d-block fs-4 mb-1 opacity-50"
                                aria-hidden="true"
                            />
                            {unreadOnly
                                ? 'Непрочитаних сповіщень немає.'
                                : 'Поки що немає системних сповіщень.'}
                        </div>
                    ) : (
                        <>
                            {visibleItems.map((item) => {
                                const visual = TYPE_VISUALS[item.type] ?? {
                                    icon: 'bi-bell-fill',
                                    toneClass: 'text-secondary bg-secondary-subtle',
                                };
                                return (
                                    <div
                                        key={item.id}
                                        role="button"
                                        tabIndex={0}
                                        onClick={() => handleSelectItem(item)}
                                        onKeyDown={(e) => {
                                            if (e.key === 'Enter' || e.key === ' ') {
                                                e.preventDefault();
                                                handleSelectItem(item);
                                            }
                                        }}
                                        className={`notification-item d-flex align-items-start gap-2 px-3 py-2 border-bottom ${
                                            !item.isRead ? 'is-unread' : ''
                                        }`}
                                    >
                                        <span
                                            className={`notification-icon-wrap rounded-circle d-inline-flex align-items-center justify-content-center flex-shrink-0 ${visual.toneClass}`}
                                            aria-hidden="true"
                                        >
                                            <i className={`bi ${visual.icon}`} />
                                        </span>

                                        <div className="flex-grow-1 min-w-0">
                                            <div className="d-flex align-items-start justify-content-between gap-2">
                                                <div className="small fw-semibold text-body text-break">
                                                    {item.title}
                                                </div>
                                                {!item.isRead && (
                                                    <span
                                                        className="notification-unread-dot mt-1"
                                                        aria-label="Непрочитане"
                                                    />
                                                )}
                                            </div>
                                            <div className="small text-muted text-break mt-1">
                                                {item.body}
                                            </div>
                                            <div className="d-flex align-items-center justify-content-between gap-2 mt-1">
                                                <span className="notification-item-time text-muted">
                                                    {formatRelativeTime(item.createdAt)}
                                                </span>
                                                {!item.isRead && (
                                                    <button
                                                        type="button"
                                                        className="btn btn-link btn-sm p-0 text-decoration-none notification-mark-btn"
                                                        onClick={(e) => {
                                                            e.stopPropagation();
                                                            markOneMutation.mutate(item.id);
                                                        }}
                                                        title="Позначити прочитаним"
                                                    >
                                                        Прочитано
                                                    </button>
                                                )}
                                            </div>
                                        </div>
                                    </div>
                                );
                            })}

                            {canLoadMore && !unreadOnly && (
                                <div className="p-2 text-center">
                                    <Button
                                        size="sm"
                                        variant="outline-secondary"
                                        className="w-100"
                                        disabled={loadingMore}
                                        onClick={() => void handleLoadMore()}
                                    >
                                        {loadingMore && (
                                            <Spinner size="sm" className="me-2" />
                                        )}
                                        Завантажити попередні
                                    </Button>
                                </div>
                            )}
                        </>
                    )}
                </div>
            </Dropdown.Menu>
        </Dropdown>
    );
}
