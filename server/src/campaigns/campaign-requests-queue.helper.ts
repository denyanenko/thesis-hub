import { and, asc, eq, inArray, ne, or, sql } from 'drizzle-orm';
import type { DrizzleDB } from '../database/database.module.js';
import {
  campaignSupervisors,
  orgUnits,
  supervisionRequests,
  supervisors,
  theses,
  thesisCampaigns,
  users,
} from '../database/schema.js';
import {
  buildChildrenMap,
  collectSubtreeIds,
  type OrgUnitCompact,
} from './campaigns.helpers.js';
import type { CampaignStatus } from './campaigns.types.js';

/**
 * Простір імен для pg_advisory_xact_lock рівня кампанії.
 * Гарантує відсутність race condition та deadlock при каскадному просуванні черги
 * заявок, перевірці квот керівників та призначенні робіт у межах однієї кампанії.
 */
export const LOCK_NS_CAMPAIGN_QUEUE = 7103;

export const REASON_STUDENT_ASSIGNED =
  'Студенту вже призначено наукового керівника';
export const REASON_SUPERVISOR_QUOTA_FULL =
  'У керівника закінчилися вільні місця в квоті';
export const REASON_SUPERVISOR_UNAVAILABLE =
  'Керівник більше не бере участі в цій кампанії';
export const REASON_STUDENT_EXCLUDED =
  'Студента виключено з участі в цій кампанії';

export type QueueDbExecutor = Pick<
  DrizzleDB,
  'select' | 'insert' | 'update' | 'delete' | 'execute'
>;

export interface SupervisorAvailability {
  supervisorUserId: number;
  isParticipating: boolean;
  isActiveAccount: boolean;
  canAcceptRequests: boolean;
  effectiveQuota: number | null;
  assignedCount: number;
  remainingSlots: number | null;
  unavailableReason: string | null;
}

export interface CampaignAvailabilitySnapshot {
  campaignStatus: CampaignStatus;
  supervisors: Map<number, SupervisorAvailability>;
}

export interface QueuePromotedRequest {
  requestId: number;
  studentUserId: number;
  supervisorUserId: number;
  proposedTitleUk: string | null;
}

export interface QueueExpiredRequest {
  requestId: number;
  studentUserId: number;
  supervisorUserId: number;
  reason: string;
}

export interface QueuePromotionResult {
  promoted: QueuePromotedRequest | null;
  expiredQueued: QueueExpiredRequest[];
}

export interface QueueCascadeResult {
  expiredPending: QueueExpiredRequest[];
  promoted: QueuePromotedRequest[];
}

export async function acquireCampaignQueueLock(
  tx: QueueDbExecutor,
  campaignId: number,
): Promise<void> {
  await tx.execute(
    sql`SELECT pg_advisory_xact_lock(${LOCK_NS_CAMPAIGN_QUEUE}, ${campaignId})`,
  );
}

export async function loadCampaignAvailabilitySnapshot(
  tx: QueueDbExecutor,
  campaignId: number,
): Promise<CampaignAvailabilitySnapshot | null> {
  const [campaign] = await tx
    .select({
      id: thesisCampaigns.id,
      status: thesisCampaigns.status,
      orgUnitId: thesisCampaigns.orgUnitId,
      defaultSupervisorQuota: thesisCampaigns.defaultSupervisorQuota,
    })
    .from(thesisCampaigns)
    .where(eq(thesisCampaigns.id, campaignId))
    .limit(1);

  if (!campaign) return null;

  const [allUnits, overrideRows, activeThesesRows] = await Promise.all([
    tx
      .select({
        id: orgUnits.id,
        parentId: orgUnits.parentId,
        unitType: orgUnits.unitType,
        name: orgUnits.name,
        shortName: orgUnits.shortName,
        isActive: orgUnits.isActive,
      })
      .from(orgUnits),
    tx
      .select({
        supervisorUserId: campaignSupervisors.supervisorUserId,
        isParticipating: campaignSupervisors.isParticipating,
        maxStudents: campaignSupervisors.maxStudents,
      })
      .from(campaignSupervisors)
      .where(eq(campaignSupervisors.campaignId, campaignId)),
    tx
      .select({
        supervisorUserId: theses.supervisorUserId,
      })
      .from(theses)
      .where(
        and(eq(theses.campaignId, campaignId), ne(theses.status, 'withdrawn')),
      ),
  ]);

  const childrenMap = buildChildrenMap(allUnits as OrgUnitCompact[]);
  const subtreeIds = collectSubtreeIds(campaign.orgUnitId, childrenMap);
  const subtreeIdList = Array.from(subtreeIds);
  const overrideIds = overrideRows.map((o) => o.supervisorUserId);

  const supConditions = [];
  if (subtreeIdList.length > 0) {
    supConditions.push(inArray(supervisors.orgUnitId, subtreeIdList));
  }
  if (overrideIds.length > 0) {
    supConditions.push(inArray(supervisors.userId, overrideIds));
  }

  const supervisorRows =
    supConditions.length > 0
      ? await tx
          .select({
            userId: supervisors.userId,
            orgUnitId: supervisors.orgUnitId,
            isActive: users.isActive,
          })
          .from(supervisors)
          .innerJoin(users, eq(supervisors.userId, users.id))
          .where(or(...supConditions))
      : [];

  const overrideById = new Map(
    overrideRows.map((o) => [o.supervisorUserId, o]),
  );
  const assignedCountBySup = new Map<number, number>();
  for (const row of activeThesesRows) {
    assignedCountBySup.set(
      row.supervisorUserId,
      (assignedCountBySup.get(row.supervisorUserId) ?? 0) + 1,
    );
  }

  const map = new Map<number, SupervisorAvailability>();
  for (const sup of supervisorRows) {
    const isFromSubtree =
      sup.orgUnitId !== null && subtreeIds.has(sup.orgUnitId);
    const override = overrideById.get(sup.userId);
    const isParticipating = override
      ? override.isParticipating
      : isFromSubtree && sup.isActive;
    const effectiveQuota =
      override && override.maxStudents !== null
        ? override.maxStudents
        : campaign.defaultSupervisorQuota;
    const assignedCount = assignedCountBySup.get(sup.userId) ?? 0;
    const remainingSlots =
      effectiveQuota !== null
        ? Math.max(0, effectiveQuota - assignedCount)
        : null;

    let unavailableReason: string | null = null;
    if (!sup.isActive || !isParticipating) {
      unavailableReason = REASON_SUPERVISOR_UNAVAILABLE;
    } else if (effectiveQuota !== null && assignedCount >= effectiveQuota) {
      unavailableReason = REASON_SUPERVISOR_QUOTA_FULL;
    }

    map.set(sup.userId, {
      supervisorUserId: sup.userId,
      isParticipating,
      isActiveAccount: sup.isActive,
      canAcceptRequests: unavailableReason === null,
      effectiveQuota,
      assignedCount,
      remainingSlots,
      unavailableReason,
    });
  }

  return {
    campaignStatus: campaign.status,
    supervisors: map,
  };
}

export async function expireStudentActiveRequests(
  tx: QueueDbExecutor,
  campaignId: number,
  studentUserId: number,
  nowIso: string,
  reason: string,
  excludeRequestId?: number,
): Promise<void> {
  const conditions = [
    eq(supervisionRequests.campaignId, campaignId),
    eq(supervisionRequests.studentUserId, studentUserId),
    inArray(supervisionRequests.status, ['queued', 'pending']),
  ];

  if (excludeRequestId !== undefined) {
    conditions.push(ne(supervisionRequests.id, excludeRequestId));
  }

  await tx
    .update(supervisionRequests)
    .set({
      status: 'expired',
      decidedAt: nowIso,
      statusReason: reason,
    })
    .where(and(...conditions));
}

export async function renumberActiveQueueForStudent(
  tx: QueueDbExecutor,
  campaignId: number,
  studentUserId: number,
): Promise<void> {
  const activeRows = await tx
    .select({
      id: supervisionRequests.id,
      status: supervisionRequests.status,
      priority: supervisionRequests.priority,
      createdAt: supervisionRequests.createdAt,
    })
    .from(supervisionRequests)
    .where(
      and(
        eq(supervisionRequests.campaignId, campaignId),
        eq(supervisionRequests.studentUserId, studentUserId),
        inArray(supervisionRequests.status, ['pending', 'queued']),
      ),
    )
    .orderBy(asc(supervisionRequests.priority), asc(supervisionRequests.id));

  if (activeRows.length === 0) return;

  const sorted = [...activeRows].sort((a, b) => {
    if (a.status !== b.status) {
      return a.status === 'pending' ? -1 : 1;
    }
    if (a.priority !== b.priority) return a.priority - b.priority;
    return a.id - b.id;
  });

  for (let i = 0; i < sorted.length; i += 1) {
    const desiredPriority = i + 1;
    if (sorted[i].priority !== desiredPriority) {
      await tx
        .update(supervisionRequests)
        .set({ priority: desiredPriority })
        .where(eq(supervisionRequests.id, sorted[i].id));
    }
  }
}

export async function promoteNextQueuedRequestForStudent(
  tx: QueueDbExecutor,
  campaignId: number,
  studentUserId: number,
  nowIso: string,
  snapshot?: CampaignAvailabilitySnapshot | null,
): Promise<QueuePromotionResult> {
  const [existingThesis] = await tx
    .select({ id: theses.id })
    .from(theses)
    .where(
      and(
        eq(theses.campaignId, campaignId),
        eq(theses.studentUserId, studentUserId),
      ),
    )
    .limit(1);

  if (existingThesis) {
    await expireStudentActiveRequests(
      tx,
      campaignId,
      studentUserId,
      nowIso,
      REASON_STUDENT_ASSIGNED,
    );
    return { promoted: null, expiredQueued: [] };
  }

  const [existingPending] = await tx
    .select({ id: supervisionRequests.id })
    .from(supervisionRequests)
    .where(
      and(
        eq(supervisionRequests.campaignId, campaignId),
        eq(supervisionRequests.studentUserId, studentUserId),
        eq(supervisionRequests.status, 'pending'),
      ),
    )
    .limit(1);

  if (existingPending) {
    await renumberActiveQueueForStudent(tx, campaignId, studentUserId);
    return { promoted: null, expiredQueued: [] };
  }

  const queuedRows = await tx
    .select({
      id: supervisionRequests.id,
      supervisorUserId: supervisionRequests.supervisorUserId,
      priority: supervisionRequests.priority,
      proposedTitleUk: supervisionRequests.proposedTitleUk,
    })
    .from(supervisionRequests)
    .where(
      and(
        eq(supervisionRequests.campaignId, campaignId),
        eq(supervisionRequests.studentUserId, studentUserId),
        eq(supervisionRequests.status, 'queued'),
      ),
    )
    .orderBy(asc(supervisionRequests.priority), asc(supervisionRequests.id));

  if (queuedRows.length === 0) {
    return { promoted: null, expiredQueued: [] };
  }

  const resolvedSnapshot =
    snapshot ?? (await loadCampaignAvailabilitySnapshot(tx, campaignId));
  if (
    !resolvedSnapshot ||
    resolvedSnapshot.campaignStatus !== 'supervisor_selection'
  ) {
    return { promoted: null, expiredQueued: [] };
  }

  let promoted: QueuePromotedRequest | null = null;
  const expiredQueued: QueueExpiredRequest[] = [];

  for (const row of queuedRows) {
    const avail = resolvedSnapshot.supervisors.get(row.supervisorUserId);
    if (!avail || !avail.canAcceptRequests) {
      const reason = avail?.unavailableReason ?? REASON_SUPERVISOR_UNAVAILABLE;
      await tx
        .update(supervisionRequests)
        .set({
          status: 'expired',
          decidedAt: nowIso,
          statusReason: reason,
        })
        .where(eq(supervisionRequests.id, row.id));
      expiredQueued.push({
        requestId: row.id,
        studentUserId,
        supervisorUserId: row.supervisorUserId,
        reason,
      });
      continue;
    }

    await tx
      .update(supervisionRequests)
      .set({
        status: 'pending',
        priority: 1,
        activatedAt: nowIso,
        statusReason: null,
      })
      .where(eq(supervisionRequests.id, row.id));
    promoted = {
      requestId: row.id,
      studentUserId,
      supervisorUserId: row.supervisorUserId,
      proposedTitleUk: row.proposedTitleUk ?? null,
    };
    break;
  }

  if (promoted !== null) {
    await renumberActiveQueueForStudent(tx, campaignId, studentUserId);
  }

  return { promoted, expiredQueued };
}

export async function expirePendingForUnavailableSupervisors(
  tx: QueueDbExecutor,
  campaignId: number,
  supervisorUserIds: number[] | null,
  nowIso: string,
  snapshot?: CampaignAvailabilitySnapshot | null,
): Promise<QueueCascadeResult> {
  const result: QueueCascadeResult = {
    expiredPending: [],
    promoted: [],
  };

  if (supervisorUserIds !== null && supervisorUserIds.length === 0) {
    return result;
  }

  const resolvedSnapshot =
    snapshot ?? (await loadCampaignAvailabilitySnapshot(tx, campaignId));
  if (
    !resolvedSnapshot ||
    resolvedSnapshot.campaignStatus !== 'supervisor_selection'
  ) {
    return result;
  }

  const conditions = [
    eq(supervisionRequests.campaignId, campaignId),
    eq(supervisionRequests.status, 'pending'),
  ];
  if (supervisorUserIds !== null) {
    conditions.push(
      inArray(supervisionRequests.supervisorUserId, supervisorUserIds),
    );
  }

  const pendingRows = await tx
    .select({
      id: supervisionRequests.id,
      studentUserId: supervisionRequests.studentUserId,
      supervisorUserId: supervisionRequests.supervisorUserId,
    })
    .from(supervisionRequests)
    .where(and(...conditions))
    .orderBy(asc(supervisionRequests.createdAt), asc(supervisionRequests.id));

  for (const row of pendingRows) {
    const avail = resolvedSnapshot.supervisors.get(row.supervisorUserId);
    if (avail && avail.canAcceptRequests) {
      continue;
    }

    const reason = avail?.unavailableReason ?? REASON_SUPERVISOR_UNAVAILABLE;

    await tx
      .update(supervisionRequests)
      .set({
        status: 'expired',
        decidedAt: nowIso,
        statusReason: reason,
      })
      .where(
        and(
          eq(supervisionRequests.id, row.id),
          eq(supervisionRequests.status, 'pending'),
        ),
      );

    result.expiredPending.push({
      requestId: row.id,
      studentUserId: row.studentUserId,
      supervisorUserId: row.supervisorUserId,
      reason,
    });

    const promotion = await promoteNextQueuedRequestForStudent(
      tx,
      campaignId,
      row.studentUserId,
      nowIso,
      resolvedSnapshot,
    );
    if (promotion.promoted) {
      result.promoted.push(promotion.promoted);
    }
  }

  return result;
}
