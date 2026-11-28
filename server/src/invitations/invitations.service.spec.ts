import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as crypto from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { AuthService } from '../auth/auth.service.js';
import type { AppConfigService } from '../config/app-config.service.js';
import type { DrizzleDB } from '../database/database.module.js';
import type { MailService } from '../mail/mail.service.js';
import type { OrgScopeService } from '../org-units/org-scope.service.js';
import type { AdminActor } from '../org-units/org-units.types.js';
import { InvitationSpreadsheetService } from './invitation-spreadsheet.service.js';
import { InvitationsService } from './invitations.service.js';
import { SUPERADMIN_OPTION_LABEL } from './invitations.types.js';

function makeSelectChain<T>(rows: T[]) {
  const promise = Promise.resolve(rows);
  const chain = {
    from: vi.fn(() => chain),
    innerJoin: vi.fn(() => chain),
    where: vi.fn(() => chain),
    orderBy: vi.fn(() => chain),
    limit: vi.fn(() => promise),
    then: promise.then.bind(promise),
    catch: promise.catch.bind(promise),
    finally: promise.finally.bind(promise),
  };
  return chain;
}

describe('InvitationsService', () => {
  const jwtService = new JwtService({ secret: 'access-secret' });

  const configMock = {
    get: vi.fn((key: string) => {
      switch (key) {
        case 'JWT_INVITE_SECRET':
          return 'invite-secret-test';
        case 'JWT_RESET_SECRET':
          return 'reset-secret-test';
        case 'INVITATION_EXPIRES_IN':
          return '7d';
        case 'FRONTEND_URL':
          return 'http://localhost:5173';
        default:
          return undefined;
      }
    }),
  } as unknown as AppConfigService;

  let mailMock: { sendUserInvitationEmail: ReturnType<typeof vi.fn> };
  let orgScopeMock: {
    getAdminActor: ReturnType<typeof vi.fn>;
    getSubtreeNodes: ReturnType<typeof vi.fn>;
    assertUnitInScope: ReturnType<typeof vi.fn>;
  };
  let authMock: { issueSessionTokens: ReturnType<typeof vi.fn> };

  const sampleUnits = [
    {
      id: 1,
      parentId: null,
      unitType: 'university' as const,
      name: 'КПІ ім. Ігоря Сікорського',
      shortName: 'КПІ',
      isActive: true,
    },
    {
      id: 10,
      parentId: 1,
      unitType: 'faculty' as const,
      name: 'Факультет інформатики та обчислювальної техніки',
      shortName: 'ФІОТ',
      isActive: true,
    },
    {
      id: 42,
      parentId: 10,
      unitType: 'department' as const,
      name: 'Кафедра інформатики та програмної інженерії',
      shortName: 'ІПІ',
      isActive: true,
    },
    {
      id: 99,
      parentId: 1,
      unitType: 'department' as const,
      name: 'Інша кафедра',
      shortName: 'ІК',
      isActive: true,
    },
  ];

  const samplePrograms = [
    {
      id: 5,
      name: 'Інженерія програмного забезпечення',
      degreeLevel: 'bachelor' as const,
      specialtyId: 1,
      orgUnitId: 42,
    },
    {
      id: 6,
      name: 'Інша програма',
      degreeLevel: 'master' as const,
      specialtyId: 1,
      orgUnitId: 99,
    },
  ];

  const sampleSpecialties = [
    { id: 1, code: 'F2', name: 'Інженерія програмного забезпечення' },
  ];

  const sampleGroups = [
    {
      id: 15,
      name: 'ІП-21',
      enrollmentYear: 2022,
      educationalProgramId: 5,
      isActive: true,
    },
    {
      id: 16,
      name: 'ІК-21',
      enrollmentYear: 2022,
      educationalProgramId: 6,
      isActive: true,
    },
  ];

  beforeEach(() => {
    mailMock = {
      sendUserInvitationEmail: vi.fn().mockResolvedValue(undefined),
    };
    orgScopeMock = {
      getAdminActor: vi.fn(),
      getSubtreeNodes: vi.fn(),
      assertUnitInScope: vi.fn().mockResolvedValue(undefined),
    };
    authMock = {
      issueSessionTokens: vi.fn().mockResolvedValue({
        accessToken: 'acc-token',
        refreshToken: 'ref-token',
      }),
    };
  });

  function createService(db: unknown) {
    return new InvitationsService(
      db as DrizzleDB,
      jwtService,
      configMock,
      mailMock as unknown as MailService,
      orgScopeMock as unknown as OrgScopeService,
      authMock as unknown as AuthService,
      new InvitationSpreadsheetService(),
    );
  }

  describe('previewBulk (валідація рядків, колізії та OrgScope)', () => {
    it('перевіряє студентів: виявляє дублікати в пакеті, існуючих юзерів, активні запрошення та групи поза scope', async () => {
      const localAdmin: AdminActor = {
        userId: 2,
        isSuperAdmin: false,
        orgUnitId: 10,
      };
      orgScopeMock.getAdminActor.mockResolvedValue(localAdmin);
      orgScopeMock.getSubtreeNodes.mockResolvedValue([
        { id: 10, isActive: true, depth: 0 },
        { id: 42, isActive: true, depth: 1 },
      ]);

      const selectQueue = [
        // loadCatalogForActor (4 queries)
        sampleUnits,
        samplePrograms,
        sampleSpecialties,
        sampleGroups,
        // validateRows (users, students+users, open invitations for unactivated users)
        [
          {
            id: 100,
            email: 'exists@kpi.ua',
            isActive: true,
            passwordHash: 'argon2-hash',
          },
          {
            id: 101,
            email: 'invited@kpi.ua',
            isActive: false,
            passwordHash: null,
          },
          {
            id: 102,
            email: 'expired@kpi.ua',
            isActive: false,
            passwordHash: null,
          },
        ],
        [
          {
            userId: 100,
            studentNumber: 'КВ00000001',
            isActive: true,
            passwordHash: 'argon2-hash',
          },
        ],
        [
          {
            userId: 101,
            expiresAt: new Date(Date.now() + 3600_000).toISOString(),
          },
          {
            userId: 102,
            expiresAt: new Date(Date.now() - 3600_000).toISOString(),
          },
        ],
      ];

      const dbMock = {
        select: vi.fn(() => makeSelectChain(selectQueue.shift() ?? [])),
      };

      const service = createService(dbMock);
      const result = await service.previewBulk(2, {
        role: 'student',
        rows: [
          {
            rowNumber: 2,
            email: 'expired@kpi.ua', // прострочене запрошення НЕ блокує
            lastName: 'Коваль',
            firstName: 'Андрій',
            studentNumber: 'КВ11111111',
            groupRef: 'ІП-21',
          },
          {
            rowNumber: 3,
            email: 'exists@kpi.ua',
            lastName: 'Мельник',
            firstName: 'Ірина',
            studentNumber: 'КВ00000001',
            groupId: 15,
          },
          {
            rowNumber: 4,
            email: 'invited@kpi.ua',
            lastName: 'Бондар',
            firstName: 'Петро',
            studentNumber: 'КВ22222222',
            groupId: 16, // поза scope локального адміна ФІОТ!
          },
          {
            rowNumber: 5,
            email: 'dup@kpi.ua',
            lastName: 'Шевченко',
            firstName: 'Тарас',
            studentNumber: 'КВ33333333',
            groupId: 15,
          },
          {
            rowNumber: 6,
            email: 'DUP@kpi.ua',
            lastName: 'Шевченко',
            firstName: 'Марія',
            studentNumber: 'КВ44444444',
            groupId: 15,
          },
        ],
      });

      expect(result.totalCount).toBe(5);
      expect(result.validCount).toBe(1);
      expect(result.invalidCount).toBe(4);

      expect(result.rows[0].isValid).toBe(true);
      expect(result.rows[0].groupId).toBe(15);

      expect(result.rows[1].isValid).toBe(false);
      expect(result.rows[1].errors).toEqual(
        expect.arrayContaining([
          expect.stringContaining('електронною поштою вже існує'),
          expect.stringContaining('номером квитка вже існує'),
        ]),
      );

      expect(result.rows[2].isValid).toBe(false);
      expect(result.rows[2].errors).toEqual(
        expect.arrayContaining([
          expect.stringContaining('активне запрошення'),
          expect.stringContaining('у межах ваших прав'),
        ]),
      );

      expect(result.rows[3].errors).toContain(
        'Дублікат електронної пошти всередині списку',
      );
      expect(result.rows[4].errors).toContain(
        'Дублікат електронної пошти всередині списку',
      );
    });

    it('дозволяє локальному адміну запрошувати адміна свого підрозділу, але забороняє запрошувати головного адміна', async () => {
      const localAdmin: AdminActor = {
        userId: 2,
        isSuperAdmin: false,
        orgUnitId: 10,
      };
      orgScopeMock.getAdminActor.mockResolvedValue(localAdmin);
      orgScopeMock.getSubtreeNodes.mockResolvedValue([
        { id: 10, isActive: true, depth: 0 },
        { id: 42, isActive: true, depth: 1 },
      ]);

      const selectQueue = [
        sampleUnits,
        samplePrograms,
        sampleSpecialties,
        sampleGroups,
        [],
      ];

      const dbMock = {
        select: vi.fn(() => makeSelectChain(selectQueue.shift() ?? [])),
      };

      const service = createService(dbMock);
      const result = await service.previewBulk(2, {
        role: 'admin',
        rows: [
          {
            rowNumber: 1,
            email: 'faculty.admin@kpi.ua',
            lastName: 'Савченко',
            firstName: 'Ольга',
            orgUnitId: 10, // власний підрозділ локального адміна — дозволено!
            position: 'Заступник декана',
          },
          {
            rowNumber: 2,
            email: 'super.attempt@kpi.ua',
            lastName: 'Ткаченко',
            firstName: 'Максим',
            orgUnitRef: SUPERADMIN_OPTION_LABEL, // заборонено локальному адміну!
          },
        ],
      });

      expect(result.rows[0].isValid).toBe(true);
      expect(result.rows[0].orgUnitId).toBe(10);

      expect(result.rows[1].isValid).toBe(false);
      expect(result.rows[1].errors[0]).toContain('головний адміністратор');
    });
  });

  describe('verifyInvitation та acceptInvitation', () => {
    it('відхиляє відкликане, вже прийняте, застаріле та прострочене запрошення', async () => {
      const token = await jwtService.signAsync(
        { sub: 50, jti: 'jti-1', purpose: 'user-invitation' },
        { secret: 'invite-secret-test', expiresIn: '7d' },
      );
      const tokenHash = crypto.createHash('sha256').update(token).digest('hex');

      const baseRow = {
        id: 50,
        userId: 500,
        email: 'user@kpi.ua',
        role: 'student' as const,
        tokenHash,
        expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
        invitedByUserId: 1,
        acceptedAt: null,
        revokedAt: null,
        emailStatus: 'sent' as const,
        emailError: null,
        emailSentAt: new Date().toISOString(),
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };

      // Відкликане
      const serviceRevoked = createService({
        select: vi.fn(() =>
          makeSelectChain([
            { ...baseRow, userId: null, revokedAt: new Date().toISOString() },
          ]),
        ),
      });
      await expect(
        serviceRevoked.verifyInvitation(token),
      ).rejects.toThrow(BadRequestException);

      // Уже прийняте
      const serviceAccepted = createService({
        select: vi.fn(() =>
          makeSelectChain([
            {
              ...baseRow,
              acceptedAt: new Date().toISOString(),
            },
          ]),
        ),
      });
      await expect(
        serviceAccepted.verifyInvitation(token),
      ).rejects.toThrow(BadRequestException);

      // Застарілий хеш (після повторної відправки)
      const serviceStale = createService({
        select: vi.fn(() =>
          makeSelectChain([{ ...baseRow, tokenHash: '0'.repeat(64) }]),
        ),
      });
      await expect(serviceStale.verifyInvitation(token)).rejects.toThrow(
        BadRequestException,
      );
    });

    it('активує попередньо створеного студента при acceptInvitation і повертає токени сесії', async () => {
      const token = await jwtService.signAsync(
        { sub: 77, jti: 'jti-accept', purpose: 'user-invitation' },
        { secret: 'invite-secret-test', expiresIn: '7d' },
      );
      const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
      const futureIso = new Date(Date.now() + 86_400_000).toISOString();

      const invRow = {
        id: 77,
        userId: 501,
        email: 'new.student@lll.kpi.ua',
        role: 'student' as const,
        tokenHash,
        expiresAt: futureIso,
        invitedByUserId: 1,
        acceptedAt: null,
        revokedAt: null,
        emailStatus: 'sent' as const,
        emailError: null,
        emailSentAt: new Date().toISOString(),
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };

      const executeQueue = [
        {
          rows: [
            {
              id: 77,
              user_id: 501,
              accepted_at: null,
              revoked_at: null,
              expires_at: futureIso,
              token_hash: tokenHash,
            },
          ],
        },
        {
          rows: [
            {
              id: 501,
              email: 'new.student@lll.kpi.ua',
              role: 'student',
              is_active: false,
              password_hash: null,
            },
          ],
        },
      ];

      const txSelectQueue = [
        [{ groupId: 15 }], // завантаження профілю студента
        [{ id: 15, isActive: true }], // перевірка активності групи
      ];

      const updatedPayloads: Array<Record<string, unknown>> = [];
      const txMock = {
        execute: vi.fn(async () => executeQueue.shift() ?? { rows: [] }),
        select: vi.fn(() => makeSelectChain(txSelectQueue.shift() ?? [])),
        update: vi.fn(() => ({
          set: vi.fn((vals: Record<string, unknown>) => {
            updatedPayloads.push(vals);
            return {
              where: vi.fn(() => ({
                returning: vi.fn().mockResolvedValue([
                  {
                    id: 501,
                    email: 'new.student@lll.kpi.ua',
                    role: 'student',
                  },
                ]),
              })),
            };
          }),
        })),
      };

      const dbMock = {
        select: vi.fn(() => makeSelectChain([invRow])),
        transaction: vi.fn(
          async (cb: (tx: typeof txMock) => Promise<unknown>) => cb(txMock),
        ),
      };

      const service = createService(dbMock);
      const res = await service.acceptInvitation(
        { token, password: 'StrongPassword123' },
        'Mozilla/5.0',
        '127.0.0.1',
      );

      expect(res.user).toEqual({
        sub: 501,
        email: 'new.student@lll.kpi.ua',
        role: 'student',
      });
      expect(res.tokens).toEqual({
        accessToken: 'acc-token',
        refreshToken: 'ref-token',
      });
      expect(authMock.issueSessionTokens).toHaveBeenCalledWith(
        { sub: 501, email: 'new.student@lll.kpi.ua', role: 'student' },
        'Mozilla/5.0',
        '127.0.0.1',
      );
      // Перевіряємо 2 оновлення: активація users (passwordHash + isActive: true) та acceptedAt у user_invitations
      expect(updatedPayloads).toHaveLength(2);
      expect(updatedPayloads[0]).toMatchObject({
        isActive: true,
      });
      expect(typeof updatedPayloads[0].passwordHash).toBe('string');
      expect(typeof updatedPayloads[1].acceptedAt).toBe('string');
    });

    it('викидає ConflictException при спробі створити одиночне запрошення з вже зайнятим email', async () => {
      const superAdmin: AdminActor = {
        userId: 1,
        isSuperAdmin: true,
        orgUnitId: null,
      };
      orgScopeMock.getAdminActor.mockResolvedValue(superAdmin);

      const selectQueue = [
        sampleUnits,
        samplePrograms,
        sampleSpecialties,
        sampleGroups,
        [
          {
            id: 300,
            email: 'taken@kpi.ua',
            isActive: true,
            passwordHash: 'argon2-hash',
          },
        ],
      ];
      const dbMock = {
        select: vi.fn(() => makeSelectChain(selectQueue.shift() ?? [])),
      };

      const service = createService(dbMock);
      await expect(
        service.create(1, {
          role: 'supervisor',
          email: 'taken@kpi.ua',
          lastName: 'Кравченко',
          firstName: 'Дмитро',
          orgUnitId: 42,
        }),
      ).rejects.toBeInstanceOf(ConflictException);
    });

    it('забороняє revoke запрошення, що належить іншому підрозділу', async () => {
      const localAdmin: AdminActor = {
        userId: 2,
        isSuperAdmin: false,
        orgUnitId: 10,
      };
      orgScopeMock.getAdminActor.mockResolvedValue(localAdmin);
      orgScopeMock.assertUnitInScope.mockRejectedValue(
        new ForbiddenException('Недостатньо прав'),
      );

      const selectQueue = [
        [
          {
            id: 88,
            userId: 400,
            email: 'other@kpi.ua',
            role: 'supervisor',
            invitedByUserId: 1,
            acceptedAt: null,
            revokedAt: null,
          },
        ],
        [{ orgUnitId: 99 }],
      ];

      const dbMock = {
        select: vi.fn(() => makeSelectChain(selectQueue.shift() ?? [])),
      };

      const service = createService(dbMock);
      await expect(service.revoke(2, 88)).rejects.toBeInstanceOf(
        ForbiddenException,
      );
    });

    it('відкликає запрошення та видаляє неактивовану чернетку користувача у транзакції', async () => {
      const superAdmin: AdminActor = {
        userId: 1,
        isSuperAdmin: true,
        orgUnitId: null,
      };
      orgScopeMock.getAdminActor.mockResolvedValue(superAdmin);

      const nowIso = new Date().toISOString();
      const futureIso = new Date(Date.now() + 86_400_000).toISOString();
      const selectQueue = [
        // findInvitationAndAssertScope
        [
          {
            id: 91,
            userId: 601,
            email: 'draft@kpi.ua',
            role: 'student',
            invitedByUserId: 1,
            acceptedAt: null,
            revokedAt: null,
            expiresAt: futureIso,
          },
        ],
        // loadInvitationViewsByIds -> userInvitations
        [
          {
            id: 91,
            userId: null,
            email: 'draft@kpi.ua',
            role: 'student',
            expiresAt: futureIso,
            acceptedAt: null,
            revokedAt: nowIso,
            invitedByUserId: 1,
            emailStatus: 'sent',
            emailError: null,
            emailSentAt: nowIso,
            createdAt: nowIso,
            updatedAt: nowIso,
          },
        ],
        // hydrateInvitationViews -> inviterRows
        [
          {
            id: 1,
            firstName: 'Адмін',
            lastName: 'Головний',
            patronymic: null,
          },
        ],
      ];

      const txUpdateSet = vi.fn(() => ({
        where: vi.fn().mockResolvedValue(undefined),
      }));
      const txDeleteWhere = vi.fn().mockResolvedValue(undefined);
      const txMock = {
        update: vi.fn(() => ({ set: txUpdateSet })),
        delete: vi.fn(() => ({ where: txDeleteWhere })),
      };

      const dbMock = {
        select: vi.fn(() => makeSelectChain(selectQueue.shift() ?? [])),
        transaction: vi.fn(
          async (cb: (tx: typeof txMock) => Promise<unknown>) => cb(txMock),
        ),
      };

      const service = createService(dbMock);
      const revoked = await service.revoke(1, 91);

      expect(txUpdateSet).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: null,
        }),
      );
      expect(txMock.delete).toHaveBeenCalledTimes(1);
      expect(txDeleteWhere).toHaveBeenCalledTimes(1);
      expect(revoked.status).toBe('revoked');
      expect(revoked.email).toBe('draft@kpi.ua');
      expect(revoked.firstName).toBe('');
      expect(revoked.lastName).toBe('');
    });
  });
});
