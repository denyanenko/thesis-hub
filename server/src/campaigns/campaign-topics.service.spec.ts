import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
} from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DrizzleDB } from '../database/database.constants.js';
import type { DeadlinesService } from '../deadlines/deadlines.service.js';
import type { NotificationsService } from '../notifications/notifications.service.js';
import type { OrgScopeService } from '../org-units/org-scope.service.js';
import { CampaignTopicsService } from './campaign-topics.service.js';
import type { CampaignsService } from './campaigns.service.js';
import type { CampaignWorkspaceResponse } from './campaigns.types.js';

function createDbMock(selectResults: unknown[][]) {
  let selectIndex = 0;
  const updateSets: Record<string, unknown>[] = [];

  const db = {
    select: vi.fn(() => ({
      from: vi.fn(() => ({
        where: vi.fn(() => ({
          limit: vi.fn(() => {
            const res = selectResults[selectIndex] ?? [];
            selectIndex += 1;
            return Promise.resolve(res);
          }),
        })),
      })),
    })),
    update: vi.fn(() => ({
      set: vi.fn((payload: Record<string, unknown>) => {
        updateSets.push(payload);
        return {
          where: vi.fn(() => Promise.resolve([])),
        };
      }),
    })),
  };

  return { db: db as unknown as DrizzleDB, updateSets };
}

const dummyWorkspace = {
  campaign: { id: 10 },
} as unknown as CampaignWorkspaceResponse;

describe('CampaignTopicsService', () => {
  let getWorkspaceMock: ReturnType<typeof vi.fn>;
  let syncTopicApprovalMock: ReturnType<typeof vi.fn>;
  let notifyTopicSubmittedMock: ReturnType<typeof vi.fn>;
  let notifyTopicDecisionMock: ReturnType<typeof vi.fn>;
  let campaignsService: CampaignsService;
  let scopeService: OrgScopeService;
  let deadlinesService: DeadlinesService;
  let notificationsService: NotificationsService;

  beforeEach(() => {
    getWorkspaceMock = vi.fn().mockResolvedValue(dummyWorkspace);
    syncTopicApprovalMock = vi.fn().mockResolvedValue(undefined);
    notifyTopicSubmittedMock = vi.fn().mockResolvedValue(undefined);
    notifyTopicDecisionMock = vi.fn().mockResolvedValue(undefined);

    campaignsService = {
      getWorkspace: getWorkspaceMock,
    } as unknown as CampaignsService;
    scopeService = {
      getAdminActor: vi.fn(),
      assertUnitInScope: vi.fn(),
    } as unknown as OrgScopeService;
    deadlinesService = {
      syncTopicApprovalDeadlinesForThesis: syncTopicApprovalMock,
    } as unknown as DeadlinesService;
    notificationsService = {
      notifyTopicSubmitted: notifyTopicSubmittedMock,
      notifyTopicDecision: notifyTopicDecisionMock,
    } as unknown as NotificationsService;
  });

  it('rejects submitMyTopic when English title is required but missing', async () => {
    const { db } = createDbMock([
      [{ id: 10, status: 'in_progress', requireEnglishTitle: true }],
      [
        {
          id: 101,
          campaignId: 10,
          studentUserId: 5,
          supervisorUserId: 2,
          groupId: 1,
          status: 'assigned',
          titleUk: null,
          titleEn: null,
          topicApprovalStatus: 'none',
        },
      ],
    ]);

    const service = new CampaignTopicsService(
      db,
      campaignsService,
      scopeService,
      deadlinesService,
      notificationsService,
    );

    await expect(
      service.submitMyTopic(5, 10, {
        titleUk: 'Розробка вебсистеми підтримки кваліфікаційних робіт',
        titleEn: null,
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('allows submitMyTopic without English title when requireEnglishTitle is false', async () => {
    const { db, updateSets } = createDbMock([
      [{ id: 10, status: 'in_progress', requireEnglishTitle: false }],
      [
        {
          id: 101,
          campaignId: 10,
          studentUserId: 5,
          supervisorUserId: 2,
          groupId: 1,
          status: 'assigned',
          titleUk: null,
          titleEn: null,
          topicApprovalStatus: 'none',
        },
      ],
    ]);

    const service = new CampaignTopicsService(
      db,
      campaignsService,
      scopeService,
      deadlinesService,
      notificationsService,
    );

    await service.submitMyTopic(5, 10, {
      titleUk: 'Дослідження алгоритмів кластеризації графів',
      titleEn: null,
      comment: 'Погоджено на консультації',
    });

    expect(updateSets[0]).toMatchObject({
      status: 'topic_submitted',
      topicApprovalStatus: 'pending',
      proposedTitleUk: 'Дослідження алгоритмів кластеризації графів',
      proposedTitleEn: null,
      topicStudentComment: 'Погоджено на консультації',
    });
    expect(notifyTopicSubmittedMock).toHaveBeenCalledWith(
      expect.objectContaining({
        campaignId: 10,
        supervisorUserId: 2,
        studentUserId: 5,
        isChangeRequest: false,
      }),
    );
  });

  it('preserves approved title when student submits a topic change request', async () => {
    const { db, updateSets } = createDbMock([
      [{ id: 10, status: 'in_progress', requireEnglishTitle: true }],
      [
        {
          id: 101,
          campaignId: 10,
          studentUserId: 5,
          supervisorUserId: 2,
          groupId: 1,
          status: 'in_progress',
          titleUk: 'Попередня затверджена тема',
          titleEn: 'Previous Approved Topic',
          topicApprovalStatus: 'approved',
        },
      ],
    ]);

    const service = new CampaignTopicsService(
      db,
      campaignsService,
      scopeService,
      deadlinesService,
      notificationsService,
    );

    await service.submitMyTopic(5, 10, {
      titleUk: 'Уточнена тема дослідження',
      titleEn: 'Refined Research Topic',
    });

    expect(updateSets[0]).toMatchObject({
      status: 'in_progress',
      topicApprovalStatus: 'pending',
      proposedTitleUk: 'Уточнена тема дослідження',
      proposedTitleEn: 'Refined Research Topic',
    });
    expect(updateSets[0]).not.toHaveProperty('titleUk');
    expect(notifyTopicSubmittedMock).toHaveBeenCalledWith(
      expect.objectContaining({ isChangeRequest: true }),
    );
  });

  it('approves submitted topic and syncs topic_approval deadlines', async () => {
    const { db, updateSets } = createDbMock([
      [{ id: 10, status: 'in_progress', requireEnglishTitle: true }],
      [
        {
          id: 101,
          campaignId: 10,
          studentUserId: 5,
          supervisorUserId: 2,
          groupId: 1,
          status: 'topic_submitted',
          titleUk: null,
          titleEn: null,
          proposedTitleUk: 'Система планування дедлайнів',
          proposedTitleEn: 'Deadline Planning System',
          topicApprovalStatus: 'pending',
          topicSubmittedAt: '2026-12-01T10:00:00.000Z',
        },
      ],
    ]);

    const service = new CampaignTopicsService(
      db,
      campaignsService,
      scopeService,
      deadlinesService,
      notificationsService,
    );

    await service.decideTopic(2, 10, 101, {
      decision: 'approve',
      comment: 'Чудове формулювання',
    });

    expect(updateSets[0]).toMatchObject({
      status: 'topic_approved',
      titleUk: 'Система планування дедлайнів',
      titleEn: 'Deadline Planning System',
      proposedTitleUk: null,
      proposedTitleEn: null,
      topicApprovalStatus: 'approved',
      topicReviewComment: 'Чудове формулювання',
    });
    expect(syncTopicApprovalMock).toHaveBeenCalledWith(
      expect.objectContaining({
        thesisId: 101,
        campaignId: 10,
        studentUserId: 5,
        groupId: 1,
        supervisorUserId: 2,
        submittedAt: '2026-12-01T10:00:00.000Z',
        reviewerUserId: 2,
      }),
    );
    expect(notifyTopicDecisionMock).toHaveBeenCalledWith(
      expect.objectContaining({ decision: 'approved' }),
    );
  });

  it('requires comment when rejecting a topic and forbids non-owning supervisor', async () => {
    const { db: dbWrongSup } = createDbMock([
      [{ id: 10, status: 'in_progress', requireEnglishTitle: false }],
      [
        {
          id: 101,
          campaignId: 10,
          studentUserId: 5,
          supervisorUserId: 2,
          groupId: 1,
          status: 'topic_submitted',
          proposedTitleUk: 'Тема',
          topicApprovalStatus: 'pending',
        },
      ],
    ]);

    const serviceWrongSup = new CampaignTopicsService(
      dbWrongSup,
      campaignsService,
      scopeService,
      deadlinesService,
      notificationsService,
    );

    await expect(
      serviceWrongSup.decideTopic(99, 10, 101, { decision: 'approve' }),
    ).rejects.toThrow(ForbiddenException);

    const { db: dbEmptyComment } = createDbMock([
      [{ id: 10, status: 'in_progress', requireEnglishTitle: false }],
      [
        {
          id: 101,
          campaignId: 10,
          studentUserId: 5,
          supervisorUserId: 2,
          groupId: 1,
          status: 'topic_submitted',
          proposedTitleUk: 'Тема',
          topicApprovalStatus: 'pending',
        },
      ],
    ]);

    const serviceEmptyComment = new CampaignTopicsService(
      dbEmptyComment,
      campaignsService,
      scopeService,
      deadlinesService,
      notificationsService,
    );

    await expect(
      serviceEmptyComment.decideTopic(2, 10, 101, {
        decision: 'reject',
        comment: '   ',
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('blocks deciding when no pending topic exists', async () => {
    const { db } = createDbMock([
      [{ id: 10, status: 'in_progress', requireEnglishTitle: false }],
      [
        {
          id: 101,
          campaignId: 10,
          studentUserId: 5,
          supervisorUserId: 2,
          groupId: 1,
          status: 'assigned',
          proposedTitleUk: null,
          topicApprovalStatus: 'none',
        },
      ],
    ]);

    const service = new CampaignTopicsService(
      db,
      campaignsService,
      scopeService,
      deadlinesService,
      notificationsService,
    );

    await expect(
      service.decideTopic(2, 10, 101, { decision: 'approve' }),
    ).rejects.toThrow(ConflictException);
  });
});
