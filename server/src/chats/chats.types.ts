import type { UserRole } from '../users/users.types.js';

export type ChatRoomType =
  | 'supervision_direct'
  | 'supervisor_group'
  | 'admin_direct';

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

export type AdminChatContactRelation =
  | 'upper_admin'
  | 'same_unit'
  | 'subordinate'
  | 'any';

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

export interface UserNotificationPreferencesResponse {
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

export interface ChatSocketNewMessageEvent {
  roomId: number;
  roomTitle: string;
  roomType: ChatRoomType;
  isMuted: boolean;
  message: ChatMessageItem;
}

export interface ChatSocketReadSyncEvent {
  roomId: number;
  lastReadMessageId: number;
}

export interface ChatSocketTypingEvent {
  roomId: number;
  userId: number;
  userName: string;
  isTyping: boolean;
}

export interface ChatSocketRoomUpdatedEvent {
  roomId: number;
  reason: 'created' | 'updated' | 'members_changed' | 'status_changed';
}

export interface ChatSocketPresenceEvent {
  userId: number;
  isOnline: boolean;
}
