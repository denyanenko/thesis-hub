import type { DegreeLevel } from '../educational-programs/educational-programs.types.js';
import type { AdminActor, OrgUnitType } from '../org-units/org-units.types.js';
import type { CriterionDirection } from '../review-criteria/review-criteria.types.js';
import type { UserAccountStatus, UserRole } from '../users/users.types.js';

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

export type TopicApprovalStatus = 'none' | 'pending' | 'approved' | 'rejected';

export type SupervisionRequestStatus =
  | 'queued'
  | 'pending'
  | 'accepted'
  | 'rejected'
  | 'withdrawn'
  | 'expired';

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

export interface CampaignDefenseStats {
  totalThesesCount: number;
  readyForDefenseCount: number;
  defendedCount: number;
  gradedCount: number;
  failedCount: number;
  averageDefenseGrade: number | null;
  submittedReviewsCount: number;
  eligibleForReviewCount: number;
}

export interface SendSupervisorReviewRemindersResponse {
  sentCount: number;
  message: string;
}

export interface CampaignMyThesisSummary {
  id: number;
  status: ThesisStatus;
  titleUk: string | null;
  titleEn: string | null;
  topicApprovalStatus: TopicApprovalStatus;
  proposedTitleUk: string | null;
  proposedTitleEn: string | null;
  topicStudentComment: string | null;
  topicReviewComment: string | null;
  topicSubmittedAt: string | null;
  topicApprovedAt: string | null;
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
  requireEnglishTitle: boolean;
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

export interface BulkCreateCampaignsResponse {
  created: CampaignListItem[];
  count: number;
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
  topicApprovalStatus: TopicApprovalStatus;
  proposedTitleUk: string | null;
  proposedTitleEn: string | null;
  topicStudentComment: string | null;
  topicReviewComment: string | null;
  topicSubmittedAt: string | null;
  topicApprovedAt: string | null;
  defenseGrade: number | null;
  deadlinesMetPercent: number | null;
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
  proposedTitleUk: string | null;
  motivationMessage: string | null;
  supervisorComment: string | null;
  statusReason: string | null;
  activatedAt: string | null;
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

export interface CampaignWorkspaceResponse {
  viewerRole: UserRole;
  uiMode: WorkspaceUiMode;
  campaign: CampaignListItem;
  groups: CampaignGroupItem[];
  supervisors: CampaignSupervisorItem[];
  participants: CampaignParticipantItem[];
  excludedStudents: CampaignParticipantItem[];
  defenseStats: CampaignDefenseStats | null;
  myThesis: CampaignMyThesisSummary | null;
  mySupervisor: CampaignMySupervisorSummary | null;
  mySupervisedTheses: CampaignSupervisorThesisItem[];
  myRequests: CampaignSupervisionRequestItem[];
  incomingRequests: CampaignSupervisionRequestItem[];
  requests: CampaignSupervisionRequestItem[];
  warnings: string[];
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
