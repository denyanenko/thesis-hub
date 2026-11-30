import { http } from './client';
import type { UserRole } from './auth';
import type { DegreeLevel } from './educationalPrograms';
import type { AdminActor, OrgUnitType } from './orgUnits';
import type { CriterionDirection } from './reviewCriteria';
import type { UserAccountStatus } from './users';

export const CAMPAIGNS_KEY = ['campaigns'] as const;
export const CAMPAIGNS_CATALOG_KEY = ['campaigns', 'catalog'] as const;
export const campaignWorkspaceKey = (id: number) =>
    ['campaigns', id, 'workspace'] as const;
export const campaignAnalyticsKey = (id: number) =>
    ['campaigns', id, 'analytics'] as const;
export const campaignSelectionSessionKey = (id: number) =>
    ['campaigns', id, 'selection-session'] as const;

export type CampaignStatus =
    | 'draft'
    | 'supervisor_selection'
    | 'in_progress'
    | 'defense'
    | 'completed';

export type CampaignStudentOverrideType = 'include' | 'exclude';

export type ThesisStatus =
    | 'assigned'
    | 'topic_submitted'
    | 'topic_approved'
    | 'in_progress'
    | 'ready_for_defense'
    | 'defended'
    | 'failed'
    | 'withdrawn';

export type SupervisionRequestStatus =
    | 'queued'
    | 'pending'
    | 'accepted'
    | 'rejected'
    | 'withdrawn'
    | 'expired';

export type WorkspaceUiMode =
    | 'admin_manage'
    | 'student_preparation'
    | 'student_selection'
    | 'student_unassigned_locked'
    | 'student_work_in_progress'
    | 'student_defense'
    | 'student_completed'
    | 'supervisor_preparation'
    | 'supervisor_selection'
    | 'supervisor_in_progress'
    | 'supervisor_defense'
    | 'supervisor_completed';

export interface CampaignOrgUnitRef {
    id: number;
    name: string;
    shortName: string | null;
    unitType: OrgUnitType;
    isActive: boolean;
    parentId: number | null;
    parentName: string | null;
    parentShortName: string | null;
}

export interface CampaignStatsSummary {
    groupsCount: number;
    eligibleStudentsCount: number;
    activeStudentsCount: number;
    pendingStudentsCount: number;
    assignedStudentsCount: number;
    unassignedStudentsCount: number;
    participatingSupervisorsCount: number;
    totalSupervisorQuota: number | null;
    pendingRequestsCount: number;
}

export interface CampaignMyThesisSummary {
    id: number;
    status: ThesisStatus;
    titleUk: string | null;
    titleEn: string | null;
    defenseGrade?: number | null;
    deadlinesMetPercent?: number | null;
    hasSubmittedReview?: boolean;
    assignedAt: string;
    defendedAt: string | null;
    supervisor: {
        userId: number;
        firstName: string;
        lastName: string;
        patronymic: string | null;
        email: string;
        academicDegree: string | null;
        academicTitle: string | null;
        position: string | null;
        departmentName: string | null;
        departmentShortName: string | null;
    };
}

export interface CampaignMySupervisorSummary {
    isParticipating: boolean;
    isExternal: boolean;
    overrideMaxStudents: number | null;
    effectiveQuota: number | null;
    note: string | null;
    assignedCount: number;
    remainingSlots: number | null;
    canEditQuota: boolean;
}

export interface CampaignListItem {
    id: number;
    name: string;
    degreeLevel: DegreeLevel;
    academicYear: string;
    status: CampaignStatus;
    description: string | null;
    defaultSupervisorQuota: number | null;
    maxActiveRequests: number;
    selectionStartsAt: string | null;
    selectionEndsAt: string | null;
    defenseStartsAt: string | null;
    defenseEndsAt: string | null;
    completedAt: string | null;
    createdAt: string;
    updatedAt: string;
    orgUnit: CampaignOrgUnitRef;
    stats: CampaignStatsSummary;
    myThesis: CampaignMyThesisSummary | null;
    mySupervisor: CampaignMySupervisorSummary | null;
    canManage: boolean;
    canDelete: boolean;
}

export interface CampaignsListResponse {
    viewerRole: UserRole;
    actor: AdminActor | null;
    items: CampaignListItem[];
    academicYears: string[];
}

export interface CampaignCatalogOrgUnit {
    id: number;
    parentId: number | null;
    unitType: OrgUnitType;
    name: string;
    shortName: string | null;
    parentName: string | null;
    parentShortName: string | null;
    activeDepartmentIds: number[];
}

export interface CampaignCatalogDepartment {
    id: number;
    parentId: number | null;
    name: string;
    shortName: string | null;
    parentName: string | null;
    parentShortName: string | null;
    activeGroupsCountByDegree: Record<DegreeLevel, number>;
    activeSupervisorsCount: number;
}

export interface CampaignCatalogGroup {
    id: number;
    name: string;
    enrollmentYear: number | null;
    degreeLevel: DegreeLevel;
    programId: number;
    programName: string;
    specialtyCode: string;
    departmentId: number;
    departmentName: string;
    departmentShortName: string | null;
    studentsTotal: number;
    activeStudentsCount: number;
}

export interface CampaignCatalogResponse {
    actor: AdminActor;
    orgUnits: CampaignCatalogOrgUnit[];
    departments: CampaignCatalogDepartment[];
    groups: CampaignCatalogGroup[];
}

export interface CampaignGroupItem {
    groupId: number;
    name: string;
    enrollmentYear: number | null;
    isActive: boolean;
    addedAt: string;
    programId: number;
    programName: string;
    specialtyCode: string;
    departmentId: number;
    departmentName: string;
    departmentShortName: string | null;
    studentsTotal: number;
    activeStudentsCount: number;
    pendingStudentsCount: number;
    assignedCount: number;
}

export interface CampaignSupervisorItem {
    userId: number;
    email: string;
    firstName: string;
    lastName: string;
    patronymic: string | null;
    accountStatus: UserAccountStatus;
    academicDegree: string | null;
    academicTitle: string | null;
    position: string | null;
    publicationsCount: number;
    priorSupervisedCount: number;
    researchInterests: string | null;
    department: CampaignOrgUnitRef | null;
    isFromSubtree: boolean;
    isExternal: boolean;
    hasOverride: boolean;
    isParticipating: boolean;
    overrideMaxStudents: number | null;
    effectiveQuota: number | null;
    note: string | null;
    assignedCount: number;
    remainingSlots: number | null;
}

export interface CampaignParticipantItem {
    userId: number;
    email: string;
    firstName: string;
    lastName: string;
    patronymic: string | null;
    accountStatus: UserAccountStatus;
    studentNumber: string;
    groupId: number | null;
    groupName: string | null;
    departmentShortName: string | null;
    eligibilitySource: 'group' | 'include_override' | 'thesis_only';
    overrideType: CampaignStudentOverrideType | null;
    overrideReason: string | null;
    thesis: CampaignMyThesisSummary | null;
}

export interface CampaignSupervisorThesisItem {
    id: number;
    status: ThesisStatus;
    titleUk: string | null;
    titleEn: string | null;
    assignedAt: string;
    defendedAt: string | null;
    student: {
        userId: number;
        firstName: string;
        lastName: string;
        patronymic: string | null;
        email: string;
        studentNumber: string;
        groupName: string | null;
    };
}

export interface CampaignSupervisionRequestItem {
    id: number;
    campaignId: number;
    status: SupervisionRequestStatus;
    priority: number;
    activatedAt: string | null;
    statusReason: string | null;
    proposedTitleUk: string | null;
    motivationMessage: string | null;
    supervisorComment: string | null;
    decidedAt: string | null;
    createdAt: string;
    updatedAt: string;
    student: {
        userId: number;
        firstName: string;
        lastName: string;
        patronymic: string | null;
        email: string;
        studentNumber: string;
        groupName: string | null;
    };
    supervisor: {
        userId: number;
        firstName: string;
        lastName: string;
        patronymic: string | null;
        email: string;
        academicDegree: string | null;
        academicTitle: string | null;
        position: string | null;
        departmentName: string | null;
        departmentShortName: string | null;
    };
}

export interface CampaignWorkspaceResponse {
    viewerRole: UserRole;
    uiMode: WorkspaceUiMode;
    campaign: CampaignListItem;
    groups: CampaignGroupItem[];
    supervisors: CampaignSupervisorItem[];
    participants: CampaignParticipantItem[];
    excludedStudents: CampaignParticipantItem[];
    myThesis: CampaignMyThesisSummary | null;
    mySupervisor: CampaignMySupervisorSummary | null;
    mySupervisedTheses: CampaignSupervisorThesisItem[];
    myRequests: CampaignSupervisionRequestItem[];
    incomingRequests: CampaignSupervisionRequestItem[];
    requests: CampaignSupervisionRequestItem[];
    warnings: string[];
}

export interface CampaignAnalyticsCriterion {
    key: string;
    code: string;
    name: string;
    description: string | null;
    category: 'academic' | 'review';
    unit: string;
    direction: CriterionDirection;
    reviewCriterionId: number | null;
}

export interface CampaignSupervisorAnalyticsItem {
    userId: number;
    reviewsCount: number;
    overallReviewScore: number | null;
    historicalDefendedCount: number;
    metrics: Record<string, number | null>;
}

export interface CampaignAnalyticsResponse {
    campaignId: number;
    criteria: CampaignAnalyticsCriterion[];
    supervisors: CampaignSupervisorAnalyticsItem[];
}

export interface CampaignSelectionSessionResponse {
    campaignId: number;
    state: Record<string, unknown> | null;
    updatedAt: string | null;
}

export interface CampaignCandidateStudent {
    userId: number;
    email: string;
    firstName: string;
    lastName: string;
    patronymic: string | null;
    accountStatus: UserAccountStatus;
    studentNumber: string;
    groupId: number | null;
    groupName: string | null;
    degreeLevel: DegreeLevel | null;
    departmentShortName: string | null;
    alreadyEligible: boolean;
}

export interface CampaignCandidateSupervisor {
    userId: number;
    email: string;
    firstName: string;
    lastName: string;
    patronymic: string | null;
    accountStatus: UserAccountStatus;
    academicDegree: string | null;
    academicTitle: string | null;
    position: string | null;
    departmentName: string | null;
    departmentShortName: string | null;
    alreadyInPool: boolean;
}

export interface ListCampaignsParams {
    status?: CampaignStatus;
    degreeLevel?: DegreeLevel;
    academicYear?: string;
    orgUnitId?: number;
    q?: string;
}

export interface CreateCampaignPayload {
    mode?: 'single' | 'per_department';
    orgUnitId: number;
    name: string;
    degreeLevel: DegreeLevel;
    academicYear: string;
    description?: string | null;
    defaultSupervisorQuota?: number | null;
    maxActiveRequests?: number;
    selectionStartsAt?: string | null;
    selectionEndsAt?: string | null;
    defenseStartsAt?: string | null;
    defenseEndsAt?: string | null;
    groupIds?: number[];
    departmentIds?: number[];
    prependDepartmentName?: boolean;
    autoAttachDepartmentGroups?: boolean;
    autoAttachEnrollmentYear?: number | null;
}

export interface UpdateCampaignPayload {
    name?: string;
    description?: string | null;
    defaultSupervisorQuota?: number | null;
    maxActiveRequests?: number;
    selectionStartsAt?: string | null;
    selectionEndsAt?: string | null;
    defenseStartsAt?: string | null;
    defenseEndsAt?: string | null;
}

export async function fetchCampaigns(
    params: ListCampaignsParams = {},
): Promise<CampaignsListResponse> {
    const { data } = await http.get<CampaignsListResponse>('/campaigns', { params });
    return data;
}

export async function fetchCampaignCatalog(): Promise<CampaignCatalogResponse> {
    const { data } = await http.get<CampaignCatalogResponse>('/campaigns/catalog');
    return data;
}

export async function createCampaign(
    payload: CreateCampaignPayload,
): Promise<{ created: CampaignListItem[]; count: number }> {
    const { data } = await http.post<{ created: CampaignListItem[]; count: number }>(
        '/campaigns',
        payload,
    );
    return data;
}

export async function fetchCampaignWorkspace(
    id: number,
): Promise<CampaignWorkspaceResponse> {
    const { data } = await http.get<CampaignWorkspaceResponse>(
        `/campaigns/${id}/workspace`,
    );
    return data;
}

export async function fetchCampaignAnalytics(
    id: number,
): Promise<CampaignAnalyticsResponse> {
    const { data } = await http.get<CampaignAnalyticsResponse>(
        `/campaigns/${id}/analytics`,
    );
    return data;
}

export async function fetchSelectionSession(
    id: number,
): Promise<CampaignSelectionSessionResponse> {
    const { data } = await http.get<CampaignSelectionSessionResponse>(
        `/campaigns/${id}/selection-session`,
    );
    return data;
}

export async function saveSelectionSession(
    id: number,
    state: Record<string, unknown>,
): Promise<CampaignSelectionSessionResponse> {
    const { data } = await http.put<CampaignSelectionSessionResponse>(
        `/campaigns/${id}/selection-session`,
        { state },
    );
    return data;
}

export async function submitMyThesisReview(
    campaignId: number,
    payload: {
        scores: Array<{ criterionId: number; score: number }>;
        comment?: string | null;
    },
): Promise<CampaignWorkspaceResponse> {
    const { data } = await http.post<CampaignWorkspaceResponse>(
        `/campaigns/${campaignId}/my-thesis/review`,
        payload,
    );
    return data;
}

export async function createSupervisionRequest(
    campaignId: number,
    payload: {
        supervisorUserId: number;
        proposedTitleUk?: string | null;
        motivationMessage?: string | null;
    },
): Promise<CampaignWorkspaceResponse> {
    const { data } = await http.post<CampaignWorkspaceResponse>(
        `/campaigns/${campaignId}/requests`,
        payload,
    );
    return data;
}

export async function withdrawSupervisionRequest(
    campaignId: number,
    requestId: number,
): Promise<CampaignWorkspaceResponse> {
    const { data } = await http.post<CampaignWorkspaceResponse>(
        `/campaigns/${campaignId}/requests/${requestId}/withdraw`,
    );
    return data;
}

export async function reorderSupervisionRequests(
    campaignId: number,
    requestIds: number[],
): Promise<CampaignWorkspaceResponse> {
    const { data } = await http.patch<CampaignWorkspaceResponse>(
        `/campaigns/${campaignId}/requests/reorder`,
        { requestIds },
    );
    return data;
}

export async function decideSupervisionRequest(
    campaignId: number,
    requestId: number,
    payload: {
        decision: 'accept' | 'reject';
        comment?: string | null;
    },
): Promise<CampaignWorkspaceResponse> {
    const { data } = await http.post<CampaignWorkspaceResponse>(
        `/campaigns/${campaignId}/requests/${requestId}/decision`,
        payload,
    );
    return data;
}

export async function updateCampaign(
    id: number,
    payload: UpdateCampaignPayload,
): Promise<CampaignWorkspaceResponse> {
    const { data } = await http.patch<CampaignWorkspaceResponse>(
        `/campaigns/${id}`,
        payload,
    );
    return data;
}

export async function updateCampaignStatus(
    id: number,
    status: CampaignStatus,
): Promise<CampaignWorkspaceResponse> {
    const { data } = await http.post<CampaignWorkspaceResponse>(
        `/campaigns/${id}/status`,
        { status },
    );
    return data;
}

export async function deleteCampaign(id: number): Promise<string> {
    const { data } = await http.delete<{ message: string }>(`/campaigns/${id}`);
    return data.message;
}

export async function attachCampaignGroups(
    id: number,
    groupIds: number[],
): Promise<CampaignWorkspaceResponse> {
    const { data } = await http.post<CampaignWorkspaceResponse>(
        `/campaigns/${id}/groups`,
        { groupIds },
    );
    return data;
}

export async function detachCampaignGroup(
    id: number,
    groupId: number,
): Promise<CampaignWorkspaceResponse> {
    const { data } = await http.delete<CampaignWorkspaceResponse>(
        `/campaigns/${id}/groups/${groupId}`,
    );
    return data;
}

export async function searchCampaignCandidateStudents(
    id: number,
    q: string,
): Promise<CampaignCandidateStudent[]> {
    const { data } = await http.get<CampaignCandidateStudent[]>(
        `/campaigns/${id}/candidate-students`,
        { params: { q } },
    );
    return data;
}

export async function upsertCampaignStudentOverride(
    id: number,
    studentUserId: number,
    payload: { overrideType: CampaignStudentOverrideType; reason?: string | null },
): Promise<CampaignWorkspaceResponse> {
    const { data } = await http.put<CampaignWorkspaceResponse>(
        `/campaigns/${id}/student-overrides/${studentUserId}`,
        payload,
    );
    return data;
}

export async function removeCampaignStudentOverride(
    id: number,
    studentUserId: number,
): Promise<CampaignWorkspaceResponse> {
    const { data } = await http.delete<CampaignWorkspaceResponse>(
        `/campaigns/${id}/student-overrides/${studentUserId}`,
    );
    return data;
}

export async function searchCampaignCandidateSupervisors(
    id: number,
    q: string,
): Promise<CampaignCandidateSupervisor[]> {
    const { data } = await http.get<CampaignCandidateSupervisor[]>(
        `/campaigns/${id}/candidate-supervisors`,
        { params: { q } },
    );
    return data;
}

export async function updateMySupervisorQuota(
    id: number,
    payload: {
        maxStudents?: number | null;
        note?: string | null;
    },
): Promise<CampaignWorkspaceResponse> {
    const { data } = await http.patch<CampaignWorkspaceResponse>(
        `/campaigns/${id}/my-quota`,
        payload,
    );
    return data;
}

export async function upsertCampaignSupervisor(
    id: number,
    supervisorUserId: number,
    payload: {
        isParticipating?: boolean;
        maxStudents?: number | null;
        note?: string | null;
    },
): Promise<CampaignWorkspaceResponse> {
    const { data } = await http.put<CampaignWorkspaceResponse>(
        `/campaigns/${id}/supervisors/${supervisorUserId}`,
        payload,
    );
    return data;
}

export async function removeCampaignSupervisor(
    id: number,
    supervisorUserId: number,
): Promise<CampaignWorkspaceResponse> {
    const { data } = await http.delete<CampaignWorkspaceResponse>(
        `/campaigns/${id}/supervisors/${supervisorUserId}`,
    );
    return data;
}

export async function assignCampaignThesis(
    id: number,
    payload: {
        studentUserId: number;
        supervisorUserId: number;
        titleUk?: string | null;
        titleEn?: string | null;
        ignoreQuota?: boolean;
    },
): Promise<CampaignWorkspaceResponse> {
    const { data } = await http.post<CampaignWorkspaceResponse>(
        `/campaigns/${id}/theses`,
        payload,
    );
    return data;
}

export async function updateCampaignThesis(
    id: number,
    thesisId: number,
    payload: {
        supervisorUserId?: number;
        status?: ThesisStatus;
        titleUk?: string | null;
        titleEn?: string | null;
        ignoreQuota?: boolean;
    },
): Promise<CampaignWorkspaceResponse> {
    const { data } = await http.patch<CampaignWorkspaceResponse>(
        `/campaigns/${id}/theses/${thesisId}`,
        payload,
    );
    return data;
}

export async function removeCampaignThesis(
    id: number,
    thesisId: number,
): Promise<CampaignWorkspaceResponse> {
    const { data } = await http.delete<CampaignWorkspaceResponse>(
        `/campaigns/${id}/theses/${thesisId}`,
    );
    return data;
}
