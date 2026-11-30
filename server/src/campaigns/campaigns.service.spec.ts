import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
} from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DrizzleDB } from '../database/database.module.js';
import type { OrgScopeService } from '../org-units/org-scope.service.js';
import type { AdminActor } from '../org-units/org-units.types.js';
import { CampaignsService } from './campaigns.service.js';

function createDbMock() {
  const selectResults: unknown[] = [];
  const insertResults: unknown[] = [];

  const enqueueSelect = (...items: unknown[]) => {
    selectResults.push(...items);
  };
  const enqueueInsert = (...items: unknown[]) => {
    insertResults.push(...items);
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
      offset: vi.fn(() => builder),
      groupBy: vi.fn(() => builder),
      then: (
        onFulfilled: (v: unknown) => unknown,
        onRejected?: (e: unknown) => unknown,
      ) => Promise.resolve(resolved).then(onFulfilled, onRejected),
    };
    return builder;
  });

  const insertedValues: unknown[] = [];
  const insert = vi.fn(() => {
    const builder = {
      values: vi.fn((vals: unknown) => {
        insertedValues.push(vals);
        return builder;
      }),
      onConflictDoNothing: vi.fn(() => builder),
      onConflictDoUpdate: vi.fn(() => builder),
      returning: vi.fn(() => Promise.resolve(insertResults.shift() ?? [])),
      then: (
        onFulfilled: (v: unknown) => unknown,
        onRejected?: (e: unknown) => unknown,
      ) => Promise.resolve(undefined).then(onFulfilled, onRejected),
    };
    return builder;
  });

  const updateWhere = vi.fn().mockResolvedValue(undefined);
  const updateSet = vi.fn().mockReturnValue({ where: updateWhere });
  const update = vi.fn().mockReturnValue({ set: updateSet });

  const deleteWhere = vi.fn().mockResolvedValue(undefined);
  const del = vi.fn().mockReturnValue({ where: deleteWhere });

  const execute = vi.fn(() => Promise.resolve({ rows: [] }));

  const tx = { select, insert, update, delete: del, execute };
  const transaction = vi.fn(
    async (cb: (client: typeof tx) => Promise<unknown>) => cb(tx),
  );

  return {
    db: {
      select,
      insert,
      update,
      delete: del,
      execute,
      transaction,
    } as unknown as DrizzleDB,
    mocks: {
      enqueueSelect,
      enqueueInsert,
      insertedValues,
      select,
      insert,
      update,
      delete: del,
      execute,
      transaction,
    },
  };
}

function createScopeMock(actor: AdminActor) {
  return {
    getAdminActor: vi.fn().mockResolvedValue(actor),
    getSubtreeNodes: vi.fn().mockResolvedValue([]),
  };
}

const sampleUnits = [
  {
    id: 1,
    parentId: null,
    unitType: 'university',
    name: 'КПІ ім. Ігоря Сікорського',
    shortName: 'КПІ',
    isActive: true,
  },
  {
    id: 10,
    parentId: 1,
    unitType: 'faculty',
    name: 'Факультет інформатики та обчислювальної техніки',
    shortName: 'ФІОТ',
    isActive: true,
  },
  {
    id: 20,
    parentId: 10,
    unitType: 'department',
    name: 'Кафедра інформаційних систем та технологій',
    shortName: 'ІСТ',
    isActive: true,
  },
  {
    id: 21,
    parentId: 10,
    unitType: 'department',
    name: 'Кафедра інформатики та програмної інженерії',
    shortName: 'ІПІ',
    isActive: true,
  },
  {
    id: 99,
    parentId: 1,
    unitType: 'faculty',
    name: 'Інший факультет',
    shortName: 'ІФ',
    isActive: true,
  },
  {
    id: 100,
    parentId: 99,
    unitType: 'department',
    name: 'Кафедра іншого факультету',
    shortName: 'КІФ',
    isActive: true,
  },
];

function makeCampaignRow(overrides: Partial<Record<string, unknown>> = {}) {
  return {
    id: 500,
    orgUnitId: 20,
    name: 'ІСТ — Бакалаври 2025/2026',
    degreeLevel: 'bachelor',
    academicYear: '2025/2026',
    status: 'supervisor_selection',
    description: null,
    defaultSupervisorQuota: 5,
    maxActiveRequests: 3,
    selectionStartsAt: null,
    selectionEndsAt: null,
    defenseStartsAt: null,
    defenseEndsAt: null,
    completedAt: null,
    createdByUserId: 1,
    createdAt: '2025-09-01T10:00:00.000Z',
    updatedAt: '2025-09-01T10:00:00.000Z',
    ...overrides,
  };
}

describe('CampaignsService', () => {
  const superAdmin: AdminActor = {
    userId: 1,
    isSuperAdmin: true,
    orgUnitId: null,
  };

  const facultyAdmin: AdminActor = {
    userId: 2,
    isSuperAdmin: false,
    orgUnitId: 10,
  };

  let dbMock: ReturnType<typeof createDbMock>;
  let scopeMock: ReturnType<typeof createScopeMock>;
  let service: CampaignsService;

  beforeEach(() => {
    dbMock = createDbMock();
    scopeMock = createScopeMock(superAdmin);
    service = new CampaignsService(
      dbMock.db,
      scopeMock as unknown as OrgScopeService,
    );
  });

  describe('create', () => {
    it('відхиляє створення кампанії з некоректним порядком дат вибору', async () => {
      await expect(
        service.create(1, {
          orgUnitId: 20,
          name: 'Бакалаври 2025/2026',
          degreeLevel: 'bachelor',
          academicYear: '2025/2026',
          selectionStartsAt: '2025-10-15T00:00:00.000Z',
          selectionEndsAt: '2025-10-01T00:00:00.000Z',
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('забороняє локальному адміну створювати кампанію в чужому підрозділі', async () => {
      scopeMock.getAdminActor.mockResolvedValue(facultyAdmin);
      scopeMock.getSubtreeNodes.mockResolvedValue([
        { id: 10, isActive: true, depth: 0 },
        { id: 20, isActive: true, depth: 1 },
        { id: 21, isActive: true, depth: 1 },
      ]);
      dbMock.mocks.enqueueSelect(sampleUnits);

      await expect(
        service.create(2, {
          orgUnitId: 99,
          name: 'Чужа кампанія',
          degreeLevel: 'bachelor',
          academicYear: '2025/2026',
        }),
      ).rejects.toThrow(ForbiddenException);
    });

    it('у режимі per_department створює окремі кампанії по кафедрах з авто-префіксом та підключенням груп (у т.ч. за роком вступу)', async () => {
      scopeMock.getAdminActor.mockResolvedValue(facultyAdmin);
      scopeMock.getSubtreeNodes.mockResolvedValue([
        { id: 10, isActive: true, depth: 0 },
        { id: 20, isActive: true, depth: 1 },
        { id: 21, isActive: true, depth: 1 },
      ]);

      const createdIst = makeCampaignRow({
        id: 501,
        orgUnitId: 20,
        name: 'ІСТ — Бакалаври 2025/2026',
        status: 'draft',
      });
      const createdIpi = makeCampaignRow({
        id: 502,
        orgUnitId: 21,
        name: 'ІПІ — Бакалаври 2025/2026',
        status: 'draft',
      });

      dbMock.mocks.enqueueSelect(
        sampleUnits,
        // autoAttachDepartmentGroups query (відфільтровано за enrollmentYear = 2022)
        [
          { groupId: 301, departmentId: 20 },
          { groupId: 302, departmentId: 21 },
        ],
        // hydrateCampaignListItems (7 parallel selects)
        [
          { campaignId: 501, groupId: 301 },
          { campaignId: 502, groupId: 302 },
        ],
        [], // overrides
        [], // supervisor overrides
        [], // theses
        [], // students
        [], // supervisors
        [], // supervision requests
      );
      dbMock.mocks.enqueueInsert([createdIst], [createdIpi]);

      const result = await service.create(2, {
        mode: 'per_department',
        orgUnitId: 10,
        departmentIds: [20, 21],
        name: 'Бакалаври 2025/2026',
        degreeLevel: 'bachelor',
        academicYear: '2025/2026',
        prependDepartmentName: true,
        autoAttachDepartmentGroups: true,
        autoAttachEnrollmentYear: 2022,
      });

      expect(result.count).toBe(2);
      expect(result.created.map((c) => c.name)).toEqual([
        'ІСТ — Бакалаври 2025/2026',
        'ІПІ — Бакалаври 2025/2026',
      ]);
      expect(dbMock.mocks.insertedValues[0]).toMatchObject({
        orgUnitId: 20,
        name: 'ІСТ — Бакалаври 2025/2026',
      });
      expect(dbMock.mocks.insertedValues[1]).toEqual([
        { campaignId: 501, groupId: 301 },
      ]);
      expect(dbMock.mocks.insertedValues[2]).toMatchObject({
        orgUnitId: 21,
        name: 'ІПІ — Бакалаври 2025/2026',
      });
      expect(dbMock.mocks.insertedValues[3]).toEqual([
        { campaignId: 502, groupId: 302 },
      ]);
    });

    it('у режимі per_department забороняє кафедру поза обраним факультетом', async () => {
      dbMock.mocks.enqueueSelect(sampleUnits);

      await expect(
        service.create(1, {
          mode: 'per_department',
          orgUnitId: 10,
          departmentIds: [20, 100],
          name: 'Бакалаври 2025/2026',
          degreeLevel: 'bachelor',
          academicYear: '2025/2026',
        }),
      ).rejects.toThrow(ForbiddenException);
    });
  });

  describe('getWorkspace — динамічний інтерфейс та динамічний доступ', () => {
    it('повертає uiMode = student_selection для студента з підключеної групи без закріпленої роботи', async () => {
      dbMock.mocks.enqueueSelect(
        [makeCampaignRow({ status: 'supervisor_selection' })],
        sampleUnits,
        // 6 parallel workspace queries:
        [
          {
            groupId: 301,
            addedAt: '2025-09-01T10:00:00.000Z',
            name: 'ІС-21',
            enrollmentYear: 2022,
            isActive: true,
            programId: 1,
            programName: 'ІСТ',
            specialtyCode: '126',
            departmentId: 20,
          },
        ],
        [], // student overrides
        [], // supervisor overrides
        [], // theses (немає закріпленого керівника)
        [
          {
            userId: 200,
            academicDegree: 'к.т.н.',
            academicTitle: 'доцент',
            position: 'Доцент',
            publicationsCount: 10,
            priorSupervisedCount: 4,
            researchInterests: null,
            orgUnitId: 20,
            email: 'sup@kpi.ua',
            firstName: 'Іван',
            lastName: 'Коваленко',
            patronymic: null,
            isActive: true,
            passwordHash: 'hash',
          },
        ],
        [], // supervision requests
        // relevantStudentsRows:
        [
          {
            userId: 100,
            studentNumber: 'КВ11111111',
            groupId: 301,
            groupName: 'ІС-21',
            departmentId: 20,
            email: 'student@kpi.ua',
            firstName: 'Олена',
            lastName: 'Мельник',
            patronymic: null,
            isActive: true,
            passwordHash: 'hash',
          },
        ],
      );

      const ws = await service.getWorkspace(500, 100, 'student');

      expect(ws.uiMode).toBe('student_selection');
      expect(ws.myThesis).toBeNull();
      expect(ws.supervisors).toHaveLength(1);
      expect(ws.supervisors[0]).toMatchObject({
        userId: 200,
        effectiveQuota: 5,
        remainingSlots: 5,
      });
      // Студент не отримує список інших учасників
      expect(ws.participants).toEqual([]);
      expect(ws.myRequests).toEqual([]);
    });

    it('автоматично перемикає студента на student_work_in_progress, щойно за ним закріплено керівника (навіть під час supervisor_selection)', async () => {
      dbMock.mocks.enqueueSelect(
        [makeCampaignRow({ status: 'supervisor_selection' })],
        sampleUnits,
        [
          {
            groupId: 301,
            addedAt: '2025-09-01T10:00:00.000Z',
            name: 'ІС-21',
            enrollmentYear: 2022,
            isActive: true,
            programId: 1,
            programName: 'ІСТ',
            specialtyCode: '126',
            departmentId: 20,
          },
        ],
        [],
        [],
        [
          {
            id: 700,
            campaignId: 500,
            studentUserId: 100,
            supervisorUserId: 200,
            groupId: 301,
            status: 'assigned',
            titleUk: 'Система підтримки вибору керівника',
            titleEn: null,
            assignedAt: '2025-09-20T10:00:00.000Z',
            defendedAt: null,
            createdAt: '2025-09-20T10:00:00.000Z',
            updatedAt: '2025-09-20T10:00:00.000Z',
          },
        ],
        [
          {
            userId: 200,
            academicDegree: 'к.т.н.',
            academicTitle: 'доцент',
            position: 'Доцент',
            publicationsCount: 0,
            priorSupervisedCount: 0,
            researchInterests: null,
            orgUnitId: 20,
            email: 'sup@kpi.ua',
            firstName: 'Іван',
            lastName: 'Коваленко',
            patronymic: null,
            isActive: true,
            passwordHash: 'hash',
          },
        ],
        [], // supervision requests
        [
          {
            userId: 100,
            studentNumber: 'КВ11111111',
            groupId: 301,
            groupName: 'ІС-21',
            departmentId: 20,
            email: 'student@kpi.ua',
            firstName: 'Олена',
            lastName: 'Мельник',
            patronymic: null,
            isActive: true,
            passwordHash: 'hash',
          },
        ],
      );

      const ws = await service.getWorkspace(500, 100, 'student');

      expect(ws.uiMode).toBe('student_work_in_progress');
      expect(ws.myThesis?.id).toBe(700);
      expect(ws.myThesis?.supervisor.userId).toBe(200);
    });

    it('не допускає студента з override = exclude до кампанії', async () => {
      dbMock.mocks.enqueueSelect(
        [makeCampaignRow({ status: 'supervisor_selection' })],
        sampleUnits,
        [
          {
            groupId: 301,
            addedAt: '2025-09-01T10:00:00.000Z',
            name: 'ІС-21',
            enrollmentYear: 2022,
            isActive: true,
            programId: 1,
            programName: 'ІСТ',
            specialtyCode: '126',
            departmentId: 20,
          },
        ],
        [
          {
            campaignId: 500,
            studentUserId: 100,
            overrideType: 'exclude',
            reason: 'Академвідпустка',
          },
        ],
        [],
        [],
        [],
        [], // supervision requests
        [
          {
            userId: 100,
            studentNumber: 'КВ11111111',
            groupId: 301,
            groupName: 'ІС-21',
            departmentId: 20,
            email: 'student@kpi.ua',
            firstName: 'Олена',
            lastName: 'Мельник',
            patronymic: null,
            isActive: true,
            passwordHash: 'hash',
          },
        ],
      );

      await expect(service.getWorkspace(500, 100, 'student')).rejects.toThrow(
        ForbiddenException,
      );
    });
  });

  describe('updateMyQuota — самостійне редагування квоти науковим керівником', () => {
    const sampleSupervisorRow = {
      userId: 200,
      academicDegree: 'к.т.н.',
      academicTitle: 'доцент',
      position: 'Доцент',
      publicationsCount: 0,
      priorSupervisedCount: 0,
      researchInterests: null,
      orgUnitId: 20,
      email: 'sup@kpi.ua',
      firstName: 'Іван',
      lastName: 'Коваленко',
      patronymic: null,
      isActive: true,
      passwordHash: 'hash',
    };

    it('дозволяє активному учаснику-керівнику оновити свою квоту та примітку на етапі supervisor_selection', async () => {
      const campaign = makeCampaignRow({
        status: 'supervisor_selection',
        defaultSupervisorQuota: 5,
      });

      dbMock.mocks.enqueueSelect(
        // 1. loadCampaignOrThrow
        [campaign],
        // 2. getWorkspace (до оновлення)
        [campaign],
        sampleUnits,
        [], // groups
        [], // student overrides
        [], // supervisor overrides
        [], // theses
        [sampleSupervisorRow],
        [], // supervision requests
        // 2.5. expirePendingForUnavailableSupervisors у tx
        [campaign],
        sampleUnits,
        [
          {
            supervisorUserId: 200,
            isParticipating: true,
            maxStudents: 8,
          },
        ],
        [], // active theses
        [{ userId: 200, orgUnitId: 20, isActive: true }],
        [], // pending requests to 200
        // 3. getWorkspace (після оновлення)
        [campaign],
        sampleUnits,
        [],
        [],
        [
          {
            campaignId: 500,
            supervisorUserId: 200,
            isParticipating: true,
            maxStudents: 8,
            note: 'Веб-системи та TOPSIS',
          },
        ],
        [],
        [sampleSupervisorRow],
        [], // supervision requests
      );

      const ws = await service.updateMyQuota(200, 500, {
        maxStudents: 8,
        note: 'Веб-системи та TOPSIS',
      });

      expect(dbMock.mocks.insertedValues[0]).toEqual({
        campaignId: 500,
        supervisorUserId: 200,
        isParticipating: true,
        maxStudents: 8,
        note: 'Веб-системи та TOPSIS',
      });
      expect(ws.mySupervisor).toMatchObject({
        overrideMaxStudents: 8,
        effectiveQuota: 8,
        note: 'Веб-системи та TOPSIS',
        remainingSlots: 8,
        canEditQuota: true,
      });
    });

    it('дозволяє скинути індивідуальну квоту до типової (null) на етапі draft', async () => {
      const campaign = makeCampaignRow({
        status: 'draft',
        defaultSupervisorQuota: 5,
      });

      dbMock.mocks.enqueueSelect(
        [campaign],
        [campaign],
        sampleUnits,
        [],
        [],
        [
          {
            campaignId: 500,
            supervisorUserId: 200,
            isParticipating: true,
            maxStudents: 3,
            note: 'Стара примітка',
          },
        ],
        [],
        [sampleSupervisorRow],
        [], // supervision requests
        [campaign],
        sampleUnits,
        [],
        [],
        [
          {
            campaignId: 500,
            supervisorUserId: 200,
            isParticipating: true,
            maxStudents: null,
            note: 'Стара примітка',
          },
        ],
        [],
        [sampleSupervisorRow],
        [], // supervision requests
      );

      const ws = await service.updateMyQuota(200, 500, {
        maxStudents: null,
      });

      expect(dbMock.mocks.insertedValues[0]).toEqual({
        campaignId: 500,
        supervisorUserId: 200,
        isParticipating: true,
        maxStudents: null,
        note: 'Стара примітка',
      });
      expect(ws.mySupervisor).toMatchObject({
        overrideMaxStudents: null,
        effectiveQuota: 5,
        canEditQuota: true,
      });
    });

    it('забороняє змінювати квоту після завершення етапу вибору (in_progress)', async () => {
      dbMock.mocks.enqueueSelect([makeCampaignRow({ status: 'in_progress' })]);

      await expect(
        service.updateMyQuota(200, 500, { maxStudents: 10 }),
      ).rejects.toThrow(ConflictException);
      expect(dbMock.mocks.insert).not.toHaveBeenCalled();
    });

    it('відхиляє квоту, меншу за кількість уже закріплених за керівником студентів', async () => {
      const campaign = makeCampaignRow({
        status: 'supervisor_selection',
        defaultSupervisorQuota: 5,
      });
      const assignedTheses = [
        {
          id: 701,
          campaignId: 500,
          studentUserId: 101,
          supervisorUserId: 200,
          groupId: 301,
          status: 'assigned',
          titleUk: null,
          titleEn: null,
          assignedAt: '2025-09-20T10:00:00.000Z',
          defendedAt: null,
          createdAt: '2025-09-20T10:00:00.000Z',
          updatedAt: '2025-09-20T10:00:00.000Z',
        },
        {
          id: 702,
          campaignId: 500,
          studentUserId: 102,
          supervisorUserId: 200,
          groupId: 301,
          status: 'in_progress',
          titleUk: null,
          titleEn: null,
          assignedAt: '2025-09-21T10:00:00.000Z',
          defendedAt: null,
          createdAt: '2025-09-21T10:00:00.000Z',
          updatedAt: '2025-09-21T10:00:00.000Z',
        },
      ];

      dbMock.mocks.enqueueSelect(
        [campaign],
        [campaign],
        sampleUnits,
        [],
        [],
        [],
        assignedTheses,
        [sampleSupervisorRow],
        [], // supervision requests
        // relevantStudentsRows (через extraStudentIds з theses)
        [],
      );

      await expect(
        service.updateMyQuota(200, 500, { maxStudents: 1 }),
      ).rejects.toThrow(BadRequestException);
      expect(dbMock.mocks.insert).not.toHaveBeenCalled();
    });

    it('забороняє редагувати квоту керівнику, участь якого вимкнено адміністратором', async () => {
      const campaign = makeCampaignRow({
        status: 'supervisor_selection',
        defaultSupervisorQuota: 5,
      });

      dbMock.mocks.enqueueSelect(
        [campaign],
        [campaign],
        sampleUnits,
        [],
        [],
        [
          {
            campaignId: 500,
            supervisorUserId: 200,
            isParticipating: false,
            maxStudents: 5,
            note: null,
          },
        ],
        [
          {
            id: 701,
            campaignId: 500,
            studentUserId: 101,
            supervisorUserId: 200,
            groupId: 301,
            status: 'assigned',
            titleUk: null,
            titleEn: null,
            assignedAt: '2025-09-20T10:00:00.000Z',
            defendedAt: null,
            createdAt: '2025-09-20T10:00:00.000Z',
            updatedAt: '2025-09-20T10:00:00.000Z',
          },
        ],
        [sampleSupervisorRow],
        [], // supervision requests
        [],
      );

      await expect(
        service.updateMyQuota(200, 500, { maxStudents: 6 }),
      ).rejects.toThrow(ForbiddenException);
      expect(dbMock.mocks.insert).not.toHaveBeenCalled();
    });
  });

  describe('remove', () => {
    it('забороняє видаляти кампанію не в статусі draft', async () => {
      dbMock.mocks.enqueueSelect([
        makeCampaignRow({ status: 'supervisor_selection' }),
      ]);

      await expect(service.remove(1, 500)).rejects.toThrow(ConflictException);
      expect(dbMock.mocks.delete).not.toHaveBeenCalled();
    });

    it('забороняє видаляти draft-кампанію, якщо в ній вже є закріплені роботи', async () => {
      dbMock.mocks.enqueueSelect(
        [makeCampaignRow({ status: 'draft' })],
        [{ total: 2 }],
        [{ total: 0 }],
      );

      await expect(service.remove(1, 500)).rejects.toThrow(ConflictException);
      expect(dbMock.mocks.delete).not.toHaveBeenCalled();
    });

    it('забороняє видаляти draft-кампанію, якщо в ній вже є заявки студентів', async () => {
      dbMock.mocks.enqueueSelect(
        [makeCampaignRow({ status: 'draft' })],
        [{ total: 0 }],
        [{ total: 1 }],
      );

      await expect(service.remove(1, 500)).rejects.toThrow(ConflictException);
      expect(dbMock.mocks.delete).not.toHaveBeenCalled();
    });

    it('видаляє порожню draft-кампанію', async () => {
      dbMock.mocks.enqueueSelect(
        [makeCampaignRow({ status: 'draft' })],
        [{ total: 0 }],
        [{ total: 0 }],
      );

      await service.remove(1, 500);
      expect(dbMock.mocks.delete).toHaveBeenCalledTimes(1);
    });
  });
});
