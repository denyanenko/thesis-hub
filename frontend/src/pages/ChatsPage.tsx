import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate, useParams } from 'react-router-dom';
import Alert from 'react-bootstrap/Alert';
import Button from 'react-bootstrap/Button';
import { CHATS_LIST_KEY, fetchChatRooms } from '../api/chats';
import { ApiError } from '../api/client';
import { useAuth } from '../auth/useAuth';
import { useChatRealtime } from '../chats/ChatRealtimeContext';
import AdminNewChatModal from '../components/chats/AdminNewChatModal';
import ChatConversationPane from '../components/chats/ChatConversationPane';
import ChatSidebar from '../components/chats/ChatSidebar';
import NotificationSettingsModal from '../components/chats/NotificationSettingsModal';
import { useIsDesktop } from '../hooks/useMediaQuery';

export default function ChatsPage() {
    const { roomId: roomIdParam } = useParams<{ roomId?: string }>();
    const navigate = useNavigate();
    const { user } = useAuth();
    const { isConnected } = useChatRealtime();
    const isDesktop = useIsDesktop();

    const [showNewAdminChat, setShowNewAdminChat] = useState(false);
    const [showNotificationSettings, setShowNotificationSettings] = useState(false);

    const parsedRoomId = roomIdParam ? Number(roomIdParam) : null;
    const activeRoomId =
        parsedRoomId !== null && Number.isInteger(parsedRoomId) && parsedRoomId > 0
            ? parsedRoomId
            : null;

    const { data, isPending, isError, error, refetch } = useQuery({
        queryKey: CHATS_LIST_KEY,
        queryFn: fetchChatRooms,
        staleTime: 30_000,
    });

    const rooms = data?.rooms ?? [];
    const isAdmin = user?.role === 'admin';

    const handleSelectRoom = (id: number) => {
        if (id === activeRoomId) return;
        void navigate(`/chats/${id}`);
    };

    const handleBackToList = () => {
        void navigate('/chats');
    };

    const sidebar = (
        <ChatSidebar
            rooms={rooms}
            isLoading={isPending}
            activeRoomId={activeRoomId}
            isAdmin={isAdmin}
            isConnected={isConnected}
            onSelectRoom={handleSelectRoom}
            onOpenNewAdminChat={() => setShowNewAdminChat(true)}
            onOpenNotificationSettings={() => setShowNotificationSettings(true)}
        />
    );

    const emptyState = (
        <section className="chat-pane d-flex flex-column align-items-center justify-content-center text-muted text-center p-4 bg-body-tertiary">
            <div
                className="bg-white border rounded-4 p-4 p-md-5 shadow-sm"
                style={{ maxWidth: 440 }}
            >
                <i className="bi bi-chat-square-text fs-1 text-primary opacity-75 d-block mb-3" />
                <h2 className="h5 text-body fw-semibold mb-2">Оберіть чат для спілкування</h2>
                <p className="small text-muted mb-3">
                    Оберіть діалог або груповий чат у списку ліворуч. Нові повідомлення надходять у
                    реальному часі.
                </p>
                <div className="d-flex flex-wrap justify-content-center gap-2">
                    {isAdmin && (
                        <Button
                            variant="primary"
                            size="sm"
                            onClick={() => setShowNewAdminChat(true)}
                        >
                            <i className="bi bi-pencil-square me-2" />
                            Написати користувачу
                        </Button>
                    )}
                    <Button
                        variant="outline-secondary"
                        size="sm"
                        onClick={() => setShowNotificationSettings(true)}
                    >
                        <i className="bi bi-bell me-2" />
                        Сповіщення
                    </Button>
                </div>
            </div>
        </section>
    );

    return (
        <div className="chat-shell d-flex flex-column flex-grow-1">
            {isError && (
                <Alert
                    variant="danger"
                    className="rounded-0 mb-0 py-2 px-3 small d-flex align-items-center justify-content-between gap-2 flex-shrink-0"
                >
                    <span>
                        {error instanceof ApiError
                            ? error.message
                            : 'Не вдалося завантажити список чатів.'}
                    </span>
                    <Button
                        size="sm"
                        variant="outline-danger"
                        onClick={() => void refetch()}
                    >
                        Повторити
                    </Button>
                </Alert>
            )}

            <div className="chat-shell-body d-flex flex-grow-1 overflow-hidden">
                {isDesktop ? (
                    <>
                        {sidebar}
                        {activeRoomId !== null ? (
                            <ChatConversationPane
                                key={activeRoomId}
                                roomId={activeRoomId}
                                showBackButton={false}
                                onBack={handleBackToList}
                            />
                        ) : (
                            emptyState
                        )}
                    </>
                ) : activeRoomId !== null ? (
                    <ChatConversationPane
                        key={activeRoomId}
                        roomId={activeRoomId}
                        showBackButton
                        onBack={handleBackToList}
                    />
                ) : (
                    sidebar
                )}
            </div>

            {isAdmin && (
                <AdminNewChatModal
                    show={showNewAdminChat}
                    onHide={() => setShowNewAdminChat(false)}
                    onRoomOpened={(id) => {
                        setShowNewAdminChat(false);
                        void navigate(`/chats/${id}`);
                    }}
                />
            )}

            <NotificationSettingsModal
                show={showNotificationSettings}
                onHide={() => setShowNotificationSettings(false)}
            />
        </div>
    );
}
