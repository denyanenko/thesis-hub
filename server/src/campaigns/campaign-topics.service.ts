import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { and, eq } from 'drizzle-orm';
import { DRIZZLE, type DrizzleDB } from '../database/database.constants.js';
import { theses, thesisCampaigns } from '../database/schema.js';
import { DeadlinesService } from '../deadlines/deadlines.service.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { OrgScopeService } from '../org-units/org-scope.service.js';
import type { UserRole } from '../users/users.types.js';
import { CampaignsService } from './campaigns.service.js';
import type { CampaignWorkspaceResponse } from './campaigns.types.js';
import type {
  DecideThesisTopicDto,
  SubmitThesisTopicDto,
  UpdateThesisTopicDto,
} from './dto/topic-workflow.dto.js';

const LOCKED_THESIS_STATUSES = new Set(['defended', 'failed', 'withdrawn']);

@Injectable()
export class CampaignTopicsService {
  constructor(
    @Inject(DRIZZLE) private readonly db: DrizzleDB,
    private readonly campaignsService: CampaignsService,
    private readonly scopeService: OrgScopeService,
    @Optional() private readonly deadlinesService?: DeadlinesService,
    @Optional() private readonly notificationsService?: NotificationsService,
  ) {}

  async submitMyTopic(
    studentUserId: number,
    campaignId: number,
    dto: SubmitThesisTopicDto,
  ): Promise<CampaignWorkspaceResponse> {
    const [campaign] = await this.db
      .select()
      .from(thesisCampaigns)
      .where(eq(thesisCampaigns.id, campaignId))
      .limit(1);

    if (!campaign) {
      throw new NotFoundException('Кампанію кваліфікаційних робіт не знайдено');
    }
    if (campaign.status === 'draft' || campaign.status === 'completed') {
      throw new ConflictException(
        'Подання теми недоступне на поточному етапі кампанії',
      );
    }

    const [thesis] = await this.db
      .select()
      .from(theses)
      .where(
        and(
          eq(theses.campaignId, campaignId),
          eq(theses.studentUserId, studentUserId),
        ),
      )
      .limit(1);

    if (!thesis) {
      throw new ForbiddenException(
        'Подати тему можна лише після закріплення наукового керівника',
      );
    }
    if (LOCKED_THESIS_STATUSES.has(thesis.status)) {
      throw new ConflictException(
        'Для роботи у фінальному статусі зміна теми недоступна',
      );
    }

    const titleEn = dto.titleEn ?? null;
    if (campaign.requireEnglishTitle && (!titleEn || titleEn.length < 5)) {
      throw new BadRequestException(
        'У цій кампанії обов’язково потрібно вказати переклад теми англійською мовою (щонайменше 5 символів)',
      );
    }

    const nowIso = new Date().toISOString();
    const isChangeRequest =
      thesis.topicApprovalStatus === 'approved' && Boolean(thesis.titleUk);

    const nextStatus =
      thesis.status === 'assigned' ? 'topic_submitted' : thesis.status;

    await this.db
      .update(theses)
      .set({
        status: nextStatus,
        topicApprovalStatus: 'pending',
        proposedTitleUk: dto.titleUk,
        proposedTitleEn: titleEn,
        topicStudentComment: dto.comment ?? null,
        topicReviewComment: null,
        topicSubmittedAt: nowIso,
      })
      .where(eq(theses.id, thesis.id));

    await this.notificationsService?.notifyTopicSubmitted({
      campaignId,
      supervisorUserId: thesis.supervisorUserId,
      studentUserId,
      proposedTitleUk: dto.titleUk,
      proposedTitleEn: titleEn,
      isChangeRequest,
    });

    return this.campaignsService.getWorkspace(
      campaignId,
      studentUserId,
      'student',
    );
  }

  async decideTopic(
    supervisorUserId: number,
    campaignId: number,
    thesisId: number,
    dto: DecideThesisTopicDto,
  ): Promise<CampaignWorkspaceResponse> {
    const [campaign, thesis] = await this.loadCampaignAndThesis(
      campaignId,
      thesisId,
    );

    if (thesis.supervisorUserId !== supervisorUserId) {
      throw new ForbiddenException(
        'Ви можете розглядати теми лише власних підопічних студентів',
      );
    }
    if (campaign.status === 'completed') {
      throw new ConflictException(
        'У завершеній кампанії зміна тем недоступна',
      );
    }
    if (LOCKED_THESIS_STATUSES.has(thesis.status)) {
      throw new ConflictException(
        'Для роботи у фінальному статусі розгляд теми недоступний',
      );
    }
    if (thesis.topicApprovalStatus !== 'pending' || !thesis.proposedTitleUk) {
      throw new ConflictException(
        'Наразі немає поданої на розгляд теми для цієї роботи',
      );
    }

    const nowIso = new Date().toISOString();

    if (dto.decision === 'reject') {
      if (!dto.comment?.trim()) {
        throw new BadRequestException(
          'Вкажіть коментар із зауваженнями, щоб студент знав, що потрібно виправити',
        );
      }

      const nextStatus =
        thesis.status === 'topic_submitted' && !thesis.titleUk
          ? 'assigned'
          : thesis.status;

      await this.db
        .update(theses)
        .set({
          status: nextStatus,
          topicApprovalStatus: 'rejected',
          topicReviewComment: dto.comment,
        })
        .where(eq(theses.id, thesis.id));

      await this.notificationsService?.notifyTopicDecision({
        campaignId,
        studentUserId: thesis.studentUserId,
        actorUserId: supervisorUserId,
        decision: 'rejected',
        titleUk: thesis.proposedTitleUk,
        titleEn: thesis.proposedTitleEn,
        comment: dto.comment,
      });

      return this.campaignsService.getWorkspace(
        campaignId,
        supervisorUserId,
        'supervisor',
      );
    }

    // Approve
    if (
      campaign.requireEnglishTitle &&
      (!thesis.proposedTitleEn || thesis.proposedTitleEn.trim().length < 5)
    ) {
      throw new BadRequestException(
        'У цій кампанії для затвердження теми обов’язковий переклад англійською мовою. Поверніть тему на доопрацювання або внесіть переклад вручну.',
      );
    }

    const approvedTitleUk = thesis.proposedTitleUk;
    const approvedTitleEn = thesis.proposedTitleEn;
    const nextStatus =
      thesis.status === 'assigned' || thesis.status === 'topic_submitted'
        ? 'topic_approved'
        : thesis.status;

    await this.db
      .update(theses)
      .set({
        status: nextStatus,
        titleUk: approvedTitleUk,
        titleEn: approvedTitleEn,
        proposedTitleUk: null,
        proposedTitleEn: null,
        topicApprovalStatus: 'approved',
        topicReviewComment: dto.comment ?? null,
        topicApprovedAt: nowIso,
      })
      .where(eq(theses.id, thesis.id));

    await this.deadlinesService?.syncTopicApprovalDeadlinesForThesis({
      thesisId: thesis.id,
      campaignId,
      studentUserId: thesis.studentUserId,
      groupId: thesis.groupId,
      supervisorUserId: thesis.supervisorUserId,
      submittedAt: thesis.topicSubmittedAt,
      approvedAt: nowIso,
      reviewerUserId: supervisorUserId,
    });

    await this.notificationsService?.notifyTopicDecision({
      campaignId,
      studentUserId: thesis.studentUserId,
      actorUserId: supervisorUserId,
      decision: 'approved',
      titleUk: approvedTitleUk,
      titleEn: approvedTitleEn,
      comment: dto.comment ?? null,
    });

    return this.campaignsService.getWorkspace(
      campaignId,
      supervisorUserId,
      'supervisor',
    );
  }

  async updateTopicDirectly(
    actorUserId: number,
    actorRole: UserRole,
    campaignId: number,
    thesisId: number,
    dto: UpdateThesisTopicDto,
  ): Promise<CampaignWorkspaceResponse> {
    if (actorRole !== 'supervisor' && actorRole !== 'admin') {
      throw new ForbiddenException(
        'Пряме редагування затвердженої теми доступне лише керівнику або адміністратору',
      );
    }

    const [campaign, thesis] = await this.loadCampaignAndThesis(
      campaignId,
      thesisId,
    );

    if (campaign.status === 'completed') {
      throw new ConflictException(
        'У завершеній кампанії зміна тем недоступна',
      );
    }

    if (actorRole === 'supervisor') {
      if (thesis.supervisorUserId !== actorUserId) {
        throw new ForbiddenException(
          'Ви можете редагувати теми лише власних підопічних студентів',
        );
      }
    } else {
      const adminActor = await this.scopeService.getAdminActor(actorUserId);
      await this.scopeService.assertUnitInScope(
        adminActor,
        campaign.orgUnitId,
        { includeSelf: true },
        'Недостатньо прав для керування цією кампанією',
      );
    }

    const titleEn = dto.titleEn ?? null;
    if (campaign.requireEnglishTitle && (!titleEn || titleEn.length < 5)) {
      throw new BadRequestException(
        'У цій кампанії обов’язково потрібно вказати переклад теми англійською мовою (щонайменше 5 символів)',
      );
    }

    const nowIso = new Date().toISOString();
    const nextStatus =
      thesis.status === 'assigned' || thesis.status === 'topic_submitted'
        ? 'topic_approved'
        : thesis.status;

    await this.db
      .update(theses)
      .set({
        status: nextStatus,
        titleUk: dto.titleUk,
        titleEn,
        proposedTitleUk: null,
        proposedTitleEn: null,
        topicApprovalStatus: 'approved',
        topicReviewComment: dto.comment ?? null,
        topicApprovedAt: nowIso,
      })
      .where(eq(theses.id, thesis.id));

    await this.deadlinesService?.syncTopicApprovalDeadlinesForThesis({
      thesisId: thesis.id,
      campaignId,
      studentUserId: thesis.studentUserId,
      groupId: thesis.groupId,
      supervisorUserId: thesis.supervisorUserId,
      submittedAt: thesis.topicSubmittedAt ?? nowIso,
      approvedAt: nowIso,
      reviewerUserId: actorUserId,
    });

    await this.notificationsService?.notifyTopicDecision({
      campaignId,
      studentUserId: thesis.studentUserId,
      actorUserId,
      decision: 'updated',
      titleUk: dto.titleUk,
      titleEn,
      comment: dto.comment ?? null,
    });

    return this.campaignsService.getWorkspace(
      campaignId,
      actorUserId,
      actorRole,
    );
  }

  private async loadCampaignAndThesis(campaignId: number, thesisId: number) {
    const [campaign] = await this.db
      .select()
      .from(thesisCampaigns)
      .where(eq(thesisCampaigns.id, campaignId))
      .limit(1);

    if (!campaign) {
      throw new NotFoundException('Кампанію кваліфікаційних робіт не знайдено');
    }

    const [thesis] = await this.db
      .select()
      .from(theses)
      .where(and(eq(theses.id, thesisId), eq(theses.campaignId, campaignId)))
      .limit(1);

    if (!thesis) {
      throw new NotFoundException('Кваліфікаційну роботу не знайдено');
    }

    return [campaign, thesis] as const;
  }
}
