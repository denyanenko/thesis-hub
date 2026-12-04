import { BadRequestException, ConflictException } from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DrizzleDB } from '../database/database.module.js';
import { CampaignAnalyticsService } from './campaign-analytics.service.js';
import type { CampaignsService } from './campaigns.service.js';
import type { CampaignWorkspaceResponse } from './campaigns.types.js';

function createChain(result: unknown) {
  const promise = Promise.resolve(result);
  const chain: Record<string, unknown> = {
    from: vi.fn(() => chain),
    innerJoin: vi.fn(() => chain),
    where: vi.fn(() => chain),
    groupBy: vi.fn(() => chain),
    orderBy: vi.fn(() => chain),
    limit: vi.fn(() => chain),
    values: vi.fn(() => chain),
    onConflictDoUpdate: vi.fn(() => chain),
    returning: vi.fn(() => promise),
    then: promise.then.bind(promise),
    catch: promise.catch.bind(promise),
    finally: promise.finally.bind(promise),
  };
  return chain;
}

describe('CampaignAnalyticsService', () => {
  let selectQueue: unknown[];
  let txInserts: unknown[];
  let upsertResult: unknown;
  let db: DrizzleDB;
  let campaignsService: CampaignsService;
  let service: CampaignAnalyticsService;

  const baseWorkspace = {
    viewerRole: 'student',
    uiMode: 'student_selection',
    campaign: { id: 10 },
    supervisors: [
      {
        userId: 101,
        accountStatus: 'active',
        isParticipating: true,
        publicationsCount: 25,
        priorSupervisedCount: 10,
      },
      {
        userId: 102,
        accountStatus: 'active',
        isParticipating: true,
        publicationsCount: 5,
        priorSupervisedCount: 0,
      },
    ],
    myThesis: {
      id: 77,
      status: 'defended',
      defenseGrade: 95,
      supervisor: { userId: 101 },
    },
  } as unknown as CampaignWorkspaceResponse;

  beforeEach(() => {
    selectQueue = [];
    txInserts = [];
    upsertResult = [];

    const tx = {
      insert: vi.fn(() => {
        const idx = txInserts.length;
        const chain: Record<string, unknown> = {
          values: vi.fn((vals: unknown) => {
            txInserts.push(vals);
            return chain;
          }),
          returning: vi.fn(() => Promise.resolve([{ id: 500 + idx }])),
          then: (resolve: (v: unknown) => void) => resolve(undefined),
        };
        return chain;
      }),
    };

    db = {
      select: vi.fn(() => createChain(selectQueue.shift() ?? [])),
      insert: vi.fn(() => createChain(upsertResult)),
      transaction: vi.fn(async (cb: (txArg: unknown) => Promise<unknown>) =>
        cb(tx),
      ),
    } as unknown as DrizzleDB;

    campaignsService = {
      getWorkspace: vi.fn().mockResolvedValue(baseWorkspace),
    } as unknown as CampaignsService;

    service = new CampaignAnalyticsService(db, campaignsService);
  });

  it('aggregates C1-C4, dynamic review criteria, and overallReviewScore via SQL GROUP BY with null for missing data', async () => {
    selectQueue.push(
      [
        {
          id: 1,
          code: 'C5',
          name: 'Якість комунікації',
          description: null,
          direction: 'max',
          sortOrder: 50,
        },
        {
          id: 2,
          code: 'C6',
          name: 'Чіткість вимог',
          description: null,
          direction: 'max',
          sortOrder: 60,
        },
      ],
      [
        {
          supervisorUserId: 101,
          defendedCount: 2,
          avgDefenseGrade: 90,
          avgDeadlinesMetPercent: 90,
        },
      ],
      [{ supervisorUserId: 101, reviewsCount: 2 }],
      [
        { supervisorUserId: 101, criterionId: 1, avgScore: 4.5, ratingsCount: 2 },
        { supervisorUserId: 101, criterionId: 2, avgScore: 4, ratingsCount: 1 },
      ],
    );

    const res = await service.getCampaignAnalytics(10, 50, 'student');
    expect(res.criteria).toHaveLength(6);

    const sup101 = res.supervisors.find((s) => s.userId === 101);
    expect(sup101?.historicalDefendedCount).toBe(2);
    expect(sup101?.reviewsCount).toBe(2);
    // (4.5 * 2 + 4 * 1) / 3 = 13 / 3 = 4.33
    expect(sup101?.overallReviewScore).toBe(4.33);
    expect(sup101?.metrics).toEqual({
      C1: 25,
      C2: 12,
      C3: 90,
      C4: 90,
      review_1: 4.5,
      review_2: 4,
    });

    const sup102 = res.supervisors.find((s) => s.userId === 102);
    expect(sup102?.reviewsCount).toBe(0);
    expect(sup102?.overallReviewScore).toBeNull();
    expect(sup102?.metrics).toEqual({
      C1: 5,
      C2: 0,
      C3: null,
      C4: null,
      review_1: null,
      review_2: null,
    });
  });

  it('submits anonymous review in two decoupled tables without linking student/thesis to scores', async () => {
    selectQueue.push(
      [{ id: 1 }, { id: 2 }],
      [], // not submitted yet
    );

    await service.submitMyThesisReview(10, 50, {
      scores: [
        { criterionId: 1, score: 5 },
        { criterionId: 2, score: 4 },
      ],
      comment: 'Чудова підтримка!',
    });

    expect(txInserts).toHaveLength(3);
    expect(txInserts[0]).toEqual({ thesisId: 77 });
    expect(txInserts[1]).toEqual({
      supervisorUserId: 101,
      comment: 'Чудова підтримка!',
    });
    expect(txInserts[2]).toEqual([
      { reviewId: 501, criterionId: 1, score: 5 },
      { reviewId: 501, criterionId: 2, score: 4 },
    ]);
  });

  it('rejects duplicate anonymous review submission', async () => {
    selectQueue.push([{ id: 1 }], [{ thesisId: 77 }]);

    await expect(
      service.submitMyThesisReview(10, 50, {
        scores: [{ criterionId: 1, score: 5 }],
      }),
    ).rejects.toThrow(ConflictException);
  });

  it('rejects review when thesis is not defended', async () => {
    vi.mocked(campaignsService.getWorkspace).mockResolvedValueOnce({
      ...baseWorkspace,
      myThesis: {
        id: 77,
        status: 'in_progress',
        defenseGrade: null,
        supervisor: { userId: 101 },
      },
    } as unknown as CampaignWorkspaceResponse);

    await expect(
      service.submitMyThesisReview(10, 50, {
        scores: [{ criterionId: 1, score: 5 }],
      }),
    ).rejects.toThrow(ConflictException);
  });

  it('rejects review when thesis is defended but defenseGrade is not set yet', async () => {
    vi.mocked(campaignsService.getWorkspace).mockResolvedValueOnce({
      ...baseWorkspace,
      myThesis: {
        id: 77,
        status: 'defended',
        defenseGrade: null,
        supervisor: { userId: 101 },
      },
    } as unknown as CampaignWorkspaceResponse);

    await expect(
      service.submitMyThesisReview(10, 50, {
        scores: [{ criterionId: 1, score: 5 }],
      }),
    ).rejects.toThrow(ConflictException);
  });

  it('rejects review when not all active criteria are scored', async () => {
    selectQueue.push([{ id: 1 }, { id: 2 }]);

    await expect(
      service.submitMyThesisReview(10, 50, {
        scores: [{ criterionId: 1, score: 5 }],
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('rejects oversized selection session state', async () => {
    await expect(
      service.saveSelectionSession(10, 50, {
        state: { huge: 'x'.repeat(70_000) },
      }),
    ).rejects.toThrow(BadRequestException);
  });
});
