import { http } from './client';
import type { UserRole } from './auth';

export type ChatRoomType = 'supervision_direct' | 'supervisor_group' | 'admin_direct';
export type ChatEmailMode = 'off' | 'instant_and_digest' | 'digest_only';
export type ChatContextKind =
    | 'supervision_request'
    | 'thesis_supervision'
    | 'supervisor_group'
    | 'admin_direct';

export interface ChatUserSummary {
    id: number;
    firstName: string;
    lastName: string;
    patronymic: string | null;
    role: UserRole;
    isActive: boolean;
    subtitle: string | null;
}

export interface ChatMessageItem {
    id: number;
    roomId: number;
    content: string;
    clientMessageId: string | null;
    createdAt: string;
    editedAt: string | null;
    sender: ChatUserSummary;
}

export interface ChatRoomListItem {
    id: number;
    roomType: ChatRoomType;
    contextKind: ChatContextKind;
    title: string;
    subtitle: string | null;
    campaignId: number | null;
    campaignName: string | null;
    campaignAcademicYear: string | null;
    peer: ChatUserSummary | null;
    participantsCount: number;
    canSend: boolean;
    readOnlyReason: string | null;
    isMuted: boolean;
    unreadCount: number;
    lastReadMessageId: number;
    lastMessageAt: string | null;
    lastMessage: {
        id: number;
        content: string;
        createdAt: string;
        senderId: number;
        senderName: string;
    } | null;
    createdAt: string;
}

export interface ChatRoomsListResponse {
    rooms: ChatRoomListItem[];
    totalUnread: number;
}

export interface ChatUnreadSummaryResponse {
    totalUnread: number;
}

export interface ChatRoomDetailResponse extends ChatRoomListItem {
    participants: Array<
        ChatUserSummary & {
            joinedAt: string;
            isOnline: boolean;
        }
    >;
}

export interface ChatMessagesPageResponse {
    roomId: number;
    messages: ChatMessageItem[];
    hasOlder: boolean;
    hasNewer: boolean;
    lastReadMessageId: number;
    firstUnreadMessageId: number | null;
}

export type AdminChatContactRelation = 'upper_admin' | 'same_unit' | 'subordinate' | 'any';

export interface AdminChatContactItem {
    id: number;
    firstName: string;
    lastName: string;
    patronymic: string | null;
    email: string;
    role: UserRole;
    subtitle: string | null;
    orgUnitName: string | null;
    relation: AdminChatContactRelation;
    existingRoomId: number | null;
}

export interface AdminChatContactsResponse {
    contacts: AdminChatContactItem[];
}

export interface UserNotificationPreferences {
    inAppToastsEnabled: boolean;
    soundEnabled: boolean;
    webPushEnabled: boolean;
    emailMode: ChatEmailMode;
    emailInstantDelayMinutes: number;
    emailDigestIntervalHours: number;
    systemEventsEmailEnabled: boolean;
    quietHoursEnabled: boolean;
    quietHoursStart: number;
    quietHoursEnd: number;
    webPushConfigured: boolean;
    vapidPublicKey: string | null;
    activePushSubscriptionsCount: number;
}

export type UpdateNotificationPreferencesPayload = Partial<
    Pick<
        UserNotificationPreferences,
        | 'inAppToastsEnabled'
        | 'soundEnabled'
        | 'webPushEnabled'
        | 'emailMode'
        | 'emailInstantDelayMinutes'
        | 'emailDigestIntervalHours'
        | 'systemEventsEmailEnabled'
        | 'quietHoursEnabled'
        | 'quietHoursStart'
        | 'quietHoursEnd'
    >
>;

export const CHATS_LIST_KEY = ['chats', 'list'] as const;
export const CHATS_UNREAD_KEY = ['chats', 'unread'] as const;
export const CHAT_PREFS_KEY = ['chats', 'notification-preferences'] as const;
export const chatRoomDetailKey = (roomId: number) => ['chats', 'room', roomId] as const;
export const chatAdminContactsKey = (search: string) =>
    ['chats', 'admin-contacts', search] as const;

export async function fetchChatRooms(): Promise<ChatRoomsListResponse> {
    const { data } = await http.get<ChatRoomsListResponse>('/chats');
    return data;
}

export async function fetchChatUnreadSummary(): Promise<ChatUnreadSummaryResponse> {
    const { data } = await http.get<ChatUnreadSummaryResponse>('/chats/unread-summary');
    return data;
}

export async function fetchChatRoomDetail(roomId: number): Promise<ChatRoomDetailResponse> {
    const { data } = await http.get<ChatRoomDetailResponse>(`/chats/${roomId}`);
    return data;
}

export async function fetchChatMessages(
    roomId: number,
    params: {
        limit?: number;
        beforeId?: number;
        afterId?: number;
        aroundUnread?: boolean;
    } = {},
): Promise<ChatMessagesPageResponse> {
    const { data } = await http.get<ChatMessagesPageResponse>(`/chats/${roomId}/messages`, {
        params,
    });
    return data;
}

export async function sendChatMessageRest(
    roomId: number,
    payload: { content: string; clientMessageId?: string },
): Promise<ChatMessageItem> {
    const { data } = await http.post<ChatMessageItem>(`/chats/${roomId}/messages`, payload);
    return data;
}

export async function markChatAsRead(
    roomId: number,
    messageId: number,
): Promise<{ roomId: number; lastReadMessageId: number }> {
    const { data } = await http.put<{ roomId: number; lastReadMessageId: number }>(
        `/chats/${roomId}/read`,
        { messageId },
    );
    return data;
}

export async function toggleChatMute(
    roomId: number,
    isMuted: boolean,
): Promise<{ roomId: number; isMuted: boolean }> {
    const { data } = await http.patch<{ roomId: number; isMuted: boolean }>(
        `/chats/${roomId}/mute`,
        { isMuted },
    );
    return data;
}

export async function openSupervisionRequestChat(
    requestId: number,
): Promise<ChatRoomDetailResponse> {
    const { data } = await http.post<ChatRoomDetailResponse>(
        `/chats/supervision-request/${requestId}`,
    );
    return data;
}

export async function openThesisChat(thesisId: number): Promise<ChatRoomDetailResponse> {
    const { data } = await http.post<ChatRoomDetailResponse>(`/chats/theses/${thesisId}`);
    return data;
}

export async function openSupervisorGroupChat(
    campaignId: number,
    title?: string,
): Promise<ChatRoomDetailResponse> {
    const { data } = await http.post<ChatRoomDetailResponse>(
        `/chats/supervisor-group/${campaignId}`,
        title ? { title } : {},
    );
    return data;
}

export async function fetchAdminChatContacts(
    search = '',
): Promise<AdminChatContactsResponse> {
    const { data } = await http.get<AdminChatContactsResponse>('/chats/contacts', {
        params: search.trim() ? { search: search.trim() } : undefined,
    });
    return data;
}

export async function openAdminDirectChat(
    targetUserId: number,
): Promise<ChatRoomDetailResponse> {
    const { data } = await http.post<ChatRoomDetailResponse>('/chats/admin-direct', {
        targetUserId,
    });
    return data;
}

export async function fetchNotificationPreferences(): Promise<UserNotificationPreferences> {
    const { data } = await http.get<UserNotificationPreferences>(
        '/chats/notifications/preferences',
    );
    return data;
}

export async function updateNotificationPreferences(
    payload: UpdateNotificationPreferencesPayload,
): Promise<UserNotificationPreferences> {
    const { data } = await http.patch<UserNotificationPreferences>(
        '/chats/notifications/preferences',
        payload,
    );
    return data;
}

export async function registerPushSubscription(payload: {
    endpoint: string;
    keys: { p256dh: string; auth: string };
}): Promise<{ activePushSubscriptionsCount: number }> {
    const { data } = await http.post<{ activePushSubscriptionsCount: number }>(
        '/chats/notifications/push-subscriptions',
        payload,
    );
    return data;
}

export async function unregisterPushSubscription(
    endpoint: string,
): Promise<{ activePushSubscriptionsCount: number }> {
    const { data } = await http.delete<{ activePushSubscriptionsCount: number }>(
        '/chats/notifications/push-subscriptions',
        { data: { endpoint } },
    );
    return data;
}

export async function sendTestPushNotification(): Promise<{
    delivered: number;
    failed: number;
}> {
    const { data } = await http.post<{ delivered: number; failed: number }>(
        '/chats/notifications/push-test',
    );
    return data;
}
