import type { CampaignStatus } from '../campaigns/campaigns.types.js';

export type DeadlineScope =
  | 'campaign'
  | 'group'
  | 'supervisor_group'
  | 'thesis'
  | 'personal';

export type DeadlineKind = 'milestone' | 'topic_approval' | 'info';

export type DeadlineSubmissionStatus =
  | 'pending_confirmation'
  | 'completed'
  | 'revision_requested';

export type CalendarEventSource =
  | 'system'
  | 'campaign'
  | 'group'
  | 'supervisor_group'
  | 'thesis'
  | 'personal';

export type CalendarEventViewerStatus =
  | 'upcoming'
  | 'in_progress'
  | 'pending_confirmation'
  | 'revision_requested'
  | 'completed_on_time'
  | 'completed_late'
  | 'overdue'
  | 'info';

export type TopicApprovalStatus = 'none' | 'pending' | 'approved' | 'rejected';

export interface DeadlineSubmissionSummary {
  status: DeadlineSubmissionStatus;
  studentComment: string | null;
  reviewerComment: string | null;
  submittedAt: string | null;
  completedAt: string | null;
  metDeadline: boolean | null;
  reviewedByName: string | null;
}

export interface DeadlineProgressSummary {
  totalTargets: number;
  completedCount: number;
  completedOnTimeCount: number;
  completedLateCount: number;
  pendingConfirmationCount: number;
  revisionRequestedCount: number;
  overdueCount: number;
  notStartedCount: number;
}

export interface CalendarEventItem {
  key: string;
  isSystem: boolean;
  systemType: 'selection_end' | 'defense_period' | null;
  deadlineId: number | null;
  campaignId: number | null;
  campaignName: string | null;
  scope: DeadlineScope | null;
  source: CalendarEventSource;
  kind: DeadlineKind;
  title: string;
  description: string | null;
  startAt: string | null;
  dueAt: string;
  countsForStats: boolean;
  groupId: number | null;
  groupName: string | null;
  thesisId: number | null;
  studentUserId: number | null;
  studentName: string | null;
  supervisorUserId: number | null;
  supervisorName: string | null;
  createdByUserId: number | null;
  createdByName: string | null;
  viewerStatus: CalendarEventViewerStatus;
  mySubmission: DeadlineSubmissionSummary | null;
  progress: DeadlineProgressSummary | null;
  canEdit: boolean;
  canDelete: boolean;
  canSubmit: boolean;
  canTogglePersonal: boolean;
  canReviewSubmissions: boolean;
  actionUrl: string | null;
}

export interface CalendarCampaignGroupOption {
  id: number;
  name: string;
}

export interface CalendarCampaignThesisOption {
  thesisId: number;
  studentUserId: number;
  studentName: string;
  groupName: string | null;
  supervisorUserId: number;
}

export interface CalendarCampaignOption {
  id: number;
  name: string;
  status: CampaignStatus;
  canCreateAdminDeadlines: boolean;
  canCreateSupervisorDeadlines: boolean;
  groups: CalendarCampaignGroupOption[];
  theses: CalendarCampaignThesisOption[];
}

export interface CalendarResponse {
  events: CalendarEventItem[];
  campaigns: CalendarCampaignOption[];
  summary: {
    total: number;
    overdue: number;
    pendingConfirmation: number;
    upcomingSoon: number;
    completed: number;
  };
}

export interface DeadlineSubmissionDetailItem {
  thesisId: number | null;
  studentUserId: number;
  studentName: string;
  groupName: string | null;
  supervisorUserId: number | null;
  supervisorName: string | null;
  thesisTitleUk: string | null;
  topicApprovalStatus: TopicApprovalStatus | null;
  status: DeadlineSubmissionStatus | 'not_submitted';
  isOverdue: boolean;
  metDeadline: boolean | null;
  studentComment: string | null;
  reviewerComment: string | null;
  submittedAt: string | null;
  completedAt: string | null;
  reviewedByName: string | null;
}

export interface DeadlineSubmissionsListResponse {
  deadline: CalendarEventItem;
  items: DeadlineSubmissionDetailItem[];
}
