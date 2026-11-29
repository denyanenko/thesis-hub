import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DrizzleDB } from '../database/database.module.js';
import type { OrgScopeService } from '../org-units/org-scope.service.js';
import type { AdminActor } from '../org-units/org-units.types.js';
import { ReviewCriteriaService } from './review-criteria.service.js';

function createChain(result: unknown) {
  const promise = Promise.resolve(result);
  const chain: Record<string, unknown> = {
    from: vi.fn(() => chain),
    where: vi.fn(() => chain),
    orderBy: vi.fn(() => chain),
    groupBy: vi.fn(() => chain),
    limit: vi.fn(() => chain),
    set: vi.fn(() => chain),
    values: vi.fn(() => chain),
    returning: vi.fn(() => promise),
    then: promise.then.bind(promise),
    catch: promise.catch.bind(promise),
    finally: promise.finally.bind(promise),
  };
  return chain;
}

describe('ReviewCriteriaService', () => {
  let selectQueue: unknown[];
  let insertResult: unknown;
  let lastInsertedValues: Record<string, unknown> | null;
  let updateResult: unknown;
  let deleteCalls: number;
  let db: DrizzleDB;
  let scopeService: OrgScopeService;
  let service: ReviewCriteriaService;

  const superAdmin: AdminActor = {
    userId: 1,
    orgUnitId: null,
    isSuperAdmin: true,
    orgUnit: null,
  };

  const deptAdmin: AdminActor = {
    userId: 2,
    orgUnitId: 10,
    isSuperAdmin: false,
    orgUnit: {
      id: 10,
      name: 'Кафедра ІСТ',
      shortName: 'ІСТ',
      unitType: 'department',
    },
  };

  const baseCriterion = {
    id: 1,
    code: 'C5',
    name: 'Якість комунікації',
    description: 'Зрозумілість спілкування',
    direction: 'max' as const,
    sortOrder: 50,
    isActive: true,
    deactivatedAt: null,
    deactivationReason: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };

  beforeEach(() => {
    selectQueue = [];
    insertResult = [];
    lastInsertedValues = null;
    updateResult = [];
    deleteCalls = 0;

    db = {
      select: vi.fn(() => createChain(selectQueue.shift() ?? [])),
      insert: vi.fn(() => {
        const chain = createChain(insertResult);
        chain.values = vi.fn((vals: Record<string, unknown>) => {
          lastInsertedValues = vals;
          return chain;
        });
        return chain;
      }),
      update: vi.fn(() => createChain(updateResult)),
      delete: vi.fn(() => {
        deleteCalls += 1;
        return createChain(undefined);
      }),
    } as unknown as DrizzleDB;

    scopeService = {
      getAdminActor: vi.fn().mockResolvedValue(superAdmin),
      assertSuperAdmin: vi.fn((actor: AdminActor, msg?: string) => {
        if (!actor.isSuperAdmin) {
          throw new ForbiddenException(msg ?? 'Тільки супер-адміністратор');
        }
      }),
    } as unknown as OrgScopeService;

    service = new ReviewCriteriaService(db, scopeService);
  });

  it('returns active criteria with usage counts and management flags', async () => {
    selectQueue.push(
      [
        baseCriterion,
        { ...baseCriterion, id: 2, code: 'C6', isActive: false },
      ],
      [{ criterionId: 1, count: 4 }],
    );

    const res = await service.findAll(1, false);
    expect(res.criteria).toHaveLength(1);
    expect(res.criteria[0].scoresCount).toBe(4);
    expect(res.criteria[0].canManage).toBe(true);
    expect(res.criteria[0].canDelete).toBe(false);
  });

  it('blocks non-superadmin from creating a criterion', async () => {
    vi.mocked(scopeService.getAdminActor).mockResolvedValueOnce(deptAdmin);

    await expect(
      service.create(2, { name: 'Новий критерій' }),
    ).rejects.toThrow(ForbiddenException);
  });

  it('rejects reserved academic criterion codes C1-C4', async () => {
    await expect(
      service.create(1, { code: 'c1', name: 'Дублікат академічного коду' }),
    ).rejects.toThrow(BadRequestException);
  });

  it('auto-generates internal code when code is omitted', async () => {
    insertResult = [
      {
        ...baseCriterion,
        id: 12,
        code: 'CRIT_AABBCCDDEEFF',
        name: 'Підтримка підготовки до захисту',
      },
    ];

    const created = await service.create(1, {
      name: 'Підтримка підготовки до захисту',
      direction: 'max',
      sortOrder: 120,
    });

    expect(created.id).toBe(12);
    expect(created.canDelete).toBe(true);
    expect(created.scoresCount).toBe(0);
    expect(String(lastInsertedValues?.code)).toMatch(/^CRIT_[A-F0-9]{12}$/);
  });

  it('blocks deleting criterion that already has student scores', async () => {
    selectQueue.push([baseCriterion], [{ count: 3 }]);

    await expect(service.remove(1, 1)).rejects.toThrow(ConflictException);
    expect(deleteCalls).toBe(0);
  });

  it('deletes unused criterion cleanly', async () => {
    selectQueue.push([baseCriterion], [{ count: 0 }]);

    await service.remove(1, 1);
    expect(deleteCalls).toBe(1);
  });

  it('throws NotFoundException when deactivating unknown criterion', async () => {
    selectQueue.push([]);

    await expect(
      service.deactivate(1, 999, { reason: 'Застарів' }),
    ).rejects.toThrow(NotFoundException);
  });

  it('deactivates and activates criterion properly', async () => {
    selectQueue.push([baseCriterion], [{ count: 2 }]);
    updateResult = [
      {
        ...baseCriterion,
        isActive: false,
        deactivatedAt: '2026-05-01T00:00:00.000Z',
        deactivationReason: 'Архівовано',
      },
    ];

    const deactivated = await service.deactivate(1, 1, {
      reason: 'Архівовано',
    });
    expect(deactivated.isActive).toBe(false);
    expect(deactivated.deactivationReason).toBe('Архівовано');
  });
});
