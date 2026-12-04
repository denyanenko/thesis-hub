import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { and, eq, gt, inArray, isNotNull } from 'drizzle-orm';
import { ChatsService } from '../chats/chats.service.js';
import { DRIZZLE, type DrizzleDB } from '../database/database.module.js';
import {
  systemNotifications,
  theses,
  thesisCampaigns,
  thesisReviewSubmissions,
} from '../database/schema.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { mapCampaignPgError } from './campaigns.helpers.js';
import { CampaignsService } from './campaigns.service.js';
import type {
  CampaignWorkspaceResponse,
  SendSupervisorReviewRemindersResponse,
  ThesisStatus,
} from './campaigns.types.js';
import type {
  BatchUpdateDefenseResultsDto,
  UpdateSupervisorDefenseReadinessDto,
} from './dto/defense-results.dto.js';

const REVIEW_REMINDER_COOLDOWN_MS = 12 * 60 * 60 * 1000;

const FINAL_THESIS_STATUSES = new Set<ThesisStatus>([
  'defended',
  'failed',
  'withdrawn',
]);

@Injectable()
export class CampaignDefenseService {
  constructor(
    @Inject(DRIZZLE) private readonly db: DrizzleDB,
    private readonly campaignsService: CampaignsService,
    @Optional() private readonly chatsService?: ChatsService,
    @Optional() private readonly notificationsService?: NotificationsService,
  ) {}

  async batchUpdateDefenseResults(
    actorUserId: number,
    campaignId: number,
    dto: BatchUpdateDefenseResultsDto,
  ): Promise<CampaignWorkspaceResponse> {
    const campaign = await this.campaignsService.assertAdminCanManageCampaign(
      actorUserId,
      campaignId,
    );

    if (campaign.status === 'completed') {
      throw new ConflictException(
        'Неможливо змінювати результати захисту у завершеній кампанії. За потреби спершу переведіть її на етап «Подання та захист».',
      );
    }

    if (campaign.status === 'draft') {
      throw new ConflictException(
        'Неможливо виставляти оцінки захисту в кампанії зі статусом «Чернетка»',
      );
    }

    const seenThesisIds = new Set<number>();
    for (const item of dto.items) {
      if (seenThesisIds.has(item.thesisId)) {
        throw new BadRequestException(
          'У запиті виявлено дублювання однієї кваліфікаційної роботи',
        );
      }
      seenThesisIds.add(item.thesisId);

      if (item.status !== 'defended') {
        if (
          (item.defenseGrade !== undefined && item.defenseGrade !== null) ||
          (item.defendedAt !== undefined && item.defendedAt !== null)
        ) {
          throw new BadRequestException(
            'Оцінку та дату захисту можна вказувати лише для роботи зі статусом «Захищено»',
          );
        }
      }
    }

    const thesisIds = Array.from(seenThesisIds);
    const existingRows = await this.db
      .select()
      .from(theses)
      .where(
        and(eq(theses.campaignId, campaignId), inArray(theses.id, thesisIds)),
      );

    if (existingRows.length !== thesisIds.length) {
      throw new NotFoundException(
        'Одну або кілька кваліфікаційних робіт не знайдено в цій кампанії',
      );
    }

    const existingById = new Map(existingRows.map((row) => [row.id, row]));

    for (const row of existingRows) {
      if (row.status === 'withdrawn') {
        throw new ConflictException(
          'Неможливо виставляти результати захисту для роботи, знятої з участі',
        );
      }
    }

    interface DefenseChangeRecord {
      thesisId: number;
      studentUserId: number;
      supervisorUserId: number;
      prevStatus: ThesisStatus;
      nextStatus: ThesisStatus;
      prevGrade: number | null;
      nextGrade: number | null;
      titleUk: string | null;
    }

    const changes: DefenseChangeRecord[] = [];

    try {
      await this.db.transaction(async (tx) => {
        for (const item of dto.items) {
          const existing = existingById.get(item.thesisId)!;
          const nextStatus = item.status;

          const nextGrade =
            nextStatus === 'defended'
              ? item.defenseGrade !== undefined
                ? item.defenseGrade
                : existing.defenseGrade
              : null;

          const nextDefendedAt =
            nextStatus === 'defended'
              ? item.defendedAt !== undefined
                ? item.defendedAt
                : existing.defendedAt
              : null;

          const patch: Partial<typeof theses.$inferInsert> = {};
          if (nextStatus !== existing.status) {
            patch.status = nextStatus;
          }
          if (nextGrade !== existing.defenseGrade) {
            patch.defenseGrade = nextGrade;
          }
          if (nextDefendedAt !== existing.defendedAt) {
            patch.defendedAt = nextDefendedAt;
          }

          if (Object.keys(patch).length === 0) {
            continue;
          }

          await tx
            .update(theses)
            .set(patch)
            .where(eq(theses.id, existing.id));

          changes.push({
            thesisId: existing.id,
            studentUserId: existing.studentUserId,
            supervisorUserId: existing.supervisorUserId,
            prevStatus: existing.status,
            nextStatus,
            prevGrade: existing.defenseGrade,
            nextGrade,
            titleUk: existing.titleUk,
          });
        }
      });
    } catch (err) {
      mapCampaignPgError(err);
    }

    if (changes.length > 0) {
      // Синхронізуємо стан чатів, якщо змінився статус роботи
      if (this.chatsService) {
        for (const ch of changes) {
          if (ch.prevStatus !== ch.nextStatus) {
            await this.chatsService.onThesisUpdated({
              campaignId,
              studentUserId: ch.studentUserId,
              prevSupervisorUserId: ch.supervisorUserId,
              nextSupervisorUserId: ch.supervisorUserId,
              nextStatus: ch.nextStatus,
              actorUserId,
            });
          }
        }
      }

      if (this.notificationsService) {
        const gradedChanges = changes.filter(
          (ch) =>
            ch.nextStatus === 'defended' &&
            ch.nextGrade !== null &&
            (ch.nextGrade !== ch.prevGrade || ch.prevStatus !== 'defended'),
        );

        const submittedSet = new Set<number>();
        if (gradedChanges.length > 0) {
          const submittedRows = await this.db
            .select({ thesisId: thesisReviewSubmissions.thesisId })
            .from(thesisReviewSubmissions)
            .where(
              inArray(
                thesisReviewSubmissions.thesisId,
                gradedChanges.map((c) => c.thesisId),
              ),
            );
          for (const sr of submittedRows) {
            submittedSet.add(sr.thesisId);
          }
        }

        const gradedThesisIds = new Set(gradedChanges.map((c) => c.thesisId));

        await Promise.all([
          ...gradedChanges.map((ch) =>
            this.notificationsService!.notifyDefenseGraded({
              campaignId,
              studentUserId: ch.studentUserId,
              supervisorUserId: ch.supervisorUserId,
              defenseGrade: ch.nextGrade!,
              isUpdate: ch.prevGrade !== null,
              hasSubmittedReview: submittedSet.has(ch.thesisId),
            }),
          ),
          ...changes
            .filter(
              (ch) =>
                !gradedThesisIds.has(ch.thesisId) &&
                ch.prevStatus !== ch.nextStatus,
            )
            .map((ch) =>
              this.notificationsService!.notifyThesisStatusUpdated({
                campaignId,
                studentUserId: ch.studentUserId,
                prevStatus: ch.prevStatus,
                nextStatus: ch.nextStatus,
                titleChanged: false,
                nextTitleUk: ch.titleUk,
              }),
            ),
        ]);
      }
    }

    return this.campaignsService.getWorkspace(campaignId, actorUserId, 'admin');
  }

  async setSupervisorDefenseReadiness(
    supervisorUserId: number,
    campaignId: number,
    thesisId: number,
    dto: UpdateSupervisorDefenseReadinessDto,
  ): Promise<CampaignWorkspaceResponse> {
    const [campaign] = await this.db
      .select({
        id: thesisCampaigns.id,
        status: thesisCampaigns.status,
      })
      .from(thesisCampaigns)
      .where(eq(thesisCampaigns.id, campaignId))
      .limit(1);

    if (!campaign) {
      throw new NotFoundException('Кампанію кваліфікаційних робіт не знайдено');
    }

    if (campaign.status !== 'in_progress' && campaign.status !== 'defense') {
      throw new ConflictException(
        'Змінювати допуск до захисту можна лише на етапах «Виконання робіт» та «Подання та захист»',
      );
    }

    const [existing] = await this.db
      .select()
      .from(theses)
      .where(and(eq(theses.id, thesisId), eq(theses.campaignId, campaignId)))
      .limit(1);

    if (!existing) {
      throw new NotFoundException('Кваліфікаційну роботу не знайдено');
    }

    if (existing.supervisorUserId !== supervisorUserId) {
      throw new ForbiddenException(
        'Ви можете керувати допуском до захисту лише для власних підопічних',
      );
    }

    if (FINAL_THESIS_STATUSES.has(existing.status)) {
      throw new ConflictException(
        'Неможливо змінити допуск для роботи, яка вже має підсумковий статус',
      );
    }

    const nextStatus: ThesisStatus = dto.readyForDefense
      ? 'ready_for_defense'
      : 'in_progress';

    if (nextStatus !== existing.status) {
      try {
        await this.db
          .update(theses)
          .set({ status: nextStatus })
          .where(eq(theses.id, existing.id));
      } catch (err) {
        mapCampaignPgError(err);
      }

      await this.notificationsService?.notifyThesisStatusUpdated({
        campaignId,
        studentUserId: existing.studentUserId,
        prevStatus: existing.status,
        nextStatus,
        titleChanged: false,
        nextTitleUk: existing.titleUk,
      });
    }

    return this.campaignsService.getWorkspace(
      campaignId,
      supervisorUserId,
      'supervisor',
    );
  }

  async sendSupervisorReviewReminders(
    actorUserId: number,
    campaignId: number,
  ): Promise<SendSupervisorReviewRemindersResponse> {
    await this.campaignsService.assertAdminCanManageCampaign(
      actorUserId,
      campaignId,
    );

    const cooldownCutoff = new Date(
      Date.now() - REVIEW_REMINDER_COOLDOWN_MS,
    ).toISOString();

    const [recentReminder] = await this.db
      .select({ id: systemNotifications.id })
      .from(systemNotifications)
      .where(
        and(
          eq(systemNotifications.campaignId, campaignId),
          eq(systemNotifications.type, 'supervisor_review_reminder'),
          gt(systemNotifications.createdAt, cooldownCutoff),
        ),
      )
      .limit(1);

    if (recentReminder) {
      throw new ConflictException(
        'Нагадування про опитування в цій кампанії вже надсилалося нещодавно. Повторна розсилка можлива раз на 12 годин.',
      );
    }

    const gradedTheses = await this.db
      .select({
        id: theses.id,
        studentUserId: theses.studentUserId,
      })
      .from(theses)
      .where(
        and(
          eq(theses.campaignId, campaignId),
          eq(theses.status, 'defended'),
          isNotNull(theses.defenseGrade),
        ),
      );

    if (gradedTheses.length === 0) {
      return {
        sentCount: 0,
        message:
          'У кампанії ще немає захищених робіт із виставленою підсумковою оцінкою.',
      };
    }

    const submittedRows = await this.db
      .select({ thesisId: thesisReviewSubmissions.thesisId })
      .from(thesisReviewSubmissions)
      .where(
        inArray(
          thesisReviewSubmissions.thesisId,
          gradedTheses.map((t) => t.id),
        ),
      );
    const submittedSet = new Set(submittedRows.map((r) => r.thesisId));

    const pendingStudentIds = gradedTheses
      .filter((t) => !submittedSet.has(t.id))
      .map((t) => t.studentUserId);

    if (pendingStudentIds.length === 0) {
      return {
        sentCount: 0,
        message:
          'Усі захищені студенти з виставленою оцінкою вже пройшли опитування.',
      };
    }

    await this.notificationsService?.notifySupervisorReviewReminder({
      campaignId,
      studentUserIds: pendingStudentIds,
    });

    return {
      sentCount: pendingStudentIds.length,
      message: `Анонімне нагадування про опитування надіслано ${pendingStudentIds.length} студентам, які ще не залишили відгук.`,
    };
  }
}
