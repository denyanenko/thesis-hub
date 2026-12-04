import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { DrizzleDB } from '../database/database.constants.js';
import type { OrgScopeService } from '../org-units/org-scope.service.js';
import { DeadlinesService } from './deadlines.service.js';

function createRecalcDbMock(params: {
  thesisRows: unknown[];
  campaignRows: unknown[];
  statDeadlines: unknown[];
  submissionRows: unknown[];
}) {
  const selectQueue = [
    params.thesisRows,
    params.campaignRows,
    params.statDeadlines,
    params.submissionRows,
  ];
  let selectIdx = 0;
  const updates: Array<{ set: Record<string, unknown> }> = [];

  const db = {
    select: vi.fn(() => ({
      from: vi.fn(() => ({
        where: vi.fn(() => {
          const res = selectQueue[selectIdx] ?? [];
          selectIdx += 1;
          return Promise.resolve(res);
        }),
      })),
    })),
    update: vi.fn(() => ({
      set: vi.fn((payload: Record<string, unknown>) => {
        updates.push({ set: payload });
        return {
          where: vi.fn(() => Promise.resolve([])),
        };
      }),
    })),
  };

  return { db: db as unknown as DrizzleDB, updates };
}

function createCalendarDbMock(selectQueue: unknown[][]) {
  let selectIdx = 0;
  const nextResult = () => {
    const res = selectQueue[selectIdx] ?? [];
    selectIdx += 1;
    return res;
  };

  const makeChain = () => {
    const result = nextResult();
    const promise = Promise.resolve(result);
    const chain: Record<string, unknown> = {
      from: vi.fn(() => chain),
      where: vi.fn(() => chain),
      innerJoin: vi.fn(() => chain),
      leftJoin: vi.fn(() => chain),
      orderBy: vi.fn(() => chain),
      limit: vi.fn(() => chain),
      then: promise.then.bind(promise),
      catch: promise.catch.bind(promise),
    };
    return chain;
  };

  return {
    select: vi.fn(() => makeChain()),
  } as unknown as DrizzleDB;
}

describe('DeadlinesService', () => {
  const scopeService = {
    getAdminActor: vi.fn(),
    assertUnitInScope: vi.fn(),
    getSubtreeNodes: vi.fn(),
  } as unknown as OrgScopeService;

  it('rejects createDeadline when dueAt is earlier than startAt', async () => {
    const db = {} as DrizzleDB;
    const service = new DeadlinesService(db, scopeService);

    await expect(
      service.createDeadline(5, 'student', {
        scope: 'personal',
        title: 'Підготувати розділ 1',
        startAt: '2026-12-20T10:00:00.000Z',
        dueAt: '2026-12-07T10:00:00.000Z',
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('forbids student from creating a campaign-wide deadline', async () => {
    const db = {} as DrizzleDB;
    const service = new DeadlinesService(db, scopeService);

    await expect(
      service.createDeadline(5, 'student', {
        scope: 'campaign',
        campaignId: 1,
        title: 'Нормоконтроль',
        dueAt: '2026-12-07T18:00:00.000Z',
      }),
    ).rejects.toThrow(ForbiddenException);
  });

  it('keeps all accessible campaigns in filter options when filtering calendar by campaignId', async () => {
    vi.mocked(scopeService.getAdminActor).mockResolvedValueOnce({
      userId: 1,
      orgUnitId: null,
      isSuperAdmin: true,
    });

    const db = createCalendarDbMock([
      // 1) thesisCampaigns
      [
        {
          id: 10,
          name: 'Кампанія кафедри ІПІ',
          orgUnitId: 101,
          status: 'in_progress',
          selectionStartsAt: '2026-10-01T00:00:00.000Z',
          selectionEndsAt: '2026-10-20T23:59:00.000Z',
          defenseStartsAt: null,
          defenseEndsAt: null,
        },
        {
          id: 20,
          name: 'Кампанія кафедри АСОІУ',
          orgUnitId: 102,
          status: 'in_progress',
          selectionStartsAt: '2026-10-01T00:00:00.000Z',
          selectionEndsAt: '2026-10-25T23:59:00.000Z',
          defenseStartsAt: null,
          defenseEndsAt: null,
        },
      ],
      // 2) campaignGroups (for loadVisibleCampaigns)
      [],
      // 3) theses for selected campaign
      [],
      // 4) campaignGroups joined with groups for selected campaign
      [],
      // 5) loadVisibleDeadlines
      [],
    ]);

    const service = new DeadlinesService(db, scopeService);
    const result = await service.getCalendar(1, 'admin', { campaignId: 10 });

    // Усі доступні кампанії залишаються у випадаючому списку фільтра
    expect(result.campaigns.map((c) => c.id)).toEqual([20, 10]);
    // Але події календаря відфільтровані лише за обраною кампанією
    expect(result.events.length).toBeGreaterThan(0);
    expect(result.events.every((ev) => ev.campaignId === 10)).toBe(true);
  });

  it('recalculates deadlinesMetPercent from selection_ends_at + on-time/late/overdue deadlines', async () => {
    const { db, updates } = createRecalcDbMock({
      thesisRows: [
        {
          id: 101,
          campaignId: 10,
          studentUserId: 5,
          supervisorUserId: 2,
          groupId: 1,
          assignedAt: '2026-10-01T10:00:00.000Z', // before selectionEndsAt => +1 met
          deadlinesMetPercent: null,
        },
      ],
      campaignRows: [
        {
          id: 10,
          status: 'in_progress',
          selectionEndsAt: '2026-10-10T23:59:00.000Z',
        },
      ],
      statDeadlines: [
        {
          id: 1,
          campaignId: 10,
          scope: 'campaign',
          groupId: null,
          supervisorUserId: null,
          thesisId: null,
          dueAt: '2026-11-01T18:00:00.000Z',
          countsForStats: true,
        },
        {
          id: 2,
          campaignId: 10,
          scope: 'supervisor_group',
          groupId: null,
          supervisorUserId: 2,
          thesisId: null,
          dueAt: '2026-11-10T18:00:00.000Z',
          countsForStats: true,
        },
        {
          id: 3,
          campaignId: 10,
          scope: 'thesis',
          groupId: null,
          supervisorUserId: null,
          thesisId: 101,
          dueAt: '2020-01-01T18:00:00.000Z', // overdue & no submission => evaluated, not met
          countsForStats: true,
        },
        {
          id: 4,
          campaignId: 10,
          scope: 'campaign',
          groupId: null,
          supervisorUserId: null,
          thesisId: null,
          dueAt: '2099-01-01T18:00:00.000Z', // far future, not submitted => ignored
          countsForStats: true,
        },
      ],
      submissionRows: [
        {
          id: 11,
          deadlineId: 1,
          userId: 5,
          status: 'completed',
          metDeadline: true, // +1 met
          submittedAt: '2026-10-30T10:00:00.000Z',
          completedAt: '2026-10-31T10:00:00.000Z',
        },
        {
          id: 12,
          deadlineId: 2,
          userId: 5,
          status: 'completed',
          metDeadline: false, // late => evaluated, not met
          submittedAt: '2026-11-12T10:00:00.000Z',
          completedAt: '2026-11-12T12:00:00.000Z',
        },
      ],
    });

    const service = new DeadlinesService(db, scopeService);
    await service.recalculateThesisDeadlinesStats([101]);

    // Evaluated = 4 (selection + d1 + d2 + d3 overdue), Met = 2 (selection + d1) => 50%
    expect(updates).toEqual([{ set: { deadlinesMetPercent: 50 } }]);
  });

  it('preserves historical deadlinesMetPercent for completed campaigns without deadlines', async () => {
    const { db, updates } = createRecalcDbMock({
      thesisRows: [
        {
          id: 201,
          campaignId: 20,
          studentUserId: 9,
          supervisorUserId: 3,
          groupId: 2,
          assignedAt: '2025-10-01T10:00:00.000Z',
          deadlinesMetPercent: 92,
        },
      ],
      campaignRows: [
        {
          id: 20,
          status: 'completed',
          selectionEndsAt: null,
        },
      ],
      statDeadlines: [],
      submissionRows: [],
    });

    const service = new DeadlinesService(db, scopeService);
    await service.recalculateThesisDeadlinesStats([201]);

    expect(updates).toHaveLength(0);
  });
});
