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

export interface SystemSocketNotificationEvent {
  notification: SystemNotificationItem;
  showToast: boolean;
}

export interface SystemSocketNotificationReadEvent {
  notificationId: number | null;
  unreadCount: number;
}
