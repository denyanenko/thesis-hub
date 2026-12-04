import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DrizzleDB } from '../database/database.module.js';
import {
  REASON_STUDENT_ASSIGNED,
  REASON_SUPERVISOR_QUOTA_FULL,
} from './campaign-requests-queue.helper.js';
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
      innerJoin: vi.fn(() => builder),
      leftJoin: vi.fn(() => builder),
      where: vi.fn(() => builder),
      orderBy: vi.fn(() => builder),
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
      returning: vi.fn(() => Promise.resolve([{ id: 1 }])),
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

const sampleUnits = [
  {
    id: 20,
    parentId: 10,
    unitType: 'department',
    name: 'Кафедра ІСТ',
    shortName: 'ІСТ',
    isActive: true,
  },
];

function enqueueAvailabilitySnapshot(
  enqueueSelect: (...items: unknown[]) => void,
  options: {
    defaultQuota?: number | null;
    overrides?: Array<{
      supervisorUserId: number;
      isParticipating: boolean;
      maxStudents: number | null;
    }>;
    theses?: Array<{ supervisorUserId: number }>;
    supervisors?: Array<{
      userId: number;
      orgUnitId: number | null;
      isActive: boolean;
    }>;
  } = {},
) {
  enqueueSelect(
    [
      {
        id: 500,
        status: 'supervisor_selection',
        orgUnitId: 20,
        defaultSupervisorQuota:
          options.defaultQuota !== undefined ? options.defaultQuota : 5,
      },
    ],
    sampleUnits,
    options.overrides ?? [],
    options.theses ?? [],
    options.supervisors ?? [
      { userId: 200, orgUnitId: 20, isActive: true },
      { userId: 201, orgUnitId: 20, isActive: true },
      { userId: 202, orgUnitId: 20, isActive: true },
    ],
  );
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
      requireEnglishTitle: true,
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
      {
        userId: 201,
        email: 'sup2@kpi.ua',
        firstName: 'Петро',
        lastName: 'Шевченко',
        patronymic: null,
        accountStatus: 'active',
        academicDegree: 'д.т.н.',
        academicTitle: 'професор',
        position: 'Професор',
        publicationsCount: 25,
        priorSupervisedCount: 15,
        researchInterests: 'ШІ',
        department: null,
        isFromSubtree: true,
        isExternal: false,
        hasOverride: false,
        isParticipating: true,
        overrideMaxStudents: null,
        effectiveQuota: 5,
        note: null,
        assignedCount: 0,
        remainingSlots: 5,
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
    it('створює першу заявку студента зі статусом pending (priority = 1, activatedAt != null)', async () => {
      const ws = makeWorkspace();
      campaignsServiceMock.getWorkspace.mockResolvedValue(ws);
      dbMock.mocks.enqueueSelect([]); // tx: перевірка існуючої роботи
      enqueueAvailabilitySnapshot(dbMock.mocks.enqueueSelect);
      dbMock.mocks.enqueueSelect([]); // tx: поточні активні заявки

      await service.createRequest(100, 500, {
        supervisorUserId: 200,
        proposedTitleUk: 'Система вибору керівника',
        motivationMessage: 'Цікавлюся темою',
      });

      expect(dbMock.mocks.transaction).toHaveBeenCalledTimes(1);
      expect(dbMock.mocks.execute).toHaveBeenCalledTimes(1);
      expect(dbMock.mocks.insertedValues[0]).toMatchObject({
        campaignId: 500,
        studentUserId: 100,
        supervisorUserId: 200,
        status: 'pending',
        priority: 1,
        proposedTitleUk: 'Система вибору керівника',
        motivationMessage: 'Цікавлюся темою',
      });
      expect(
        (dbMock.mocks.insertedValues[0] as { activatedAt: string | null })
          .activatedAt,
      ).toEqual(expect.any(String));
      expect(campaignsServiceMock.getWorkspace).toHaveBeenCalledTimes(2);
    });

    it('додає другу заявку в чергу (status = queued, priority = 2, activatedAt = null), якщо вже є pending-заявка', async () => {
      const ws = makeWorkspace({
        myRequests: [
          {
            id: 1,
            campaignId: 500,
            status: 'pending',
            priority: 1,
            proposedTitleUk: null,
            motivationMessage: null,
            supervisorComment: null,
            statusReason: null,
            activatedAt: '2025-09-10T00:00:00.000Z',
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
              userId: 200,
              firstName: 'Іван',
              lastName: 'Коваленко',
              patronymic: null,
              email: 'sup@kpi.ua',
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
      dbMock.mocks.enqueueSelect([]); // tx: перевірка існуючої роботи
      enqueueAvailabilitySnapshot(dbMock.mocks.enqueueSelect);
      dbMock.mocks.enqueueSelect([
        { id: 1, status: 'pending', priority: 1, supervisorUserId: 200 },
      ]); // tx: поточні активні заявки

      await service.createRequest(100, 500, {
        supervisorUserId: 201,
        proposedTitleUk: 'Резервна тема',
      });

      expect(dbMock.mocks.insertedValues[0]).toEqual({
        campaignId: 500,
        studentUserId: 100,
        supervisorUserId: 201,
        status: 'queued',
        priority: 2,
        activatedAt: null,
        proposedTitleUk: 'Резервна тема',
        motivationMessage: null,
      });
    });

    it('забороняє подавати заявку, якщо досягнуто ліміт maxActiveRequests (pending + queued)', async () => {
      const ws = makeWorkspace({
        myRequests: [
          {
            id: 1,
            campaignId: 500,
            status: 'pending',
            priority: 1,
            proposedTitleUk: null,
            motivationMessage: null,
            supervisorComment: null,
            statusReason: null,
            activatedAt: '2025-09-10T00:00:00.000Z',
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
            status: 'queued',
            priority: 2,
            proposedTitleUk: null,
            motivationMessage: null,
            supervisorComment: null,
            statusReason: null,
            activatedAt: null,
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
    it('при відкликанні активної pending-заявки автоматично просуває #2 у pending та перенумеровує #3 у #2', async () => {
      campaignsServiceMock.getWorkspace.mockResolvedValue(makeWorkspace());
      dbMock.mocks.enqueueSelect(
        // завантаження самої заявки у tx
        [
          {
            id: 10,
            campaignId: 500,
            studentUserId: 100,
            supervisorUserId: 200,
            status: 'pending',
            priority: 1,
          },
        ],
        // promoteNextQueuedRequestForStudent: перевірка theses
        [],
        // перевірка чи є інший pending
        [],
        // список queued-заявок студента
        [
          { id: 11, supervisorUserId: 201, priority: 2 },
          { id: 12, supervisorUserId: 202, priority: 3 },
        ],
      );
      enqueueAvailabilitySnapshot(dbMock.mocks.enqueueSelect);
      // renumberActiveQueueForStudent після просування #11
      dbMock.mocks.enqueueSelect([
        {
          id: 11,
          status: 'pending',
          priority: 1,
          createdAt: '2025-09-11T00:00:00.000Z',
        },
        {
          id: 12,
          status: 'queued',
          priority: 3,
          createdAt: '2025-09-12T00:00:00.000Z',
        },
      ]);
      dbMock.mocks.enqueueUpdateReturning([{ id: 10 }]);

      await service.withdrawRequest(100, 500, 10);

      expect(dbMock.mocks.updatedSets[0]).toMatchObject({
        status: 'withdrawn',
      });
      expect(dbMock.mocks.updatedSets[1]).toMatchObject({
        status: 'pending',
        priority: 1,
        statusReason: null,
      });
      expect(
        (dbMock.mocks.updatedSets[1] as { activatedAt: string }).activatedAt,
      ).toEqual(expect.any(String));
      expect(dbMock.mocks.updatedSets[2]).toEqual({ priority: 2 });
    });

    it('при видаленні резервної queued-заявки лише зсуває пріоритети без просування', async () => {
      campaignsServiceMock.getWorkspace.mockResolvedValue(makeWorkspace());
      dbMock.mocks.enqueueSelect(
        [
          {
            id: 11,
            campaignId: 500,
            studentUserId: 100,
            supervisorUserId: 201,
            status: 'queued',
            priority: 2,
          },
        ],
        // renumberActiveQueueForStudent
        [
          {
            id: 10,
            status: 'pending',
            priority: 1,
            createdAt: '2025-09-10T00:00:00.000Z',
          },
          {
            id: 12,
            status: 'queued',
            priority: 3,
            createdAt: '2025-09-12T00:00:00.000Z',
          },
        ],
      );
      dbMock.mocks.enqueueUpdateReturning([{ id: 11 }]);

      await service.withdrawRequest(100, 500, 11);

      expect(dbMock.mocks.updatedSets[0]).toMatchObject({
        status: 'withdrawn',
      });
      expect(dbMock.mocks.updatedSets[1]).toEqual({ priority: 2 });
      expect(dbMock.mocks.updatedSets).toHaveLength(2);
    });

    it('кидає NotFoundException для чужої або неіснуючої заявки', async () => {
      campaignsServiceMock.getWorkspace.mockResolvedValue(makeWorkspace());
      dbMock.mocks.enqueueSelect([]);

      await expect(service.withdrawRequest(100, 500, 999)).rejects.toThrow(
        NotFoundException,
      );
    });
  });

  describe('reorderQueuedRequests', () => {
    it('оновлює пріоритети резервних заявок у черзі (починаючи з #2)', async () => {
      campaignsServiceMock.getWorkspace.mockResolvedValue(makeWorkspace());
      dbMock.mocks.enqueueSelect([
        { id: 10, status: 'pending', priority: 1 },
        { id: 11, status: 'queued', priority: 2 },
        { id: 12, status: 'queued', priority: 3 },
      ]);

      await service.reorderQueuedRequests(100, 500, {
        requestIds: [12, 11],
      });

      expect(dbMock.mocks.updatedSets).toEqual([
        { priority: 2 },
        { priority: 3 },
      ]);
    });

    it('відхиляє перевпорядкування, якщо список ID не відповідає поточним queued-заявкам', async () => {
      campaignsServiceMock.getWorkspace.mockResolvedValue(makeWorkspace());
      dbMock.mocks.enqueueSelect([
        { id: 10, status: 'pending', priority: 1 },
        { id: 11, status: 'queued', priority: 2 },
      ]);

      await expect(
        service.reorderQueuedRequests(100, 500, { requestIds: [11, 99] }),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('decideRequest', () => {
    const supervisorWs = () =>
      makeWorkspace({
        viewerRole: 'supervisor',
        uiMode: 'supervisor_selection',
        mySupervisor: {
          isParticipating: true,
          isExternal: false,
          overrideMaxStudents: null,
          effectiveQuota: 2,
          note: null,
          assignedCount: 1,
          remainingSlots: 1,
          canEditQuota: true,
        },
      });

    it('приймає заявку, вичерпує квоту, скасовує чергу студента та автоматично просуває черги інших студентів цього керівника', async () => {
      campaignsServiceMock.getWorkspace.mockResolvedValue(supervisorWs());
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
        // tx: перевірка існуючої роботи студента 100
        [],
      );
      // tx: перевірка доступності керівника 200 (квота 2, зайнято 1 -> ще 1 вільне місце)
      enqueueAvailabilitySnapshot(dbMock.mocks.enqueueSelect, {
        defaultQuota: 2,
        theses: [{ supervisorUserId: 200 }],
      });
      dbMock.mocks.enqueueSelect(
        // tx: groupId студента 100
        [{ groupId: 301 }],
      );
      // tx: expirePendingForUnavailableSupervisors після вставки theses (тепер у 200 зайнято 2 з 2)
      enqueueAvailabilitySnapshot(dbMock.mocks.enqueueSelect, {
        defaultQuota: 2,
        theses: [{ supervisorUserId: 200 }, { supervisorUserId: 200 }],
      });
      dbMock.mocks.enqueueSelect(
        // інші pending-заявки до керівника 200 (від студента 101)
        [{ id: 20, studentUserId: 101, supervisorUserId: 200 }],
        // promoteNextQueuedRequestForStudent(101): перевірка theses
        [],
        // перевірка pending для 101
        [],
        // queued-заявки студента 101 -> керівник 201 (вільний)
        [{ id: 21, supervisorUserId: 201, priority: 2 }],
        // renumberActiveQueueForStudent(101)
        [
          {
            id: 21,
            status: 'pending',
            priority: 1,
            createdAt: '2025-09-12T00:00:00.000Z',
          },
        ],
      );
      dbMock.mocks.enqueueUpdateReturning([{ id: 10 }]);

      await service.decideRequest(200, 500, 10, {
        decision: 'accept',
        comment: 'Вітаю в команді!',
      });

      expect(dbMock.mocks.transaction).toHaveBeenCalledTimes(1);
      expect(dbMock.mocks.updatedSets[0]).toMatchObject({
        status: 'accepted',
        supervisorComment: 'Вітаю в команді!',
      });
      expect(dbMock.mocks.updatedSets[1]).toMatchObject({
        status: 'expired',
        statusReason: REASON_STUDENT_ASSIGNED,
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
      // Інший студент 101: заявка #20 до 200 скасована через квоту, #21 до 201 просунута в pending
      expect(dbMock.mocks.updatedSets[2]).toMatchObject({
        status: 'expired',
        statusReason: REASON_SUPERVISOR_QUOTA_FULL,
      });
      expect(dbMock.mocks.updatedSets[3]).toMatchObject({
        status: 'pending',
        priority: 1,
        statusReason: null,
      });
    });

    it('відхиляє прийняття заявки, якщо квоту керівника вже вичерпано', async () => {
      campaignsServiceMock.getWorkspace.mockResolvedValue(supervisorWs());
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
      );
      enqueueAvailabilitySnapshot(dbMock.mocks.enqueueSelect, {
        defaultQuota: 2,
        theses: [{ supervisorUserId: 200 }, { supervisorUserId: 200 }],
      });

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

    it('не дозволяє керівнику розглядати заявку, яка ще перебуває у статусі queued', async () => {
      campaignsServiceMock.getWorkspace.mockResolvedValue(supervisorWs());
      dbMock.mocks.enqueueSelect([
        {
          id: 15,
          campaignId: 500,
          studentUserId: 100,
          supervisorUserId: 200,
          status: 'queued',
          proposedTitleUk: null,
        },
      ]);

      await expect(
        service.decideRequest(200, 500, 15, { decision: 'accept' }),
      ).rejects.toThrow(NotFoundException);
    });

    it('при відхиленні заявки пропускає заповненого резервного керівника (#2) і просуває доступного (#3)', async () => {
      campaignsServiceMock.getWorkspace.mockResolvedValue(supervisorWs());
      dbMock.mocks.enqueueSelect(
        // завантаження заявки #10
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
        // promoteNextQueuedRequestForStudent: перевірка theses
        [],
        // перевірка pending
        [],
        // queued-заявки: #11 (до 201 — квота заповнена) та #12 (до 202 — вільний)
        [
          { id: 11, supervisorUserId: 201, priority: 2 },
          { id: 12, supervisorUserId: 202, priority: 3 },
        ],
      );
      enqueueAvailabilitySnapshot(dbMock.mocks.enqueueSelect, {
        defaultQuota: 1,
        theses: [{ supervisorUserId: 201 }], // 201 заповнений (1/1), 202 вільний (0/1)
      });
      // renumberActiveQueueForStudent
      dbMock.mocks.enqueueSelect([
        {
          id: 12,
          status: 'pending',
          priority: 1,
          createdAt: '2025-09-12T00:00:00.000Z',
        },
      ]);
      dbMock.mocks.enqueueUpdateReturning([{ id: 10 }]);

      await service.decideRequest(200, 500, 10, {
        decision: 'reject',
        comment: 'Тема поза моїм профілем',
      });

      expect(dbMock.mocks.transaction).toHaveBeenCalledTimes(1);
      expect(dbMock.mocks.updatedSets[0]).toMatchObject({
        status: 'rejected',
        supervisorComment: 'Тема поза моїм профілем',
      });
      expect(dbMock.mocks.updatedSets[1]).toMatchObject({
        status: 'expired',
        statusReason: REASON_SUPERVISOR_QUOTA_FULL,
      });
      expect(dbMock.mocks.updatedSets[2]).toMatchObject({
        status: 'pending',
        priority: 1,
        statusReason: null,
      });
    });
  });
});
