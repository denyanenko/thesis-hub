import { ForbiddenException } from '@nestjs/common';
import { desc, eq, inArray, or } from 'drizzle-orm';
import type { DrizzleDB } from '../database/database.module.js';
import {
  campaignGroups,
  campaignStudentOverrides,
  campaignSupervisors,
  educationalPrograms,
  groups,
  specialties,
  students,
  supervisionRequests,
  supervisors,
  theses,
  thesisReviewSubmissions,
  users,
} from '../database/schema.js';
import type { DegreeLevel } from '../educational-programs/educational-programs.types.js';
import type { AdminActor } from '../org-units/org-units.types.js';
import type { UserAccountStatus, UserRole } from '../users/users.types.js';
import {
  buildOrgUnitRef,
  collectSubtreeIds,
  compareUk,
  computeWorkspaceUiMode,
  deriveAccountStatus,
  SUPERVISION_REQUEST_STATUS_ORDER,
  type OrgUnitCompact,
} from './campaigns.helpers.js';
import type {
  CampaignDefenseStats,
  CampaignGroupItem,
  CampaignListItem,
  CampaignMySupervisorSummary,
  CampaignMyThesisSummary,
  CampaignParticipantItem,
  CampaignStatsSummary,
  CampaignStatus,
  CampaignStudentOverrideType,
  CampaignSupervisionRequestItem,
  CampaignSupervisorItem,
  CampaignSupervisorThesisItem,
  CampaignWorkspaceResponse,
} from './campaigns.types.js';

export interface CampaignRow {
  id: number;
  orgUnitId: number;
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
  createdByUserId: number | null;
  createdAt: string;
  updatedAt: string;
}

export async function buildCampaignWorkspace(
  db: DrizzleDB,
  params: {
    campaign: CampaignRow;
    viewerUserId: number;
    viewerRole: UserRole;
    adminScopeSet: Set<number> | null;
    unitsById: Map<number, OrgUnitCompact>;
    childrenMap: Map<number, number[]>;
  },
): Promise<CampaignWorkspaceResponse> {
  const {
    campaign,
    viewerUserId,
    viewerRole,
    adminScopeSet,
    unitsById,
    childrenMap,
  } = params;

  const campaignSubtreeIds = collectSubtreeIds(campaign.orgUnitId, childrenMap);

  const [
    attachedGroupRows,
    overrideRows,
    supervisorOverrideRows,
    thesisRows,
    subtreeSupervisorsRows,
    requestRows,
  ] = await Promise.all([
    db
      .select({
        groupId: campaignGroups.groupId,
        addedAt: campaignGroups.addedAt,
        name: groups.name,
        enrollmentYear: groups.enrollmentYear,
        isActive: groups.isActive,
        programId: educationalPrograms.id,
        programName: educationalPrograms.name,
        specialtyCode: specialties.code,
        departmentId: educationalPrograms.orgUnitId,
      })
      .from(campaignGroups)
      .innerJoin(groups, eq(campaignGroups.groupId, groups.id))
      .innerJoin(
        educationalPrograms,
        eq(groups.educationalProgramId, educationalPrograms.id),
      )
      .innerJoin(
        specialties,
        eq(educationalPrograms.specialtyId, specialties.id),
      )
      .where(eq(campaignGroups.campaignId, campaign.id)),

    db
      .select()
      .from(campaignStudentOverrides)
      .where(eq(campaignStudentOverrides.campaignId, campaign.id)),

    db
      .select()
      .from(campaignSupervisors)
      .where(eq(campaignSupervisors.campaignId, campaign.id)),

    db.select().from(theses).where(eq(theses.campaignId, campaign.id)),

    db
      .select({
        userId: supervisors.userId,
        academicDegree: supervisors.academicDegree,
        academicTitle: supervisors.academicTitle,
        position: supervisors.position,
        publicationsCount: supervisors.publicationsCount,
        priorSupervisedCount: supervisors.priorSupervisedCount,
        researchInterests: supervisors.researchInterests,
        orgUnitId: supervisors.orgUnitId,
        email: users.email,
        firstName: users.firstName,
        lastName: users.lastName,
        patronymic: users.patronymic,
        isActive: users.isActive,
        passwordHash: users.passwordHash,
      })
      .from(supervisors)
      .innerJoin(users, eq(supervisors.userId, users.id))
      .where(inArray(supervisors.orgUnitId, Array.from(campaignSubtreeIds))),

    db
      .select()
      .from(supervisionRequests)
      .where(eq(supervisionRequests.campaignId, campaign.id))
      .orderBy(desc(supervisionRequests.createdAt)),
  ]);

  const attachedGroupIds = attachedGroupRows.map((g) => g.groupId);
  const extraStudentIds = Array.from(
    new Set([
      ...overrideRows.map((o) => o.studentUserId),
      ...thesisRows.map((t) => t.studentUserId),
      ...requestRows.map((r) => r.studentUserId),
    ]),
  );

  const studentQueryConditions = [];
  if (attachedGroupIds.length > 0) {
    studentQueryConditions.push(inArray(students.groupId, attachedGroupIds));
  }
  if (extraStudentIds.length > 0) {
    studentQueryConditions.push(inArray(students.userId, extraStudentIds));
  }

  const relevantStudentsRows =
    studentQueryConditions.length > 0
      ? await db
          .select({
            userId: students.userId,
            studentNumber: students.studentNumber,
            groupId: students.groupId,
            groupName: groups.name,
            departmentId: educationalPrograms.orgUnitId,
            email: users.email,
            firstName: users.firstName,
            lastName: users.lastName,
            patronymic: users.patronymic,
            isActive: users.isActive,
            passwordHash: users.passwordHash,
          })
          .from(students)
          .innerJoin(users, eq(students.userId, users.id))
          .leftJoin(groups, eq(students.groupId, groups.id))
          .leftJoin(
            educationalPrograms,
            eq(groups.educationalProgramId, educationalPrograms.id),
          )
          .where(or(...studentQueryConditions))
      : [];

  const subtreeSupIds = new Set(subtreeSupervisorsRows.map((s) => s.userId));
  const extraSupervisorIds = Array.from(
    new Set([
      ...supervisorOverrideRows.map((s) => s.supervisorUserId),
      ...thesisRows.map((t) => t.supervisorUserId),
      ...requestRows.map((r) => r.supervisorUserId),
    ]),
  ).filter((id) => !subtreeSupIds.has(id));

  const extraSupervisorsRows =
    extraSupervisorIds.length > 0
      ? await db
          .select({
            userId: supervisors.userId,
            academicDegree: supervisors.academicDegree,
            academicTitle: supervisors.academicTitle,
            position: supervisors.position,
            publicationsCount: supervisors.publicationsCount,
            priorSupervisedCount: supervisors.priorSupervisedCount,
            researchInterests: supervisors.researchInterests,
            orgUnitId: supervisors.orgUnitId,
            email: users.email,
            firstName: users.firstName,
            lastName: users.lastName,
            patronymic: users.patronymic,
            isActive: users.isActive,
            passwordHash: users.passwordHash,
          })
          .from(supervisors)
          .innerJoin(users, eq(supervisors.userId, users.id))
          .where(inArray(supervisors.userId, extraSupervisorIds))
      : [];

  const allSupervisorRows = [
    ...subtreeSupervisorsRows,
    ...extraSupervisorsRows,
  ];
  const supervisorRowById = new Map(
    allSupervisorRows.map((s) => [s.userId, s]),
  );
  const studentRowById = new Map(
    relevantStudentsRows.map((s) => [s.userId, s]),
  );
  const supervisorOverrideById = new Map(
    supervisorOverrideRows.map((o) => [o.supervisorUserId, o]),
  );

  const activeThesesBySupervisor = new Map<number, number>();
  const thesisByStudentId = new Map<number, (typeof thesisRows)[number]>();
  for (const t of thesisRows) {
    thesisByStudentId.set(t.studentUserId, t);
    if (t.status !== 'withdrawn') {
      activeThesesBySupervisor.set(
        t.supervisorUserId,
        (activeThesesBySupervisor.get(t.supervisorUserId) ?? 0) + 1,
      );
    }
  }

  const fullSupervisorsList: CampaignSupervisorItem[] = allSupervisorRows
    .map((s) => {
      const isFromSubtree = subtreeSupIds.has(s.userId);
      const override = supervisorOverrideById.get(s.userId);
      const accountStatus = deriveAccountStatus(s.isActive, s.passwordHash);
      const assignedCount = activeThesesBySupervisor.get(s.userId) ?? 0;

      if (
        accountStatus === 'deactivated' &&
        !override &&
        assignedCount === 0
      ) {
        return null;
      }

      const isParticipating = override
        ? override.isParticipating
        : isFromSubtree && accountStatus === 'active';
      const effectiveQuota =
        override && override.maxStudents !== null
          ? override.maxStudents
          : campaign.defaultSupervisorQuota;
      const remainingSlots =
        effectiveQuota !== null
          ? Math.max(0, effectiveQuota - assignedCount)
          : null;

      return {
        userId: s.userId,
        email: s.email,
        firstName: s.firstName,
        lastName: s.lastName,
        patronymic: s.patronymic,
        accountStatus,
        academicDegree: s.academicDegree,
        academicTitle: s.academicTitle,
        position: s.position,
        publicationsCount: s.publicationsCount ?? 0,
        priorSupervisedCount: s.priorSupervisedCount ?? 0,
        researchInterests: s.researchInterests ?? null,
        department: buildOrgUnitRef(s.orgUnitId, unitsById),
        isFromSubtree,
        isExternal: !isFromSubtree,
        hasOverride: Boolean(override),
        isParticipating,
        overrideMaxStudents: override?.maxStudents ?? null,
        effectiveQuota,
        note: override?.note ?? null,
        assignedCount,
        remainingSlots,
      };
    })
    .filter((item): item is CampaignSupervisorItem => item !== null)
    .sort((a, b) => {
      if (a.isParticipating !== b.isParticipating) {
        return a.isParticipating ? -1 : 1;
      }
      const ln = compareUk(a.lastName, b.lastName);
      if (ln !== 0) return ln;
      return compareUk(a.firstName, b.firstName);
    });

  const overrideByStudentId = new Map(
    overrideRows.map((o) => [o.studentUserId, o]),
  );
  const attachedGroupIdSet = new Set(attachedGroupIds);

  const buildThesisSummary = (
    thesis: (typeof thesisRows)[number] | undefined,
  ): CampaignMyThesisSummary | null => {
    if (!thesis) return null;
    const sup = supervisorRowById.get(thesis.supervisorUserId);
    const supDept =
      sup && sup.orgUnitId !== null ? unitsById.get(sup.orgUnitId) : undefined;
    return {
      id: thesis.id,
      status: thesis.status,
      titleUk: thesis.titleUk,
      titleEn: thesis.titleEn,
      topicApprovalStatus: thesis.topicApprovalStatus,
      proposedTitleUk: thesis.proposedTitleUk ?? null,
      proposedTitleEn: thesis.proposedTitleEn ?? null,
      topicStudentComment: thesis.topicStudentComment ?? null,
      topicReviewComment: thesis.topicReviewComment ?? null,
      topicSubmittedAt: thesis.topicSubmittedAt ?? null,
      topicApprovedAt: thesis.topicApprovedAt ?? null,
      defenseGrade: thesis.defenseGrade ?? null,
      deadlinesMetPercent: thesis.deadlinesMetPercent ?? null,
      assignedAt: thesis.assignedAt,
      defendedAt: thesis.defendedAt,
      supervisor: {
        userId: thesis.supervisorUserId,
        firstName: sup?.firstName ?? '',
        lastName: sup?.lastName ?? '',
        patronymic: sup?.patronymic ?? null,
        email: sup?.email ?? '',
        academicDegree: sup?.academicDegree ?? null,
        academicTitle: sup?.academicTitle ?? null,
        position: sup?.position ?? null,
        departmentName: supDept?.name ?? null,
        departmentShortName: supDept?.shortName ?? null,
      },
    };
  };

  const participants: CampaignParticipantItem[] = [];
  const excludedStudents: CampaignParticipantItem[] = [];

  for (const s of relevantStudentsRows) {
    const accountStatus = deriveAccountStatus(s.isActive, s.passwordHash);
    const override = overrideByStudentId.get(s.userId);
    const thesis = thesisByStudentId.get(s.userId);
    const inAttachedGroup =
      s.groupId !== null && attachedGroupIdSet.has(s.groupId);

    if (accountStatus === 'deactivated' && !thesis && !override) {
      continue;
    }

    const dept =
      s.departmentId !== null ? unitsById.get(s.departmentId) : undefined;

    const baseItem: Omit<CampaignParticipantItem, 'eligibilitySource'> = {
      userId: s.userId,
      email: s.email,
      firstName: s.firstName,
      lastName: s.lastName,
      patronymic: s.patronymic,
      accountStatus,
      studentNumber: s.studentNumber,
      groupId: s.groupId,
      groupName: s.groupName,
      departmentShortName: dept?.shortName ?? dept?.name ?? null,
      overrideType: override?.overrideType ?? null,
      overrideReason: override?.reason ?? null,
      thesis: buildThesisSummary(thesis),
    };

    if (override?.overrideType === 'exclude' && !thesis) {
      excludedStudents.push({
        ...baseItem,
        eligibilitySource: 'group',
      });
      continue;
    }

    if (thesis) {
      participants.push({
        ...baseItem,
        eligibilitySource: inAttachedGroup
          ? 'group'
          : override?.overrideType === 'include'
            ? 'include_override'
            : 'thesis_only',
      });
    } else if (inAttachedGroup) {
      participants.push({
        ...baseItem,
        eligibilitySource: 'group',
      });
    } else if (override?.overrideType === 'include') {
      participants.push({
        ...baseItem,
        eligibilitySource: 'include_override',
      });
    }
  }

  const sortParticipants = (
    a: CampaignParticipantItem,
    b: CampaignParticipantItem,
  ) => {
    const grp = compareUk(a.groupName ?? 'ЯЯЯ', b.groupName ?? 'ЯЯЯ');
    if (grp !== 0) return grp;
    const ln = compareUk(a.lastName, b.lastName);
    if (ln !== 0) return ln;
    return compareUk(a.firstName, b.firstName);
  };
  participants.sort(sortParticipants);
  excludedStudents.sort(sortParticipants);

  const myParticipant =
    viewerRole === 'student'
      ? participants.find((p) => p.userId === viewerUserId)
      : undefined;
  const myThesis = myParticipant?.thesis ?? null;

  const mySupervisorItem =
    viewerRole === 'supervisor'
      ? fullSupervisorsList.find((s) => s.userId === viewerUserId)
      : undefined;

  if (viewerRole === 'student') {
    if (!myParticipant) {
      throw new ForbiddenException(
        'Ви не належите до списку учасників цієї кампанії',
      );
    }
    if (campaign.status === 'draft' && !myThesis) {
      throw new ForbiddenException(
        'Ця кампанія ще перебуває на етапі підготовки',
      );
    }
    if (campaign.status === 'completed' && !myThesis) {
      throw new ForbiddenException(
        'Ця кампанія вже завершена, і у вас немає закріпленої роботи в її межах',
      );
    }

    if (myThesis && myThesis.status === 'defended') {
      const [submission] = await db
        .select({ thesisId: thesisReviewSubmissions.thesisId })
        .from(thesisReviewSubmissions)
        .where(eq(thesisReviewSubmissions.thesisId, myThesis.id))
        .limit(1);
      myThesis.hasSubmittedReview = Boolean(submission);
    }
  }

  if (viewerRole === 'supervisor') {
    if (
      !mySupervisorItem ||
      (!mySupervisorItem.isParticipating && mySupervisorItem.assignedCount === 0)
    ) {
      throw new ForbiddenException('Ви не берете участі в цій кампанії');
    }
  }

  const groupStatsMap = new Map<
    number,
    { total: number; active: number; pending: number; assigned: number }
  >();
  for (const p of participants) {
    if (p.groupId === null) continue;
    const entry = groupStatsMap.get(p.groupId) ?? {
      total: 0,
      active: 0,
      pending: 0,
      assigned: 0,
    };
    entry.total += 1;
    if (p.accountStatus === 'active') entry.active += 1;
    if (p.accountStatus === 'pending_activation') entry.pending += 1;
    if (p.thesis && p.thesis.status !== 'withdrawn') entry.assigned += 1;
    groupStatsMap.set(p.groupId, entry);
  }

  const groupItems: CampaignGroupItem[] = attachedGroupRows
    .map((g) => {
      const dept = unitsById.get(g.departmentId);
      const st = groupStatsMap.get(g.groupId) ?? {
        total: 0,
        active: 0,
        pending: 0,
        assigned: 0,
      };
      return {
        groupId: g.groupId,
        name: g.name,
        enrollmentYear: g.enrollmentYear,
        isActive: g.isActive,
        addedAt: g.addedAt,
        programId: g.programId,
        programName: g.programName,
        specialtyCode: g.specialtyCode,
        departmentId: g.departmentId,
        departmentName: dept?.name ?? '',
        departmentShortName: dept?.shortName ?? null,
        studentsTotal: st.total,
        activeStudentsCount: st.active,
        pendingStudentsCount: st.pending,
        assignedCount: st.assigned,
      };
    })
    .sort((a, b) => compareUk(a.name, b.name));

  const participatingActiveSupervisors = fullSupervisorsList.filter(
    (s) => s.isParticipating && s.accountStatus === 'active',
  );
  const hasUnlimitedQuota = participatingActiveSupervisors.some(
    (s) => s.effectiveQuota === null,
  );
  const totalSupervisorQuota =
    participatingActiveSupervisors.length === 0
      ? 0
      : hasUnlimitedQuota
        ? null
        : participatingActiveSupervisors.reduce(
            (sum, s) => sum + (s.effectiveQuota ?? 0),
            0,
          );

  const activeStudentsCount = participants.filter(
    (p) => p.accountStatus === 'active',
  ).length;
  const pendingStudentsCount = participants.filter(
    (p) => p.accountStatus === 'pending_activation',
  ).length;
  const assignedStudentsCount = participants.filter(
    (p) => p.thesis !== null && p.thesis.status !== 'withdrawn',
  ).length;
  const unassignedStudentsCount = Math.max(
    0,
    participants.length - assignedStudentsCount,
  );

  const allMappedRequests: CampaignSupervisionRequestItem[] = requestRows
    .map((req) => {
      const st = studentRowById.get(req.studentUserId);
      const sup = supervisorRowById.get(req.supervisorUserId);
      const supDept =
        sup && sup.orgUnitId !== null
          ? unitsById.get(sup.orgUnitId)
          : undefined;
      return {
        id: req.id,
        campaignId: req.campaignId,
        status: req.status,
        priority: req.priority,
        proposedTitleUk: req.proposedTitleUk,
        motivationMessage: req.motivationMessage,
        supervisorComment: req.supervisorComment,
        statusReason: req.statusReason ?? null,
        activatedAt: req.activatedAt ?? null,
        decidedAt: req.decidedAt,
        createdAt: req.createdAt,
        updatedAt: req.updatedAt,
        student: {
          userId: req.studentUserId,
          firstName: st?.firstName ?? '',
          lastName: st?.lastName ?? '',
          patronymic: st?.patronymic ?? null,
          email: st?.email ?? '',
          studentNumber: st?.studentNumber ?? '',
          groupName: st?.groupName ?? null,
        },
        supervisor: {
          userId: req.supervisorUserId,
          firstName: sup?.firstName ?? '',
          lastName: sup?.lastName ?? '',
          patronymic: sup?.patronymic ?? null,
          email: sup?.email ?? '',
          academicDegree: sup?.academicDegree ?? null,
          academicTitle: sup?.academicTitle ?? null,
          position: sup?.position ?? null,
          departmentName: supDept?.name ?? null,
          departmentShortName: supDept?.shortName ?? null,
        },
      };
    })
    .sort((a, b) => {
      const statusCmp =
        SUPERVISION_REQUEST_STATUS_ORDER[a.status] -
        SUPERVISION_REQUEST_STATUS_ORDER[b.status];
      if (statusCmp !== 0) return statusCmp;
      if (a.status === 'pending' || a.status === 'queued') {
        if (a.priority !== b.priority) return a.priority - b.priority;
        return a.createdAt.localeCompare(b.createdAt);
      }
      return b.createdAt.localeCompare(a.createdAt);
    });

  const pendingRequestsCount = allMappedRequests.filter(
    (r) => r.status === 'pending',
  ).length;

  const stats: CampaignStatsSummary = {
    groupsCount: groupItems.length,
    eligibleStudentsCount: participants.length,
    activeStudentsCount,
    pendingStudentsCount,
    assignedStudentsCount,
    unassignedStudentsCount,
    participatingSupervisorsCount: participatingActiveSupervisors.length,
    totalSupervisorQuota,
    pendingRequestsCount,
  };

  const canEditOwnQuota =
    campaign.status === 'draft' || campaign.status === 'supervisor_selection';

  const mySupervisorSummary: CampaignMySupervisorSummary | null =
    mySupervisorItem
      ? {
          isParticipating: mySupervisorItem.isParticipating,
          isExternal: mySupervisorItem.isExternal,
          overrideMaxStudents: mySupervisorItem.overrideMaxStudents,
          effectiveQuota: mySupervisorItem.effectiveQuota,
          note: mySupervisorItem.note,
          assignedCount: mySupervisorItem.assignedCount,
          remainingSlots: mySupervisorItem.remainingSlots,
          canEditQuota: mySupervisorItem.isParticipating && canEditOwnQuota,
        }
      : null;

  const mySupervisedTheses: CampaignSupervisorThesisItem[] =
    viewerRole === 'supervisor'
      ? participants
          .filter(
            (p) =>
              p.thesis !== null && p.thesis.supervisor.userId === viewerUserId,
          )
          .map((p) => ({
            id: p.thesis!.id,
            status: p.thesis!.status,
            titleUk: p.thesis!.titleUk,
            titleEn: p.thesis!.titleEn,
            topicApprovalStatus: p.thesis!.topicApprovalStatus,
            proposedTitleUk: p.thesis!.proposedTitleUk,
            proposedTitleEn: p.thesis!.proposedTitleEn,
            topicStudentComment: p.thesis!.topicStudentComment,
            topicReviewComment: p.thesis!.topicReviewComment,
            topicSubmittedAt: p.thesis!.topicSubmittedAt,
            topicApprovedAt: p.thesis!.topicApprovedAt,
            defenseGrade: p.thesis!.defenseGrade ?? null,
            deadlinesMetPercent: p.thesis!.deadlinesMetPercent ?? null,
            assignedAt: p.thesis!.assignedAt,
            defendedAt: p.thesis!.defendedAt,
            student: {
              userId: p.userId,
              firstName: p.firstName,
              lastName: p.lastName,
              patronymic: p.patronymic,
              email: p.email,
              studentNumber: p.studentNumber,
              groupName: p.groupName,
            },
          }))
      : [];

  const warnings: string[] = [];
  if (viewerRole === 'admin') {
    if (participants.length === 0) {
      warnings.push(
        'До кампанії ще не підключено жодного студента (додайте академічні групи або окремих студентів).',
      );
    }
    if (participatingActiveSupervisors.length === 0) {
      warnings.push(
        'У пулі кампанії немає жодного активного наукового керівника.',
      );
    } else if (
      totalSupervisorQuota !== null &&
      totalSupervisorQuota < participants.length
    ) {
      warnings.push(
        `Сумарна квота керівників (${totalSupervisorQuota}) менша за кількість студентів у кампанії (${participants.length}).`,
      );
    }
    if (
      unassignedStudentsCount > 0 &&
      (campaign.status === 'supervisor_selection' ||
        campaign.status === 'in_progress')
    ) {
      warnings.push(
        `Без закріпленого керівника залишаються ${unassignedStudentsCount} студентів.`,
      );
    }
    if (pendingStudentsCount > 0 && campaign.status !== 'completed') {
      warnings.push(
        `${pendingStudentsCount} студентів із підключених груп ще не активували акаунт за запрошенням (щойно вони активуються — автоматично отримають доступ).`,
      );
    }
    if (
      pendingRequestsCount > 0 &&
      campaign.status !== 'supervisor_selection' &&
      campaign.status !== 'draft'
    ) {
      warnings.push(
        `У кампанії залишаються нерозглянутими ${pendingRequestsCount} заявок на керівництво.`,
      );
    }
  }

  const orgUnitRef = buildOrgUnitRef(campaign.orgUnitId, unitsById)!;
  const canManage =
    viewerRole === 'admin' &&
    (adminScopeSet === null || adminScopeSet.has(campaign.orgUnitId));

  const campaignItem: CampaignListItem = {
    id: campaign.id,
    name: campaign.name,
    degreeLevel: campaign.degreeLevel,
    academicYear: campaign.academicYear,
    status: campaign.status,
    description: campaign.description,
    defaultSupervisorQuota: campaign.defaultSupervisorQuota,
    maxActiveRequests: campaign.maxActiveRequests,
    requireEnglishTitle: campaign.requireEnglishTitle,
    selectionStartsAt: campaign.selectionStartsAt,
    selectionEndsAt: campaign.selectionEndsAt,
    defenseStartsAt: campaign.defenseStartsAt,
    defenseEndsAt: campaign.defenseEndsAt,
    completedAt: campaign.completedAt,
    createdAt: campaign.createdAt,
    updatedAt: campaign.updatedAt,
    orgUnit: orgUnitRef,
    stats,
    myThesis,
    mySupervisor: mySupervisorSummary,
    canManage,
    canDelete:
      canManage &&
      campaign.status === 'draft' &&
      thesisRows.length === 0 &&
      requestRows.length === 0,
  };

  let defenseStats: CampaignDefenseStats | null = null;
  if (viewerRole === 'admin') {
    const activeTheses = thesisRows.filter((t) => t.status !== 'withdrawn');
    const defendedTheses = activeTheses.filter((t) => t.status === 'defended');
    const gradedTheses = defendedTheses.filter(
      (t) => t.defenseGrade !== null && t.defenseGrade !== undefined,
    );
    const readyForDefenseCount = activeTheses.filter(
      (t) => t.status === 'ready_for_defense',
    ).length;
    const failedCount = activeTheses.filter(
      (t) => t.status === 'failed',
    ).length;
    const averageDefenseGrade =
      gradedTheses.length > 0
        ? Math.round(
            (gradedTheses.reduce((sum, t) => sum + Number(t.defenseGrade), 0) /
              gradedTheses.length) *
              10,
          ) / 10
        : null;

    let submittedReviewsCount = 0;
    const defendedThesisIds = defendedTheses.map((t) => t.id);
    if (defendedThesisIds.length > 0) {
      const submittedRows = await db
        .select({ thesisId: thesisReviewSubmissions.thesisId })
        .from(thesisReviewSubmissions)
        .where(inArray(thesisReviewSubmissions.thesisId, defendedThesisIds));
      submittedReviewsCount = submittedRows.length;
    }

    defenseStats = {
      totalThesesCount: activeTheses.length,
      readyForDefenseCount,
      defendedCount: defendedTheses.length,
      gradedCount: gradedTheses.length,
      failedCount,
      averageDefenseGrade,
      submittedReviewsCount,
      eligibleForReviewCount: gradedTheses.length,
    };
  }

  const uiMode = computeWorkspaceUiMode(viewerRole, campaign.status, myThesis);

  const visibleSupervisors =
    viewerRole === 'admin'
      ? fullSupervisorsList
      : participatingActiveSupervisors;

  return {
    viewerRole,
    uiMode,
    campaign: campaignItem,
    groups: viewerRole === 'admin' ? groupItems : [],
    supervisors: visibleSupervisors,
    participants: viewerRole === 'admin' ? participants : [],
    excludedStudents: viewerRole === 'admin' ? excludedStudents : [],
    defenseStats,
    myThesis,
    mySupervisor: mySupervisorSummary,
    mySupervisedTheses,
    myRequests:
      viewerRole === 'student'
        ? allMappedRequests.filter((r) => r.student.userId === viewerUserId)
        : [],
    incomingRequests:
      viewerRole === 'supervisor'
        ? allMappedRequests.filter(
            (r) =>
              r.supervisor.userId === viewerUserId &&
              r.status !== 'queued' &&
              r.activatedAt !== null,
          )
        : [],
    requests: viewerRole === 'admin' ? allMappedRequests : [],
    warnings,
  };
}

export async function hydrateCampaignListItems(
  db: DrizzleDB,
  params: {
    rows: CampaignRow[];
    viewerUserId: number;
    viewerRole: UserRole;
    actor: AdminActor | null;
    adminScopeSet: Set<number> | null;
    unitsById: Map<number, OrgUnitCompact>;
    childrenMap: Map<number, number[]>;
    studentGroupId: number | null;
    supervisorDeptId: number | null;
  },
): Promise<CampaignListItem[]> {
  const {
    rows,
    viewerUserId,
    viewerRole,
    actor,
    adminScopeSet,
    unitsById,
    childrenMap,
    studentGroupId,
    supervisorDeptId,
  } = params;

  if (rows.length === 0) return [];

  const campaignIds = rows.map((r) => r.id);

  const [
    allCampaignGroups,
    allOverrides,
    allSupOverrides,
    allTheses,
    allStudents,
    allSupervisors,
    allRequests,
  ] = await Promise.all([
    db
      .select()
      .from(campaignGroups)
      .where(inArray(campaignGroups.campaignId, campaignIds)),
    db
      .select()
      .from(campaignStudentOverrides)
      .where(inArray(campaignStudentOverrides.campaignId, campaignIds)),
    db
      .select()
      .from(campaignSupervisors)
      .where(inArray(campaignSupervisors.campaignId, campaignIds)),
    db
      .select()
      .from(theses)
      .where(inArray(theses.campaignId, campaignIds)),
    db
      .select({
        userId: students.userId,
        groupId: students.groupId,
        isActive: users.isActive,
        passwordHash: users.passwordHash,
      })
      .from(students)
      .innerJoin(users, eq(students.userId, users.id)),
    db
      .select({
        userId: supervisors.userId,
        orgUnitId: supervisors.orgUnitId,
        academicDegree: supervisors.academicDegree,
        academicTitle: supervisors.academicTitle,
        position: supervisors.position,
        firstName: users.firstName,
        lastName: users.lastName,
        patronymic: users.patronymic,
        email: users.email,
        isActive: users.isActive,
        passwordHash: users.passwordHash,
      })
      .from(supervisors)
      .innerJoin(users, eq(supervisors.userId, users.id)),
    db
      .select({
        campaignId: supervisionRequests.campaignId,
        status: supervisionRequests.status,
      })
      .from(supervisionRequests)
      .where(inArray(supervisionRequests.campaignId, campaignIds)),
  ]);

  const studentsByGroup = new Map<
    number,
    Array<{ userId: number; status: UserAccountStatus }>
  >();
  const studentStatusById = new Map<number, UserAccountStatus>();
  for (const s of allStudents) {
    const st = deriveAccountStatus(s.isActive, s.passwordHash);
    studentStatusById.set(s.userId, st);
    if (s.groupId !== null && st !== 'deactivated') {
      const list = studentsByGroup.get(s.groupId) ?? [];
      list.push({ userId: s.userId, status: st });
      studentsByGroup.set(s.groupId, list);
    }
  }

  const supervisorsById = new Map(allSupervisors.map((s) => [s.userId, s]));
  const activeSupervisorsByDept = new Map<number, number[]>();
  for (const s of allSupervisors) {
    if (s.isActive && s.orgUnitId !== null) {
      const list = activeSupervisorsByDept.get(s.orgUnitId) ?? [];
      list.push(s.userId);
      activeSupervisorsByDept.set(s.orgUnitId, list);
    }
  }

  const groupsByCampaign = new Map<number, Set<number>>();
  for (const cg of allCampaignGroups) {
    const set = groupsByCampaign.get(cg.campaignId) ?? new Set<number>();
    set.add(cg.groupId);
    groupsByCampaign.set(cg.campaignId, set);
  }

  const overridesByCampaign = new Map<
    number,
    Map<number, CampaignStudentOverrideType>
  >();
  for (const ov of allOverrides) {
    const map =
      overridesByCampaign.get(ov.campaignId) ??
      new Map<number, CampaignStudentOverrideType>();
    map.set(ov.studentUserId, ov.overrideType);
    overridesByCampaign.set(ov.campaignId, map);
  }

  const supOverridesByCampaign = new Map<
    number,
    Map<
      number,
      {
        isParticipating: boolean;
        maxStudents: number | null;
        note: string | null;
      }
    >
  >();
  for (const sov of allSupOverrides) {
    const map =
      supOverridesByCampaign.get(sov.campaignId) ??
      new Map<
        number,
        {
          isParticipating: boolean;
          maxStudents: number | null;
          note: string | null;
        }
      >();
    map.set(sov.supervisorUserId, {
      isParticipating: sov.isParticipating,
      maxStudents: sov.maxStudents,
      note: sov.note,
    });
    supOverridesByCampaign.set(sov.campaignId, map);
  }

  const thesesByCampaign = new Map<number, typeof allTheses>();
  for (const t of allTheses) {
    const list = thesesByCampaign.get(t.campaignId) ?? [];
    list.push(t);
    thesesByCampaign.set(t.campaignId, list);
  }

  const submittedReviewThesisIds = new Set<number>();
  if (viewerRole === 'student') {
    const ownDefendedIds = allTheses
      .filter((t) => t.studentUserId === viewerUserId && t.status === 'defended')
      .map((t) => t.id);
    if (ownDefendedIds.length > 0) {
      const subRows = await db
        .select({ thesisId: thesisReviewSubmissions.thesisId })
        .from(thesisReviewSubmissions)
        .where(inArray(thesisReviewSubmissions.thesisId, ownDefendedIds));
      for (const sr of subRows) {
        submittedReviewThesisIds.add(sr.thesisId);
      }
    }
  }

  const requestStatsByCampaign = new Map<
    number,
    { total: number; pending: number }
  >();
  for (const req of allRequests) {
    const entry = requestStatsByCampaign.get(req.campaignId) ?? {
      total: 0,
      pending: 0,
    };
    entry.total += 1;
    if (req.status === 'pending') entry.pending += 1;
    requestStatsByCampaign.set(req.campaignId, entry);
  }

  const items: CampaignListItem[] = [];

  for (const c of rows) {
    const cGroups = groupsByCampaign.get(c.id) ?? new Set<number>();
    const cOverrides =
      overridesByCampaign.get(c.id) ??
      new Map<number, CampaignStudentOverrideType>();
    const cSupOverrides =
      supOverridesByCampaign.get(c.id) ??
      new Map<
        number,
        {
          isParticipating: boolean;
          maxStudents: number | null;
          note: string | null;
        }
      >();
    const cTheses = thesesByCampaign.get(c.id) ?? [];
    const cReqStats = requestStatsByCampaign.get(c.id) ?? {
      total: 0,
      pending: 0,
    };
    const thesisByStudent = new Map(cTheses.map((t) => [t.studentUserId, t]));

    const subtreeIds = collectSubtreeIds(c.orgUnitId, childrenMap);
    const subtreeActiveSupIds = new Set<number>();
    for (const unitId of subtreeIds) {
      const deptSups = activeSupervisorsByDept.get(unitId);
      if (deptSups) {
        for (const supId of deptSups) {
          subtreeActiveSupIds.add(supId);
        }
      }
    }

    const activeThesesBySup = new Map<number, number>();
    for (const t of cTheses) {
      if (t.status !== 'withdrawn') {
        activeThesesBySup.set(
          t.supervisorUserId,
          (activeThesesBySup.get(t.supervisorUserId) ?? 0) + 1,
        );
      }
    }

    const participatingSupIds = new Set<number>();
    for (const supId of subtreeActiveSupIds) {
      const ov = cSupOverrides.get(supId);
      if (!ov || ov.isParticipating) {
        participatingSupIds.add(supId);
      }
    }
    for (const [supId, ov] of cSupOverrides.entries()) {
      if (ov.isParticipating && supervisorsById.get(supId)?.isActive) {
        participatingSupIds.add(supId);
      }
    }

    let myThesis: CampaignMyThesisSummary | null = null;
    let mySupervisor: CampaignMySupervisorSummary | null = null;

    if (viewerRole === 'student') {
      const ownThesis = thesisByStudent.get(viewerUserId);
      const ownOverride = cOverrides.get(viewerUserId);
      const inGroup = studentGroupId !== null && cGroups.has(studentGroupId);
      const isEligible =
        Boolean(ownThesis) ||
        ((inGroup || ownOverride === 'include') && ownOverride !== 'exclude');

      if (!isEligible) continue;
      if (c.status === 'draft' && !ownThesis) continue;
      if (c.status === 'completed' && !ownThesis) continue;

      if (ownThesis) {
        const sup = supervisorsById.get(ownThesis.supervisorUserId);
        const supDept =
          sup && sup.orgUnitId !== null
            ? unitsById.get(sup.orgUnitId)
            : undefined;
        myThesis = {
          id: ownThesis.id,
          status: ownThesis.status,
          titleUk: ownThesis.titleUk,
          titleEn: ownThesis.titleEn,
          topicApprovalStatus: ownThesis.topicApprovalStatus,
          proposedTitleUk: ownThesis.proposedTitleUk ?? null,
          proposedTitleEn: ownThesis.proposedTitleEn ?? null,
          topicStudentComment: ownThesis.topicStudentComment ?? null,
          topicReviewComment: ownThesis.topicReviewComment ?? null,
          topicSubmittedAt: ownThesis.topicSubmittedAt ?? null,
          topicApprovedAt: ownThesis.topicApprovedAt ?? null,
          defenseGrade: ownThesis.defenseGrade ?? null,
          deadlinesMetPercent: ownThesis.deadlinesMetPercent ?? null,
          hasSubmittedReview:
            ownThesis.status === 'defended'
              ? submittedReviewThesisIds.has(ownThesis.id)
              : undefined,
          assignedAt: ownThesis.assignedAt,
          defendedAt: ownThesis.defendedAt,
          supervisor: {
            userId: ownThesis.supervisorUserId,
            firstName: sup?.firstName ?? '',
            lastName: sup?.lastName ?? '',
            patronymic: sup?.patronymic ?? null,
            email: sup?.email ?? '',
            academicDegree: sup?.academicDegree ?? null,
            academicTitle: sup?.academicTitle ?? null,
            position: sup?.position ?? null,
            departmentName: supDept?.name ?? null,
            departmentShortName: supDept?.shortName ?? null,
          },
        };
      }
    } else if (viewerRole === 'supervisor') {
      const isFromSubtree =
        supervisorDeptId !== null && subtreeIds.has(supervisorDeptId);
      const ov = cSupOverrides.get(viewerUserId);
      const isParticipating = ov ? ov.isParticipating : isFromSubtree;
      const assignedCount = activeThesesBySup.get(viewerUserId) ?? 0;

      if (!isParticipating && assignedCount === 0) continue;

      const effectiveQuota =
        ov && ov.maxStudents !== null
          ? ov.maxStudents
          : c.defaultSupervisorQuota;

      mySupervisor = {
        isParticipating,
        isExternal: !isFromSubtree,
        overrideMaxStudents: ov?.maxStudents ?? null,
        effectiveQuota,
        note: ov?.note ?? null,
        assignedCount,
        remainingSlots:
          effectiveQuota !== null
            ? Math.max(0, effectiveQuota - assignedCount)
            : null,
        canEditQuota:
          isParticipating &&
          (c.status === 'draft' || c.status === 'supervisor_selection'),
      };
    }

    const eligibleStudents = new Map<number, UserAccountStatus>();
    for (const gid of cGroups) {
      const groupStudents = studentsByGroup.get(gid) ?? [];
      for (const gs of groupStudents) {
        if (cOverrides.get(gs.userId) !== 'exclude') {
          eligibleStudents.set(gs.userId, gs.status);
        }
      }
    }
    for (const [sid, ovType] of cOverrides.entries()) {
      if (ovType === 'include') {
        eligibleStudents.set(sid, studentStatusById.get(sid) ?? 'active');
      }
    }
    for (const t of cTheses) {
      eligibleStudents.set(
        t.studentUserId,
        studentStatusById.get(t.studentUserId) ?? 'active',
      );
    }

    let activeStudentsCount = 0;
    let pendingStudentsCount = 0;
    let assignedStudentsCount = 0;
    for (const [sid, st] of eligibleStudents.entries()) {
      if (st === 'active') activeStudentsCount += 1;
      else if (st === 'pending_activation') pendingStudentsCount += 1;
      const thesis = thesisByStudent.get(sid);
      if (thesis && thesis.status !== 'withdrawn') {
        assignedStudentsCount += 1;
      }
    }

    let totalSupervisorQuota: number | null = 0;
    if (participatingSupIds.size > 0) {
      let sum = 0;
      let unlimited = false;
      for (const supId of participatingSupIds) {
        const ov = cSupOverrides.get(supId);
        const q =
          ov && ov.maxStudents !== null
            ? ov.maxStudents
            : c.defaultSupervisorQuota;
        if (q === null) {
          unlimited = true;
          break;
        }
        sum += q;
      }
      totalSupervisorQuota = unlimited ? null : sum;
    }

    const orgUnitRef = buildOrgUnitRef(c.orgUnitId, unitsById);
    if (!orgUnitRef) continue;

    const canManage =
      viewerRole === 'admin' &&
      actor !== null &&
      (adminScopeSet === null || adminScopeSet.has(c.orgUnitId));

    items.push({
      id: c.id,
      name: c.name,
      degreeLevel: c.degreeLevel,
      academicYear: c.academicYear,
      status: c.status,
      description: c.description,
      defaultSupervisorQuota: c.defaultSupervisorQuota,
      maxActiveRequests: c.maxActiveRequests,
      requireEnglishTitle: c.requireEnglishTitle,
      selectionStartsAt: c.selectionStartsAt,
      selectionEndsAt: c.selectionEndsAt,
      defenseStartsAt: c.defenseStartsAt,
      defenseEndsAt: c.defenseEndsAt,
      completedAt: c.completedAt,
      createdAt: c.createdAt,
      updatedAt: c.updatedAt,
      orgUnit: orgUnitRef,
      stats: {
        groupsCount: cGroups.size,
        eligibleStudentsCount: eligibleStudents.size,
        activeStudentsCount,
        pendingStudentsCount,
        assignedStudentsCount,
        unassignedStudentsCount: Math.max(
          0,
          eligibleStudents.size - assignedStudentsCount,
        ),
        participatingSupervisorsCount: participatingSupIds.size,
        totalSupervisorQuota,
        pendingRequestsCount: cReqStats.pending,
      },
      myThesis,
      mySupervisor,
      canManage,
      canDelete:
        canManage &&
        c.status === 'draft' &&
        cTheses.length === 0 &&
        cReqStats.total === 0,
    });
  }

  return items;
}
