import { NotFoundException, UnauthorizedException } from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DrizzleDB } from '../database/database.module.js';
import { ProfileService } from './profile.service.js';

function createThenableChain<T>(result: T) {
  const promise = Promise.resolve(result);
  const chain: Record<string, unknown> = {
    from: vi.fn().mockImplementation(() => chain),
    where: vi.fn().mockImplementation(() => chain),
    orderBy: vi.fn().mockImplementation(() => chain),
    innerJoin: vi.fn().mockImplementation(() => chain),
    leftJoin: vi.fn().mockImplementation(() => chain),
    groupBy: vi.fn().mockImplementation(() => chain),
    limit: vi.fn().mockImplementation(() => chain),
    then: promise.then.bind(promise),
    catch: promise.catch.bind(promise),
    finally: promise.finally.bind(promise),
  };
  return chain;
}

function createDbMock() {
  const findUser = vi.fn();
  const execute = vi.fn();
  const select = vi.fn();

  return {
    db: {
      query: {
        users: { findFirst: findUser },
      },
      execute,
      select,
    } as unknown as DrizzleDB,
    mocks: { findUser, execute, select },
  };
}

describe('ProfileService', () => {
  let service: ProfileService;
  let dbMock: ReturnType<typeof createDbMock>;

  beforeEach(() => {
    dbMock = createDbMock();
    service = new ProfileService(dbMock.db);
  });

  it('повертає повний ланцюжок оргструктури для студента за кафедрою освітньої програми', async () => {
    dbMock.mocks.findUser.mockResolvedValue({
      id: 10,
      email: 'student@kpi.ua',
      firstName: 'Іван',
      lastName: 'Петренко',
      patronymic: null,
      role: 'student',
      student: {
        studentNumber: 'КВ123456',
        group: {
          id: 5,
          name: 'ІП-21',
          enrollmentYear: 2022,
          educationalProgram: {
            id: 3,
            name: 'Інженерія програмного забезпечення інформаційних систем',
            degreeLevel: 'bachelor',
            specialty: { code: 'F2', name: 'Інженерія програмного забезпечення' },
            orgUnit: {
              id: 30,
              name: 'Кафедра інформатики та програмної інженерії',
              shortName: 'ІПІ',
              unitType: 'department',
            },
          },
        },
      },
      supervisor: null,
      admin: null,
    });

    dbMock.mocks.execute.mockResolvedValue({
      rows: [
        {
          id: '1',
          name: 'НТУУ «КПІ ім. Ігоря Сікорського»',
          short_name: 'КПІ ім. Ігоря Сікорського',
          unit_type: 'university',
        },
        {
          id: '10',
          name: 'Факультет інформатики та обчислювальної техніки',
          short_name: 'ФІОТ',
          unit_type: 'faculty',
        },
        {
          id: '30',
          name: 'Кафедра інформатики та програмної інженерії',
          short_name: 'ІПІ',
          unit_type: 'department',
        },
      ],
    });

    const profile = await service.getByUserId(10);

    expect(profile.orgUnitPath).toEqual([
      {
        id: 1,
        name: 'НТУУ «КПІ ім. Ігоря Сікорського»',
        shortName: 'КПІ ім. Ігоря Сікорського',
        unitType: 'university',
      },
      {
        id: 10,
        name: 'Факультет інформатики та обчислювальної техніки',
        shortName: 'ФІОТ',
        unitType: 'faculty',
      },
      {
        id: 30,
        name: 'Кафедра інформатики та програмної інженерії',
        shortName: 'ІПІ',
        unitType: 'department',
      },
    ]);
    expect(dbMock.mocks.execute).toHaveBeenCalledTimes(1);
  });

  it('повертає порожній orgUnitPath для головного адміністратора без запиту до БД', async () => {
    dbMock.mocks.findUser.mockResolvedValue({
      id: 1,
      email: 'admin@kpi.ua',
      firstName: 'Головний',
      lastName: 'Адміністратор',
      patronymic: null,
      role: 'admin',
      student: null,
      supervisor: null,
      admin: {
        position: 'Адміністратор системи',
        orgUnit: null,
      },
    });

    const profile = await service.getByUserId(1);

    expect(profile.orgUnitPath).toEqual([]);
    expect(dbMock.mocks.execute).not.toHaveBeenCalled();
  });

  it('викидає UnauthorizedException, якщо користувача не знайдено', async () => {
    dbMock.mocks.findUser.mockResolvedValue(undefined);

    await expect(service.getByUserId(999)).rejects.toThrow(
      UnauthorizedException,
    );
  });

  describe('getPublicUserProfile', () => {
    const sampleOrgRows = [
      {
        id: '1',
        name: 'НТУУ «КПІ ім. Ігоря Сікорського»',
        short_name: 'КПІ',
        unit_type: 'university',
      },
      {
        id: '10',
        name: 'ФІОТ',
        short_name: 'ФІОТ',
        unit_type: 'faculty',
      },
      {
        id: '30',
        name: 'Кафедра ІПІ',
        short_name: 'ІПІ',
        unit_type: 'department',
      },
    ];

    const sampleSupervisorUser = {
      id: 42,
      email: 'supervisor@kpi.ua',
      firstName: 'Олена',
      lastName: 'Коваленко',
      patronymic: 'Іванівна',
      role: 'supervisor' as const,
      isActive: true,
      student: null,
      supervisor: {
        academicDegree: 'к.т.н.',
        academicTitle: 'доцент',
        position: 'доцент кафедри',
        publicationsCount: 28,
        priorSupervisedCount: 15,
        researchInterests: 'Веб-технології, розподілені системи',
        orgUnit: {
          id: 30,
          name: 'Кафедра інформатики та програмної інженерії',
          shortName: 'ІПІ',
          unitType: 'department' as const,
        },
      },
      admin: null,
    };

    const sampleStudentUser = {
      id: 100,
      email: 'student@kpi.ua',
      firstName: 'Максим',
      lastName: 'Сидоренко',
      patronymic: 'Олегович',
      role: 'student' as const,
      isActive: true,
      student: {
        studentNumber: 'КВ998877',
        group: {
          id: 5,
          name: 'ІП-21',
          enrollmentYear: 2022,
          educationalProgram: {
            id: 3,
            name: 'Інженерія програмного забезпечення інформаційних систем',
            degreeLevel: 'bachelor' as const,
            specialty: {
              code: 'F2',
              name: 'Інженерія програмного забезпечення',
            },
            orgUnit: {
              id: 30,
              name: 'Кафедра ІПІ',
              shortName: 'ІПІ',
              unitType: 'department' as const,
            },
          },
        },
      },
      supervisor: null,
      admin: null,
    };

    function mockSupervisorPublicQueries() {
      dbMock.mocks.execute.mockResolvedValue({ rows: sampleOrgRows });
      dbMock.mocks.select
        .mockReturnValueOnce(
          createThenableChain([
            {
              id: 1,
              code: 'C5',
              name: 'Доступність і швидкість відповіді',
              description: 'Оперативність зворотного зв’язку',
              direction: 'max',
              sortOrder: 10,
            },
            {
              id: 2,
              code: 'C6',
              name: 'Якість наукового супроводу',
              description: 'Глибина технічних порад',
              direction: 'max',
              sortOrder: 20,
            },
            {
              id: 3,
              code: 'C7',
              name: 'Чіткість вимог',
              description: null,
              direction: 'max',
              sortOrder: 30,
            },
          ]),
        )
        .mockReturnValueOnce(
          createThenableChain([
            {
              defendedCount: 6,
              activeThesesCount: 3,
              avgDefenseGrade: 92.36,
              avgDeadlinesMetPercent: 87.54,
            },
          ]),
        )
        .mockReturnValueOnce(createThenableChain([{ reviewsCount: 5 }]))
        .mockReturnValueOnce(
          createThenableChain([
            { criterionId: 1, avgScore: 4.8, ratingsCount: 5 },
            { criterionId: 2, avgScore: 4.4, ratingsCount: 5 },
          ]),
        )
        .mockReturnValueOnce(
          createThenableChain([
            {
              id: 101,
              submittedDate: '2026-06-15',
              comment: '  Дуже конструктивні консультації!  ',
              averageScore: 4.756,
            },
          ]),
        );
    }

    it('повертає статистику, оцінки за критеріями (1–5) та анонімні коментарі для керівника', async () => {
      dbMock.mocks.findUser.mockResolvedValue(sampleSupervisorUser);
      mockSupervisorPublicQueries();

      const result = await service.getPublicUserProfile(42, {
        userId: 100,
        role: 'student',
      });

      expect(result.role).toBe('supervisor');
      expect(result.orgUnitPath).toHaveLength(3);
      expect(result.supervisor?.stats).toEqual({
        historicalDefendedCount: 6,
        activeThesesCount: 3,
        totalSupervisedCount: 21,
        avgDefenseGrade: 92.4,
        avgDeadlinesMetPercent: 87.5,
        reviewsCount: 5,
        overallReviewScore: 4.6,
      });
      expect(result.supervisor?.reviewCriteriaStats).toHaveLength(3);
      expect(result.supervisor?.reviewCriteriaStats[0].averageScore).toBe(4.8);
      expect(result.supervisor?.reviewCriteriaStats[2].averageScore).toBeNull();
      expect(result.supervisor?.recentComments).toEqual([
        {
          id: 101,
          submittedDate: '2026-06-15',
          comment: 'Дуже конструктивні консультації!',
          averageScore: 4.76,
        },
      ]);
    });

    it('повертає публічний профіль студента, приховуючи номер студентського від інших студентів', async () => {
      dbMock.mocks.findUser.mockResolvedValue(sampleStudentUser);
      dbMock.mocks.execute.mockResolvedValue({ rows: sampleOrgRows });
      dbMock.mocks.select.mockReturnValueOnce(
        createThenableChain([
          {
            id: 77,
            titleUk: 'Система підтримки вибору керівника',
            defendedAt: '2026-06-20T10:00:00Z',
            supervisorUserId: 42,
            supervisorFirstName: 'Олена',
            supervisorLastName: 'Коваленко',
            supervisorPatronymic: 'Іванівна',
          },
        ]),
      );

      const viewedByOtherStudent = await service.getPublicUserProfile(100, {
        userId: 200,
        role: 'student',
      });
      expect(viewedByOtherStudent.student?.studentNumber).toBeNull();
      expect(viewedByOtherStudent.student?.defendedTheses).toHaveLength(1);

      dbMock.mocks.execute.mockResolvedValue({ rows: sampleOrgRows });
      dbMock.mocks.select.mockReturnValueOnce(createThenableChain([]));
      const viewedBySupervisor = await service.getPublicUserProfile(100, {
        userId: 42,
        role: 'supervisor',
      });
      expect(viewedBySupervisor.student?.studentNumber).toBe('КВ998877');
    });

    it('повертає публічний профіль адміністратора', async () => {
      dbMock.mocks.findUser.mockResolvedValue({
        id: 1,
        email: 'admin@kpi.ua',
        firstName: 'Головний',
        lastName: 'Адміністратор',
        patronymic: null,
        role: 'admin',
        isActive: true,
        student: null,
        supervisor: null,
        admin: {
          position: 'Адміністратор системи',
          orgUnit: null,
        },
      });

      const result = await service.getPublicUserProfile(1, {
        userId: 100,
        role: 'student',
      });

      expect(result.role).toBe('admin');
      expect(result.admin).toEqual({
        position: 'Адміністратор системи',
        isSuperAdmin: true,
        orgUnit: null,
      });
      expect(result.orgUnitPath).toEqual([]);
    });

    it('викидає NotFoundException для неіснуючого користувача', async () => {
      dbMock.mocks.findUser.mockResolvedValue(undefined);

      await expect(
        service.getPublicUserProfile(999, { userId: 100, role: 'student' }),
      ).rejects.toThrow(NotFoundException);
    });

    it('ховає деактивованого користувача від інших, але дозволяє перегляд адміну або самому користувачу', async () => {
      dbMock.mocks.findUser.mockResolvedValue({
        ...sampleSupervisorUser,
        isActive: false,
      });

      await expect(
        service.getPublicUserProfile(42, { userId: 100, role: 'student' }),
      ).rejects.toThrow(NotFoundException);

      mockSupervisorPublicQueries();
      const asAdmin = await service.getPublicUserProfile(42, {
        userId: 1,
        role: 'admin',
      });
      expect(asAdmin.isActive).toBe(false);

      mockSupervisorPublicQueries();
      const asSelf = await service.getPublicUserProfile(42, {
        userId: 42,
        role: 'supervisor',
      });
      expect(asSelf.id).toBe(42);
    });
  });
});
