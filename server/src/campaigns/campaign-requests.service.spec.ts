import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DrizzleDB } from '../database/database.module.js';
import { CampaignRequestsService } from './campaign-requests.service.js';
import type { CampaignsService } from './campaigns.service.js';
import type { CampaignWorkspaceResponse } from './campaigns.types.js';

function createDbMock() {
  const selectResults: unknown[] = [];
  const updateReturningResults: unknown[] = [];
  const insertedValues: unknown[] = [];
  const updatedSets: unknown[] = [];

  const enqueueSelect = (...items: unknown[]) => {
    selectResults.push(...items);
  };
  const enqueueUpdateReturning = (...items: unknown[]) => {
    updateReturningResults.push(...items);
  };

  const select = vi.fn(() => {
    const resolved = selectResults.shift() ?? [];
    const builder = {
      from: vi.fn(() => builder),
      where: vi.fn(() => builder),
      limit: vi.fn(() => builder),
      then: (
        onFulfilled: (v: unknown) => unknown,
        onRejected?: (e: unknown) => unknown,
      ) => Promise.resolve(resolved).then(onFulfilled, onRejected),
    };
    return builder;
  });

  const insert = vi.fn(() => {
    const builder = {
      values: vi.fn((vals: unknown) => {
        insertedValues.push(vals);
        return builder;
      }),
      then: (
        onFulfilled: (v: unknown) => unknown,
        onRejected?: (e: unknown) => unknown,
      ) => Promise.resolve(undefined).then(onFulfilled, onRejected),
    };
    return builder;
  });

  const update = vi.fn(() => {
    const builder = {
      set: vi.fn((vals: unknown) => {
        updatedSets.push(vals);
        return builder;
      }),
      where: vi.fn(() => builder),
      returning: vi.fn(() =>
        Promise.resolve(updateReturningResults.shift() ?? []),
      ),
      then: (
        onFulfilled: (v: unknown) => unknown,
        onRejected?: (e: unknown) => unknown,
      ) => Promise.resolve(undefined).then(onFulfilled, onRejected),
    };
    return builder;
  });

  const execute = vi.fn(() => Promise.resolve({ rows: [] }));

  const tx = { select, insert, update, execute };
  const transaction = vi.fn(
    async (cb: (client: typeof tx) => Promise<unknown>) => cb(tx),
  );

  return {
    db: {
      select,
      insert,
      update,
      execute,
      transaction,
    } as unknown as DrizzleDB,
    mocks: {
      enqueueSelect,
      enqueueUpdateReturning,
      insertedValues,
      updatedSets,
      select,
      insert,
      update,
      execute,
      transaction,
    },
  };
}

function makeWorkspace(
  overrides: Partial<CampaignWorkspaceResponse> = {},
): CampaignWorkspaceResponse {
  return {
    viewerRole: 'student',
    uiMode: 'student_selection',
    campaign: {
      id: 500,
      name: 'ІСТ — Бакалаври 2025/2026',
      degreeLevel: 'bachelor',
      academicYear: '2025/2026',
      status: 'supervisor_selection',
      description: null,
      defaultSupervisorQuota: 5,
      maxActiveRequests: 2,
      selectionStartsAt: null,
      selectionEndsAt: null,
      defenseStartsAt: null,
      defenseEndsAt: null,
      completedAt: null,
      createdAt: '2025-09-01T00:00:00.000Z',
      updatedAt: '2025-09-01T00:00:00.000Z',
      orgUnit: {
        id: 20,
        name: 'Кафедра ІСТ',
        shortName: 'ІСТ',
        unitType: 'department',
        isActive: true,
        parentId: 10,
        parentName: 'ФІОТ',
        parentShortName: 'ФІОТ',
      },
      stats: {
        groupsCount: 1,
        eligibleStudentsCount: 20,
        activeStudentsCount: 20,
        pendingStudentsCount: 0,
        assignedStudentsCount: 1,
        unassignedStudentsCount: 19,
        participatingSupervisorsCount: 2,
        totalSupervisorQuota: 10,
        pendingRequestsCount: 0,
      },
      myThesis: null,
      mySupervisor: null,
      canManage: false,
      canDelete: false,
    },
    groups: [],
    supervisors: [
      {
        userId: 200,
        email: 'sup@kpi.ua',
        firstName: 'Іван',
        lastName: 'Коваленко',
        patronymic: null,
        accountStatus: 'active',
        academicDegree: 'к.т.н.',
        academicTitle: 'доцент',
        position: 'Доцент',
        publicationsCount: 12,
        priorSupervisedCount: 8,
        researchInterests: 'Веб-системи',
        department: null,
        isFromSubtree: true,
        isExternal: false,
        hasOverride: false,
        isParticipating: true,
        overrideMaxStudents: null,
        effectiveQuota: 5,
        note: null,
        assignedCount: 1,
        remainingSlots: 4,
      },
    ],
    participants: [],
    excludedStudents: [],
    myThesis: null,
    mySupervisor: null,
    mySupervisedTheses: [],
    myRequests: [],
    incomingRequests: [],
    requests: [],
    warnings: [],
    ...overrides,
  };
}

describe('CampaignRequestsService', () => {
  let dbMock: ReturnType<typeof createDbMock>;
  let campaignsServiceMock: { getWorkspace: ReturnType<typeof vi.fn> };
  let service: CampaignRequestsService;

  beforeEach(() => {
    dbMock = createDbMock();
    campaignsServiceMock = {
      getWorkspace: vi.fn(),
    };
    service = new CampaignRequestsService(
      dbMock.db,
      campaignsServiceMock as unknown as CampaignsService,
    );
  });

  describe('createRequest', () => {
    it('створює заявку студента до доступного керівника з вільною квотою', async () => {
      const ws = makeWorkspace();
      campaignsServiceMock.getWorkspace.mockResolvedValue(ws);
      dbMock.mocks.enqueueSelect(
        [], // tx: перевірка існуючої роботи
        [{ total: 0 }], // tx: кількість активних заявок
      );

      await service.createRequest(100, 500, {
        supervisorUserId: 200,
        proposedTitleUk: 'Система вибору керівника',
        motivationMessage: 'Цікавлюся темою',
      });

      expect(dbMock.mocks.transaction).toHaveBeenCalledTimes(1);
      expect(dbMock.mocks.execute).toHaveBeenCalledTimes(1);
      expect(dbMock.mocks.insertedValues[0]).toEqual({
        campaignId: 500,
        studentUserId: 100,
        supervisorUserId: 200,
        status: 'pending',
        proposedTitleUk: 'Система вибору керівника',
        motivationMessage: 'Цікавлюся темою',
      });
      expect(campaignsServiceMock.getWorkspace).toHaveBeenCalledTimes(2);
    });

    it('забороняє подавати заявку, якщо досягнуто ліміт maxActiveRequests', async () => {
      const ws = makeWorkspace({
        myRequests: [
          {
            id: 1,
            campaignId: 500,
            status: 'pending',
            proposedTitleUk: null,
            motivationMessage: null,
            supervisorComment: null,
            decidedAt: null,
            createdAt: '2025-09-10T00:00:00.000Z',
            updatedAt: '2025-09-10T00:00:00.000Z',
            student: {
              userId: 100,
              firstName: 'Олена',
              lastName: 'Мельник',
              patronymic: null,
              email: 's@kpi.ua',
              studentNumber: 'КВ1',
              groupName: 'ІС-21',
            },
            supervisor: {
              userId: 201,
              firstName: 'А',
              lastName: 'Б',
              patronymic: null,
              email: 'a@kpi.ua',
              academicDegree: null,
              academicTitle: null,
              position: null,
              departmentName: null,
              departmentShortName: null,
            },
          },
          {
            id: 2,
            campaignId: 500,
            status: 'pending',
            proposedTitleUk: null,
            motivationMessage: null,
            supervisorComment: null,
            decidedAt: null,
            createdAt: '2025-09-11T00:00:00.000Z',
            updatedAt: '2025-09-11T00:00:00.000Z',
            student: {
              userId: 100,
              firstName: 'Олена',
              lastName: 'Мельник',
              patronymic: null,
              email: 's@kpi.ua',
              studentNumber: 'КВ1',
              groupName: 'ІС-21',
            },
            supervisor: {
              userId: 202,
              firstName: 'В',
              lastName: 'Г',
              patronymic: null,
              email: 'b@kpi.ua',
              academicDegree: null,
              academicTitle: null,
              position: null,
              departmentName: null,
              departmentShortName: null,
            },
          },
        ],
      });
      campaignsServiceMock.getWorkspace.mockResolvedValue(ws);

      await expect(
        service.createRequest(100, 500, { supervisorUserId: 200 }),
      ).rejects.toThrow(ConflictException);
      expect(dbMock.mocks.insert).not.toHaveBeenCalled();
    });

    it('забороняє подавати заявку керівнику без вільних місць у квоті', async () => {
      const ws = makeWorkspace();
      ws.supervisors[0].remainingSlots = 0;
      campaignsServiceMock.getWorkspace.mockResolvedValue(ws);

      await expect(
        service.createRequest(100, 500, { supervisorUserId: 200 }),
      ).rejects.toThrow(ConflictException);
    });

    it('відхиляє заявку до керівника поза пулом кампанії', async () => {
      campaignsServiceMock.getWorkspace.mockResolvedValue(makeWorkspace());

      await expect(
        service.createRequest(100, 500, { supervisorUserId: 999 }),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('withdrawRequest', () => {
    it('відкликає активну заявку студента', async () => {
      campaignsServiceMock.getWorkspace.mockResolvedValue(makeWorkspace());
      dbMock.mocks.enqueueSelect([
        {
          id: 10,
          campaignId: 500,
          studentUserId: 100,
          supervisorUserId: 200,
          status: 'pending',
        },
      ]);
      dbMock.mocks.enqueueUpdateReturning([{ id: 10 }]);

      await service.withdrawRequest(100, 500, 10);

      expect(dbMock.mocks.updatedSets[0]).toMatchObject({
        status: 'withdrawn',
      });
    });

    it('кидає NotFoundException для чужої або неіснуючої заявки', async () => {
      campaignsServiceMock.getWorkspace.mockResolvedValue(makeWorkspace());
      dbMock.mocks.enqueueSelect([]);

      await expect(service.withdrawRequest(100, 500, 999)).rejects.toThrow(
        NotFoundException,
      );
    });
  });

  describe('decideRequest', () => {
    it('приймає заявку в транзакції, автоматично скасовує інші pending-заявки та створює запис theses', async () => {
      const supWs = makeWorkspace({
        viewerRole: 'supervisor',
        uiMode: 'supervisor_selection',
        mySupervisor: {
          isParticipating: true,
          isExternal: false,
          overrideMaxStudents: null,
          effectiveQuota: 5,
          note: null,
          assignedCount: 1,
          remainingSlots: 4,
          canEditQuota: true,
        },
      });
      campaignsServiceMock.getWorkspace.mockResolvedValue(supWs);
      dbMock.mocks.enqueueSelect(
        // завантаження заявки
        [
          {
            id: 10,
            campaignId: 500,
            studentUserId: 100,
            supervisorUserId: 200,
            status: 'pending',
            proposedTitleUk: 'Тема роботи',
          },
        ],
        // tx: перевірка існуючої роботи студента
        [],
        // tx: підрахунок закріплених робіт керівника
        [{ total: 1 }],
        // tx: groupId студента
        [{ groupId: 301 }],
      );
      dbMock.mocks.enqueueUpdateReturning([{ id: 10 }]);

      await service.decideRequest(200, 500, 10, {
        decision: 'accept',
        comment: 'Вітаю в команді!',
      });

      expect(dbMock.mocks.transaction).toHaveBeenCalledTimes(1);
      expect(dbMock.mocks.execute).toHaveBeenCalledTimes(1);
      expect(dbMock.mocks.updatedSets[0]).toMatchObject({
        status: 'accepted',
        supervisorComment: 'Вітаю в команді!',
      });
      expect(dbMock.mocks.updatedSets[1]).toMatchObject({
        status: 'expired',
      });
      expect(dbMock.mocks.insertedValues[0]).toEqual({
        campaignId: 500,
        studentUserId: 100,
        supervisorUserId: 200,
        groupId: 301,
        status: 'assigned',
        titleUk: 'Тема роботи',
        titleEn: null,
      });
    });

    it('відхиляє прийняття заявки, якщо квоту керівника вже вичерпано', async () => {
      const supWs = makeWorkspace({
        viewerRole: 'supervisor',
        uiMode: 'supervisor_selection',
        mySupervisor: {
          isParticipating: true,
          isExternal: false,
          overrideMaxStudents: null,
          effectiveQuota: 2,
          note: null,
          assignedCount: 2,
          remainingSlots: 0,
          canEditQuota: true,
        },
      });
      campaignsServiceMock.getWorkspace.mockResolvedValue(supWs);
      dbMock.mocks.enqueueSelect(
        [
          {
            id: 10,
            campaignId: 500,
            studentUserId: 100,
            supervisorUserId: 200,
            status: 'pending',
            proposedTitleUk: null,
          },
        ],
        [], // немає роботи в студента
        [{ total: 2 }], // квота вичерпана
      );

      await expect(
        service.decideRequest(200, 500, 10, { decision: 'accept' }),
      ).rejects.toThrow(ConflictException);
      expect(dbMock.mocks.insert).not.toHaveBeenCalled();
    });

    it('забороняє приймати заявку керівнику, участь якого вимкнено', async () => {
      const supWs = makeWorkspace({
        viewerRole: 'supervisor',
        uiMode: 'supervisor_selection',
        mySupervisor: {
          isParticipating: false,
          isExternal: false,
          overrideMaxStudents: null,
          effectiveQuota: 5,
          note: null,
          assignedCount: 1,
          remainingSlots: 4,
          canEditQuota: false,
        },
      });
      campaignsServiceMock.getWorkspace.mockResolvedValue(supWs);
      dbMock.mocks.enqueueSelect([
        {
          id: 10,
          campaignId: 500,
          studentUserId: 100,
          supervisorUserId: 200,
          status: 'pending',
          proposedTitleUk: null,
        },
      ]);

      await expect(
        service.decideRequest(200, 500, 10, { decision: 'accept' }),
      ).rejects.toThrow(ForbiddenException);
    });

    it('відхиляє заявку з коментарем керівника без створення запису theses', async () => {
      const supWs = makeWorkspace({
        viewerRole: 'supervisor',
        uiMode: 'supervisor_selection',
        mySupervisor: {
          isParticipating: true,
          isExternal: false,
          overrideMaxStudents: null,
          effectiveQuota: 5,
          note: null,
          assignedCount: 1,
          remainingSlots: 4,
          canEditQuota: true,
        },
      });
      campaignsServiceMock.getWorkspace.mockResolvedValue(supWs);
      dbMock.mocks.enqueueSelect([
        {
          id: 10,
          campaignId: 500,
          studentUserId: 100,
          supervisorUserId: 200,
          status: 'pending',
          proposedTitleUk: null,
        },
      ]);
      dbMock.mocks.enqueueUpdateReturning([{ id: 10 }]);

      await service.decideRequest(200, 500, 10, {
        decision: 'reject',
        comment: 'Тема поза моїм профілем',
      });

      expect(dbMock.mocks.transaction).not.toHaveBeenCalled();
      expect(dbMock.mocks.updatedSets[0]).toMatchObject({
        status: 'rejected',
        supervisorComment: 'Тема поза моїм профілем',
      });
    });
  });
});
