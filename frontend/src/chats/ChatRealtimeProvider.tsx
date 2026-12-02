import {
    useCallback,
    useEffect,
    useMemo,
    useRef,
    useState,
    type ReactNode,
} from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import Toast from 'react-bootstrap/Toast';
import ToastContainer from 'react-bootstrap/ToastContainer';
import { io, type Socket } from 'socket.io-client';
import { CAMPAIGNS_KEY, campaignWorkspaceKey } from '../api/campaigns';
import {
    CHAT_PREFS_KEY,
    CHATS_LIST_KEY,
    CHATS_UNREAD_KEY,
    chatRoomDetailKey,
    fetchChatUnreadSummary,
    fetchNotificationPreferences,
    markChatAsRead,
    sendChatMessageRest,
    type ChatMessageItem,
    type ChatRoomsListResponse,
    type ChatUnreadSummaryResponse,
} from '../api/chats';
import {
    NOTIFICATIONS_LIST_KEY,
    NOTIFICATIONS_UNREAD_KEY,
    fetchNotificationsUnreadCount,
    markNotificationRead,
    type SystemNotificationsListResponse,
    type SystemNotificationUnreadCountResponse,
} from '../api/notifications';
import { refreshAccessToken } from '../api/client';
import { useAuth } from '../auth/useAuth';
import { APP_NAME } from '../config';
import { playSoftNotificationSound } from '../utils/webPush';
import {
    ChatRealtimeContext,
    type ChatSocketNewMessagePayload,
    type ChatSocketPresencePayload,
    type ChatSocketReadPayload,
    type ChatSocketRoomUpdatedPayload,
    type ChatSocketTypingPayload,
    type SystemSocketNotificationPayload,
    type SystemSocketNotificationReadPayload,
} from './ChatRealtimeContext';

type IncomingToast =
    | {
          kind: 'chat';
          id: string;
          roomId: number;
          roomTitle: string;
          senderName: string;
          preview: string;
          createdAt: string;
      }
    | {
          kind: 'system';
          id: string;
          notificationId: number;
          title: string;
          preview: string;
          actionUrl: string | null;
          createdAt: string;
      };

function truncateText(text: string, maxLen = 130): string {
    const normalized = text.replace(/\s+/g, ' ').trim();
    if (normalized.length <= maxLen) return normalized;
    return `${normalized.slice(0, maxLen - 1).trimEnd()}…`;
}

export function ChatRealtimeProvider({ children }: { children: ReactNode }) {
    const { user } = useAuth();
    const queryClient = useQueryClient();
    const navigate = useNavigate();

    const socketRef = useRef<Socket | null>(null);
    const focusedRoomIdRef = useRef<number | null>(null);
    const focusedRoomAtBottomRef = useRef(true);
    const refreshingSocketRef = useRef(false);
    const authRetryCountRef = useRef(0);
    const [isConnected, setIsConnected] = useState(false);
    const [toasts, setToasts] = useState<IncomingToast[]>([]);

    const newMessageListenersRef = useRef(
        new Set<(payload: ChatSocketNewMessagePayload) => void>(),
    );
    const readListenersRef = useRef(new Set<(payload: ChatSocketReadPayload) => void>());
    const typingListenersRef = useRef(new Set<(payload: ChatSocketTypingPayload) => void>());
    const roomUpdatedListenersRef = useRef(
        new Set<(payload: ChatSocketRoomUpdatedPayload) => void>(),
    );
    const presenceListenersRef = useRef(
        new Set<(payload: ChatSocketPresencePayload) => void>(),
    );

    const { data: unreadSummary } = useQuery({
        queryKey: CHATS_UNREAD_KEY,
        queryFn: fetchChatUnreadSummary,
        enabled: Boolean(user),
        staleTime: 30_000,
    });

    const { data: systemUnreadSummary } = useQuery({
        queryKey: NOTIFICATIONS_UNREAD_KEY,
        queryFn: fetchNotificationsUnreadCount,
        enabled: Boolean(user),
        staleTime: 30_000,
    });

    const { data: notifPrefs } = useQuery({
        queryKey: CHAT_PREFS_KEY,
        queryFn: fetchNotificationPreferences,
        enabled: Boolean(user),
        staleTime: 5 * 60_000,
    });

    const prefsRef = useRef(notifPrefs);
    useEffect(() => {
        prefsRef.current = notifPrefs;
    }, [notifPrefs]);

    const userIdRef = useRef<number | null>(user?.id ?? null);
    useEffect(() => {
        userIdRef.current = user?.id ?? null;
    }, [user?.id]);

    const totalUnread = user ? (unreadSummary?.totalUnread ?? 0) : 0;
    const systemUnreadCount = user ? (systemUnreadSummary?.unreadCount ?? 0) : 0;
    const combinedUnread = totalUnread + systemUnreadCount;

    // Оновлюємо заголовок вкладки браузера при наявності непрочитаних повідомлень або системних сповіщень
    useEffect(() => {
        const baseTitle = document.title.replace(/^\(\d+\+?\)\s*/, '') || APP_NAME;
        if (combinedUnread > 0) {
            const label = combinedUnread > 99 ? '99+' : String(combinedUnread);
            document.title = `(${label}) ${baseTitle}`;
        } else {
            document.title = baseTitle;
        }
    }, [combinedUnread]);

    // Підключення Socket.IO при автентифікації
    useEffect(() => {
        if (!user) {
            socketRef.current?.disconnect();
            socketRef.current = null;
            return;
        }

        authRetryCountRef.current = 0;

        const socket = io('/chats', {
            withCredentials: true,
            transports: ['websocket', 'polling'],
            reconnection: true,
            reconnectionDelay: 1200,
            reconnectionDelayMax: 8000,
        });

        socketRef.current = socket;

        socket.on('connect', () => {
            authRetryCountRef.current = 0;
            setIsConnected(true);
            if (focusedRoomIdRef.current !== null) {
                socket.emit('chat:focus', {
                    roomId:
                        document.visibilityState === 'visible' ? focusedRoomIdRef.current : null,
                });
            }
            void queryClient.invalidateQueries({ queryKey: CHATS_UNREAD_KEY });
            void queryClient.invalidateQueries({ queryKey: CHATS_LIST_KEY });
            void queryClient.invalidateQueries({ queryKey: NOTIFICATIONS_UNREAD_KEY });
            void queryClient.invalidateQueries({ queryKey: NOTIFICATIONS_LIST_KEY });
        });

        socket.on('disconnect', () => {
            setIsConnected(false);
        });

        // Якщо access_token протух — оновлюємо сесію через /auth/refresh і перепідключаємо WebSocket
        socket.on('connect_error', (err) => {
            setIsConnected(false);
            if (
                err.message === 'UNAUTHORIZED' &&
                !refreshingSocketRef.current &&
                authRetryCountRef.current < 2
            ) {
                refreshingSocketRef.current = true;
                authRetryCountRef.current += 1;
                void refreshAccessToken()
                    .then((refreshed) => {
                        if (refreshed && socketRef.current === socket) {
                            socket.connect();
                        } else if (!refreshed) {
                            socket.disconnect();
                        }
                    })
                    .finally(() => {
                        refreshingSocketRef.current = false;
                    });
            }
        });

        socket.on('chat:message', (payload: ChatSocketNewMessagePayload) => {
            const currentUserId = userIdRef.current;
            const isOwn = payload.message.sender.id === currentUserId;
            const isPageVisible = document.visibilityState === 'visible';
            const isRoomFocused =
                focusedRoomIdRef.current === payload.roomId && isPageVisible;
            // Повідомлення буде автоматично прочитане лише якщо кімната відкрита і прокручена до низу
            const isRoomAutoReading = isRoomFocused && focusedRoomAtBottomRef.current;
            const shouldIncrementUnread = !isOwn && !isRoomAutoReading;

            // Оновлюємо кеш списку кімнат, якщо він уже завантажений
            queryClient.setQueryData<ChatRoomsListResponse>(CHATS_LIST_KEY, (prev) => {
                if (!prev) return prev;
                const idx = prev.rooms.findIndex((r) => r.id === payload.roomId);
                if (idx === -1) {
                    void queryClient.invalidateQueries({ queryKey: CHATS_LIST_KEY });
                    return prev;
                }

                const target = prev.rooms[idx];
                const updatedRoom = {
                    ...target,
                    lastMessageAt: payload.message.createdAt,
                    lastMessage: {
                        id: payload.message.id,
                        content: payload.message.content,
                        createdAt: payload.message.createdAt,
                        senderId: payload.message.sender.id,
                        senderName: `${payload.message.sender.firstName} ${payload.message.sender.lastName}`.trim(),
                    },
                    unreadCount: shouldIncrementUnread
                        ? target.unreadCount + 1
                        : target.unreadCount,
                };

                const nextRooms = [
                    updatedRoom,
                    ...prev.rooms.filter((r) => r.id !== payload.roomId),
                ];
                return {
                    rooms: nextRooms,
                    totalUnread: nextRooms.reduce((sum, r) => sum + r.unreadCount, 0),
                };
            });

            if (shouldIncrementUnread) {
                queryClient.setQueryData<ChatUnreadSummaryResponse>(CHATS_UNREAD_KEY, (prev) => ({
                    totalUnread: (prev?.totalUnread ?? 0) + 1,
                }));
            }

            if (!isOwn && !isRoomFocused) {
                // Використовуємо серверний прапорець isMuted із WS-події (працює навіть до першого відкриття /chats)
                const cachedRooms = queryClient.getQueryData<ChatRoomsListResponse>(CHATS_LIST_KEY);
                const cachedRoom = cachedRooms?.rooms.find((r) => r.id === payload.roomId);
                const isRoomMuted = payload.isMuted ?? cachedRoom?.isMuted ?? false;

                if (!isRoomMuted) {
                    const prefs = prefsRef.current;
                    const toastsEnabled = prefs?.inAppToastsEnabled ?? true;
                    const soundEnabled = prefs?.soundEnabled ?? false;
                    const hasActiveWebPush = Boolean(
                        prefs?.webPushEnabled && prefs.activePushSubscriptionsCount > 0,
                    );

                    if (toastsEnabled && isPageVisible) {
                        const senderName =
                            `${payload.message.sender.firstName} ${payload.message.sender.lastName}`.trim();
                        const toastItem: IncomingToast = {
                            kind: 'chat',
                            id: `chat-${payload.roomId}-${payload.message.id}`,
                            roomId: payload.roomId,
                            roomTitle: payload.roomTitle,
                            senderName,
                            preview: truncateText(payload.message.content, 110),
                            createdAt: payload.message.createdAt,
                        };
                        setToasts((prev) => [toastItem, ...prev].slice(0, 3));
                    }

                    if (soundEnabled && (isPageVisible || !hasActiveWebPush)) {
                        playSoftNotificationSound();
                    }
                }
            }

            for (const listener of newMessageListenersRef.current) {
                listener(payload);
            }
        });

        socket.on('chat:read', (payload: ChatSocketReadPayload) => {
            void queryClient.invalidateQueries({ queryKey: CHATS_UNREAD_KEY });
            void queryClient.invalidateQueries({ queryKey: CHATS_LIST_KEY });
            for (const listener of readListenersRef.current) {
                listener(payload);
            }
        });

        socket.on('chat:typing', (payload: ChatSocketTypingPayload) => {
            for (const listener of typingListenersRef.current) {
                listener(payload);
            }
        });

        socket.on('chat:room_updated', (payload: ChatSocketRoomUpdatedPayload) => {
            void queryClient.invalidateQueries({ queryKey: CHATS_LIST_KEY });
            void queryClient.invalidateQueries({ queryKey: chatRoomDetailKey(payload.roomId) });
            void queryClient.invalidateQueries({ queryKey: CHATS_UNREAD_KEY });
            for (const listener of roomUpdatedListenersRef.current) {
                listener(payload);
            }
        });

        socket.on('chat:presence', (payload: ChatSocketPresencePayload) => {
            for (const listener of presenceListenersRef.current) {
                listener(payload);
            }
        });

        socket.on('system:notification', (payload: SystemSocketNotificationPayload) => {
            const { notification, showToast } = payload;

            queryClient.setQueryData<SystemNotificationUnreadCountResponse>(
                NOTIFICATIONS_UNREAD_KEY,
                (prev) => ({
                    unreadCount: (prev?.unreadCount ?? 0) + 1,
                }),
            );

            queryClient.setQueryData<SystemNotificationsListResponse>(
                NOTIFICATIONS_LIST_KEY,
                (prev) => {
                    if (!prev) return prev;
                    const deduped = prev.items.filter((item) => item.id !== notification.id);
                    return {
                        ...prev,
                        items: [notification, ...deduped],
                        unreadCount: prev.unreadCount + 1,
                    };
                },
            );

            // Оновлюємо кеш кампаній, щоб відкритий робочий простір одразу відобразив зміни
            void queryClient.invalidateQueries({ queryKey: CAMPAIGNS_KEY });
            if (notification.campaignId !== null) {
                void queryClient.invalidateQueries({
                    queryKey: campaignWorkspaceKey(notification.campaignId),
                });
            }

            if (showToast) {
                const isPageVisible = document.visibilityState === 'visible';
                const prefs = prefsRef.current;
                const toastsEnabled = prefs?.inAppToastsEnabled ?? true;
                const soundEnabled = prefs?.soundEnabled ?? false;
                const hasActiveWebPush = Boolean(
                    prefs?.webPushEnabled && prefs.activePushSubscriptionsCount > 0,
                );

                if (toastsEnabled && isPageVisible) {
                    const toastItem: IncomingToast = {
                        kind: 'system',
                        id: `sys-${notification.id}`,
                        notificationId: notification.id,
                        title: notification.title,
                        preview: truncateText(notification.body, 140),
                        actionUrl: notification.actionUrl,
                        createdAt: notification.createdAt,
                    };
                    setToasts((prev) => [toastItem, ...prev].slice(0, 3));
                }

                if (soundEnabled && (isPageVisible || !hasActiveWebPush)) {
                    playSoftNotificationSound();
                }
            }
        });

        socket.on('system:notification_read', (payload: SystemSocketNotificationReadPayload) => {
            queryClient.setQueryData<SystemNotificationUnreadCountResponse>(
                NOTIFICATIONS_UNREAD_KEY,
                { unreadCount: payload.unreadCount },
            );

            queryClient.setQueryData<SystemNotificationsListResponse>(
                NOTIFICATIONS_LIST_KEY,
                (prev) => {
                    if (!prev) return prev;
                    const nowIso = new Date().toISOString();
                    return {
                        ...prev,
                        unreadCount: payload.unreadCount,
                        items: prev.items.map((item) => {
                            if (
                                payload.notificationId === null ||
                                item.id === payload.notificationId
                            ) {
                                return item.isRead
                                    ? item
                                    : { ...item, isRead: true, readAt: nowIso };
                            }
                            return item;
                        }),
                    };
                },
            );
        });

        return () => {
            socket.disconnect();
            if (socketRef.current === socket) {
                socketRef.current = null;
            }
            setIsConnected(false);
        };
    }, [user, queryClient]);

    // Якщо користувач переключив вкладку браузера — синхронізуємо фокус кімнати із сервером
    useEffect(() => {
        const handleVisibility = () => {
            const socket = socketRef.current;
            if (!socket || !socket.connected) return;
            const effectiveRoomId =
                document.visibilityState === 'visible' ? focusedRoomIdRef.current : null;
            socket.emit('chat:focus', { roomId: effectiveRoomId });
        };

        document.addEventListener('visibilitychange', handleVisibility);
        return () => document.removeEventListener('visibilitychange', handleVisibility);
    }, []);

    const setFocusedRoomId = useCallback((roomId: number | null) => {
        focusedRoomIdRef.current = roomId;
        focusedRoomAtBottomRef.current = true;
        const socket = socketRef.current;
        if (socket && socket.connected) {
            socket.emit('chat:focus', {
                roomId: document.visibilityState === 'visible' ? roomId : null,
            });
        }
        if (roomId !== null) {
            setToasts((prev) =>
                prev.filter((t) => !(t.kind === 'chat' && t.roomId === roomId)),
            );
        }
    }, []);

    const setFocusedRoomAtBottom = useCallback((atBottom: boolean) => {
        focusedRoomAtBottomRef.current = atBottom;
    }, []);

    const sendMessage = useCallback(
        async (
            roomId: number,
            content: string,
            clientMessageId: string,
        ): Promise<ChatMessageItem> => {
            const socket = socketRef.current;
            if (socket && socket.connected) {
                return new Promise<ChatMessageItem>((resolve, reject) => {
                    const timer = window.setTimeout(() => {
                        void sendChatMessageRest(roomId, { content, clientMessageId })
                            .then(resolve)
                            .catch(reject);
                    }, 5000);

                    socket.emit(
                        'chat:send',
                        { roomId, content, clientMessageId },
                        (ack?: { ok: boolean; message?: ChatMessageItem; error?: string }) => {
                            window.clearTimeout(timer);
                            if (ack?.ok && ack.message) {
                                resolve(ack.message);
                            } else {
                                reject(
                                    new Error(
                                        ack?.error || 'Не вдалося надіслати повідомлення',
                                    ),
                                );
                            }
                        },
                    );
                });
            }

            return sendChatMessageRest(roomId, { content, clientMessageId });
        },
        [],
    );

    const emitRead = useCallback((roomId: number, messageId: number) => {
        const socket = socketRef.current;
        if (socket && socket.connected) {
            socket.emit('chat:read', { roomId, messageId });
        } else {
            void markChatAsRead(roomId, messageId).catch(() => {});
        }
    }, []);

    const emitTyping = useCallback((roomId: number, isTyping: boolean) => {
        const socket = socketRef.current;
        if (socket && socket.connected) {
            socket.emit('chat:typing', { roomId, isTyping });
        }
    }, []);

    const subscribeNewMessage = useCallback(
        (listener: (payload: ChatSocketNewMessagePayload) => void) => {
            newMessageListenersRef.current.add(listener);
            return () => {
                newMessageListenersRef.current.delete(listener);
            };
        },
        [],
    );

    const subscribeReadSync = useCallback(
        (listener: (payload: ChatSocketReadPayload) => void) => {
            readListenersRef.current.add(listener);
            return () => {
                readListenersRef.current.delete(listener);
            };
        },
        [],
    );

    const subscribeTyping = useCallback(
        (listener: (payload: ChatSocketTypingPayload) => void) => {
            typingListenersRef.current.add(listener);
            return () => {
                typingListenersRef.current.delete(listener);
            };
        },
        [],
    );

    const subscribeRoomUpdated = useCallback(
        (listener: (payload: ChatSocketRoomUpdatedPayload) => void) => {
            roomUpdatedListenersRef.current.add(listener);
            return () => {
                roomUpdatedListenersRef.current.delete(listener);
            };
        },
        [],
    );

    const subscribePresence = useCallback(
        (listener: (payload: ChatSocketPresencePayload) => void) => {
            presenceListenersRef.current.add(listener);
            return () => {
                presenceListenersRef.current.delete(listener);
            };
        },
        [],
    );

    const value = useMemo(
        () => ({
            isConnected,
            totalUnread,
            systemUnreadCount,
            setFocusedRoomId,
            setFocusedRoomAtBottom,
            sendMessage,
            emitRead,
            emitTyping,
            subscribeNewMessage,
            subscribeReadSync,
            subscribeTyping,
            subscribeRoomUpdated,
            subscribePresence,
        }),
        [
            isConnected,
            totalUnread,
            systemUnreadCount,
            setFocusedRoomId,
            setFocusedRoomAtBottom,
            sendMessage,
            emitRead,
            emitTyping,
            subscribeNewMessage,
            subscribeReadSync,
            subscribeTyping,
            subscribeRoomUpdated,
            subscribePresence,
        ],
    );

    return (
        <ChatRealtimeContext.Provider value={value}>
            {children}

            {user && toasts.length > 0 && (
                <ToastContainer
                    position="bottom-end"
                    className="p-3"
                    style={{ position: 'fixed', zIndex: 1080 }}
                >
                    {toasts.map((toast) => (
                        <Toast
                            key={toast.id}
                            autohide
                            delay={6500}
                            onClose={() =>
                                setToasts((prev) => prev.filter((item) => item.id !== toast.id))
                            }
                            className="shadow border-0"
                        >
                            <Toast.Header closeButton>
                                <i
                                    className={
                                        toast.kind === 'chat'
                                            ? 'bi bi-chat-dots-fill text-primary me-2'
                                            : 'bi bi-bell-fill text-primary me-2'
                                    }
                                />
                                <strong className="me-auto text-truncate" style={{ maxWidth: 210 }}>
                                    {toast.kind === 'chat' ? toast.roomTitle : toast.title}
                                </strong>
                                <small className="text-muted">щойно</small>
                            </Toast.Header>
                            <Toast.Body
                                role="button"
                                className="chat-toast-body"
                                onClick={() => {
                                    setToasts((prev) =>
                                        prev.filter((item) => item.id !== toast.id),
                                    );
                                    if (toast.kind === 'chat') {
                                        void navigate(`/chats/${toast.roomId}`);
                                    } else {
                                        void markNotificationRead(toast.notificationId).catch(
                                            () => {},
                                        );
                                        if (toast.actionUrl) {
                                            void navigate(toast.actionUrl);
                                        }
                                    }
                                }}
                            >
                                {toast.kind === 'chat' && (
                                    <div className="small fw-semibold text-body mb-1">
                                        {toast.senderName}
                                    </div>
                                )}
                                <div className="small text-muted text-break">{toast.preview}</div>
                            </Toast.Body>
                        </Toast>
                    ))}
                </ToastContainer>
            )}
        </ChatRealtimeContext.Provider>
    );
}
