import { useMemo, useState } from 'react';
import Badge from 'react-bootstrap/Badge';
import Button from 'react-bootstrap/Button';
import Spinner from 'react-bootstrap/Spinner';
import type { UserRole } from '../../api/auth';
import type { ChatContextKind, ChatRoomListItem } from '../../api/chats';
import SearchInput from '../SearchInput';

type RoomFilter = 'all' | 'direct' | 'group' | 'unread';

interface ChatSidebarProps {
    rooms: ChatRoomListItem[];
    isLoading: boolean;
    activeRoomId: number | null;
    isAdmin: boolean;
    isConnected: boolean;
    onSelectRoom: (roomId: number) => void;
    onOpenNewAdminChat: () => void;
    onOpenNotificationSettings: () => void;
}

interface RoomBadgeMeta {
    label: string;
    bg: string;
    text?: string;
}

const CONTEXT_BADGE: Record<ChatContextKind, RoomBadgeMeta> = {
    supervision_request: { label: 'Заявка', bg: 'warning-subtle', text: 'warning-emphasis' },
    thesis_supervision: { label: 'КР', bg: 'primary-subtle', text: 'primary' },
    supervisor_group: { label: 'Група', bg: 'info-subtle', text: 'info-emphasis' },
    admin_direct: { label: 'Адмін', bg: 'secondary-subtle', text: 'secondary' },
};

const PEER_ROLE_BADGE: Record<UserRole, RoomBadgeMeta> = {
    student: { label: 'Студент', bg: 'primary-subtle', text: 'primary' },
    supervisor: { label: 'Керівник', bg: 'info-subtle', text: 'info-emphasis' },
    admin: { label: 'Адмін', bg: 'secondary-subtle', text: 'secondary' },
};

function getRoomBadge(room: ChatRoomListItem): RoomBadgeMeta {
    if (room.contextKind === 'admin_direct' && room.peer) {
        return PEER_ROLE_BADGE[room.peer.role];
    }
    return CONTEXT_BADGE[room.contextKind];
}

function getRoomAvatarClass(room: ChatRoomListItem): string {
    if (room.roomType === 'supervisor_group') return 'bg-info-subtle text-info-emphasis';
    if (room.peer?.role === 'admin') return 'bg-secondary-subtle text-secondary';
    if (room.peer?.role === 'supervisor') return 'bg-info-subtle text-info-emphasis';
    if (room.peer?.role === 'student') return 'bg-primary-subtle text-primary';
    return room.roomType === 'admin_direct'
        ? 'bg-secondary-subtle text-secondary'
        : 'bg-primary-subtle text-primary';
}

function formatRoomTime(iso: string | null): string {
    if (!iso) return '';
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return '';

    const now = new Date();
    const sameDay =
        date.getFullYear() === now.getFullYear() &&
        date.getMonth() === now.getMonth() &&
        date.getDate() === now.getDate();

    if (sameDay) {
        return date.toLocaleTimeString('uk-UA', { hour: '2-digit', minute: '2-digit' });
    }

    const yesterday = new Date(now);
    yesterday.setDate(now.getDate() - 1);
    const isYesterday =
        date.getFullYear() === yesterday.getFullYear() &&
        date.getMonth() === yesterday.getMonth() &&
        date.getDate() === yesterday.getDate();

    if (isYesterday) {
        return 'Вчора';
    }

    if (date.getFullYear() === now.getFullYear()) {
        return date.toLocaleDateString('uk-UA', { day: '2-digit', month: '2-digit' });
    }

    return date.toLocaleDateString('uk-UA', {
        day: '2-digit',
        month: '2-digit',
        year: '2-digit',
    });
}

function getRoomIcon(room: ChatRoomListItem): string {
    if (room.roomType === 'supervisor_group') return 'bi-people-fill';
    if (room.peer?.role === 'admin') return 'bi-shield-check';
    if (room.peer?.role === 'supervisor') return 'bi-person-badge';
    if (room.peer?.role === 'student') return 'bi-mortarboard';
    return room.roomType === 'admin_direct' ? 'bi-shield-check' : 'bi-mortarboard';
}

export default function ChatSidebar({
    rooms,
    isLoading,
    activeRoomId,
    isAdmin,
    isConnected,
    onSelectRoom,
    onOpenNewAdminChat,
    onOpenNotificationSettings,
}: ChatSidebarProps) {
    const [search, setSearch] = useState('');
    const [filter, setFilter] = useState<RoomFilter>('all');

    const unreadRoomsCount = useMemo(
        () => rooms.filter((r) => r.unreadCount > 0).length,
        [rooms],
    );

    const filteredRooms = useMemo(() => {
        const needle = search.trim().toLowerCase();
        return rooms.filter((room) => {
            if (filter === 'direct' && room.roomType === 'supervisor_group') return false;
            if (filter === 'group' && room.roomType !== 'supervisor_group') return false;
            if (filter === 'unread' && room.unreadCount === 0) return false;

            if (!needle) return true;
            const haystack = [
                room.title,
                getRoomBadge(room).label,
                room.subtitle ?? '',
                room.campaignName ?? '',
                room.lastMessage?.content ?? '',
            ]
                .join(' ')
                .toLowerCase();
            return haystack.includes(needle);
        });
    }, [rooms, filter, search]);

    return (
        <aside className="chat-sidebar bg-white border-end d-flex flex-column">
            {/* Шапка сайдбару */}
            <div className="p-3 border-bottom flex-shrink-0">
                <div className="d-flex align-items-center justify-content-between gap-2 mb-2">
                    <div className="d-flex align-items-center gap-2">
                        <h1 className="h5 fw-bold mb-0">Чати</h1>
                        <span
                            className={`chat-conn-dot ${isConnected ? 'is-online' : ''}`}
                            title={
                                isConnected
                                    ? 'Підключено в реальному часі'
                                    : 'Відновлення з’єднання…'
                            }
                        />
                    </div>
                    <div className="d-flex align-items-center gap-1">
                        {isAdmin && (
                            <Button
                                size="sm"
                                variant="primary"
                                onClick={onOpenNewAdminChat}
                                title="Написати користувачу"
                            >
                                <i className="bi bi-pencil-square me-1" />
                                <span className="d-none d-sm-inline">Новий</span>
                            </Button>
                        )}
                        <Button
                            size="sm"
                            variant="outline-secondary"
                            onClick={onOpenNotificationSettings}
                            title="Налаштування сповіщень"
                            aria-label="Налаштування сповіщень"
                        >
                            <i className="bi bi-bell" />
                        </Button>
                    </div>
                </div>

                <SearchInput
                    value={search}
                    onCommit={setSearch}
                    size="sm"
                    placeholder="Пошук чатів…"
                    ariaLabel="Пошук чатів"
                />

                <div className="d-flex flex-wrap gap-1 mt-2">
                    {(
                        [
                            { id: 'all', label: 'Усі' },
                            { id: 'direct', label: 'Особисті' },
                            { id: 'group', label: 'Групові' },
                            {
                                id: 'unread',
                                label:
                                    unreadRoomsCount > 0
                                        ? `Непрочитані (${unreadRoomsCount})`
                                        : 'Непрочитані',
                            },
                        ] as const
                    ).map((tab) => (
                        <button
                            key={tab.id}
                            type="button"
                            className={`btn btn-sm py-0 px-2 rounded-pill ${
                                filter === tab.id
                                    ? 'btn-primary'
                                    : 'btn-outline-secondary border-0 bg-body-tertiary text-body'
                            }`}
                            style={{ fontSize: '0.78rem' }}
                            onClick={() => setFilter(tab.id)}
                        >
                            {tab.label}
                        </button>
                    ))}
                </div>
            </div>

            {/* Список кімнат */}
            <div className="chat-sidebar-list flex-grow-1 overflow-auto">
                {isLoading ? (
                    <div className="py-5 text-center">
                        <Spinner size="sm" />
                    </div>
                ) : filteredRooms.length === 0 ? (
                    <div className="p-4 text-center text-muted small">
                        <i className="bi bi-chat-dots fs-2 d-block mb-2 opacity-50" />
                        {rooms.length === 0 ? (
                            <>
                                У вас поки немає активних чатів.
                                <div className="mt-1">
                                    Чати створюються автоматично після затвердження керівника або
                                    ініціюються науковим керівником чи адміністратором.
                                </div>
                            </>
                        ) : (
                            'За обраними фільтрами чатів не знайдено.'
                        )}
                    </div>
                ) : (
                    filteredRooms.map((room) => {
                        const isActive = room.id === activeRoomId;
                        const roomBadge = getRoomBadge(room);
                        const metaText = room.campaignName ?? room.subtitle;
                        const timeLabel = formatRoomTime(room.lastMessageAt ?? room.createdAt);

                        return (
                            <button
                                key={room.id}
                                type="button"
                                onClick={() => onSelectRoom(room.id)}
                                className={`chat-room-item w-100 text-start border-0 border-bottom px-3 py-2 d-flex align-items-start gap-2 ${
                                    isActive ? 'is-active' : ''
                                }`}
                            >
                                <div
                                    className={`chat-room-avatar flex-shrink-0 d-flex align-items-center justify-content-center rounded-circle ${getRoomAvatarClass(room)}`}
                                >
                                    <i className={`bi ${getRoomIcon(room)}`} />
                                </div>

                                <div className="flex-grow-1" style={{ minWidth: 0 }}>
                                    <div className="d-flex align-items-center justify-content-between gap-2">
                                        <span className="fw-semibold text-truncate small text-body">
                                            {room.title}
                                        </span>
                                        <span
                                            className="text-muted flex-shrink-0"
                                            style={{ fontSize: '0.72rem' }}
                                        >
                                            {timeLabel}
                                        </span>
                                    </div>

                                    <div className="d-flex align-items-center gap-1 my-1 flex-wrap">
                                        <Badge
                                            bg={roomBadge.bg}
                                            text={roomBadge.text}
                                            className="fw-normal"
                                            style={{ fontSize: '0.68rem' }}
                                        >
                                            {roomBadge.label}
                                        </Badge>
                                        {!room.canSend && (
                                            <i
                                                className="bi bi-lock-fill text-muted"
                                                style={{ fontSize: '0.72rem' }}
                                                title={room.readOnlyReason ?? 'Лише для читання'}
                                            />
                                        )}
                                        {room.isMuted && (
                                            <i
                                                className="bi bi-bell-slash-fill text-muted"
                                                style={{ fontSize: '0.72rem' }}
                                                title="Сповіщення для цього чату вимкнено"
                                            />
                                        )}
                                        {metaText && (
                                            <span
                                                className="text-muted text-truncate"
                                                style={{ fontSize: '0.72rem' }}
                                            >
                                                {metaText}
                                            </span>
                                        )}
                                    </div>

                                    <div className="d-flex align-items-center justify-content-between gap-2">
                                        <span className="small text-muted text-truncate">
                                            {room.lastMessage ? (
                                                <>
                                                    {room.roomType === 'supervisor_group' && (
                                                        <span className="fw-medium text-body-secondary">
                                                            {room.lastMessage.senderName}:{' '}
                                                        </span>
                                                    )}
                                                    {room.lastMessage.content}
                                                </>
                                            ) : (
                                                <span className="fst-italic">
                                                    Повідомлень ще немає
                                                </span>
                                            )}
                                        </span>
                                        {room.unreadCount > 0 && (
                                            <Badge pill bg="primary" className="flex-shrink-0">
                                                {room.unreadCount > 99 ? '99+' : room.unreadCount}
                                            </Badge>
                                        )}
                                    </div>
                                </div>
                            </button>
                        );
                    })
                )}
            </div>
        </aside>
    );
}
