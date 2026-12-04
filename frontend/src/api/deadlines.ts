import { http } from './client';
import type { CampaignStatus, TopicApprovalStatus } from './campaigns';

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

export interface CalendarQueryParams {
    campaignId?: number;
    from?: string;
    to?: string;
    source?: CalendarEventSource;
}

export interface CreateDeadlinePayload {
    scope: DeadlineScope;
    kind?: DeadlineKind;
    campaignId?: number | null;
    groupId?: number | null;
    thesisId?: number | null;
    title: string;
    description?: string | null;
    startAt?: string | null;
    dueAt: string;
    countsForStats?: boolean;
}

export interface UpdateDeadlinePayload {
    title?: string;
    description?: string | null;
    startAt?: string | null;
    dueAt?: string;
    kind?: DeadlineKind;
    countsForStats?: boolean;
}

export const CALENDAR_KEY = ['deadlines', 'calendar'] as const;
export const calendarQueryKey = (params: CalendarQueryParams = {}) =>
    ['deadlines', 'calendar', params] as const;
export const campaignDeadlinesKey = (campaignId: number) =>
    ['deadlines', 'campaign', campaignId] as const;
export const deadlineSubmissionsKey = (deadlineId: number) =>
    ['deadlines', deadlineId, 'submissions'] as const;

export async function fetchCalendar(
    params: CalendarQueryParams = {},
): Promise<CalendarResponse> {
    const { data } = await http.get<CalendarResponse>('/deadlines/calendar', {
        params,
    });
    return data;
}

export async function fetchCampaignDeadlines(
    campaignId: number,
): Promise<CalendarResponse> {
    const { data } = await http.get<CalendarResponse>(
        `/deadlines/campaigns/${campaignId}`,
    );
    return data;
}

export async function createDeadline(
    payload: CreateDeadlinePayload,
): Promise<CalendarEventItem> {
    const { data } = await http.post<CalendarEventItem>('/deadlines', payload);
    return data;
}

export async function updateDeadline(
    deadlineId: number,
    payload: UpdateDeadlinePayload,
): Promise<CalendarEventItem> {
    const { data } = await http.patch<CalendarEventItem>(
        `/deadlines/${deadlineId}`,
        payload,
    );
    return data;
}

export async function deleteDeadline(deadlineId: number): Promise<void> {
    await http.delete(`/deadlines/${deadlineId}`);
}

export async function submitDeadline(
    deadlineId: number,
    payload: { comment?: string | null } = {},
): Promise<DeadlineSubmissionSummary> {
    const { data } = await http.post<DeadlineSubmissionSummary>(
        `/deadlines/${deadlineId}/submit`,
        payload,
    );
    return data;
}

export async function togglePersonalDeadline(
    deadlineId: number,
): Promise<DeadlineSubmissionSummary | null> {
    const { data } = await http.post<DeadlineSubmissionSummary | null>(
        `/deadlines/${deadlineId}/personal-toggle`,
    );
    return data;
}

export async function fetchDeadlineSubmissions(
    deadlineId: number,
): Promise<DeadlineSubmissionsListResponse> {
    const { data } = await http.get<DeadlineSubmissionsListResponse>(
        `/deadlines/${deadlineId}/submissions`,
    );
    return data;
}

export async function reviewDeadlineSubmission(
    deadlineId: number,
    payload: {
        studentUserId: number;
        action: 'approve' | 'request_revision' | 'mark_completed' | 'reset';
        comment?: string | null;
    },
): Promise<DeadlineSubmissionDetailItem> {
    const { data } = await http.post<DeadlineSubmissionDetailItem>(
        `/deadlines/${deadlineId}/review`,
        payload,
    );
    return data;
}
