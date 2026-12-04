import { http } from './client';

export type SystemNotificationType =
    | 'supervision_request_received'
    | 'supervision_request_accepted'
    | 'supervision_request_rejected'
    | 'supervision_request_expired'
    | 'supervision_request_withdrawn'
    | 'thesis_assigned'
    | 'thesis_unassigned'
    | 'thesis_status_updated'
    | 'campaign_student_override'
    | 'campaign_supervisor_updated'
    | 'campaign_status_changed'
    | 'topic_submitted'
    | 'topic_approved'
    | 'topic_rejected'
    | 'deadline_created'
    | 'deadline_submitted'
    | 'deadline_reviewed'
    | 'deadline_reminder'
    | 'defense_graded'
    | 'supervisor_review_reminder';

export interface SystemNotificationItem {
    id: number;
    type: SystemNotificationType;
    title: string;
    body: string;
    actionUrl: string | null;
    campaignId: number | null;
    isRead: boolean;
    readAt: string | null;
    createdAt: string;
}

export interface SystemNotificationsListResponse {
    items: SystemNotificationItem[];
    unreadCount: number;
    hasMore: boolean;
}

export interface SystemNotificationUnreadCountResponse {
    unreadCount: number;
}

export const NOTIFICATIONS_LIST_KEY = ['notifications', 'list'] as const;
export const NOTIFICATIONS_UNREAD_KEY = ['notifications', 'unread'] as const;

export async function fetchNotifications(params: {
    limit?: number;
    beforeId?: number;
    unreadOnly?: boolean;
} = {}): Promise<SystemNotificationsListResponse> {
    const { data } = await http.get<SystemNotificationsListResponse>('/notifications', {
        params,
    });
    return data;
}

export async function fetchNotificationsUnreadCount(): Promise<SystemNotificationUnreadCountResponse> {
    const { data } = await http.get<SystemNotificationUnreadCountResponse>(
        '/notifications/unread-count',
    );
    return data;
}

export async function markNotificationRead(
    notificationId: number,
): Promise<{ notification: SystemNotificationItem; unreadCount: number }> {
    const { data } = await http.patch<{
        notification: SystemNotificationItem;
        unreadCount: number;
    }>(`/notifications/${notificationId}/read`);
    return data;
}

export async function markAllNotificationsRead(): Promise<{
    updatedCount: number;
    unreadCount: number;
}> {
    const { data } = await http.post<{ updatedCount: number; unreadCount: number }>(
        '/notifications/read-all',
    );
    return data;
}
