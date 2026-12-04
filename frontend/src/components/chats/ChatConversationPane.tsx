import {
    Fragment,
    memo,
    useCallback,
    useEffect,
    useLayoutEffect,
    useRef,
    useState,
    type KeyboardEvent,
} from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import Alert from 'react-bootstrap/Alert';
import Badge from 'react-bootstrap/Badge';
import Button from 'react-bootstrap/Button';
import Form from 'react-bootstrap/Form';
import Spinner from 'react-bootstrap/Spinner';
import {
    CHATS_LIST_KEY,
    CHATS_UNREAD_KEY,
    chatRoomDetailKey,
    fetchChatMessages,
    fetchChatRoomDetail,
    toggleChatMute,
    type ChatMessageItem,
    type ChatRoomDetailResponse,
    type ChatRoomsListResponse,
} from '../../api/chats';
import { ApiError } from '../../api/client';
import { useAuth } from '../../auth/useAuth';
import { useChatRealtime } from '../../chats/ChatRealtimeContext';
import ChatMessageText from './ChatMessageText';
import ChatParticipantsModal from './ChatParticipantsModal';

interface ChatConversationPaneProps {
    roomId: number;
    showBackButton: boolean;
    onBack: () => void;
}

interface TypingEntry {
    userId: number;
    userName: string;
    expiresAt: number;
}

const MAX_MESSAGE_LENGTH = 4000;

/** Генерує UUID v4 (RFC 4122) із підтримкою середовищ без `crypto.randomUUID`. */
function generateUuidV4(): string {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
        return crypto.randomUUID();
    }
    const bytes = new Uint8Array(16);
    if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
        crypto.getRandomValues(bytes);
    } else {
        for (let i = 0; i < 16; i += 1) {
            bytes[i] = Math.floor(Math.random() * 256);
        }
    }
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function formatDateHeading(iso: string): string {
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return '';

    const now = new Date();
    const sameDay =
        date.getFullYear() === now.getFullYear() &&
        date.getMonth() === now.getMonth() &&
        date.getDate() === now.getDate();
    if (sameDay) return 'Сьогодні';

    const yesterday = new Date(now);
    yesterday.setDate(now.getDate() - 1);
    const isYesterday =
        date.getFullYear() === yesterday.getFullYear() &&
        date.getMonth() === yesterday.getMonth() &&
        date.getDate() === yesterday.getDate();
    if (isYesterday) return 'Вчора';

    return new Intl.DateTimeFormat('uk-UA', {
        day: 'numeric',
        month: 'long',
        year: date.getFullYear() === now.getFullYear() ? undefined : 'numeric',
    }).format(date);
}

function getDateKey(iso: string): string {
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return iso.slice(0, 10);
    return `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
}

function formatMessageTime(iso: string): string {
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return '';
    return date.toLocaleTimeString('uk-UA', { hour: '2-digit', minute: '2-digit' });
}

function mergeMessages(existing: ChatMessageItem[], incoming: ChatMessageItem[]): ChatMessageItem[] {
    const byId = new Map<number, ChatMessageItem>();
    for (const m of existing) byId.set(m.id, m);
    for (const m of incoming) byId.set(m.id, m);
    return Array.from(byId.values()).sort((a, b) => a.id - b.id);
}

interface ChatComposerProps {
    roomId: number;
    canSend: boolean;
    readOnlyReason: string | null;
    onSend: (content: string, clientMessageId: string) => Promise<void>;
    emitTyping: (roomId: number, isTyping: boolean) => void;
}

/**
 * Ізольований компонент введення повідомлень: зміна тексту не перемальовує стрічку повідомлень.
 */
const ChatComposer = memo(function ChatComposer({
    roomId,
    canSend,
    readOnlyReason,
    onSend,
    emitTyping,
}: ChatComposerProps) {
    const [draft, setDraft] = useState('');
    const [sending, setSending] = useState(false);
    const [sendError, setSendError] = useState<string | null>(null);

    const textareaRef = useRef<HTMLTextAreaElement | null>(null);
    const typingStopTimerRef = useRef<number | null>(null);
    const isTypingSentRef = useRef(false);

    useEffect(() => {
        return () => {
            if (isTypingSentRef.current) {
                emitTyping(roomId, false);
                isTypingSentRef.current = false;
            }
            if (typingStopTimerRef.current) {
                window.clearTimeout(typingStopTimerRef.current);
                typingStopTimerRef.current = null;
            }
        };
    }, [roomId, emitTyping]);

    const handleDraftChange = (value: string) => {
        setDraft(value);
        setSendError(null);

        const ta = textareaRef.current;
        if (ta) {
            ta.style.height = 'auto';
            ta.style.height = `${Math.min(ta.scrollHeight, 140)}px`;
        }

        if (!canSend) return;
        const trimmed = value.trim();
        if (trimmed.length > 0) {
            if (!isTypingSentRef.current) {
                isTypingSentRef.current = true;
                emitTyping(roomId, true);
            }
            if (typingStopTimerRef.current) {
                window.clearTimeout(typingStopTimerRef.current);
            }
            typingStopTimerRef.current = window.setTimeout(() => {
                if (isTypingSentRef.current) {
                    isTypingSentRef.current = false;
                    emitTyping(roomId, false);
                }
            }, 2500);
        } else if (isTypingSentRef.current) {
            isTypingSentRef.current = false;
            emitTyping(roomId, false);
        }
    };

    const handleSend = async () => {
        const content = draft.trim();
        if (!content || sending || !canSend) return;

        setSending(true);
        setSendError(null);
        const clientMessageId = generateUuidV4();

        if (isTypingSentRef.current) {
            isTypingSentRef.current = false;
            emitTyping(roomId, false);
        }

        try {
            await onSend(content, clientMessageId);
            setDraft('');
            if (textareaRef.current) {
                textareaRef.current.style.height = 'auto';
            }
        } catch (err) {
            setSendError(
                err instanceof ApiError || err instanceof Error
                    ? err.message
                    : 'Не вдалося надіслати повідомлення.',
            );
        } finally {
            setSending(false);
        }
    };

    const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
        if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            void handleSend();
        }
    };

    return (
        <div className="chat-composer bg-white border-top p-2 p-sm-3 flex-shrink-0">
            {sendError && (
                <Alert
                    variant="danger"
                    dismissible
                    onClose={() => setSendError(null)}
                    className="py-2 mb-2 small"
                >
                    {sendError}
                </Alert>
            )}

            {!canSend ? (
                <Alert
                    variant="secondary"
                    className="mb-0 py-2 small d-flex align-items-center gap-2"
                >
                    <i className="bi bi-lock-fill flex-shrink-0" />
                    <span>
                        {readOnlyReason ??
                            'Цей чат переведено в режим лише для перегляду історії.'}
                    </span>
                </Alert>
            ) : (
                <div className="d-flex align-items-end gap-2">
                    <Form.Control
                        ref={textareaRef}
                        as="textarea"
                        rows={1}
                        maxLength={MAX_MESSAGE_LENGTH}
                        value={draft}
                        disabled={sending}
                        placeholder="Напишіть повідомлення… (Enter — надіслати, Shift+Enter — новий рядок)"
                        aria-label="Текст повідомлення"
                        className="chat-composer-input"
                        onChange={(e) => handleDraftChange(e.target.value)}
                        onKeyDown={handleKeyDown}
                    />
                    <Button
                        variant="primary"
                        disabled={sending || !draft.trim()}
                        onClick={() => void handleSend()}
                        className="flex-shrink-0 px-3"
                        aria-label="Надіслати повідомлення"
                    >
                        {sending ? (
                            <Spinner size="sm" />
                        ) : (
                            <>
                                <i className="bi bi-send-fill" />
                                <span className="d-none d-sm-inline ms-2">Надіслати</span>
                            </>
                        )}
                    </Button>
                </div>
            )}
        </div>
    );
});

export default function ChatConversationPane({
    roomId,
    showBackButton,
    onBack,
}: ChatConversationPaneProps) {
    const { user } = useAuth();
    const queryClient = useQueryClient();
    const {
        setFocusedRoomId,
        setFocusedRoomAtBottom,
        sendMessage,
        emitRead,
        emitTyping,
        subscribeNewMessage,
        subscribeReadSync,
        subscribeTyping,
        subscribePresence,
    } = useChatRealtime();

    const [messages, setMessages] = useState<ChatMessageItem[]>([]);
    const [hasOlder, setHasOlder] = useState(false);
    const [hasNewer, setHasNewer] = useState(false);
    const [firstUnreadId, setFirstUnreadId] = useState<number | null>(null);
    const [messagesLoading, setMessagesLoading] = useState(true);
    const [loadingOlder, setLoadingOlder] = useState(false);
    const [loadingNewer, setLoadingNewer] = useState(false);
    const [messagesError, setMessagesError] = useState<string | null>(null);

    const [showParticipants, setShowParticipants] = useState(false);
    const [typingUsers, setTypingUsers] = useState<TypingEntry[]>([]);
    const [showScrollDownBtn, setShowScrollDownBtn] = useState(false);

    const listRef = useRef<HTMLDivElement | null>(null);
    const unreadDividerRef = useRef<HTMLDivElement | null>(null);
    const readyForReadRef = useRef(false);
    const pendingScrollRestoreRef = useRef<{ prevHeight: number; prevTop: number } | null>(null);
    const maxReadIdRef = useRef(0);
    const pendingReadIdRef = useRef(0);
    const readTimerRef = useRef<number | null>(null);
    const hasNewerRef = useRef(false);

    const syncAtBottomFlag = useCallback(
        (nextHasNewer?: boolean) => {
            const effectiveHasNewer = nextHasNewer ?? hasNewerRef.current;
            const el = listRef.current;
            if (!el) {
                setFocusedRoomAtBottom(!effectiveHasNewer);
                return;
            }
            const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
            setFocusedRoomAtBottom(!effectiveHasNewer && distanceFromBottom < 140);
        },
        [setFocusedRoomAtBottom],
    );

    useEffect(() => {
        hasNewerRef.current = hasNewer;
        syncAtBottomFlag(hasNewer);
    }, [hasNewer, syncAtBottomFlag]);

    const {
        data: room,
        isPending: roomPending,
        isError: roomError,
        error: roomErrorObj,
    } = useQuery({
        queryKey: chatRoomDetailKey(roomId),
        queryFn: () => fetchChatRoomDetail(roomId),
        retry: false,
    });

    // Повідомляємо сервер про активну кімнату
    useEffect(() => {
        setFocusedRoomId(roomId);
        return () => {
            setFocusedRoomId(null);
            if (readTimerRef.current) {
                window.clearTimeout(readTimerRef.current);
                readTimerRef.current = null;
            }
        };
    }, [roomId, setFocusedRoomId]);

    // Живе оновлення онлайн-статусу співрозмовників у шапці й списку учасників
    useEffect(() => {
        return subscribePresence((payload) => {
            queryClient.setQueryData<ChatRoomDetailResponse>(chatRoomDetailKey(roomId), (prev) => {
                if (!prev) return prev;
                const hasParticipant = prev.participants.some((p) => p.id === payload.userId);
                if (!hasParticipant) return prev;
                return {
                    ...prev,
                    participants: prev.participants.map((p) =>
                        p.id === payload.userId ? { ...p, isOnline: payload.isOnline } : p,
                    ),
                };
            });
        });
    }, [roomId, queryClient, subscribePresence]);

    const scheduleMarkRead = useCallback(
        (messageId: number) => {
            if (!readyForReadRef.current) return;
            if (messageId <= maxReadIdRef.current || messageId <= pendingReadIdRef.current) return;
            pendingReadIdRef.current = messageId;

            if (readTimerRef.current) {
                window.clearTimeout(readTimerRef.current);
            }
            readTimerRef.current = window.setTimeout(() => {
                const targetId = pendingReadIdRef.current;
                if (targetId > maxReadIdRef.current) {
                    maxReadIdRef.current = targetId;
                    emitRead(roomId, targetId);
                }
            }, 350);
        },
        [roomId, emitRead],
    );

    const scrollToBottom = useCallback((behavior: ScrollBehavior = 'auto') => {
        const el = listRef.current;
        if (!el) return;
        el.scrollTo({ top: el.scrollHeight, behavior });
    }, []);

    // Початкове завантаження повідомлень (навколо першого непрочитаного або останніх).
    // Компонент монтується з key={roomId}, тому початковий стан уже скинутий.
    useEffect(() => {
        let cancelled = false;
        readyForReadRef.current = false;
        maxReadIdRef.current = 0;
        pendingReadIdRef.current = 0;

        void fetchChatMessages(roomId, { limit: 40, aroundUnread: true })
            .then((page) => {
                if (cancelled) return;
                maxReadIdRef.current = page.lastReadMessageId;
                setMessages(page.messages);
                setHasOlder(page.hasOlder);
                setHasNewer(page.hasNewer);
                setFirstUnreadId(page.firstUnreadMessageId);
                setMessagesError(null);
                setMessagesLoading(false);

                // Прокручуємо після рендеру: до першого непрочитаного або в самий низ
                requestAnimationFrame(() => {
                    if (cancelled) return;
                    if (page.firstUnreadMessageId && unreadDividerRef.current) {
                        unreadDividerRef.current.scrollIntoView({
                            behavior: 'auto',
                            block: 'start',
                        });
                    } else {
                        scrollToBottom('auto');
                    }

                    // Дозволяємо IntersectionObserver позначати прочитаними лише після стрибка
                    requestAnimationFrame(() => {
                        if (!cancelled) {
                            readyForReadRef.current = true;
                            syncAtBottomFlag(page.hasNewer);
                        }
                    });
                });
            })
            .catch((err) => {
                if (cancelled) return;
                setMessagesError(
                    err instanceof ApiError
                        ? err.message
                        : 'Не вдалося завантажити історію повідомлень.',
                );
                setMessagesLoading(false);
            });

        return () => {
            cancelled = true;
        };
    }, [roomId, scrollToBottom, syncAtBottomFlag]);

    // Відновлення позиції скролу після підвантаження старіших повідомлень
    useLayoutEffect(() => {
        const restore = pendingScrollRestoreRef.current;
        const el = listRef.current;
        if (restore && el) {
            const delta = el.scrollHeight - restore.prevHeight;
            el.scrollTop = restore.prevTop + delta;
            pendingScrollRestoreRef.current = null;
        }
    }, [messages]);

    // Підписка на вхідні повідомлення в реальному часі
    useEffect(() => {
        return subscribeNewMessage((payload) => {
            if (payload.roomId !== roomId) return;

            const el = listRef.current;
            const isNearBottom = el
                ? el.scrollHeight - el.scrollTop - el.clientHeight < 140
                : true;
            const isOwn = payload.message.sender.id === user?.id;

            // Якщо ми ще не доскролили до найновіших — не вставляємо в середину історії, а показуємо кнопку
            if (hasNewerRef.current && !isOwn) {
                setShowScrollDownBtn(true);
                return;
            }

            setMessages((prev) => mergeMessages(prev, [payload.message]));

            if (isOwn || isNearBottom) {
                requestAnimationFrame(() => {
                    scrollToBottom('smooth');
                    if (!isOwn) {
                        scheduleMarkRead(payload.message.id);
                    }
                });
            } else {
                setShowScrollDownBtn(true);
            }
        });
    }, [roomId, user?.id, subscribeNewMessage, scrollToBottom, scheduleMarkRead]);

    // Синхронізація прочитаного між вкладками
    useEffect(() => {
        return subscribeReadSync((payload) => {
            if (payload.roomId !== roomId) return;
            if (payload.lastReadMessageId > maxReadIdRef.current) {
                maxReadIdRef.current = payload.lastReadMessageId;
            }
        });
    }, [roomId, subscribeReadSync]);

    // Індикатор набору тексту
    useEffect(() => {
        const unsub = subscribeTyping((payload) => {
            if (payload.roomId !== roomId || payload.userId === user?.id) return;
            setTypingUsers((prev) => {
                const filtered = prev.filter((item) => item.userId !== payload.userId);
                if (!payload.isTyping) return filtered;
                return [
                    ...filtered,
                    {
                        userId: payload.userId,
                        userName: payload.userName,
                        expiresAt: Date.now() + 4500,
                    },
                ];
            });
        });

        const interval = window.setInterval(() => {
            const now = Date.now();
            setTypingUsers((prev) => {
                const alive = prev.filter((item) => item.expiresAt > now);
                return alive.length === prev.length ? prev : alive;
            });
        }, 1500);

        return () => {
            unsub();
            window.clearInterval(interval);
        };
    }, [roomId, user?.id, subscribeTyping]);

    // IntersectionObserver для позначення прочитаних повідомлень без перестворення на кожне оновлення lastRead
    useEffect(() => {
        const root = listRef.current;
        if (!root || messagesLoading || messages.length === 0) return;

        const observer = new IntersectionObserver(
            (entries) => {
                if (!readyForReadRef.current) return;
                let maxSeen = 0;
                for (const entry of entries) {
                    if (!entry.isIntersecting) continue;
                    const msgId = Number((entry.target as HTMLElement).dataset.messageId);
                    if (
                        Number.isInteger(msgId) &&
                        msgId > maxReadIdRef.current &&
                        msgId > maxSeen
                    ) {
                        maxSeen = msgId;
                    }
                }
                if (maxSeen > 0) {
                    scheduleMarkRead(maxSeen);
                }
            },
            { root, threshold: 0.4 },
        );

        const nodes = root.querySelectorAll<HTMLElement>('[data-observe-read="true"]');
        nodes.forEach((node) => observer.observe(node));

        return () => observer.disconnect();
    }, [messages, messagesLoading, scheduleMarkRead]);

    const loadOlderMessages = useCallback(async () => {
        if (loadingOlder || !hasOlder || messages.length === 0) return;
        const oldestId = messages[0].id;
        const el = listRef.current;
        if (el) {
            pendingScrollRestoreRef.current = {
                prevHeight: el.scrollHeight,
                prevTop: el.scrollTop,
            };
        }

        setLoadingOlder(true);
        try {
            const page = await fetchChatMessages(roomId, { limit: 40, beforeId: oldestId });
            setHasOlder(page.hasOlder);
            setMessages((prev) => mergeMessages(page.messages, prev));
        } catch {
            pendingScrollRestoreRef.current = null;
        } finally {
            setLoadingOlder(false);
        }
    }, [loadingOlder, hasOlder, messages, roomId]);

    const loadNewerMessages = useCallback(async () => {
        if (loadingNewer || !hasNewer || messages.length === 0) return;
        const newestId = messages[messages.length - 1].id;
        setLoadingNewer(true);
        try {
            const page = await fetchChatMessages(roomId, { limit: 40, afterId: newestId });
            setHasNewer(page.hasNewer);
            setMessages((prev) => mergeMessages(prev, page.messages));
        } finally {
            setLoadingNewer(false);
        }
    }, [loadingNewer, hasNewer, messages, roomId]);

    const jumpToLatest = useCallback(async () => {
        if (hasNewer) {
            setLoadingNewer(true);
            try {
                const page = await fetchChatMessages(roomId, { limit: 40 });
                setMessages(page.messages);
                setHasOlder(page.hasOlder);
                setHasNewer(false);
                requestAnimationFrame(() => {
                    scrollToBottom('auto');
                    setFocusedRoomAtBottom(true);
                    const lastMsg = page.messages[page.messages.length - 1];
                    if (lastMsg && lastMsg.sender.id !== user?.id) {
                        scheduleMarkRead(lastMsg.id);
                    }
                });
            } finally {
                setLoadingNewer(false);
            }
        } else {
            scrollToBottom('smooth');
            setFocusedRoomAtBottom(true);
        }
        setShowScrollDownBtn(false);
    }, [hasNewer, roomId, scrollToBottom, user?.id, scheduleMarkRead, setFocusedRoomAtBottom]);

    const handleScroll = () => {
        const el = listRef.current;
        if (!el) return;

        if (el.scrollTop < 120 && hasOlder && !loadingOlder) {
            void loadOlderMessages();
        }

        const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
        if (distanceFromBottom < 120 && hasNewer && !loadingNewer) {
            void loadNewerMessages();
        }

        setFocusedRoomAtBottom(!hasNewer && distanceFromBottom < 140);
        setShowScrollDownBtn(hasNewer || distanceFromBottom > 260);
    };

    const muteMutation = useMutation({
        mutationFn: (nextMuted: boolean) => toggleChatMute(roomId, nextMuted),
        onSuccess: ({ isMuted }) => {
            queryClient.setQueryData<ChatRoomDetailResponse>(chatRoomDetailKey(roomId), (prev) =>
                prev ? { ...prev, isMuted } : prev,
            );
            queryClient.setQueryData<ChatRoomsListResponse>(CHATS_LIST_KEY, (prev) => {
                if (!prev) return prev;
                return {
                    ...prev,
                    rooms: prev.rooms.map((r) => (r.id === roomId ? { ...r, isMuted } : r)),
                };
            });
        },
    });

    const handleSendMessage = useCallback(
        async (content: string, clientMessageId: string) => {
            const created = await sendMessage(roomId, content, clientMessageId);
            if (hasNewerRef.current) {
                await jumpToLatest();
            } else {
                setMessages((prev) => mergeMessages(prev, [created]));
                requestAnimationFrame(() => {
                    scrollToBottom('smooth');
                    setFocusedRoomAtBottom(true);
                });
            }
            void queryClient.invalidateQueries({ queryKey: CHATS_UNREAD_KEY });
        },
        [roomId, sendMessage, jumpToLatest, scrollToBottom, setFocusedRoomAtBottom, queryClient],
    );

    if (roomPending) {
        return (
            <div className="chat-pane d-flex align-items-center justify-content-center bg-body-tertiary">
                <Spinner />
            </div>
        );
    }

    if (roomError || !room) {
        return (
            <div className="chat-pane d-flex flex-column align-items-center justify-content-center p-4 bg-body-tertiary">
                <Alert variant="danger" className="mb-3" style={{ maxWidth: 460 }}>
                    {roomErrorObj instanceof ApiError
                        ? roomErrorObj.message
                        : 'Не вдалося відкрити цей чат або у вас немає до нього доступу.'}
                </Alert>
                {showBackButton && (
                    <Button variant="outline-secondary" size="sm" onClick={onBack}>
                        <i className="bi bi-arrow-left me-1" />
                        До списку чатів
                    </Button>
                )}
            </div>
        );
    }

    const peerParticipant = room.peer
        ? room.participants.find((p) => p.id === room.peer?.id)
        : undefined;

    return (
        <section className="chat-pane d-flex flex-column bg-body-tertiary position-relative">
            {/* Шапка кімнати */}
            <header className="chat-pane-header bg-white border-bottom px-3 py-2 d-flex align-items-center justify-content-between gap-2 flex-shrink-0">
                <div className="d-flex align-items-center gap-2" style={{ minWidth: 0 }}>
                    {showBackButton && (
                        <Button
                            variant="outline-secondary"
                            size="sm"
                            onClick={onBack}
                            aria-label="До списку чатів"
                            className="flex-shrink-0"
                        >
                            <i className="bi bi-arrow-left" />
                        </Button>
                    )}

                    <div style={{ minWidth: 0 }}>
                        <div className="d-flex align-items-center gap-2 flex-wrap">
                            {room.peer ? (
                                <Link
                                    to={`/users/${room.peer.id}`}
                                    className="fw-semibold text-body text-decoration-none text-truncate"
                                >
                                    {room.title}
                                </Link>
                            ) : (
                                <span className="fw-semibold text-truncate">{room.title}</span>
                            )}

                            {peerParticipant && (
                                <span
                                    className={`chat-online-dot ${peerParticipant.isOnline ? 'is-online' : ''}`}
                                    title={peerParticipant.isOnline ? 'У мережі' : 'Не в мережі'}
                                />
                            )}

                            {!room.canSend && (
                                <Badge bg="secondary" className="fw-normal">
                                    <i className="bi bi-lock-fill me-1" />
                                    Лише читання
                                </Badge>
                            )}
                        </div>

                        <div className="small text-muted text-truncate d-flex align-items-center gap-2 flex-wrap">
                            {room.subtitle && <span>{room.subtitle}</span>}
                            {room.campaignId && (
                                <Link
                                    to={`/campaigns/${room.campaignId}`}
                                    className="text-decoration-none"
                                >
                                    <i className="bi bi-box-arrow-up-right me-1" />
                                    Кампанія
                                </Link>
                            )}
                        </div>
                    </div>
                </div>

                <div className="d-flex align-items-center gap-1 flex-shrink-0">
                    {room.roomType === 'supervisor_group' && (
                        <Button
                            size="sm"
                            variant="outline-secondary"
                            onClick={() => setShowParticipants(true)}
                            title="Учасники групового чату"
                        >
                            <i className="bi bi-people me-1" />
                            <span>{room.participantsCount}</span>
                        </Button>
                    )}

                    <Button
                        size="sm"
                        variant={room.isMuted ? 'warning' : 'outline-secondary'}
                        disabled={muteMutation.isPending}
                        onClick={() => muteMutation.mutate(!room.isMuted)}
                        title={
                            room.isMuted
                                ? 'Увімкнути сповіщення для цього чату'
                                : 'Вимкнути сповіщення для цього чату'
                        }
                        aria-label={
                            room.isMuted ? 'Увімкнути сповіщення' : 'Вимкнути сповіщення'
                        }
                    >
                        <i className={`bi ${room.isMuted ? 'bi-bell-slash-fill' : 'bi-bell'}`} />
                    </Button>
                </div>
            </header>

            {/* Стрічка повідомлень */}
            <div
                ref={listRef}
                onScroll={handleScroll}
                className="chat-messages flex-grow-1 overflow-auto px-3 py-3"
            >
                {loadingOlder && (
                    <div className="text-center py-2">
                        <Spinner size="sm" />
                    </div>
                )}

                {messagesLoading ? (
                    <div className="h-100 d-flex align-items-center justify-content-center">
                        <Spinner />
                    </div>
                ) : messagesError ? (
                    <Alert variant="danger" className="small">
                        {messagesError}
                    </Alert>
                ) : messages.length === 0 ? (
                    <div className="h-100 d-flex flex-column align-items-center justify-content-center text-muted text-center px-3">
                        <i className="bi bi-chat-left-text fs-1 opacity-50 mb-2" />
                        <div className="fw-medium">Історія повідомлень порожня</div>
                        {room.canSend && (
                            <div className="small mt-1">
                                Напишіть перше повідомлення, щоб розпочати обговорення.
                            </div>
                        )}
                    </div>
                ) : (
                    <div className="d-flex flex-column gap-2">
                        {messages.map((msg, index) => {
                            const prevMsg = index > 0 ? messages[index - 1] : null;
                            const showDateDivider =
                                !prevMsg ||
                                getDateKey(prevMsg.createdAt) !== getDateKey(msg.createdAt);
                            const isOwn = msg.sender.id === user?.id;
                            const showUnreadDivider = firstUnreadId === msg.id;
                            const senderFullName =
                                `${msg.sender.firstName} ${msg.sender.lastName}`.trim();

                            return (
                                <Fragment key={msg.id}>
                                    {showDateDivider && (
                                        <div className="chat-date-divider my-2 text-center">
                                            <span className="badge rounded-pill text-bg-light border text-muted fw-normal px-3 py-1">
                                                {formatDateHeading(msg.createdAt)}
                                            </span>
                                        </div>
                                    )}

                                    {showUnreadDivider && (
                                        <div
                                            ref={unreadDividerRef}
                                            className="chat-unread-divider my-2 d-flex align-items-center gap-2"
                                        >
                                            <hr className="flex-grow-1 my-0 border-primary opacity-50" />
                                            <span className="small fw-medium text-primary text-nowrap">
                                                Нові повідомлення
                                            </span>
                                            <hr className="flex-grow-1 my-0 border-primary opacity-50" />
                                        </div>
                                    )}

                                    <div
                                        data-message-id={msg.id}
                                        data-observe-read={!isOwn ? 'true' : undefined}
                                        className={`d-flex ${isOwn ? 'justify-content-end' : 'justify-content-start'}`}
                                    >
                                        <div
                                            className={`chat-bubble ${isOwn ? 'chat-bubble-own' : 'chat-bubble-peer'}`}
                                        >
                                            {!isOwn && room.roomType === 'supervisor_group' && (
                                                <div className="mb-1">
                                                    <Link
                                                        to={`/users/${msg.sender.id}`}
                                                        className="small fw-semibold text-primary text-decoration-none"
                                                    >
                                                        {senderFullName}
                                                    </Link>
                                                </div>
                                            )}
                                            <div className="chat-bubble-text text-break">
                                                <ChatMessageText content={msg.content} />
                                            </div>
                                            <div
                                                className={`chat-bubble-meta text-end mt-1 ${
                                                    isOwn ? 'text-white-50' : 'text-muted'
                                                }`}
                                            >
                                                {formatMessageTime(msg.createdAt)}
                                            </div>
                                        </div>
                                    </div>
                                </Fragment>
                            );
                        })}
                    </div>
                )}

                {loadingNewer && (
                    <div className="text-center py-2">
                        <Spinner size="sm" />
                    </div>
                )}
            </div>

            {/* Плаваюча кнопка «До найновіших» */}
            {showScrollDownBtn && (
                <Button
                    size="sm"
                    variant="primary"
                    className="chat-scroll-bottom-btn rounded-pill shadow"
                    onClick={() => void jumpToLatest()}
                >
                    <i className="bi bi-arrow-down me-1" />
                    До найновіших
                </Button>
            )}

            {/* Індикатор набору тексту */}
            {typingUsers.length > 0 && (
                <div className="px-3 py-1 bg-white border-top small text-muted fst-italic flex-shrink-0">
                    {typingUsers.map((t) => t.userName).join(', ')}{' '}
                    {typingUsers.length === 1 ? 'друкує…' : 'друкують…'}
                </div>
            )}

            {/* Ізольована панель введення або банер read-only */}
            <ChatComposer
                roomId={roomId}
                canSend={room.canSend}
                readOnlyReason={room.readOnlyReason}
                onSend={handleSendMessage}
                emitTyping={emitTyping}
            />

            {room.roomType === 'supervisor_group' && (
                <ChatParticipantsModal
                    show={showParticipants}
                    onHide={() => setShowParticipants(false)}
                    room={room}
                />
            )}
        </section>
    );
}
