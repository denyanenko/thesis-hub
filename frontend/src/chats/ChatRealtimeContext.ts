import { createContext, useContext } from 'react';
import type { ChatMessageItem, ChatRoomType } from '../api/chats';
import type { SystemNotificationItem } from '../api/notifications';

export interface ChatSocketNewMessagePayload {
    roomId: number;
    roomTitle: string;
    roomType: ChatRoomType;
    isMuted?: boolean;
    message: ChatMessageItem;
}

export interface ChatSocketReadPayload {
    roomId: number;
    lastReadMessageId: number;
}

export interface ChatSocketTypingPayload {
    roomId: number;
    userId: number;
    userName: string;
    isTyping: boolean;
}

export interface ChatSocketRoomUpdatedPayload {
    roomId: number;
    reason: 'created' | 'updated' | 'members_changed' | 'status_changed';
}

export interface ChatSocketPresencePayload {
    userId: number;
    isOnline: boolean;
}

export interface SystemSocketNotificationPayload {
    notification: SystemNotificationItem;
    showToast: boolean;
}

export interface SystemSocketNotificationReadPayload {
    notificationId: number | null;
    unreadCount: number;
}

export interface ChatRealtimeContextValue {
    isConnected: boolean;
    totalUnread: number;
    systemUnreadCount: number;
    setFocusedRoomId: (roomId: number | null) => void;
    setFocusedRoomAtBottom: (atBottom: boolean) => void;
    sendMessage: (
        roomId: number,
        content: string,
        clientMessageId: string,
    ) => Promise<ChatMessageItem>;
    emitRead: (roomId: number, messageId: number) => void;
    emitTyping: (roomId: number, isTyping: boolean) => void;
    subscribeNewMessage: (
        listener: (payload: ChatSocketNewMessagePayload) => void,
    ) => () => void;
    subscribeReadSync: (listener: (payload: ChatSocketReadPayload) => void) => () => void;
    subscribeTyping: (listener: (payload: ChatSocketTypingPayload) => void) => () => void;
    subscribeRoomUpdated: (
        listener: (payload: ChatSocketRoomUpdatedPayload) => void,
    ) => () => void;
    subscribePresence: (
        listener: (payload: ChatSocketPresencePayload) => void,
    ) => () => void;
}

export const ChatRealtimeContext = createContext<ChatRealtimeContextValue | null>(null);

export function useChatRealtime(): ChatRealtimeContextValue {
    const ctx = useContext(ChatRealtimeContext);
    if (!ctx) {
        throw new Error('useChatRealtime має використовуватися всередині ChatRealtimeProvider');
    }
    return ctx;
}
