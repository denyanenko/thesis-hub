import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { and, asc, eq, inArray } from 'drizzle-orm';
import { ChatsService } from '../chats/chats.service.js';
import { DRIZZLE, type DrizzleDB } from '../database/database.module.js';
import {
  students,
  supervisionRequests,
  theses,
} from '../database/schema.js';
import { DeadlinesService } from '../deadlines/deadlines.service.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import {
  acquireCampaignQueueLock,
  expirePendingForUnavailableSupervisors,
  expireStudentActiveRequests,
  loadCampaignAvailabilitySnapshot,
  promoteNextQueuedRequestForStudent,
  REASON_STUDENT_ASSIGNED,
  REASON_SUPERVISOR_UNAVAILABLE,
  renumberActiveQueueForStudent,
  type QueueCascadeResult,
  type QueuePromotedRequest,
} from './campaign-requests-queue.helper.js';
import { mapCampaignPgError } from './campaigns.helpers.js';
import { CampaignsService } from './campaigns.service.js';
import type { CampaignWorkspaceResponse } from './campaigns.types.js';
import type { CreateSupervisionRequestDto } from './dto/create-supervision-request.dto.js';
import type { DecideSupervisionRequestDto } from './dto/decide-supervision-request.dto.js';
import type { ReorderSupervisionRequestsDto } from './dto/reorder-supervision-requests.dto.js';

@Injectable()
export class CampaignRequestsService {
  constructor(
    @Inject(DRIZZLE) private readonly db: DrizzleDB,
    private readonly campaignsService: CampaignsService,
    @Optional() private readonly chatsService?: ChatsService,
    @Optional() private readonly notificationsService?: NotificationsService,
    @Optional() private readonly deadlinesService?: DeadlinesService,
  ) {}

  async createRequest(
    studentUserId: number,
    campaignId: number,
    dto: CreateSupervisionRequestDto,
  ): Promise<CampaignWorkspaceResponse> {
    const workspace = await this.campaignsService.getWorkspace(
      campaignId,
      studentUserId,
      'student',
    );

    if (workspace.campaign.status !== 'supervisor_selection') {
      throw new ConflictException(
        'Подавати заявки можна лише на етапі «Вибір керівника»',
      );
    }

    if (workspace.myThesis) {
      throw new ConflictException(
        'За вами вже закріплено наукового керівника в цій кампанії',
      );
    }

    const activeRequests = workspace.myRequests.filter(
      (req) => req.status === 'pending' || req.status === 'queued',
    );

    if (
      activeRequests.some(
        (req) => req.supervisor.userId === dto.supervisorUserId,
      )
    ) {
      throw new ConflictException(
        'Цього наукового керівника вже додано до вашої черги заявок',
      );
    }

    if (activeRequests.length >= workspace.campaign.maxActiveRequests) {
      throw new ConflictException(
        `Ви вже досягли ліміту заявок у черзі (${workspace.campaign.maxActiveRequests}). Відкличте або приберіть одну з поточних заявок, щоб додати нову.`,
      );
    }

    const supervisor = workspace.supervisors.find(
      (s) => s.userId === dto.supervisorUserId,
    );
    if (!supervisor) {
      throw new BadRequestException(
        'Обраний науковий керівник недоступний для вибору в цій кампанії',
      );
    }

    if (supervisor.remainingSlots !== null && supervisor.remainingSlots <= 0) {
      throw new ConflictException(
        'У цього наукового керівника наразі немає вільних місць у квоті',
      );
    }

    const nowIso = new Date().toISOString();
    let createdAsPending = false;

    try {
      createdAsPending = await this.db.transaction(async (tx) => {
        await acquireCampaignQueueLock(tx, campaignId);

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
          throw new ConflictException(
            'За вами вже закріплено наукового керівника в цій кампанії',
          );
        }

        const snapshot = await loadCampaignAvailabilitySnapshot(tx, campaignId);
        if (!snapshot || snapshot.campaignStatus !== 'supervisor_selection') {
          throw new ConflictException(
            'Подавати заявки можна лише на етапі «Вибір керівника»',
          );
        }

        const supAvailability = snapshot.supervisors.get(supervisor.userId);
        if (!supAvailability || !supAvailability.canAcceptRequests) {
          throw new ConflictException(
            supAvailability?.unavailableReason ?? REASON_SUPERVISOR_UNAVAILABLE,
          );
        }

        const currentActive = await tx
          .select({
            id: supervisionRequests.id,
            status: supervisionRequests.status,
            priority: supervisionRequests.priority,
            supervisorUserId: supervisionRequests.supervisorUserId,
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

        if (
          currentActive.some(
            (req) => req.supervisorUserId === supervisor.userId,
          )
        ) {
          throw new ConflictException(
            'Цього наукового керівника вже додано до вашої черги заявок',
          );
        }

        if (currentActive.length >= workspace.campaign.maxActiveRequests) {
          throw new ConflictException(
            `Ви вже досягли ліміту заявок у черзі (${workspace.campaign.maxActiveRequests}). Відкличте або приберіть одну з поточних заявок, щоб додати нову.`,
          );
        }

        const hasPending = currentActive.some((r) => r.status === 'pending');

        if (!hasPending) {
          await tx.insert(supervisionRequests).values({
            campaignId,
            studentUserId,
            supervisorUserId: supervisor.userId,
            status: 'pending',
            priority: 1,
            activatedAt: nowIso,
            proposedTitleUk: dto.proposedTitleUk ?? null,
            motivationMessage: dto.motivationMessage ?? null,
          });
          return true;
        }

        const maxPriority = currentActive.reduce(
          (max, item) => Math.max(max, item.priority),
          currentActive.length,
        );
        await tx.insert(supervisionRequests).values({
          campaignId,
          studentUserId,
          supervisorUserId: supervisor.userId,
          status: 'queued',
          priority: maxPriority + 1,
          activatedAt: null,
          proposedTitleUk: dto.proposedTitleUk ?? null,
          motivationMessage: dto.motivationMessage ?? null,
        });
        return false;
      });
    } catch (err) {
      if (err instanceof HttpException) throw err;
      mapCampaignPgError(err);
    }

    if (createdAsPending && this.notificationsService) {
      await this.notificationsService.notifySupervisionRequestReceived({
        campaignId,
        supervisorUserId: supervisor.userId,
        studentUserId,
        proposedTitleUk: dto.proposedTitleUk ?? null,
        fromQueue: false,
      });
    }

    return this.campaignsService.getWorkspace(
      campaignId,
      studentUserId,
      'student',
    );
  }

  async withdrawRequest(
    studentUserId: number,
    campaignId: number,
    requestId: number,
  ): Promise<CampaignWorkspaceResponse> {
    await this.campaignsService.getWorkspace(
      campaignId,
      studentUserId,
      'student',
    );

    const nowIso = new Date().toISOString();
    let withdrawOutcome: {
      supervisorUserId: number;
      wasPending: boolean;
      promotedNext: QueuePromotedRequest | null;
    } | null = null;

    try {
      withdrawOutcome = await this.db.transaction(async (tx) => {
        await acquireCampaignQueueLock(tx, campaignId);

        const [existing] = await tx
          .select()
          .from(supervisionRequests)
          .where(
            and(
              eq(supervisionRequests.id, requestId),
              eq(supervisionRequests.campaignId, campaignId),
              eq(supervisionRequests.studentUserId, studentUserId),
            ),
          )
          .limit(1);

        if (!existing) {
          throw new NotFoundException('Заявку не знайдено');
        }

        if (existing.status !== 'pending' && existing.status !== 'queued') {
          throw new ConflictException(
            'Відкликати можна лише активну заявку або заявку в черзі',
          );
        }

        const updated = await tx
          .update(supervisionRequests)
          .set({
            status: 'withdrawn',
            decidedAt: nowIso,
          })
          .where(
            and(
              eq(supervisionRequests.id, existing.id),
              inArray(supervisionRequests.status, ['pending', 'queued']),
            ),
          )
          .returning({ id: supervisionRequests.id });

        if (updated.length === 0) {
          throw new ConflictException(
            'Статус заявки вже змінився. Оновіть сторінку та перевірте актуальний стан.',
          );
        }

        const wasPending = existing.status === 'pending';
        let promotedNext: QueuePromotedRequest | null = null;

        if (wasPending) {
          const promotion = await promoteNextQueuedRequestForStudent(
            tx,
            campaignId,
            studentUserId,
            nowIso,
          );
          promotedNext = promotion.promoted;
        } else {
          await renumberActiveQueueForStudent(tx, campaignId, studentUserId);
        }

        return {
          supervisorUserId: existing.supervisorUserId,
          wasPending,
          promotedNext,
        };
      });
    } catch (err) {
      if (err instanceof HttpException) throw err;
      mapCampaignPgError(err);
    }

    if (withdrawOutcome !== null && this.chatsService) {
      await this.chatsService.onSupervisionRequestStatusChanged(
        campaignId,
        withdrawOutcome.supervisorUserId,
        studentUserId,
      );
    }

    if (withdrawOutcome !== null && this.notificationsService) {
      if (withdrawOutcome.wasPending) {
        await this.notificationsService.notifySupervisionRequestWithdrawn({
          campaignId,
          supervisorUserId: withdrawOutcome.supervisorUserId,
          studentUserId,
        });
      }
      if (withdrawOutcome.promotedNext !== null) {
        await this.notificationsService.notifySupervisionRequestReceived({
          campaignId,
          supervisorUserId: withdrawOutcome.promotedNext.supervisorUserId,
          studentUserId: withdrawOutcome.promotedNext.studentUserId,
          proposedTitleUk: withdrawOutcome.promotedNext.proposedTitleUk,
          fromQueue: true,
        });
      }
    }

    return this.campaignsService.getWorkspace(
      campaignId,
      studentUserId,
      'student',
    );
  }

  async reorderQueuedRequests(
    studentUserId: number,
    campaignId: number,
    dto: ReorderSupervisionRequestsDto,
  ): Promise<CampaignWorkspaceResponse> {
    const workspace = await this.campaignsService.getWorkspace(
      campaignId,
      studentUserId,
      'student',
    );

    if (workspace.campaign.status !== 'supervisor_selection') {
      throw new ConflictException(
        'Змінювати порядок черги заявок можна лише на етапі «Вибір керівника»',
      );
    }

    if (workspace.myThesis) {
      throw new ConflictException(
        'За вами вже закріплено наукового керівника в цій кампанії',
      );
    }

    try {
      await this.db.transaction(async (tx) => {
        await acquireCampaignQueueLock(tx, campaignId);

        const activeRows = await tx
          .select({
            id: supervisionRequests.id,
            status: supervisionRequests.status,
            priority: supervisionRequests.priority,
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

        const hasPending = activeRows.some((r) => r.status === 'pending');
        const queuedRows = activeRows.filter((r) => r.status === 'queued');
        const queuedIdSet = new Set(queuedRows.map((r) => r.id));

        if (
          queuedRows.length !== dto.requestIds.length ||
          dto.requestIds.some((id) => !queuedIdSet.has(id))
        ) {
          throw new BadRequestException(
            'Список заявок для зміни пріоритету не відповідає поточній черзі. Оновіть сторінку та спробуйте ще раз.',
          );
        }

        const basePriority = hasPending ? 2 : 1;
        for (let i = 0; i < dto.requestIds.length; i += 1) {
          const reqId = dto.requestIds[i];
          const desiredPriority = basePriority + i;
          await tx
            .update(supervisionRequests)
            .set({ priority: desiredPriority })
            .where(eq(supervisionRequests.id, reqId));
        }
      });
    } catch (err) {
      if (err instanceof HttpException) throw err;
      mapCampaignPgError(err);
    }

    return this.campaignsService.getWorkspace(
      campaignId,
      studentUserId,
      'student',
    );
  }

  async decideRequest(
    supervisorUserId: number,
    campaignId: number,
    requestId: number,
    dto: DecideSupervisionRequestDto,
  ): Promise<CampaignWorkspaceResponse> {
    const workspace = await this.campaignsService.getWorkspace(
      campaignId,
      supervisorUserId,
      'supervisor',
    );

    if (workspace.campaign.status !== 'supervisor_selection') {
      throw new ConflictException(
        'Розглядати заявки можна лише на етапі «Вибір керівника»',
      );
    }

    const [existing] = await this.db
      .select()
      .from(supervisionRequests)
      .where(
        and(
          eq(supervisionRequests.id, requestId),
          eq(supervisionRequests.campaignId, campaignId),
          eq(supervisionRequests.supervisorUserId, supervisorUserId),
        ),
      )
      .limit(1);

    if (!existing || existing.status === 'queued') {
      throw new NotFoundException('Заявку не знайдено');
    }

    if (existing.status !== 'pending') {
      throw new ConflictException('Рішення щодо цієї заявки вже прийнято');
    }

    const nowIso = new Date().toISOString();

    if (dto.decision === 'reject') {
      let promotedNext: QueuePromotedRequest | null = null;
      try {
        promotedNext = await this.db.transaction(async (tx) => {
          await acquireCampaignQueueLock(tx, campaignId);

          const updated = await tx
            .update(supervisionRequests)
            .set({
              status: 'rejected',
              supervisorComment: dto.comment ?? null,
              decidedAt: nowIso,
            })
            .where(
              and(
                eq(supervisionRequests.id, existing.id),
                eq(supervisionRequests.status, 'pending'),
              ),
            )
            .returning({ id: supervisionRequests.id });

          if (updated.length === 0) {
            throw new ConflictException(
              'Статус заявки вже змінився. Оновіть сторінку та перевірте актуальний стан.',
            );
          }

          const promotion = await promoteNextQueuedRequestForStudent(
            tx,
            campaignId,
            existing.studentUserId,
            nowIso,
          );
          return promotion.promoted;
        });
      } catch (err) {
        if (err instanceof HttpException) throw err;
        mapCampaignPgError(err);
      }

      if (this.chatsService) {
        await this.chatsService.onSupervisionRequestStatusChanged(
          campaignId,
          supervisorUserId,
          existing.studentUserId,
        );
      }

      if (this.notificationsService) {
        await this.notificationsService.notifySupervisionRequestRejected({
          campaignId,
          studentUserId: existing.studentUserId,
          supervisorUserId,
          comment: dto.comment ?? null,
          promotedSupervisorUserId: promotedNext?.supervisorUserId ?? null,
        });

        if (promotedNext !== null) {
          await this.notificationsService.notifySupervisionRequestReceived({
            campaignId,
            supervisorUserId: promotedNext.supervisorUserId,
            studentUserId: promotedNext.studentUserId,
            proposedTitleUk: promotedNext.proposedTitleUk,
            fromQueue: true,
          });
        }
      }

      return this.campaignsService.getWorkspace(
        campaignId,
        supervisorUserId,
        'supervisor',
      );
    }

    if (!workspace.mySupervisor || !workspace.mySupervisor.isParticipating) {
      throw new ForbiddenException(
        'Ваша участь у цій кампанії вимкнена адміністратором — прийняття заявок недоступне',
      );
    }

    let cascadeResult: QueueCascadeResult = {
      expiredPending: [],
      promoted: [],
    };
    let createdThesisId: number | null = null;

    try {
      cascadeResult = await this.db.transaction(async (tx) => {
        await acquireCampaignQueueLock(tx, campaignId);

        const [existingThesis] = await tx
          .select({ id: theses.id })
          .from(theses)
          .where(
            and(
              eq(theses.campaignId, campaignId),
              eq(theses.studentUserId, existing.studentUserId),
            ),
          )
          .limit(1);

        if (existingThesis) {
          throw new ConflictException(
            'За цим студентом уже закріплено наукового керівника в цій кампанії',
          );
        }

        const snapshot = await loadCampaignAvailabilitySnapshot(tx, campaignId);
        if (!snapshot || snapshot.campaignStatus !== 'supervisor_selection') {
          throw new ConflictException(
            'Розглядати заявки можна лише на етапі «Вибір керівника»',
          );
        }

        const myAvail = snapshot.supervisors.get(supervisorUserId);
        if (!myAvail || !myAvail.isParticipating || !myAvail.isActiveAccount) {
          throw new ForbiddenException(
            'Ваша участь у цій кампанії вимкнена адміністратором — прийняття заявок недоступне',
          );
        }

        if (
          myAvail.effectiveQuota !== null &&
          myAvail.assignedCount >= myAvail.effectiveQuota
        ) {
          throw new ConflictException(
            `Вашу квоту (${myAvail.effectiveQuota}) вже вичерпано. Збільште квоту або зверніться до адміністратора.`,
          );
        }

        const accepted = await tx
          .update(supervisionRequests)
          .set({
            status: 'accepted',
            supervisorComment: dto.comment ?? null,
            decidedAt: nowIso,
          })
          .where(
            and(
              eq(supervisionRequests.id, existing.id),
              eq(supervisionRequests.status, 'pending'),
            ),
          )
          .returning({ id: supervisionRequests.id });

        if (accepted.length === 0) {
          throw new ConflictException(
            'Статус заявки вже змінився. Оновіть сторінку та перевірте актуальний стан.',
          );
        }

        await expireStudentActiveRequests(
          tx,
          campaignId,
          existing.studentUserId,
          nowIso,
          REASON_STUDENT_ASSIGNED,
          existing.id,
        );

        const [studentRow] = await tx
          .select({ groupId: students.groupId })
          .from(students)
          .where(eq(students.userId, existing.studentUserId))
          .limit(1);

        const [insertedThesis] = await tx
          .insert(theses)
          .values({
            campaignId,
            studentUserId: existing.studentUserId,
            supervisorUserId,
            groupId: studentRow?.groupId ?? null,
            status: 'assigned',
            titleUk: existing.proposedTitleUk ?? null,
            titleEn: null,
          })
          .returning({ id: theses.id });
        createdThesisId = insertedThesis?.id ?? null;

        // Якщо цим прийняттям керівник вичерпав свою квоту — скасовуємо решту його
        // pending-заявок від інших студентів та автоматично просуваємо їхні черги.
        return expirePendingForUnavailableSupervisors(
          tx,
          campaignId,
          [supervisorUserId],
          nowIso,
        );
      });
    } catch (err) {
      if (err instanceof HttpException) throw err;
      mapCampaignPgError(err);
    }

    if (createdThesisId !== null && this.deadlinesService) {
      await this.deadlinesService.recalculateThesisDeadlinesStats([
        createdThesisId,
      ]);
    }

    // Автоматично створюємо (або активуємо) 1-на-1 чат керівника зі студентом
    // та додаємо студента в груповий чат керівника по кампанії (якщо він уже створений)
    if (this.chatsService) {
      await this.chatsService.onThesisAssigned(
        campaignId,
        supervisorUserId,
        existing.studentUserId,
        supervisorUserId,
      );
    }

    if (this.notificationsService) {
      await this.notificationsService.notifySupervisionRequestAccepted({
        campaignId,
        studentUserId: existing.studentUserId,
        supervisorUserId,
        comment: dto.comment ?? null,
      });

      if (
        cascadeResult.expiredPending.length > 0 ||
        cascadeResult.promoted.length > 0
      ) {
        await this.notificationsService.notifyQueueCascade({
          campaignId,
          expired: cascadeResult.expiredPending,
          promoted: cascadeResult.promoted,
        });
      }
    }

    return this.campaignsService.getWorkspace(
      campaignId,
      supervisorUserId,
      'supervisor',
    );
  }
}
