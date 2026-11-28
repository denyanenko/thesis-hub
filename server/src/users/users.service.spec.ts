import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
} from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DrizzleDB } from '../database/database.module.js';
import type { OrgScopeService } from '../org-units/org-scope.service.js';
import type { AdminActor } from '../org-units/org-units.types.js';
import { UsersService } from './users.service.js';

function makeJoinedRow(overrides: Partial<Record<string, unknown>> = {}) {
  return {
    id: 100,
    email: 'student@kpi.ua',
    firstName: 'Олександр',
    lastName: 'Петренко',
    patronymic: 'Іванович',
    role: 'student',
    isActive: true,
    passwordHash: 'hashed-password',
    createdAt: '2026-09-01T10:00:00.000Z',
    updatedAt: '2026-09-01T10:00:00.000Z',
    studentNumber: 'КВ12345678',
    studentGroupId: 50,
    groupName: 'ІП-21',
    groupEnrollmentYear: 2022,
    groupIsActive: true,
    programId: 30,
    programName: 'Інженерія програмного забезпечення',
    programDegreeLevel: 'bachelor',
    programIsActive: true,
    programOrgUnitId: 20,
    specialtyCode: '121',
    specialtyName: 'Інженерія програмного забезпечення',
    supervisorAcademicDegree: null,
    supervisorAcademicTitle: null,
    supervisorOrgUnitId: null,
    supervisorPosition: null,
    adminOrgUnitId: null,
    adminPosition: null,
    ...overrides,
  };
}

function createDbMock() {
  const selectResults: unknown[] = [];
  const enqueueSelect = (...items: unknown[]) => {
    selectResults.push(...items);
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

  const updateWhere = vi.fn().mockResolvedValue(undefined);
  const updateSet = vi.fn().mockReturnValue({ where: updateWhere });
  const update = vi.fn().mockReturnValue({ set: updateSet });

  const deleteReturning = vi.fn().mockResolvedValue([{ id: 100 }]);
  const deleteWhere = vi.fn().mockReturnValue({ returning: deleteReturning });
  const del = vi.fn().mockReturnValue({ where: deleteWhere });

  const tx = { update, delete: del };
  const transaction = vi.fn(
    async (cb: (client: typeof tx) => Promise<unknown>) => cb(tx),
  );

  return {
    db: {
      select,
      update,
      delete: del,
      transaction,
    } as unknown as DrizzleDB,
    mocks: {
      enqueueSelect,
      select,
      update,
      updateSet,
      updateWhere,
      delete: del,
      deleteWhere,
      deleteReturning,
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

describe('UsersService', () => {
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
      name: 'Кафедра обчислювальної техніки',
      shortName: 'ОТ',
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
  ];

  let dbMock: ReturnType<typeof createDbMock>;
  let scopeMock: ReturnType<typeof createScopeMock>;
  let service: UsersService;

  beforeEach(() => {
    dbMock = createDbMock();
    scopeMock = createScopeMock(superAdmin);
    service = new UsersService(
      dbMock.db,
      scopeMock as unknown as OrgScopeService,
    );
  });

  describe('findAll', () => {
    it('забороняє локальному адміну фільтрувати за підрозділом поза його зоною відповідальності', async () => {
      scopeMock.getAdminActor.mockResolvedValue(facultyAdmin);
      scopeMock.getSubtreeNodes.mockResolvedValue([
        { id: 10, isActive: true, depth: 0 },
        { id: 20, isActive: true, depth: 1 },
      ]);
      dbMock.mocks.enqueueSelect(sampleUnits);

      await expect(service.findAll(2, { unitId: 99 })).rejects.toThrow(
        ForbiddenException,
      );
    });

    it('коректно обчислює права (включно з canDelete) для self, колеги-адміна та підпорядкованих користувачів', async () => {
      scopeMock.getAdminActor.mockResolvedValue(facultyAdmin);
      scopeMock.getSubtreeNodes.mockResolvedValue([
        { id: 10, isActive: true, depth: 0 },
        { id: 20, isActive: true, depth: 1 },
      ]);

      const selfRow = makeJoinedRow({
        id: 2,
        role: 'admin',
        adminOrgUnitId: 10,
        studentNumber: null,
        studentGroupId: null,
      });
      const peerRow = makeJoinedRow({
        id: 3,
        role: 'admin',
        adminOrgUnitId: 10,
        isActive: false,
        studentNumber: null,
        studentGroupId: null,
      });
      const subAdminActiveRow = makeJoinedRow({
        id: 4,
        role: 'admin',
        adminOrgUnitId: 20,
        isActive: true,
        studentNumber: null,
        studentGroupId: null,
      });
      const pendingStudentRow = makeJoinedRow({
        id: 5,
        role: 'student',
        isActive: false,
        passwordHash: null,
      });
      const deactivatedStudentRow = makeJoinedRow({
        id: 6,
        role: 'student',
        isActive: false,
        passwordHash: 'hashed-password',
      });

      dbMock.mocks.enqueueSelect(
        sampleUnits,
        [
          {
            filteredTotal: 5,
            roleStudent: 2,
            roleSupervisor: 0,
            roleAdmin: 3,
            statusActive: 2,
            statusPending: 1,
            statusDeactivated: 2,
          },
        ],
        [
          selfRow,
          peerRow,
          subAdminActiveRow,
          pendingStudentRow,
          deactivatedStudentRow,
        ],
        [], // активні запрошення
      );

      const res = await service.findAll(2, {});
      expect(res.items).toHaveLength(5);
      expect(res.items[0]).toMatchObject({
        id: 2,
        isSelf: true,
        canEdit: false,
        canDeactivate: false,
        canDelete: false,
      });
      expect(res.items[1]).toMatchObject({
        id: 3,
        isSelf: false,
        canEdit: false,
        canDeactivate: false,
        canDelete: false,
      });
      expect(res.items[2]).toMatchObject({
        id: 4,
        isSelf: false,
        canEdit: true,
        canDeactivate: true,
        canDelete: false,
      });
      expect(res.items[2].deleteBlockedReason).toContain('деактивуйте');
      expect(res.items[3]).toMatchObject({
        id: 5,
        status: 'pending_activation',
        canDelete: true,
        deleteBlockedReason: null,
      });
      expect(res.items[4]).toMatchObject({
        id: 6,
        status: 'deactivated',
        canDelete: true,
        deleteBlockedReason: null,
      });
    });

    it('повертає контекст підрозділу з предками та статистику', async () => {
      scopeMock.getSubtreeNodes.mockResolvedValue([
        { id: 20, isActive: true, depth: 0 },
      ]);
      dbMock.mocks.enqueueSelect(
        sampleUnits,
        [
          {
            filteredTotal: 1,
            roleStudent: 1,
            roleSupervisor: 2,
            roleAdmin: 0,
            statusActive: 1,
            statusPending: 0,
            statusDeactivated: 0,
          },
        ],
        [makeJoinedRow()],
        [{ total: 1 }], // countActiveSuperAdmins
        [], // active invitations
      );

      const res = await service.findAll(1, { unitId: 20, role: 'student' });

      expect(res.total).toBe(1);
      expect(res.stats.byRole).toEqual({ student: 1, supervisor: 2, admin: 0 });
      expect(res.context.unit?.id).toBe(20);
      expect(res.context.unit?.ancestors.map((a) => a.id)).toEqual([1, 10]);
    });
  });

  describe('update', () => {
    it('забороняє редагувати власний обліковий запис', async () => {
      dbMock.mocks.enqueueSelect([
        makeJoinedRow({
          id: 1,
          role: 'admin',
          adminOrgUnitId: null,
          studentNumber: null,
          studentGroupId: null,
        }),
      ]);

      await expect(
        service.update(1, 1, { firstName: 'Нове' }),
      ).rejects.toThrow(BadRequestException);
    });

    it('забороняє локальному адміну редагувати колегу-адміна того ж підрозділу', async () => {
      scopeMock.getAdminActor.mockResolvedValue(facultyAdmin);
      scopeMock.getSubtreeNodes.mockResolvedValue([
        { id: 10, isActive: true, depth: 0 },
        { id: 20, isActive: true, depth: 1 },
      ]);
      dbMock.mocks.enqueueSelect([
        makeJoinedRow({
          id: 3,
          role: 'admin',
          adminOrgUnitId: 10,
          studentNumber: null,
          studentGroupId: null,
        }),
      ]);

      await expect(
        service.update(2, 3, { position: 'Заступник' }),
      ).rejects.toThrow(ForbiddenException);
    });

    it('забороняє змінювати email за наявності активного запрошення', async () => {
      dbMock.mocks.enqueueSelect(
        [makeJoinedRow({ id: 100, email: 'old@kpi.ua' })],
        [{ userId: 100 }], // активне запрошення існує
      );

      await expect(
        service.update(1, 100, { email: 'new@kpi.ua' }),
      ).rejects.toThrow(ConflictException);
      expect(dbMock.mocks.transaction).not.toHaveBeenCalled();
    });

    it('забороняє переводити студента до архівної групи', async () => {
      dbMock.mocks.enqueueSelect(
        [makeJoinedRow({ id: 100, studentGroupId: 50 })],
        [{ id: 51, isActive: false, departmentId: 20 }],
      );

      await expect(service.update(1, 100, { groupId: 51 })).rejects.toThrow(
        BadRequestException,
      );
      expect(dbMock.mocks.transaction).not.toHaveBeenCalled();
    });

    it('забороняє переводити наукового керівника на не-кафедру', async () => {
      dbMock.mocks.enqueueSelect(
        [
          makeJoinedRow({
            id: 200,
            role: 'supervisor',
            supervisorOrgUnitId: 20,
            studentNumber: null,
            studentGroupId: null,
          }),
        ],
        [{ id: 10, unitType: 'faculty', isActive: true }],
      );

      await expect(service.update(1, 200, { orgUnitId: 10 })).rejects.toThrow(
        BadRequestException,
      );
    });

    it('забороняє локальному адміну призначати адміна на власний рівень підрозділу', async () => {
      scopeMock.getAdminActor.mockResolvedValue(facultyAdmin);
      scopeMock.getSubtreeNodes.mockResolvedValue([
        { id: 10, isActive: true, depth: 0 },
        { id: 20, isActive: true, depth: 1 },
      ]);
      dbMock.mocks.enqueueSelect(
        [
          makeJoinedRow({
            id: 4,
            role: 'admin',
            adminOrgUnitId: 20,
            studentNumber: null,
            studentGroupId: null,
          }),
        ],
        [{ id: 10, isActive: true }],
      );

      await expect(service.update(2, 4, { orgUnitId: 10 })).rejects.toThrow(
        ForbiddenException,
      );
    });

    it('забороняє понижувати останнього активного головного адміністратора', async () => {
      dbMock.mocks.enqueueSelect(
        [
          makeJoinedRow({
            id: 5,
            role: 'admin',
            adminOrgUnitId: null,
            isActive: true,
            studentNumber: null,
            studentGroupId: null,
          }),
        ],
        [{ id: 10, isActive: true }],
        [{ total: 1 }],
      );

      await expect(service.update(1, 5, { orgUnitId: 10 })).rejects.toThrow(
        ConflictException,
      );
    });

    it('мапить PostgreSQL 23505 (student_number) у ConflictException', async () => {
      dbMock.mocks.enqueueSelect([
        makeJoinedRow({ id: 100, studentNumber: 'КВ11111111' }),
      ]);
      dbMock.mocks.transaction.mockRejectedValueOnce({
        code: '23505',
        message:
          'duplicate key value violates unique constraint "students_student_number_key"',
      });

      await expect(
        service.update(1, 100, { studentNumber: 'КВ99999999' }),
      ).rejects.toThrow(ConflictException);
    });
  });

  describe('deactivate', () => {
    it('забороняє деактивувати власний обліковий запис', async () => {
      dbMock.mocks.enqueueSelect([
        makeJoinedRow({
          id: 1,
          role: 'admin',
          adminOrgUnitId: null,
          studentNumber: null,
          studentGroupId: null,
        }),
      ]);

      await expect(service.deactivate(1, 1)).rejects.toThrow(
        BadRequestException,
      );
    });

    it('забороняє деактивувати останнього активного головного адміністратора', async () => {
      dbMock.mocks.enqueueSelect(
        [
          makeJoinedRow({
            id: 5,
            role: 'admin',
            adminOrgUnitId: null,
            isActive: true,
            studentNumber: null,
            studentGroupId: null,
          }),
        ],
        [{ total: 1 }],
      );

      await expect(service.deactivate(1, 5)).rejects.toThrow(ConflictException);
      expect(dbMock.mocks.transaction).not.toHaveBeenCalled();
    });

    it('деактивує користувача та відкликає refresh-токени в одній транзакції', async () => {
      const targetRow = makeJoinedRow({ id: 100, isActive: true });
      const deactivatedRow = makeJoinedRow({ id: 100, isActive: false });
      dbMock.mocks.enqueueSelect(
        [targetRow],
        [deactivatedRow],
        sampleUnits,
        [], // active invitations
        [{ total: 2 }], // countActiveSuperAdmins
      );

      const res = await service.deactivate(1, 100);

      expect(dbMock.mocks.transaction).toHaveBeenCalledTimes(1);
      expect(dbMock.mocks.update).toHaveBeenCalledTimes(2);
      expect(res.isActive).toBe(false);
      expect(res.status).toBe('deactivated');
      expect(res.canActivate).toBe(true);
      expect(res.canDelete).toBe(true);
    });
  });

  describe('activate', () => {
    it('забороняє активувати користувача зі статусом pending_activation (без пароля)', async () => {
      dbMock.mocks.enqueueSelect([
        makeJoinedRow({
          id: 100,
          isActive: false,
          passwordHash: null,
        }),
      ]);

      await expect(service.activate(1, 100)).rejects.toThrow(
        ConflictException,
      );
      expect(dbMock.mocks.update).not.toHaveBeenCalled();
    });

    it('активує раніше деактивованого користувача з паролем', async () => {
      dbMock.mocks.enqueueSelect(
        [
          makeJoinedRow({
            id: 100,
            isActive: false,
            passwordHash: 'hashed-password',
          }),
        ],
        [
          makeJoinedRow({
            id: 100,
            isActive: true,
            passwordHash: 'hashed-password',
          }),
        ],
        sampleUnits,
        [], // active invitations
        [{ total: 2 }], // countActiveSuperAdmins
      );

      const res = await service.activate(1, 100);

      expect(dbMock.mocks.update).toHaveBeenCalledTimes(1);
      expect(res.isActive).toBe(true);
      expect(res.status).toBe('active');
      expect(res.canDelete).toBe(false);
    });
  });

  describe('remove', () => {
    it('забороняє видаляти власний обліковий запис', async () => {
      dbMock.mocks.enqueueSelect([
        makeJoinedRow({
          id: 1,
          role: 'admin',
          adminOrgUnitId: null,
          isActive: false,
          studentNumber: null,
          studentGroupId: null,
        }),
      ]);

      await expect(service.remove(1, 1)).rejects.toThrow(BadRequestException);
      expect(dbMock.mocks.transaction).not.toHaveBeenCalled();
    });

    it('забороняє локальному адміну видаляти колегу-адміна того ж рівня', async () => {
      scopeMock.getAdminActor.mockResolvedValue(facultyAdmin);
      scopeMock.getSubtreeNodes.mockResolvedValue([
        { id: 10, isActive: true, depth: 0 },
        { id: 20, isActive: true, depth: 1 },
      ]);
      dbMock.mocks.enqueueSelect([
        makeJoinedRow({
          id: 3,
          role: 'admin',
          adminOrgUnitId: 10,
          isActive: false,
          studentNumber: null,
          studentGroupId: null,
        }),
      ]);

      await expect(service.remove(2, 3)).rejects.toThrow(ForbiddenException);
      expect(dbMock.mocks.transaction).not.toHaveBeenCalled();
    });

    it('забороняє видаляти активного користувача напряму (двоетапний захист)', async () => {
      dbMock.mocks.enqueueSelect([
        makeJoinedRow({
          id: 100,
          isActive: true,
          passwordHash: 'hashed-password',
        }),
      ]);

      await expect(service.remove(1, 100)).rejects.toThrow(ConflictException);
      expect(dbMock.mocks.transaction).not.toHaveBeenCalled();
    });

    it('видаляє неактивованого користувача (pending_activation) із відкликанням запрошень в одній транзакції', async () => {
      dbMock.mocks.enqueueSelect([
        makeJoinedRow({
          id: 100,
          isActive: false,
          passwordHash: null,
        }),
      ]);

      await service.remove(1, 100);

      expect(dbMock.mocks.transaction).toHaveBeenCalledTimes(1);
      expect(dbMock.mocks.update).toHaveBeenCalledTimes(1);
      expect(dbMock.mocks.delete).toHaveBeenCalledTimes(1);
    });

    it('видаляє деактивованого адміністратора навіть якщо він раніше запрошував інших користувачів', async () => {
      dbMock.mocks.enqueueSelect([
        makeJoinedRow({
          id: 4,
          role: 'admin',
          adminOrgUnitId: 20,
          isActive: false,
          passwordHash: 'hashed-password',
          studentNumber: null,
          studentGroupId: null,
        }),
      ]);
      dbMock.mocks.deleteReturning.mockResolvedValueOnce([{ id: 4 }]);

      await service.remove(1, 4);

      expect(dbMock.mocks.transaction).toHaveBeenCalledTimes(1);
      expect(dbMock.mocks.delete).toHaveBeenCalledTimes(1);
    });

    it('кидає ConflictException при гонці станів, якщо користувача встигли активувати', async () => {
      dbMock.mocks.enqueueSelect([
        makeJoinedRow({
          id: 100,
          isActive: false,
          passwordHash: 'hashed-password',
        }),
      ]);
      dbMock.mocks.deleteReturning.mockResolvedValueOnce([]);

      await expect(service.remove(1, 100)).rejects.toThrow(ConflictException);
    });

    it('мапить PostgreSQL 23503 (ON DELETE RESTRICT у майбутніх предметних таблицях) у ConflictException', async () => {
      dbMock.mocks.enqueueSelect([
        makeJoinedRow({
          id: 100,
          isActive: false,
          passwordHash: 'hashed-password',
        }),
      ]);
      dbMock.mocks.transaction.mockRejectedValueOnce({
        code: '23503',
        message:
          'update or delete on table "users" violates foreign key constraint "theses_student_id_fkey"',
      });

      await expect(service.remove(1, 100)).rejects.toThrow(ConflictException);
    });
  });
});
