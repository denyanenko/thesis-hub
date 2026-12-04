import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { and, asc, eq, inArray, or, sql } from 'drizzle-orm';
import {
  buildChildrenMap,
  collectSubtreeIds,
  compareUk,
  type OrgUnitCompact,
} from '../campaigns/campaigns.helpers.js';
import type { CampaignStatus } from '../campaigns/campaigns.types.js';
import { DRIZZLE, type DrizzleDB } from '../database/database.constants.js';
import {
  campaignGroups,
  campaignStudentOverrides,
  campaignSupervisors,
  deadlineSubmissions,
  deadlines,
  groups,
  orgUnits,
  students,
  supervisors,
  theses,
  thesisCampaigns,
  users,
} from '../database/schema.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { OrgScopeService } from '../org-units/org-scope.service.js';
import { getPgErrorCode } from '../org-units/org-units.types.js';
import type { UserRole } from '../users/users.types.js';
import type {
  CalendarCampaignOption,
  CalendarEventItem,
  CalendarEventViewerStatus,
  CalendarResponse,
  DeadlineKind,
  DeadlineProgressSummary,
  DeadlineScope,
  DeadlineSubmissionDetailItem,
  DeadlineSubmissionsListResponse,
  DeadlineSubmissionSummary,
} from './deadlines.types.js';
import type {
  CalendarQueryDto,
  CreateDeadlineDto,
  ReviewDeadlineSubmissionDto,
  SubmitDeadlineDto,
  UpdateDeadlineDto,
} from './dto/deadlines.dto.js';

type DeadlineRow = typeof deadlines.$inferSelect;
type SubmissionRow = typeof deadlineSubmissions.$inferSelect;

interface TargetStudentEntry {
  studentUserId: number;
  studentName: string;
  groupId: number | null;
  groupName: string | null;
  thesisId: number | null;
  supervisorUserId: number | null;
  supervisorName: string | null;
  thesisTitleUk: string | null;
  topicApprovalStatus: 'none' | 'pending' | 'approved' | 'rejected' | null;
}

interface VisibleCampaignContext {
  id: number;
  name: string;
  orgUnitId: number;
  status: CampaignStatus;
  selectionStartsAt: string | null;
  selectionEndsAt: string | null;
  defenseStartsAt: string | null;
  defenseEndsAt: string | null;
  canCreateAdminDeadlines: boolean;
  canCreateSupervisorDeadlines: boolean;
  groupIds: number[];
}

function formatFullName(user: {
  lastName: string;
  firstName: string;
  patronymic?: string | null;
}): string {
  return [user.lastName, user.firstName, user.patronymic]
    .filter((part): part is string => Boolean(part && part.trim()))
    .join(' ')
    .trim();
}

function parseIsoMs(iso: string | null | undefined): number | null {
  if (!iso) return null;
  const ms = new Date(iso).getTime();
  return Number.isNaN(ms) ? null : ms;
}

function eventOverlapsWindow(
  startAt: string | null,
  dueAt: string,
  fromMs: number | null,
  toMs: number | null,
): boolean {
  const dueMs = parseIsoMs(dueAt);
  if (dueMs === null) return false;
  const startMs = parseIsoMs(startAt) ?? dueMs;
  if (fromMs !== null && dueMs < fromMs) return false;
  if (toMs !== null && startMs > toMs) return false;
  return true;
}

function computeViewerStatusForStudent(
  kind: DeadlineKind,
  startAt: string | null,
  dueAt: string,
  submission: SubmissionRow | undefined,
  nowMs: number,
): CalendarEventViewerStatus {
  if (kind === 'info') {
    return 'info';
  }
  if (submission) {
    if (submission.status === 'completed') {
      return submission.metDeadline === false
        ? 'completed_late'
        : 'completed_on_time';
    }
    if (submission.status === 'pending_confirmation') {
      return 'pending_confirmation';
    }
    if (submission.status === 'revision_requested') {
      return 'revision_requested';
    }
  }

  const dueMs = parseIsoMs(dueAt) ?? nowMs;
  if (nowMs > dueMs) {
    return 'overdue';
  }
  const startMs = parseIsoMs(startAt);
  if (startMs !== null && nowMs >= startMs) {
    return 'in_progress';
  }
  return 'upcoming';
}

function computeViewerStatusForAggregate(
  kind: DeadlineKind,
  startAt: string | null,
  dueAt: string,
  progress: DeadlineProgressSummary | null,
  nowMs: number,
): CalendarEventViewerStatus {
  if (kind === 'info') {
    return 'info';
  }
  if (progress && progress.totalTargets > 0) {
    if (progress.completedCount >= progress.totalTargets) {
      return progress.completedLateCount > 0
        ? 'completed_late'
        : 'completed_on_time';
    }
    if (progress.pendingConfirmationCount > 0) {
      return 'pending_confirmation';
    }
    if (progress.overdueCount > 0) {
      return 'overdue';
    }
  }
  const dueMs = parseIsoMs(dueAt) ?? nowMs;
  if (nowMs > dueMs) {
    return 'overdue';
  }
  const startMs = parseIsoMs(startAt);
  if (startMs !== null && nowMs >= startMs) {
    return 'in_progress';
  }
  return 'upcoming';
}

@Injectable()
export class DeadlinesService {
  constructor(
    @Inject(DRIZZLE) private readonly db: DrizzleDB,
    private readonly scopeService: OrgScopeService,
    @Optional() private readonly notificationsService?: NotificationsService,
  ) {}

  async getCalendar(
    userId: number,
    role: UserRole,
    query: CalendarQueryDto,
  ): Promise<CalendarResponse> {
    const nowMs = Date.now();
    const fromMs = parseIsoMs(query.from);
    const toMs = parseIsoMs(query.to);

    const allVisibleCampaigns = await this.loadVisibleCampaigns(userId, role);
    const visibleCampaigns =
      query.campaignId !== undefined
        ? allVisibleCampaigns.filter((c) => c.id === query.campaignId)
        : allVisibleCampaigns;
    const campaignMap = new Map(visibleCampaigns.map((c) => [c.id, c]));
    const visibleCampaignIds = visibleCampaigns.map((c) => c.id);

    // Load student context or relevant theses for visible campaigns
    let studentGroupId: number | null = null;
    if (role === 'student') {
      const [studentRow] = await this.db
        .select({ groupId: students.groupId })
        .from(students)
        .where(eq(students.userId, userId))
        .limit(1);
      studentGroupId = studentRow?.groupId ?? null;
    }

    const [campaignThesesRows, campaignGroupRows, allRelevantDeadlines] =
      await Promise.all([
        visibleCampaignIds.length > 0
          ? this.db
              .select({
                id: theses.id,
                campaignId: theses.campaignId,
                studentUserId: theses.studentUserId,
                supervisorUserId: theses.supervisorUserId,
                groupId: theses.groupId,
                titleUk: theses.titleUk,
                topicApprovalStatus: theses.topicApprovalStatus,
                assignedAt: theses.assignedAt,
                status: theses.status,
              })
              .from(theses)
              .where(inArray(theses.campaignId, visibleCampaignIds))
          : Promise.resolve([]),
        visibleCampaignIds.length > 0
          ? this.db
              .select({
                campaignId: campaignGroups.campaignId,
                groupId: groups.id,
                groupName: groups.name,
              })
              .from(campaignGroups)
              .innerJoin(groups, eq(campaignGroups.groupId, groups.id))
              .where(inArray(campaignGroups.campaignId, visibleCampaignIds))
          : Promise.resolve([]),
        this.loadVisibleDeadlines(userId, role, visibleCampaignIds, studentGroupId),
      ]);

    // Filter student's own theses and supervisor's mentees
    const studentThesisByCampaign = new Map<
      number,
      (typeof campaignThesesRows)[number]
    >();
    if (role === 'student') {
      for (const t of campaignThesesRows) {
        if (t.studentUserId === userId) {
          studentThesisByCampaign.set(t.campaignId, t);
        }
      }
    }

    // Refine visible deadlines for student (filter supervisor_group & thesis scopes)
    const filteredDeadlines = allRelevantDeadlines.filter((d) => {
      if (query.campaignId !== undefined) {
        if (d.campaignId !== query.campaignId) {
          return false;
        }
      }
      if (d.scope === 'personal') {
        return d.ownerUserId === userId;
      }
      if (d.campaignId === null || !campaignMap.has(d.campaignId)) {
        return false;
      }
      if (role === 'student') {
        const myThesis = studentThesisByCampaign.get(d.campaignId);
        const myGroupId = myThesis?.groupId ?? studentGroupId;
        if (d.scope === 'group') {
          return myGroupId !== null && d.groupId === myGroupId;
        }
        if (d.scope === 'supervisor_group') {
          return (
            myThesis !== undefined &&
            d.supervisorUserId === myThesis.supervisorUserId
          );
        }
        if (d.scope === 'thesis') {
          return myThesis !== undefined && d.thesisId === myThesis.id;
        }
        return true;
      }
      if (role === 'supervisor') {
        if (d.scope === 'supervisor_group') {
          return d.supervisorUserId === userId;
        }
        if (d.scope === 'thesis') {
          const thesis = campaignThesesRows.find((t) => t.id === d.thesisId);
          return thesis !== undefined && thesis.supervisorUserId === userId;
        }
        return true;
      }
      return true;
    });

    const deadlineIds = filteredDeadlines.map((d) => d.id);

    // Load submissions, users, groups needed to hydrate events
    const [submissionRows, targetGroupRows] = await Promise.all([
      deadlineIds.length > 0
        ? this.db
            .select()
            .from(deadlineSubmissions)
            .where(inArray(deadlineSubmissions.deadlineId, deadlineIds))
        : Promise.resolve([]),
      (() => {
        const gIds = Array.from(
          new Set(
            filteredDeadlines
              .map((d) => d.groupId)
              .filter((id): id is number => id !== null),
          ),
        );
        return gIds.length > 0
          ? this.db
              .select({ id: groups.id, name: groups.name })
              .from(groups)
              .where(inArray(groups.id, gIds))
          : Promise.resolve([]);
      })(),
    ]);

    const userIdsToLoad = new Set<number>();
    for (const d of filteredDeadlines) {
      userIdsToLoad.add(d.createdByUserId);
      if (d.supervisorUserId !== null) userIdsToLoad.add(d.supervisorUserId);
    }
    for (const s of submissionRows) {
      if (s.reviewedByUserId !== null) userIdsToLoad.add(s.reviewedByUserId);
    }
    for (const t of campaignThesesRows) {
      userIdsToLoad.add(t.studentUserId);
      userIdsToLoad.add(t.supervisorUserId);
    }

    const userRows =
      userIdsToLoad.size > 0
        ? await this.db
            .select({
              id: users.id,
              firstName: users.firstName,
              lastName: users.lastName,
              patronymic: users.patronymic,
            })
            .from(users)
            .where(inArray(users.id, Array.from(userIdsToLoad)))
        : [];
    const userNames = new Map(userRows.map((u) => [u.id, formatFullName(u)]));

    const groupNameMap = new Map<number, string>();
    for (const g of campaignGroupRows) {
      groupNameMap.set(g.groupId, g.groupName);
    }
    for (const g of targetGroupRows) {
      groupNameMap.set(g.id, g.name);
    }

    const thesisById = new Map(campaignThesesRows.map((t) => [t.id, t]));

    // Group submissions by deadlineId
    const submissionsByDeadline = new Map<number, SubmissionRow[]>();
    for (const sub of submissionRows) {
      const list = submissionsByDeadline.get(sub.deadlineId) ?? [];
      list.push(sub);
      submissionsByDeadline.set(sub.deadlineId, list);
    }

    // For supervisor / admin progress counts, compute target thesis sets per campaign
    const events: CalendarEventItem[] = [];

    for (const d of filteredDeadlines) {
      if (!eventOverlapsWindow(d.startAt, d.dueAt, fromMs, toMs)) {
        continue;
      }
      if (query.source && d.scope !== query.source) {
        continue;
      }

      const campaign = d.campaignId !== null ? campaignMap.get(d.campaignId) : undefined;
      const thesis = d.thesisId !== null ? thesisById.get(d.thesisId) : undefined;
      const subs = submissionsByDeadline.get(d.id) ?? [];

      let mySubmission: DeadlineSubmissionSummary | null = null;
      let progress: DeadlineProgressSummary | null = null;
      let viewerStatus: CalendarEventViewerStatus;

      if (d.scope === 'personal') {
        const ownSub = subs.find((s) => s.userId === userId);
        if (ownSub) {
          mySubmission = this.mapSubmissionSummary(ownSub, userNames);
        }
        viewerStatus = computeViewerStatusForStudent(
          d.kind,
          d.startAt,
          d.dueAt,
          ownSub,
          nowMs,
        );
      } else if (role === 'student') {
        const ownSub = subs.find((s) => s.userId === userId);
        if (ownSub) {
          mySubmission = this.mapSubmissionSummary(ownSub, userNames);
        }
        viewerStatus = computeViewerStatusForStudent(
          d.kind,
          d.startAt,
          d.dueAt,
          ownSub,
          nowMs,
        );
      } else {
        // Supervisor or Admin: compute progress across relevant theses
        if (d.kind !== 'info') {
          const targetTheses = campaignThesesRows.filter((t) => {
            if (t.campaignId !== d.campaignId) return false;
            if (t.status === 'withdrawn') return false;
            if (role === 'supervisor' && t.supervisorUserId !== userId) {
              return false;
            }
            if (d.scope === 'group') return t.groupId === d.groupId;
            if (d.scope === 'supervisor_group') {
              return t.supervisorUserId === d.supervisorUserId;
            }
            if (d.scope === 'thesis') return t.id === d.thesisId;
            return true;
          });

          progress = this.computeProgressSummary(targetTheses, subs, d.dueAt, nowMs);
        }
        viewerStatus = computeViewerStatusForAggregate(
          d.kind,
          d.startAt,
          d.dueAt,
          progress,
          nowMs,
        );
      }

      const canManage = this.canManageDeadlineRow(d, userId, role, campaign, thesis);
      const myCampaignThesis =
        role === 'student' && d.campaignId !== null
          ? studentThesisByCampaign.get(d.campaignId)
          : undefined;

      const canSubmit =
        role === 'student' &&
        d.scope !== 'personal' &&
        d.kind === 'milestone' &&
        myCampaignThesis !== undefined &&
        myCampaignThesis.status !== 'withdrawn' &&
        mySubmission?.status !== 'completed';

      const canReviewSubmissions =
        (role === 'supervisor' || role === 'admin') &&
        d.scope !== 'personal' &&
        d.kind !== 'info';

      events.push({
        key: `deadline:${d.id}`,
        isSystem: false,
        systemType: null,
        deadlineId: d.id,
        campaignId: d.campaignId,
        campaignName: campaign?.name ?? null,
        scope: d.scope,
        source: d.scope,
        kind: d.kind,
        title: d.title,
        description: d.description,
        startAt: d.startAt,
        dueAt: d.dueAt,
        countsForStats: d.countsForStats,
        groupId: d.groupId,
        groupName: d.groupId !== null ? (groupNameMap.get(d.groupId) ?? null) : null,
        thesisId: d.thesisId,
        studentUserId: thesis?.studentUserId ?? null,
        studentName: thesis ? (userNames.get(thesis.studentUserId) ?? null) : null,
        supervisorUserId: d.supervisorUserId ?? thesis?.supervisorUserId ?? null,
        supervisorName:
          d.supervisorUserId !== null
            ? (userNames.get(d.supervisorUserId) ?? null)
            : thesis
              ? (userNames.get(thesis.supervisorUserId) ?? null)
              : null,
        createdByUserId: d.createdByUserId,
        createdByName: userNames.get(d.createdByUserId) ?? null,
        viewerStatus,
        mySubmission,
        progress,
        canEdit: canManage,
        canDelete: canManage,
        canSubmit,
        canTogglePersonal: d.scope === 'personal' && d.ownerUserId === userId,
        canReviewSubmissions,
        actionUrl: d.campaignId !== null ? `/campaigns/${d.campaignId}` : null,
      });
    }

    // Add virtual system campaign events (selection_ends_at, defense_starts_at..defense_ends_at)
    if (!query.source || query.source === 'system') {
      for (const c of visibleCampaigns) {
        if (
          c.selectionEndsAt &&
          eventOverlapsWindow(c.selectionStartsAt, c.selectionEndsAt, fromMs, toMs)
        ) {
          let viewerStatus: CalendarEventViewerStatus;
          if (role === 'student') {
            const myThesis = studentThesisByCampaign.get(c.id);
            if (myThesis) {
              const assignedMs = parseIsoMs(myThesis.assignedAt) ?? nowMs;
              const endMs = parseIsoMs(c.selectionEndsAt) ?? nowMs;
              viewerStatus =
                assignedMs <= endMs ? 'completed_on_time' : 'completed_late';
            } else {
              const endMs = parseIsoMs(c.selectionEndsAt) ?? nowMs;
              const startMs = parseIsoMs(c.selectionStartsAt);
              if (nowMs > endMs) {
                viewerStatus = 'overdue';
              } else if (startMs !== null && nowMs >= startMs) {
                viewerStatus = 'in_progress';
              } else {
                viewerStatus = 'upcoming';
              }
            }
          } else {
            const endMs = parseIsoMs(c.selectionEndsAt) ?? nowMs;
            const startMs = parseIsoMs(c.selectionStartsAt);
            if (nowMs > endMs) {
              viewerStatus = 'completed_on_time';
            } else if (startMs !== null && nowMs >= startMs) {
              viewerStatus = 'in_progress';
            } else {
              viewerStatus = 'upcoming';
            }
          }

          events.push({
            key: `system:selection:${c.id}`,
            isSystem: true,
            systemType: 'selection_end',
            deadlineId: null,
            campaignId: c.id,
            campaignName: c.name,
            scope: null,
            source: 'system',
            kind: 'milestone',
            title: 'Завершення вибору наукового керівника',
            description:
              'Кінцева дата закріплення за науковим керівником. Вчасне обрання керівника враховується у статистиці дотримання дедлайнів.',
            startAt: c.selectionStartsAt,
            dueAt: c.selectionEndsAt,
            countsForStats: true,
            groupId: null,
            groupName: null,
            thesisId: null,
            studentUserId: null,
            studentName: null,
            supervisorUserId: null,
            supervisorName: null,
            createdByUserId: null,
            createdByName: 'Система',
            viewerStatus,
            mySubmission: null,
            progress: null,
            canEdit: false,
            canDelete: false,
            canSubmit: false,
            canTogglePersonal: false,
            canReviewSubmissions: false,
            actionUrl: `/campaigns/${c.id}`,
          });
        }

        const defenseDue = c.defenseEndsAt ?? c.defenseStartsAt;
        if (
          defenseDue &&
          eventOverlapsWindow(c.defenseStartsAt, defenseDue, fromMs, toMs)
        ) {
          events.push({
            key: `system:defense:${c.id}`,
            isSystem: true,
            systemType: 'defense_period',
            deadlineId: null,
            campaignId: c.id,
            campaignName: c.name,
            scope: null,
            source: 'system',
            kind: 'info',
            title: 'Період захисту кваліфікаційних робіт',
            description: 'Планові дати проведення захистів у межах кампанії.',
            startAt: c.defenseStartsAt,
            dueAt: defenseDue,
            countsForStats: false,
            groupId: null,
            groupName: null,
            thesisId: null,
            studentUserId: null,
            studentName: null,
            supervisorUserId: null,
            supervisorName: null,
            createdByUserId: null,
            createdByName: 'Система',
            viewerStatus: 'info',
            mySubmission: null,
            progress: null,
            canEdit: false,
            canDelete: false,
            canSubmit: false,
            canTogglePersonal: false,
            canReviewSubmissions: false,
            actionUrl: `/campaigns/${c.id}`,
          });
        }
      }
    }

    // Sort chronologically by dueAt ascending, then startAt, then title
    events.sort((a, b) => {
      const dueDiff =
        (parseIsoMs(a.dueAt) ?? 0) - (parseIsoMs(b.dueAt) ?? 0);
      if (dueDiff !== 0) return dueDiff;
      return compareUk(a.title, b.title);
    });

    // Build campaign options for creation modal & filter bar (завжди повертаємо всі доступні кампанії)
    const groupsByCampaign = new Map<
      number,
      Array<{ id: number; name: string }>
    >();
    for (const g of campaignGroupRows) {
      const list = groupsByCampaign.get(g.campaignId) ?? [];
      list.push({ id: g.groupId, name: g.groupName });
      groupsByCampaign.set(g.campaignId, list);
    }

    const campaignOptions: CalendarCampaignOption[] = allVisibleCampaigns.map(
      (c) => {
        const cGroups = (groupsByCampaign.get(c.id) ?? []).sort((a, b) =>
          compareUk(a.name, b.name),
        );
        const cTheses = campaignThesesRows
          .filter((t) => {
            if (t.campaignId !== c.id || t.status === 'withdrawn') return false;
            if (role === 'supervisor') return t.supervisorUserId === userId;
            if (role === 'admin') return true;
            return false;
          })
          .map((t) => ({
            thesisId: t.id,
            studentUserId: t.studentUserId,
            studentName: userNames.get(t.studentUserId) ?? `Студент #${t.studentUserId}`,
            groupName:
              t.groupId !== null ? (groupNameMap.get(t.groupId) ?? null) : null,
            supervisorUserId: t.supervisorUserId,
          }))
          .sort((a, b) => compareUk(a.studentName, b.studentName));

        return {
          id: c.id,
          name: c.name,
          status: c.status,
          canCreateAdminDeadlines: c.canCreateAdminDeadlines,
          canCreateSupervisorDeadlines: c.canCreateSupervisorDeadlines,
          groups: cGroups,
          theses: cTheses,
        };
      },
    );

    // Summary counters
    const soonThresholdMs = nowMs + 7 * 24 * 60 * 60 * 1000;
    let overdue = 0;
    let pendingConfirmation = 0;
    let upcomingSoon = 0;
    let completed = 0;

    for (const ev of events) {
      if (ev.viewerStatus === 'overdue') overdue += 1;
      else if (ev.viewerStatus === 'pending_confirmation') {
        pendingConfirmation += 1;
      } else if (
        ev.viewerStatus === 'completed_on_time' ||
        ev.viewerStatus === 'completed_late'
      ) {
        completed += 1;
      } else if (
        ev.viewerStatus === 'upcoming' ||
        ev.viewerStatus === 'in_progress' ||
        ev.viewerStatus === 'revision_requested'
      ) {
        const dueMs = parseIsoMs(ev.dueAt);
        if (dueMs !== null && dueMs >= nowMs && dueMs <= soonThresholdMs) {
          upcomingSoon += 1;
        }
      }
    }

    return {
      events,
      campaigns: campaignOptions,
      summary: {
        total: events.length,
        overdue,
        pendingConfirmation,
        upcomingSoon,
        completed,
      },
    };
  }

  async listCampaignDeadlines(
    campaignId: number,
    userId: number,
    role: UserRole,
  ): Promise<CalendarResponse> {
    return this.getCalendar(userId, role, { campaignId });
  }

  async createDeadline(
    userId: number,
    role: UserRole,
    dto: CreateDeadlineDto,
  ): Promise<CalendarEventItem> {
    this.validateDates(dto.startAt ?? null, dto.dueAt);

    const scope = dto.scope;
    let kind: DeadlineKind = dto.kind ?? 'milestone';
    let countsForStats =
      dto.countsForStats !== undefined ? dto.countsForStats : kind !== 'info';
    let campaignId: number | null = dto.campaignId ?? null;
    let groupId: number | null = dto.groupId ?? null;
    let supervisorUserId: number | null = null;
    let thesisId: number | null = dto.thesisId ?? null;
    let ownerUserId: number | null = null;

    let sourceLabel = 'Організатор кампанії';
    let notifyRecipients: number[] = [];
    let isBroadcast = false;

    if (scope === 'personal') {
      kind = 'milestone';
      countsForStats = false;
      ownerUserId = userId;
      groupId = null;
      thesisId = null;
      supervisorUserId = null;

      if (campaignId !== null) {
        const visible = await this.loadVisibleCampaigns(userId, role, campaignId);
        if (visible.length === 0) {
          throw new ForbiddenException(
            'Недостатньо прав для прив’язки особистого дедлайну до цієї кампанії',
          );
        }
      }
    } else if (scope === 'campaign' || scope === 'group') {
      if (role !== 'admin') {
        throw new ForbiddenException(
          'Лише адміністратор може створювати дедлайни рівня кампанії або академічної групи',
        );
      }
      if (campaignId === null) {
        throw new BadRequestException('Оберіть кампанію для дедлайну');
      }
      const campaign = await this.assertAdminCanManageCampaign(userId, campaignId);
      if (campaign.status === 'completed') {
        throw new ConflictException(
          'Неможливо додавати дедлайни до завершеної кампанії',
        );
      }
      if (scope === 'group') {
        if (groupId === null) {
          throw new BadRequestException('Оберіть академічну групу');
        }
        const [cg] = await this.db
          .select({ groupId: campaignGroups.groupId })
          .from(campaignGroups)
          .where(
            and(
              eq(campaignGroups.campaignId, campaignId),
              eq(campaignGroups.groupId, groupId),
            ),
          )
          .limit(1);
        if (!cg) {
          throw new BadRequestException(
            'Обрана група не входить до цієї кампанії',
          );
        }
      } else {
        groupId = null;
      }

      thesisId = null;
      supervisorUserId = null;
      ownerUserId = null;
      if (kind === 'info') {
        countsForStats = false;
      }

      sourceLabel = `Адміністратор кампанії «${campaign.name}»`;
      isBroadcast = true;
      notifyRecipients = await this.collectTargetStudentIdsForScope(
        campaignId,
        scope,
        groupId,
        null,
        null,
      );
    } else if (scope === 'supervisor_group') {
      if (role !== 'supervisor') {
        throw new ForbiddenException(
          'Дедлайн для всіх підопічних може створювати лише науковий керівник',
        );
      }
      if (campaignId === null) {
        throw new BadRequestException('Оберіть кампанію для дедлайну');
      }
      const visible = await this.loadVisibleCampaigns(userId, role, campaignId);
      const campaign = visible[0];
      if (!campaign || !campaign.canCreateSupervisorDeadlines) {
        throw new ForbiddenException(
          'Ви не є активним керівником у цій кампанії',
        );
      }
      if (campaign.status === 'completed') {
        throw new ConflictException(
          'Неможливо додавати дедлайни до завершеної кампанії',
        );
      }
      supervisorUserId = userId;
      groupId = null;
      thesisId = null;
      ownerUserId = null;
      if (kind === 'info') {
        countsForStats = false;
      }

      sourceLabel = await this.getActorDisplayName(userId, 'Науковий керівник');
      notifyRecipients = await this.collectTargetStudentIdsForScope(
        campaignId,
        'supervisor_group',
        null,
        userId,
        null,
      );
    } else if (scope === 'thesis') {
      if (role !== 'supervisor' && role !== 'admin') {
        throw new ForbiddenException(
          'Індивідуальний дедлайн для студента може призначати лише керівник або адміністратор',
        );
      }
      if (thesisId === null) {
        throw new BadRequestException('Оберіть роботу студента');
      }
      const [thesisRow] = await this.db
        .select()
        .from(theses)
        .where(eq(theses.id, thesisId))
        .limit(1);
      if (!thesisRow) {
        throw new NotFoundException('Кваліфікаційну роботу не знайдено');
      }
      if (campaignId !== null && thesisRow.campaignId !== campaignId) {
        throw new BadRequestException(
          'Обрана робота не належить до вказаної кампанії',
        );
      }
      campaignId = thesisRow.campaignId;

      if (role === 'supervisor') {
        if (thesisRow.supervisorUserId !== userId) {
          throw new ForbiddenException(
            'Ви можете призначати індивідуальні дедлайни лише власним підопічним',
          );
        }
        sourceLabel = await this.getActorDisplayName(userId, 'Науковий керівник');
      } else {
        const campaign = await this.assertAdminCanManageCampaign(userId, campaignId);
        if (campaign.status === 'completed') {
          throw new ConflictException(
            'Неможливо додавати дедлайни до завершеної кампанії',
          );
        }
        sourceLabel = `Адміністратор кампанії «${campaign.name}»`;
      }

      groupId = null;
      supervisorUserId = null;
      ownerUserId = null;
      if (kind === 'info') {
        countsForStats = false;
      }
      notifyRecipients = [thesisRow.studentUserId];
    }

    let inserted: DeadlineRow;
    try {
      const [row] = await this.db
        .insert(deadlines)
        .values({
          scope,
          kind,
          campaignId,
          groupId,
          supervisorUserId,
          thesisId,
          ownerUserId,
          createdByUserId: userId,
          title: dto.title,
          description: dto.description ?? null,
          startAt: dto.startAt ?? null,
          dueAt: dto.dueAt,
          countsForStats,
        })
        .returning();
      if (!row) {
        throw new BadRequestException('Не вдалося створити дедлайн');
      }
      inserted = row;
    } catch (err) {
      this.mapPgError(err);
    }

    // If this is a topic_approval deadline, auto-complete for theses that ALREADY have an approved topic
    if (inserted.kind === 'topic_approval' && inserted.campaignId !== null) {
      await this.backfillApprovedTopicsForDeadline(inserted);
    }

    // Перерахунок статистики дотримання дедлайнів для зачеплених робіт
    if (inserted.countsForStats && inserted.campaignId !== null) {
      const affectedThesisIds = await this.findAffectedThesisIds(inserted);
      await this.recalculateThesisDeadlinesStats(affectedThesisIds);
    }

    // Send notifications to recipients
    if (notifyRecipients.length > 0 && this.notificationsService) {
      await this.notificationsService.notifyDeadlineCreatedOrUpdated({
        campaignId: inserted.campaignId,
        recipientUserIds: notifyRecipients,
        deadlineTitle: inserted.title,
        startAt: inserted.startAt,
        dueAt: inserted.dueAt,
        isUpdate: false,
        sourceLabel,
        isBroadcast,
      });
    }

    const calendar = await this.getCalendar(userId, role, {
      campaignId: inserted.campaignId ?? undefined,
    });
    const createdEvent = calendar.events.find(
      (e) => e.deadlineId === inserted.id,
    );
    if (!createdEvent) {
      throw new NotFoundException('Створений дедлайн не знайдено');
    }
    return createdEvent;
  }

  async updateDeadline(
    deadlineId: number,
    userId: number,
    role: UserRole,
    dto: UpdateDeadlineDto,
  ): Promise<CalendarEventItem> {
    const existing = await this.loadDeadlineOrThrow(deadlineId);
    await this.assertCanManageDeadline(existing, userId, role);

    const nextStartAt =
      dto.startAt !== undefined ? dto.startAt : existing.startAt;
    const nextDueAt = dto.dueAt !== undefined ? dto.dueAt : existing.dueAt;
    this.validateDates(nextStartAt, nextDueAt);

    let nextKind = dto.kind ?? existing.kind;
    let nextCountsForStats =
      dto.countsForStats !== undefined
        ? dto.countsForStats
        : existing.countsForStats;

    if (existing.scope === 'personal') {
      nextKind = 'milestone';
      nextCountsForStats = false;
    } else if (nextKind === 'info') {
      nextCountsForStats = false;
    }

    let updated: DeadlineRow;
    try {
      const [row] = await this.db
        .update(deadlines)
        .set({
          title: dto.title ?? existing.title,
          description:
            dto.description !== undefined ? dto.description : existing.description,
          startAt: nextStartAt,
          dueAt: nextDueAt,
          kind: nextKind,
          countsForStats: nextCountsForStats,
        })
        .where(eq(deadlines.id, deadlineId))
        .returning();
      if (!row) {
        throw new NotFoundException('Дедлайн не знайдено');
      }
      updated = row;
    } catch (err) {
      this.mapPgError(err);
    }

    // If dueAt changed, re-evaluate met_deadline for existing completed submissions
    const dueChanged = updated.dueAt !== existing.dueAt;
    if (dueChanged) {
      const existingSubs = await this.db
        .select()
        .from(deadlineSubmissions)
        .where(
          and(
            eq(deadlineSubmissions.deadlineId, updated.id),
            eq(deadlineSubmissions.status, 'completed'),
          ),
        );
      const nextDueMs = parseIsoMs(updated.dueAt) ?? 0;
      for (const sub of existingSubs) {
        const refTime = parseIsoMs(sub.submittedAt ?? sub.completedAt) ?? 0;
        const met = refTime <= nextDueMs;
        if (met !== sub.metDeadline) {
          await this.db
            .update(deadlineSubmissions)
            .set({ metDeadline: met })
            .where(eq(deadlineSubmissions.id, sub.id));
        }
      }
    }

    if (updated.kind === 'topic_approval' && updated.campaignId !== null) {
      await this.backfillApprovedTopicsForDeadline(updated);
    }

    if (
      updated.campaignId !== null &&
      (existing.countsForStats || updated.countsForStats || dueChanged)
    ) {
      const affectedThesisIds = await this.findAffectedThesisIds(updated);
      await this.recalculateThesisDeadlinesStats(affectedThesisIds);
    }

    if (
      updated.scope !== 'personal' &&
      dueChanged &&
      this.notificationsService &&
      updated.campaignId !== null
    ) {
      const recipients = await this.collectTargetStudentIdsForScope(
        updated.campaignId,
        updated.scope,
        updated.groupId,
        updated.supervisorUserId,
        updated.thesisId,
      );
      const sourceLabel = await this.getActorDisplayName(
        userId,
        role === 'admin' ? 'Адміністратор' : 'Науковий керівник',
      );
      await this.notificationsService.notifyDeadlineCreatedOrUpdated({
        campaignId: updated.campaignId,
        recipientUserIds: recipients,
        deadlineTitle: updated.title,
        startAt: updated.startAt,
        dueAt: updated.dueAt,
        isUpdate: true,
        sourceLabel,
        isBroadcast: updated.scope === 'campaign' || updated.scope === 'group',
      });
    }

    const calendar = await this.getCalendar(userId, role, {
      campaignId: updated.campaignId ?? undefined,
    });
    const event = calendar.events.find((e) => e.deadlineId === updated.id);
    if (!event) {
      throw new NotFoundException('Оновлений дедлайн не знайдено');
    }
    return event;
  }

  async deleteDeadline(
    deadlineId: number,
    userId: number,
    role: UserRole,
  ): Promise<void> {
    const existing = await this.loadDeadlineOrThrow(deadlineId);
    await this.assertCanManageDeadline(existing, userId, role);

    const affectedThesisIds =
      existing.countsForStats && existing.campaignId !== null
        ? await this.findAffectedThesisIds(existing)
        : [];

    await this.db.delete(deadlines).where(eq(deadlines.id, deadlineId));

    if (affectedThesisIds.length > 0) {
      await this.recalculateThesisDeadlinesStats(affectedThesisIds);
    }
  }

  async togglePersonalDeadline(
    deadlineId: number,
    userId: number,
  ): Promise<DeadlineSubmissionSummary | null> {
    const deadline = await this.loadDeadlineOrThrow(deadlineId);
    if (deadline.scope !== 'personal' || deadline.ownerUserId !== userId) {
      throw new ForbiddenException(
        'Ця дія доступна лише для власних особистих дедлайнів',
      );
    }

    const [existing] = await this.db
      .select()
      .from(deadlineSubmissions)
      .where(
        and(
          eq(deadlineSubmissions.deadlineId, deadlineId),
          eq(deadlineSubmissions.userId, userId),
        ),
      )
      .limit(1);

    if (existing && existing.status === 'completed') {
      await this.db
        .delete(deadlineSubmissions)
        .where(eq(deadlineSubmissions.id, existing.id));
      return null;
    }

    const nowIso = new Date().toISOString();
    const metDeadline =
      (parseIsoMs(nowIso) ?? 0) <= (parseIsoMs(deadline.dueAt) ?? 0);

    const [saved] = await this.db
      .insert(deadlineSubmissions)
      .values({
        deadlineId,
        thesisId: null,
        userId,
        status: 'completed',
        submittedAt: nowIso,
        completedAt: nowIso,
        reviewedByUserId: userId,
        metDeadline,
      })
      .onConflictDoUpdate({
        target: [deadlineSubmissions.deadlineId, deadlineSubmissions.userId],
        set: {
          status: 'completed',
          submittedAt: nowIso,
          completedAt: nowIso,
          reviewedByUserId: userId,
          metDeadline,
        },
      })
      .returning();

    return saved ? this.mapSubmissionSummary(saved, new Map()) : null;
  }

  async submitDeadline(
    deadlineId: number,
    studentUserId: number,
    dto: SubmitDeadlineDto,
  ): Promise<DeadlineSubmissionSummary> {
    const deadline = await this.loadDeadlineOrThrow(deadlineId);
    if (deadline.scope === 'personal') {
      throw new BadRequestException(
        'Для особистих дедлайнів використовуйте позначку виконання',
      );
    }
    if (deadline.kind === 'info') {
      throw new BadRequestException(
        'Інформаційна подія не потребує позначки виконання',
      );
    }
    if (deadline.kind === 'topic_approval') {
      throw new BadRequestException(
        'Дедлайн затвердження теми закривається автоматично після подання та затвердження теми на сторінці кампанії',
      );
    }
    if (deadline.campaignId === null) {
      throw new BadRequestException('Дедлайн не прив’язаний до кампанії');
    }

    // Find student's thesis in this campaign
    const [myThesis] = await this.db
      .select()
      .from(theses)
      .where(
        and(
          eq(theses.campaignId, deadline.campaignId),
          eq(theses.studentUserId, studentUserId),
        ),
      )
      .limit(1);

    if (!myThesis || myThesis.status === 'withdrawn') {
      throw new ForbiddenException(
        'Позначати виконання контрольних точок можна після закріплення наукового керівника в кампанії',
      );
    }

    // Verify deadline applies to this thesis
    if (
      (deadline.scope === 'group' && myThesis.groupId !== deadline.groupId) ||
      (deadline.scope === 'supervisor_group' &&
        myThesis.supervisorUserId !== deadline.supervisorUserId) ||
      (deadline.scope === 'thesis' && myThesis.id !== deadline.thesisId)
    ) {
      throw new ForbiddenException('Цей дедлайн не стосується вашої роботи');
    }

    const [existing] = await this.db
      .select()
      .from(deadlineSubmissions)
      .where(
        and(
          eq(deadlineSubmissions.deadlineId, deadlineId),
          eq(deadlineSubmissions.userId, studentUserId),
        ),
      )
      .limit(1);

    if (existing?.status === 'completed') {
      throw new ConflictException('Виконання цього дедлайну вже підтверджено');
    }

    const nowIso = new Date().toISOString();
    const [saved] = await this.db
      .insert(deadlineSubmissions)
      .values({
        deadlineId,
        thesisId: myThesis.id,
        userId: studentUserId,
        status: 'pending_confirmation',
        studentComment: dto.comment ?? null,
        reviewerComment: null,
        submittedAt: nowIso,
        completedAt: null,
        reviewedByUserId: null,
        metDeadline: null,
      })
      .onConflictDoUpdate({
        target: [deadlineSubmissions.deadlineId, deadlineSubmissions.userId],
        set: {
          thesisId: myThesis.id,
          status: 'pending_confirmation',
          studentComment: dto.comment ?? null,
          submittedAt: nowIso,
          completedAt: null,
          metDeadline: null,
        },
      })
      .returning();

    if (!saved) {
      throw new BadRequestException('Не вдалося зберегти позначку виконання');
    }

    if (this.notificationsService) {
      await this.notificationsService.notifyDeadlineSubmitted({
        campaignId: deadline.campaignId,
        supervisorUserId: myThesis.supervisorUserId,
        studentUserId,
        deadlineTitle: deadline.title,
        studentComment: dto.comment ?? null,
      });
    }

    return this.mapSubmissionSummary(saved, new Map());
  }

  async getDeadlineSubmissions(
    deadlineId: number,
    userId: number,
    role: UserRole,
  ): Promise<DeadlineSubmissionsListResponse> {
    if (role !== 'supervisor' && role !== 'admin') {
      throw new ForbiddenException(
        'Перегляд списку виконання доступний лише науковим керівникам та адміністраторам',
      );
    }

    const deadline = await this.loadDeadlineOrThrow(deadlineId);
    if (deadline.scope === 'personal' || deadline.campaignId === null) {
      throw new BadRequestException(
        'Для особистого дедлайну немає списку студентів',
      );
    }

    if (role === 'admin') {
      await this.assertAdminCanManageCampaign(userId, deadline.campaignId);
    } else {
      const visible = await this.loadVisibleCampaigns(
        userId,
        role,
        deadline.campaignId,
      );
      if (visible.length === 0) {
        throw new ForbiddenException('Недостатньо прав для перегляду цієї кампанії');
      }
      if (
        deadline.scope === 'supervisor_group' &&
        deadline.supervisorUserId !== userId
      ) {
        throw new ForbiddenException(
          'Цей дедлайн належить іншому науковому керівнику',
        );
      }
    }

    const targetEntries = await this.loadTargetStudentsForReview(
      deadline,
      userId,
      role,
    );

    const subs = await this.db
      .select()
      .from(deadlineSubmissions)
      .where(eq(deadlineSubmissions.deadlineId, deadlineId));
    const subByStudent = new Map(subs.map((s) => [s.userId, s]));

    const reviewerIds = Array.from(
      new Set(
        subs
          .map((s) => s.reviewedByUserId)
          .filter((id): id is number => id !== null),
      ),
    );
    const reviewerRows =
      reviewerIds.length > 0
        ? await this.db
            .select({
              id: users.id,
              firstName: users.firstName,
              lastName: users.lastName,
              patronymic: users.patronymic,
            })
            .from(users)
            .where(inArray(users.id, reviewerIds))
        : [];
    const reviewerNames = new Map(
      reviewerRows.map((u) => [u.id, formatFullName(u)]),
    );

    const nowMs = Date.now();
    const dueMs = parseIsoMs(deadline.dueAt) ?? nowMs;

    const items: DeadlineSubmissionDetailItem[] = targetEntries.map((entry) => {
      const sub = subByStudent.get(entry.studentUserId);
      const status = sub ? sub.status : 'not_submitted';
      const isOverdue = status !== 'completed' && nowMs > dueMs;

      return {
        thesisId: entry.thesisId,
        studentUserId: entry.studentUserId,
        studentName: entry.studentName,
        groupName: entry.groupName,
        supervisorUserId: entry.supervisorUserId,
        supervisorName: entry.supervisorName,
        thesisTitleUk: entry.thesisTitleUk,
        topicApprovalStatus: entry.topicApprovalStatus,
        status,
        isOverdue,
        metDeadline: sub?.metDeadline ?? null,
        studentComment: sub?.studentComment ?? null,
        reviewerComment: sub?.reviewerComment ?? null,
        submittedAt: sub?.submittedAt ?? null,
        completedAt: sub?.completedAt ?? null,
        reviewedByName:
          sub?.reviewedByUserId != null
            ? (reviewerNames.get(sub.reviewedByUserId) ?? null)
            : null,
      };
    });

    // Sort: pending_confirmation first, then overdue, then revision_requested, then not_submitted, then completed
    const orderWeight = (item: DeadlineSubmissionDetailItem): number => {
      if (item.status === 'pending_confirmation') return 0;
      if (item.isOverdue) return 1;
      if (item.status === 'revision_requested') return 2;
      if (item.status === 'not_submitted') return 3;
      return 4;
    };
    items.sort((a, b) => {
      const diff = orderWeight(a) - orderWeight(b);
      if (diff !== 0) return diff;
      return compareUk(a.studentName, b.studentName);
    });

    const calendar = await this.getCalendar(userId, role, {
      campaignId: deadline.campaignId,
    });
    const event = calendar.events.find((e) => e.deadlineId === deadline.id);
    if (!event) {
      throw new NotFoundException('Дедлайн не знайдено');
    }

    return { deadline: event, items };
  }

  async reviewSubmission(
    deadlineId: number,
    actorUserId: number,
    actorRole: UserRole,
    dto: ReviewDeadlineSubmissionDto,
  ): Promise<DeadlineSubmissionDetailItem> {
    if (actorRole !== 'supervisor' && actorRole !== 'admin') {
      throw new ForbiddenException(
        'Підтвердження виконання дедлайнів доступне лише керівникам та адміністраторам',
      );
    }

    const deadline = await this.loadDeadlineOrThrow(deadlineId);
    if (deadline.scope === 'personal' || deadline.campaignId === null) {
      throw new BadRequestException(
        'Ця дія не застосовується до особистих дедлайнів',
      );
    }
    if (deadline.kind === 'info') {
      throw new BadRequestException(
        'Інформаційна подія не потребує підтвердження виконання',
      );
    }

    if (actorRole === 'admin') {
      await this.assertAdminCanManageCampaign(actorUserId, deadline.campaignId);
    }

    const [thesisRow] = await this.db
      .select()
      .from(theses)
      .where(
        and(
          eq(theses.campaignId, deadline.campaignId),
          eq(theses.studentUserId, dto.studentUserId),
        ),
      )
      .limit(1);

    if (!thesisRow || thesisRow.status === 'withdrawn') {
      throw new NotFoundException(
        'У цього студента немає активної кваліфікаційної роботи в кампанії',
      );
    }

    if (actorRole === 'supervisor' && thesisRow.supervisorUserId !== actorUserId) {
      throw new ForbiddenException(
        'Ви можете підтверджувати виконання дедлайнів лише для власних підопічних',
      );
    }

    if (
      (deadline.scope === 'group' && thesisRow.groupId !== deadline.groupId) ||
      (deadline.scope === 'supervisor_group' &&
        thesisRow.supervisorUserId !== deadline.supervisorUserId) ||
      (deadline.scope === 'thesis' && thesisRow.id !== deadline.thesisId)
    ) {
      throw new BadRequestException('Цей дедлайн не стосується обраного студента');
    }

    const [existing] = await this.db
      .select()
      .from(deadlineSubmissions)
      .where(
        and(
          eq(deadlineSubmissions.deadlineId, deadlineId),
          eq(deadlineSubmissions.userId, dto.studentUserId),
        ),
      )
      .limit(1);

    const nowIso = new Date().toISOString();
    const dueMs = parseIsoMs(deadline.dueAt) ?? 0;

    if (dto.action === 'reset') {
      if (existing) {
        await this.db
          .delete(deadlineSubmissions)
          .where(eq(deadlineSubmissions.id, existing.id));
      }
    } else if (dto.action === 'request_revision') {
      if (!dto.comment?.trim()) {
        throw new BadRequestException(
          'Вкажіть коментар із зауваженнями при поверненні на доопрацювання',
        );
      }
      await this.db
        .insert(deadlineSubmissions)
        .values({
          deadlineId,
          thesisId: thesisRow.id,
          userId: dto.studentUserId,
          status: 'revision_requested',
          studentComment: existing?.studentComment ?? null,
          reviewerComment: dto.comment,
          submittedAt: existing?.submittedAt ?? null,
          completedAt: null,
          reviewedByUserId: actorUserId,
          metDeadline: null,
        })
        .onConflictDoUpdate({
          target: [deadlineSubmissions.deadlineId, deadlineSubmissions.userId],
          set: {
            thesisId: thesisRow.id,
            status: 'revision_requested',
            reviewerComment: dto.comment,
            completedAt: null,
            reviewedByUserId: actorUserId,
            metDeadline: null,
          },
        });
    } else {
      // approve or mark_completed
      const effectiveSubmittedAt = existing?.submittedAt ?? nowIso;
      const effectiveMs = parseIsoMs(effectiveSubmittedAt) ?? Date.now();
      const metDeadline = effectiveMs <= dueMs;

      await this.db
        .insert(deadlineSubmissions)
        .values({
          deadlineId,
          thesisId: thesisRow.id,
          userId: dto.studentUserId,
          status: 'completed',
          studentComment: existing?.studentComment ?? null,
          reviewerComment: dto.comment ?? null,
          submittedAt: effectiveSubmittedAt,
          completedAt: nowIso,
          reviewedByUserId: actorUserId,
          metDeadline,
        })
        .onConflictDoUpdate({
          target: [deadlineSubmissions.deadlineId, deadlineSubmissions.userId],
          set: {
            thesisId: thesisRow.id,
            status: 'completed',
            reviewerComment: dto.comment ?? null,
            submittedAt: effectiveSubmittedAt,
            completedAt: nowIso,
            reviewedByUserId: actorUserId,
            metDeadline,
          },
        });
    }

    if (deadline.countsForStats) {
      await this.recalculateThesisDeadlinesStats([thesisRow.id]);
    }

    if (this.notificationsService) {
      await this.notificationsService.notifyDeadlineReviewed({
        campaignId: deadline.campaignId,
        studentUserId: dto.studentUserId,
        reviewerUserId: actorUserId,
        deadlineTitle: deadline.title,
        action: dto.action,
        reviewerComment: dto.comment ?? null,
      });
    }

    const list = await this.getDeadlineSubmissions(
      deadlineId,
      actorUserId,
      actorRole,
    );
    const updatedItem = list.items.find(
      (i) => i.studentUserId === dto.studentUserId,
    );
    if (!updatedItem) {
      throw new NotFoundException('Запис студента не знайдено');
    }
    return updatedItem;
  }

  /**
   * Автоматично закриває дедлайни типу `topic_approval` для конкретної роботи
   * після затвердження її теми та перераховує показник дотримання дедлайнів (`deadlines_met_percent`).
   */
  async syncTopicApprovalDeadlinesForThesis(params: {
    thesisId: number;
    campaignId: number;
    studentUserId: number;
    groupId: number | null;
    supervisorUserId: number;
    submittedAt: string | null;
    approvedAt: string;
    reviewerUserId: number;
  }): Promise<void> {
    const scopeConditions = [
      eq(deadlines.scope, 'campaign'),
      and(
        eq(deadlines.scope, 'supervisor_group'),
        eq(deadlines.supervisorUserId, params.supervisorUserId),
      )!,
      and(
        eq(deadlines.scope, 'thesis'),
        eq(deadlines.thesisId, params.thesisId),
      )!,
    ];
    if (params.groupId !== null) {
      scopeConditions.push(
        and(
          eq(deadlines.scope, 'group'),
          eq(deadlines.groupId, params.groupId),
        )!,
      );
    }

    const matchingDeadlines = await this.db
      .select()
      .from(deadlines)
      .where(
        and(
          eq(deadlines.campaignId, params.campaignId),
          eq(deadlines.kind, 'topic_approval'),
          or(...scopeConditions),
        ),
      );

    const effectiveSubmittedAt = params.submittedAt ?? params.approvedAt;
    const effectiveMs = parseIsoMs(effectiveSubmittedAt) ?? Date.now();

    for (const d of matchingDeadlines) {
      const dueMs = parseIsoMs(d.dueAt) ?? 0;
      const metDeadline = effectiveMs <= dueMs;

      await this.db
        .insert(deadlineSubmissions)
        .values({
          deadlineId: d.id,
          thesisId: params.thesisId,
          userId: params.studentUserId,
          status: 'completed',
          submittedAt: effectiveSubmittedAt,
          completedAt: params.approvedAt,
          reviewedByUserId: params.reviewerUserId,
          metDeadline,
        })
        .onConflictDoUpdate({
          target: [deadlineSubmissions.deadlineId, deadlineSubmissions.userId],
          set: {
            thesisId: params.thesisId,
            status: 'completed',
            submittedAt: effectiveSubmittedAt,
            completedAt: params.approvedAt,
            reviewedByUserId: params.reviewerUserId,
            metDeadline,
          },
        });
    }

    await this.recalculateThesisDeadlinesStats([params.thesisId]);
  }

  /**
   * Перераховує `theses.deadlines_met_percent` (статистику дотримання дедлайнів) для вказаних робіт.
   * Враховуються:
   * 1) Системний дедлайн вибору керівника (`thesis_campaigns.selection_ends_at`, якщо заданий).
   * 2) Усі призначені роботі дедлайни з `counts_for_stats = true` (адміна та керівника),
   *    які вже виконані АБО кінцевий термін яких уже минув.
   * Історичні значення вже завершених кампаній без реальних записів у `deadlines` не перезаписуються.
   */
  async recalculateThesisDeadlinesStats(thesisIds: number[]): Promise<void> {
    const uniqueIds = Array.from(new Set(thesisIds));
    if (uniqueIds.length === 0) return;

    const thesisRows = await this.db
      .select({
        id: theses.id,
        campaignId: theses.campaignId,
        studentUserId: theses.studentUserId,
        supervisorUserId: theses.supervisorUserId,
        groupId: theses.groupId,
        assignedAt: theses.assignedAt,
        deadlinesMetPercent: theses.deadlinesMetPercent,
      })
      .from(theses)
      .where(inArray(theses.id, uniqueIds));

    if (thesisRows.length === 0) return;

    const campaignIds = Array.from(new Set(thesisRows.map((t) => t.campaignId)));

    const [campaignRows, statDeadlines, submissionRows] = await Promise.all([
      this.db
        .select({
          id: thesisCampaigns.id,
          status: thesisCampaigns.status,
          selectionEndsAt: thesisCampaigns.selectionEndsAt,
        })
        .from(thesisCampaigns)
        .where(inArray(thesisCampaigns.id, campaignIds)),
      this.db
        .select()
        .from(deadlines)
        .where(
          and(
            inArray(deadlines.campaignId, campaignIds),
            eq(deadlines.countsForStats, true),
          ),
        ),
      this.db
        .select()
        .from(deadlineSubmissions)
        .where(
          inArray(
            deadlineSubmissions.userId,
            Array.from(new Set(thesisRows.map((t) => t.studentUserId))),
          ),
        ),
    ]);

    const campaignById = new Map(campaignRows.map((c) => [c.id, c]));
    const subByKey = new Map<string, SubmissionRow>();
    for (const s of submissionRows) {
      subByKey.set(`${s.deadlineId}:${s.userId}`, s);
    }

    const nowMs = Date.now();

    for (const thesis of thesisRows) {
      const campaign = campaignById.get(thesis.campaignId);
      if (!campaign) continue;

      const applicable = statDeadlines.filter((d) => {
        if (d.campaignId !== thesis.campaignId) return false;
        if (d.scope === 'campaign') return true;
        if (d.scope === 'group') return d.groupId === thesis.groupId;
        if (d.scope === 'supervisor_group') {
          return d.supervisorUserId === thesis.supervisorUserId;
        }
        if (d.scope === 'thesis') return d.thesisId === thesis.id;
        return false;
      });

      // Preserve seeded/historical stats for already-completed campaigns with no deadline records
      if (
        campaign.status === 'completed' &&
        applicable.length === 0 &&
        thesis.deadlinesMetPercent !== null
      ) {
        continue;
      }

      let evaluated = 0;
      let met = 0;

      if (campaign.selectionEndsAt) {
        const assignedMs = parseIsoMs(thesis.assignedAt);
        const selectionEndMs = parseIsoMs(campaign.selectionEndsAt);
        if (assignedMs !== null && selectionEndMs !== null) {
          evaluated += 1;
          if (assignedMs <= selectionEndMs) {
            met += 1;
          }
        }
      }

      for (const d of applicable) {
        const sub = subByKey.get(`${d.id}:${thesis.studentUserId}`);
        const dueMs = parseIsoMs(d.dueAt) ?? 0;

        if (sub && sub.status === 'completed') {
          evaluated += 1;
          const isOnTime =
            sub.metDeadline !== null
              ? sub.metDeadline
              : (parseIsoMs(sub.submittedAt ?? sub.completedAt) ?? 0) <= dueMs;
          if (isOnTime) {
            met += 1;
          }
        } else if (nowMs > dueMs) {
          evaluated += 1;
        }
      }

      const nextPercent =
        evaluated > 0 ? Math.round((met / evaluated) * 100) : null;

      if (nextPercent !== thesis.deadlinesMetPercent) {
        await this.db
          .update(theses)
          .set({ deadlinesMetPercent: nextPercent })
          .where(eq(theses.id, thesis.id));
      }
    }
  }

  async recalculateCampaignThesesStats(campaignId: number): Promise<void> {
    const rows = await this.db
      .select({ id: theses.id })
      .from(theses)
      .where(eq(theses.campaignId, campaignId));
    await this.recalculateThesisDeadlinesStats(rows.map((r) => r.id));
  }

  private async backfillApprovedTopicsForDeadline(
    deadline: DeadlineRow,
  ): Promise<void> {
    if (deadline.campaignId === null) return;
    const affectedIds = await this.findAffectedThesisIds(deadline);
    if (affectedIds.length === 0) return;

    const approvedTheses = await this.db
      .select()
      .from(theses)
      .where(
        and(
          inArray(theses.id, affectedIds),
          eq(theses.topicApprovalStatus, 'approved'),
        ),
      );

    const dueMs = parseIsoMs(deadline.dueAt) ?? 0;
    for (const t of approvedTheses) {
      const completedAt = t.topicApprovedAt ?? t.updatedAt;
      const submittedAt = t.topicSubmittedAt ?? completedAt;
      const metDeadline = (parseIsoMs(submittedAt) ?? 0) <= dueMs;

      await this.db
        .insert(deadlineSubmissions)
        .values({
          deadlineId: deadline.id,
          thesisId: t.id,
          userId: t.studentUserId,
          status: 'completed',
          submittedAt,
          completedAt,
          reviewedByUserId: t.supervisorUserId,
          metDeadline,
        })
        .onConflictDoNothing();
    }
  }

  private async loadVisibleCampaigns(
    userId: number,
    role: UserRole,
    filterCampaignId?: number,
  ): Promise<VisibleCampaignContext[]> {
    const [allCampaigns, allCampaignGroups] = await Promise.all([
      filterCampaignId !== undefined
        ? this.db
            .select()
            .from(thesisCampaigns)
            .where(eq(thesisCampaigns.id, filterCampaignId))
        : this.db.select().from(thesisCampaigns),
      this.db.select().from(campaignGroups),
    ]);

    if (allCampaigns.length === 0) return [];

    const groupsByCampaign = new Map<number, number[]>();
    for (const cg of allCampaignGroups) {
      const list = groupsByCampaign.get(cg.campaignId) ?? [];
      list.push(cg.groupId);
      groupsByCampaign.set(cg.campaignId, list);
    }

    if (role === 'admin') {
      const actor = await this.scopeService.getAdminActor(userId);
      let scopeSet: Set<number> | null = null;
      if (!actor.isSuperAdmin && actor.orgUnitId !== null) {
        const subtree = await this.scopeService.getSubtreeNodes(actor.orgUnitId);
        scopeSet = new Set(subtree.map((n) => n.id));
      }

      return allCampaigns
        .filter((c) => scopeSet === null || scopeSet.has(c.orgUnitId))
        .map((c) => ({
          id: c.id,
          name: c.name,
          orgUnitId: c.orgUnitId,
          status: c.status,
          selectionStartsAt: c.selectionStartsAt,
          selectionEndsAt: c.selectionEndsAt,
          defenseStartsAt: c.defenseStartsAt,
          defenseEndsAt: c.defenseEndsAt,
          canCreateAdminDeadlines: c.status !== 'completed',
          canCreateSupervisorDeadlines: false,
          groupIds: groupsByCampaign.get(c.id) ?? [],
        }))
        .sort((a, b) => compareUk(a.name, b.name));
    }

    if (role === 'student') {
      const [studentRow, overrides, myTheses] = await Promise.all([
        this.db
          .select({ groupId: students.groupId })
          .from(students)
          .where(eq(students.userId, userId))
          .limit(1)
          .then((r) => r[0] ?? null),
        this.db
          .select()
          .from(campaignStudentOverrides)
          .where(eq(campaignStudentOverrides.studentUserId, userId)),
        this.db
          .select({ campaignId: theses.campaignId })
          .from(theses)
          .where(eq(theses.studentUserId, userId)),
      ]);

      const overrideMap = new Map(
        overrides.map((o) => [o.campaignId, o.overrideType]),
      );
      const thesisCampaignSet = new Set(myTheses.map((t) => t.campaignId));

      return allCampaigns
        .filter((c) => {
          if (c.status === 'draft') return false;
          if (thesisCampaignSet.has(c.id)) return true;
          const ov = overrideMap.get(c.id);
          if (ov === 'exclude') return false;
          if (ov === 'include') return true;
          const cGroupIds = groupsByCampaign.get(c.id) ?? [];
          return (
            studentRow !== null &&
            studentRow.groupId !== null &&
            cGroupIds.includes(studentRow.groupId)
          );
        })
        .map((c) => ({
          id: c.id,
          name: c.name,
          orgUnitId: c.orgUnitId,
          status: c.status,
          selectionStartsAt: c.selectionStartsAt,
          selectionEndsAt: c.selectionEndsAt,
          defenseStartsAt: c.defenseStartsAt,
          defenseEndsAt: c.defenseEndsAt,
          canCreateAdminDeadlines: false,
          canCreateSupervisorDeadlines: false,
          groupIds: groupsByCampaign.get(c.id) ?? [],
        }))
        .sort((a, b) => compareUk(a.name, b.name));
    }

    // Supervisor
    const [supRow, supSettings, myTheses, allUnits] = await Promise.all([
      this.db
        .select({ orgUnitId: supervisors.orgUnitId })
        .from(supervisors)
        .where(eq(supervisors.userId, userId))
        .limit(1)
        .then((r) => r[0] ?? null),
      this.db
        .select()
        .from(campaignSupervisors)
        .where(eq(campaignSupervisors.supervisorUserId, userId)),
      this.db
        .select({ campaignId: theses.campaignId })
        .from(theses)
        .where(eq(theses.supervisorUserId, userId)),
      this.db
        .select({
          id: orgUnits.id,
          parentId: orgUnits.parentId,
          unitType: orgUnits.unitType,
          name: orgUnits.name,
          shortName: orgUnits.shortName,
          isActive: orgUnits.isActive,
        })
        .from(orgUnits),
    ]);

    const settingMap = new Map(supSettings.map((s) => [s.campaignId, s]));
    const thesisCampaignSet = new Set(myTheses.map((t) => t.campaignId));
    const childrenMap = buildChildrenMap(allUnits as OrgUnitCompact[]);

    return allCampaigns
      .filter((c) => {
        if (c.status === 'draft') return false;
        if (thesisCampaignSet.has(c.id)) return true;
        const setting = settingMap.get(c.id);
        if (setting) {
          return setting.isParticipating;
        }
        if (!supRow || supRow.orgUnitId === null) return false;
        const subtree = collectSubtreeIds(c.orgUnitId, childrenMap);
        return subtree.has(supRow.orgUnitId);
      })
      .map((c) => {
        const setting = settingMap.get(c.id);
        const isActiveParticipant = setting ? setting.isParticipating : true;
        return {
          id: c.id,
          name: c.name,
          orgUnitId: c.orgUnitId,
          status: c.status,
          selectionStartsAt: c.selectionStartsAt,
          selectionEndsAt: c.selectionEndsAt,
          defenseStartsAt: c.defenseStartsAt,
          defenseEndsAt: c.defenseEndsAt,
          canCreateAdminDeadlines: false,
          canCreateSupervisorDeadlines:
            c.status !== 'completed' &&
            (isActiveParticipant || thesisCampaignSet.has(c.id)),
          groupIds: groupsByCampaign.get(c.id) ?? [],
        };
      })
      .sort((a, b) => compareUk(a.name, b.name));
  }

  private async loadVisibleDeadlines(
    userId: number,
    _role: UserRole,
    visibleCampaignIds: number[],
    _studentGroupId: number | null,
  ): Promise<DeadlineRow[]> {
    const conditions = [
      and(eq(deadlines.scope, 'personal'), eq(deadlines.ownerUserId, userId))!,
    ];
    if (visibleCampaignIds.length > 0) {
      conditions.push(inArray(deadlines.campaignId, visibleCampaignIds));
    }

    return this.db
      .select()
      .from(deadlines)
      .where(or(...conditions))
      .orderBy(asc(deadlines.dueAt), asc(deadlines.id));
  }

  private mapSubmissionSummary(
    row: SubmissionRow,
    userNames: Map<number, string>,
  ): DeadlineSubmissionSummary {
    return {
      status: row.status,
      studentComment: row.studentComment,
      reviewerComment: row.reviewerComment,
      submittedAt: row.submittedAt,
      completedAt: row.completedAt,
      metDeadline: row.metDeadline,
      reviewedByName:
        row.reviewedByUserId !== null
          ? (userNames.get(row.reviewedByUserId) ?? null)
          : null,
    };
  }

  private computeProgressSummary(
    targetTheses: Array<{ studentUserId: number }>,
    subs: SubmissionRow[],
    dueAt: string,
    nowMs: number,
  ): DeadlineProgressSummary {
    const subByUser = new Map(subs.map((s) => [s.userId, s]));
    const dueMs = parseIsoMs(dueAt) ?? nowMs;

    let completedCount = 0;
    let completedOnTimeCount = 0;
    let completedLateCount = 0;
    let pendingConfirmationCount = 0;
    let revisionRequestedCount = 0;
    let overdueCount = 0;
    let notStartedCount = 0;

    for (const t of targetTheses) {
      const sub = subByUser.get(t.studentUserId);
      if (sub?.status === 'completed') {
        completedCount += 1;
        if (sub.metDeadline === false) completedLateCount += 1;
        else completedOnTimeCount += 1;
      } else if (sub?.status === 'pending_confirmation') {
        pendingConfirmationCount += 1;
      } else if (sub?.status === 'revision_requested') {
        revisionRequestedCount += 1;
        if (nowMs > dueMs) overdueCount += 1;
      } else {
        if (nowMs > dueMs) overdueCount += 1;
        else notStartedCount += 1;
      }
    }

    return {
      totalTargets: targetTheses.length,
      completedCount,
      completedOnTimeCount,
      completedLateCount,
      pendingConfirmationCount,
      revisionRequestedCount,
      overdueCount,
      notStartedCount,
    };
  }

  private canManageDeadlineRow(
    d: DeadlineRow,
    userId: number,
    role: UserRole,
    campaign: VisibleCampaignContext | undefined,
    thesis: { supervisorUserId: number } | undefined,
  ): boolean {
    if (d.scope === 'personal') {
      return d.ownerUserId === userId;
    }
    if (role === 'admin') {
      return Boolean(campaign?.canCreateAdminDeadlines);
    }
    if (role === 'supervisor') {
      if (d.scope === 'supervisor_group') {
        return d.supervisorUserId === userId;
      }
      if (d.scope === 'thesis') {
        return (
          d.createdByUserId === userId || thesis?.supervisorUserId === userId
        );
      }
      return false;
    }
    return false;
  }

  private async loadDeadlineOrThrow(deadlineId: number): Promise<DeadlineRow> {
    const [row] = await this.db
      .select()
      .from(deadlines)
      .where(eq(deadlines.id, deadlineId))
      .limit(1);
    if (!row) {
      throw new NotFoundException('Дедлайн не знайдено');
    }
    return row;
  }

  private async assertCanManageDeadline(
    d: DeadlineRow,
    userId: number,
    role: UserRole,
  ): Promise<void> {
    if (d.scope === 'personal') {
      if (d.ownerUserId !== userId) {
        throw new ForbiddenException(
          'Ви можете редагувати лише власні особисті дедлайни',
        );
      }
      return;
    }

    if (role === 'admin') {
      if (d.campaignId === null) {
        throw new ForbiddenException('Недостатньо прав');
      }
      await this.assertAdminCanManageCampaign(userId, d.campaignId);
      return;
    }

    if (role === 'supervisor') {
      if (d.scope === 'supervisor_group' && d.supervisorUserId === userId) {
        return;
      }
      if (d.scope === 'thesis' && d.thesisId !== null) {
        const [t] = await this.db
          .select({ supervisorUserId: theses.supervisorUserId })
          .from(theses)
          .where(eq(theses.id, d.thesisId))
          .limit(1);
        if (t && t.supervisorUserId === userId) {
          return;
        }
      }
      throw new ForbiddenException(
        'Ви можете редагувати лише власні дедлайни для підопічних',
      );
    }

    throw new ForbiddenException('Недостатньо прав для керування цим дедлайном');
  }

  private async assertAdminCanManageCampaign(
    adminUserId: number,
    campaignId: number,
  ): Promise<typeof thesisCampaigns.$inferSelect> {
    const actor = await this.scopeService.getAdminActor(adminUserId);
    const [campaign] = await this.db
      .select()
      .from(thesisCampaigns)
      .where(eq(thesisCampaigns.id, campaignId))
      .limit(1);

    if (!campaign) {
      throw new NotFoundException('Кампанію не знайдено');
    }

    await this.scopeService.assertUnitInScope(
      actor,
      campaign.orgUnitId,
      { includeSelf: true },
      'Недостатньо прав для керування дедлайнами цієї кампанії',
    );
    return campaign;
  }

  private async findAffectedThesisIds(d: DeadlineRow): Promise<number[]> {
    if (d.campaignId === null) return [];
    if (d.scope === 'thesis' && d.thesisId !== null) {
      return [d.thesisId];
    }

    const conditions = [eq(theses.campaignId, d.campaignId)];
    if (d.scope === 'group' && d.groupId !== null) {
      conditions.push(eq(theses.groupId, d.groupId));
    } else if (d.scope === 'supervisor_group' && d.supervisorUserId !== null) {
      conditions.push(eq(theses.supervisorUserId, d.supervisorUserId));
    }

    const rows = await this.db
      .select({ id: theses.id })
      .from(theses)
      .where(and(...conditions));
    return rows.map((r) => r.id);
  }

  private async collectTargetStudentIdsForScope(
    campaignId: number,
    scope: DeadlineScope,
    groupId: number | null,
    supervisorUserId: number | null,
    thesisId: number | null,
  ): Promise<number[]> {
    if (scope === 'thesis' && thesisId !== null) {
      const [row] = await this.db
        .select({ studentUserId: theses.studentUserId })
        .from(theses)
        .where(eq(theses.id, thesisId))
        .limit(1);
      return row ? [row.studentUserId] : [];
    }

    if (scope === 'supervisor_group' && supervisorUserId !== null) {
      const rows = await this.db
        .select({ studentUserId: theses.studentUserId })
        .from(theses)
        .where(
          and(
            eq(theses.campaignId, campaignId),
            eq(theses.supervisorUserId, supervisorUserId),
            sql`${theses.status} <> 'withdrawn'`,
          ),
        );
      return rows.map((r) => r.studentUserId);
    }

    if (scope === 'group' && groupId !== null) {
      const [groupStudents, excludedOverrides] = await Promise.all([
        this.db
          .select({ userId: students.userId })
          .from(students)
          .innerJoin(users, eq(students.userId, users.id))
          .where(and(eq(students.groupId, groupId), eq(users.isActive, true))),
        this.db
          .select({ studentUserId: campaignStudentOverrides.studentUserId })
          .from(campaignStudentOverrides)
          .where(
            and(
              eq(campaignStudentOverrides.campaignId, campaignId),
              eq(campaignStudentOverrides.overrideType, 'exclude'),
            ),
          ),
      ]);
      const excluded = new Set(excludedOverrides.map((o) => o.studentUserId));
      return groupStudents
        .map((s) => s.userId)
        .filter((id) => !excluded.has(id));
    }

    // scope === 'campaign': all active students in campaign groups + included overrides - excluded overrides
    const [cgRows, overrideRows, thesisRows] = await Promise.all([
      this.db
        .select({ groupId: campaignGroups.groupId })
        .from(campaignGroups)
        .where(eq(campaignGroups.campaignId, campaignId)),
      this.db
        .select({
          studentUserId: campaignStudentOverrides.studentUserId,
          overrideType: campaignStudentOverrides.overrideType,
        })
        .from(campaignStudentOverrides)
        .where(eq(campaignStudentOverrides.campaignId, campaignId)),
      this.db
        .select({ studentUserId: theses.studentUserId })
        .from(theses)
        .where(
          and(
            eq(theses.campaignId, campaignId),
            sql`${theses.status} <> 'withdrawn'`,
          ),
        ),
    ]);

    const groupIds = cgRows.map((g) => g.groupId);
    const groupStudentRows =
      groupIds.length > 0
        ? await this.db
            .select({ userId: students.userId })
            .from(students)
            .innerJoin(users, eq(students.userId, users.id))
            .where(
              and(inArray(students.groupId, groupIds), eq(users.isActive, true)),
            )
        : [];

    const recipients = new Set<number>(groupStudentRows.map((s) => s.userId));
    for (const ov of overrideRows) {
      if (ov.overrideType === 'include') recipients.add(ov.studentUserId);
      else recipients.delete(ov.studentUserId);
    }
    for (const t of thesisRows) {
      recipients.add(t.studentUserId);
    }
    return Array.from(recipients);
  }

  private async loadTargetStudentsForReview(
    deadline: DeadlineRow,
    actorUserId: number,
    actorRole: UserRole,
  ): Promise<TargetStudentEntry[]> {
    if (deadline.campaignId === null) return [];

    const conditions = [
      eq(theses.campaignId, deadline.campaignId),
      sql`${theses.status} <> 'withdrawn'`,
    ];

    if (actorRole === 'supervisor') {
      conditions.push(eq(theses.supervisorUserId, actorUserId));
    }
    if (deadline.scope === 'group' && deadline.groupId !== null) {
      conditions.push(eq(theses.groupId, deadline.groupId));
    } else if (
      deadline.scope === 'supervisor_group' &&
      deadline.supervisorUserId !== null
    ) {
      conditions.push(eq(theses.supervisorUserId, deadline.supervisorUserId));
    } else if (deadline.scope === 'thesis' && deadline.thesisId !== null) {
      conditions.push(eq(theses.id, deadline.thesisId));
    }

    const rows = await this.db
      .select({
        thesisId: theses.id,
        studentUserId: theses.studentUserId,
        supervisorUserId: theses.supervisorUserId,
        groupId: theses.groupId,
        groupName: groups.name,
        titleUk: theses.titleUk,
        topicApprovalStatus: theses.topicApprovalStatus,
      })
      .from(theses)
      .leftJoin(groups, eq(theses.groupId, groups.id))
      .where(and(...conditions));

    if (rows.length === 0) return [];

    const userIds = Array.from(
      new Set(rows.flatMap((r) => [r.studentUserId, r.supervisorUserId])),
    );
    const userRows = await this.db
      .select({
        id: users.id,
        firstName: users.firstName,
        lastName: users.lastName,
        patronymic: users.patronymic,
      })
      .from(users)
      .where(inArray(users.id, userIds));
    const names = new Map(userRows.map((u) => [u.id, formatFullName(u)]));

    return rows.map((r) => ({
      studentUserId: r.studentUserId,
      studentName: names.get(r.studentUserId) ?? `Студент #${r.studentUserId}`,
      groupId: r.groupId,
      groupName: r.groupName,
      thesisId: r.thesisId,
      supervisorUserId: r.supervisorUserId,
      supervisorName: names.get(r.supervisorUserId) ?? null,
      thesisTitleUk: r.titleUk,
      topicApprovalStatus: r.topicApprovalStatus,
    }));
  }

  private async getActorDisplayName(
    userId: number,
    fallback: string,
  ): Promise<string> {
    const [row] = await this.db
      .select({
        firstName: users.firstName,
        lastName: users.lastName,
        patronymic: users.patronymic,
      })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);
    return row ? formatFullName(row) : fallback;
  }

  private validateDates(startAt: string | null, dueAt: string): void {
    const dueMs = parseIsoMs(dueAt);
    if (dueMs === null) {
      throw new BadRequestException('Вкажіть коректну кінцеву дату дедлайну');
    }
    if (startAt !== null) {
      const startMs = parseIsoMs(startAt);
      if (startMs === null) {
        throw new BadRequestException('Вкажіть коректну початкову дату дедлайну');
      }
      if (dueMs < startMs) {
        throw new BadRequestException(
          'Кінцева дата дедлайну не може передувати початковій даті',
        );
      }
    }
  }

  private mapPgError(err: unknown): never {
    const code = getPgErrorCode(err);
    if (code === '23505') {
      throw new ConflictException(
        'Дедлайн затвердження теми для цієї кампанії або групи вже існує',
      );
    }
    if (code === '23514' || code === 'P0001') {
      throw new BadRequestException(
        'Параметри дедлайну порушують обмеження цілісності даних',
      );
    }
    throw err;
  }
}
