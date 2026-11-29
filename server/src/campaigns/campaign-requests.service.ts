import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { and, eq, ne, sql } from 'drizzle-orm';
import { DRIZZLE, type DrizzleDB } from '../database/database.module.js';
import {
  students,
  supervisionRequests,
  theses,
} from '../database/schema.js';
import { mapCampaignPgError } from './campaigns.helpers.js';
import { CampaignsService } from './campaigns.service.js';
import type { CampaignWorkspaceResponse } from './campaigns.types.js';
import type { CreateSupervisionRequestDto } from './dto/create-supervision-request.dto.js';
import type { DecideSupervisionRequestDto } from './dto/decide-supervision-request.dto.js';

// Простори імен для pg_advisory_xact_lock (запобігають race condition у READ COMMITTED)
const LOCK_NS_STUDENT_REQUEST = 7101;
const LOCK_NS_SUPERVISOR_QUOTA = 7102;

@Injectable()
export class CampaignRequestsService {
  constructor(
    @Inject(DRIZZLE) private readonly db: DrizzleDB,
    private readonly campaignsService: CampaignsService,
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
      (req) => req.status === 'pending',
    );

    if (
      activeRequests.some(
        (req) => req.supervisor.userId === dto.supervisorUserId,
      )
    ) {
      throw new ConflictException(
        'Ви вже надіслали активну заявку цьому науковому керівнику',
      );
    }

    if (activeRequests.length >= workspace.campaign.maxActiveRequests) {
      throw new ConflictException(
        `Ви вже досягли ліміту активних заявок (${workspace.campaign.maxActiveRequests}). Відкличте одну з поточних заявок, щоб подати нову.`,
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

    try {
      await this.db.transaction(async (tx) => {
        // Серіалізуємо паралельні спроби подачі заявок одним студентом
        await tx.execute(
          sql`SELECT pg_advisory_xact_lock(${LOCK_NS_STUDENT_REQUEST}, ${studentUserId})`,
        );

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

        const [pendingCountRow] = await tx
          .select({ total: sql<number>`count(*)::int` })
          .from(supervisionRequests)
          .where(
            and(
              eq(supervisionRequests.campaignId, campaignId),
              eq(supervisionRequests.studentUserId, studentUserId),
              eq(supervisionRequests.status, 'pending'),
            ),
          );

        if (
          Number(pendingCountRow?.total ?? 0) >=
          workspace.campaign.maxActiveRequests
        ) {
          throw new ConflictException(
            `Ви вже досягли ліміту активних заявок (${workspace.campaign.maxActiveRequests}). Відкличте одну з поточних заявок, щоб подати нову.`,
          );
        }

        await tx.insert(supervisionRequests).values({
          campaignId,
          studentUserId,
          supervisorUserId: supervisor.userId,
          status: 'pending',
          proposedTitleUk: dto.proposedTitleUk ?? null,
          motivationMessage: dto.motivationMessage ?? null,
        });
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

    const [existing] = await this.db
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

    if (existing.status !== 'pending') {
      throw new ConflictException(
        'Відкликати можна лише заявку, що очікує розгляду',
      );
    }

    try {
      const updated = await this.db
        .update(supervisionRequests)
        .set({
          status: 'withdrawn',
          decidedAt: new Date().toISOString(),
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

    if (!existing) {
      throw new NotFoundException('Заявку не знайдено');
    }

    if (existing.status !== 'pending') {
      throw new ConflictException('Рішення щодо цієї заявки вже прийнято');
    }

    const nowIso = new Date().toISOString();

    if (dto.decision === 'reject') {
      try {
        const updated = await this.db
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
      } catch (err) {
        if (err instanceof HttpException) throw err;
        mapCampaignPgError(err);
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

    const effectiveQuota = workspace.mySupervisor.effectiveQuota;

    try {
      await this.db.transaction(async (tx) => {
        // Серіалізуємо паралельне прийняття заявок одним керівником, щоб не перевищити квоту
        await tx.execute(
          sql`SELECT pg_advisory_xact_lock(${LOCK_NS_SUPERVISOR_QUOTA}, ${supervisorUserId})`,
        );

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

        if (effectiveQuota !== null) {
          const [assignedRow] = await tx
            .select({ total: sql<number>`count(*)::int` })
            .from(theses)
            .where(
              and(
                eq(theses.campaignId, campaignId),
                eq(theses.supervisorUserId, supervisorUserId),
                ne(theses.status, 'withdrawn'),
              ),
            );

          if (Number(assignedRow?.total ?? 0) >= effectiveQuota) {
            throw new ConflictException(
              `Вашу квоту (${effectiveQuota}) вже вичерпано. Збільште квоту або зверніться до адміністратора.`,
            );
          }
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

        await tx
          .update(supervisionRequests)
          .set({
            status: 'expired',
            decidedAt: nowIso,
          })
          .where(
            and(
              eq(supervisionRequests.campaignId, campaignId),
              eq(supervisionRequests.studentUserId, existing.studentUserId),
              eq(supervisionRequests.status, 'pending'),
              ne(supervisionRequests.id, existing.id),
            ),
          );

        const [studentRow] = await tx
          .select({ groupId: students.groupId })
          .from(students)
          .where(eq(students.userId, existing.studentUserId))
          .limit(1);

        await tx.insert(theses).values({
          campaignId,
          studentUserId: existing.studentUserId,
          supervisorUserId,
          groupId: studentRow?.groupId ?? null,
          status: 'assigned',
          titleUk: existing.proposedTitleUk ?? null,
          titleEn: null,
        });
      });
    } catch (err) {
      if (err instanceof HttpException) throw err;
      mapCampaignPgError(err);
    }

    return this.campaignsService.getWorkspace(
      campaignId,
      supervisorUserId,
      'supervisor',
    );
  }
}
