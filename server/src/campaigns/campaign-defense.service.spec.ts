import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
} from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ChatsService } from '../chats/chats.service.js';
import type { DrizzleDB } from '../database/database.module.js';
import type { NotificationsService } from '../notifications/notifications.service.js';
import { CampaignDefenseService } from './campaign-defense.service.js';
import type { CampaignsService } from './campaigns.service.js';
import type { CampaignWorkspaceResponse } from './campaigns.types.js';

function createSelectChain(result: unknown) {
  const promise = Promise.resolve(result);
  const chain: Record<string, unknown> = {
    from: vi.fn(() => chain),
    where: vi.fn(() => chain),
    limit: vi.fn(() => chain),
    then: promise.then.bind(promise),
    catch: promise.catch.bind(promise),
    finally: promise.finally.bind(promise),
  };
  return chain;
}

describe('CampaignDefenseService', () => {
  let selectQueue: unknown[];
  let txUpdates: unknown[];
  let dbUpdates: unknown[];
  let db: DrizzleDB;
  let campaignsService: CampaignsService;
  let chatsService: ChatsService;
  let notificationsService: NotificationsService;
  let service: CampaignDefenseService;

  const workspaceStub = {
    viewerRole: 'admin',
    campaign: { id: 10 },
  } as unknown as CampaignWorkspaceResponse;

  beforeEach(() => {
    selectQueue = [];
    txUpdates = [];
    dbUpdates = [];

    const tx = {
      update: vi.fn(() => ({
        set: vi.fn((vals: unknown) => {
          txUpdates.push(vals);
          return {
            where: vi.fn(() => Promise.resolve(undefined)),
          };
        }),
      })),
    };

    db = {
      select: vi.fn(() => createSelectChain(selectQueue.shift() ?? [])),
      update: vi.fn(() => ({
        set: vi.fn((vals: unknown) => {
          dbUpdates.push(vals);
          return {
            where: vi.fn(() => Promise.resolve(undefined)),
          };
        }),
      })),
      transaction: vi.fn(async (cb: (txArg: unknown) => Promise<unknown>) =>
        cb(tx),
      ),
    } as unknown as DrizzleDB;

    campaignsService = {
      assertAdminCanManageCampaign: vi
        .fn()
        .mockResolvedValue({ id: 10, status: 'defense' }),
      getWorkspace: vi.fn().mockResolvedValue(workspaceStub),
    } as unknown as CampaignsService;

    chatsService = {
      onThesisUpdated: vi.fn().mockResolvedValue(undefined),
    } as unknown as ChatsService;

    notificationsService = {
      notifyDefenseGraded: vi.fn().mockResolvedValue(undefined),
      notifyThesisStatusUpdated: vi.fn().mockResolvedValue(undefined),
      notifySupervisorReviewReminder: vi.fn().mockResolvedValue(undefined),
    } as unknown as NotificationsService;

    service = new CampaignDefenseService(
      db,
      campaignsService,
      chatsService,
      notificationsService,
    );
  });

  describe('batchUpdateDefenseResults', () => {
    it('updates defense grades in a transaction, syncs chats, and notifies student and supervisor', async () => {
      selectQueue.push(
        [
          {
            id: 77,
            campaignId: 10,
            studentUserId: 50,
            supervisorUserId: 101,
            status: 'ready_for_defense',
            defenseGrade: null,
            defendedAt: null,
            titleUk: 'Система підтримки вибору наукового керівника',
          },
        ],
        [], // thesisReviewSubmissions -> not reviewed yet
      );

      const res = await service.batchUpdateDefenseResults(1, 10, {
        items: [
          {
            thesisId: 77,
            status: 'defended',
            defenseGrade: 95,
            defendedAt: '2026-06-15T12:00:00.000Z',
          },
        ],
      });

      expect(res).toBe(workspaceStub);
      expect(txUpdates).toEqual([
        {
          status: 'defended',
          defenseGrade: 95,
          defendedAt: '2026-06-15T12:00:00.000Z',
        },
      ]);
      expect(chatsService.onThesisUpdated).toHaveBeenCalledWith({
        campaignId: 10,
        studentUserId: 50,
        prevSupervisorUserId: 101,
        nextSupervisorUserId: 101,
        nextStatus: 'defended',
        actorUserId: 1,
      });
      expect(notificationsService.notifyDefenseGraded).toHaveBeenCalledWith({
        campaignId: 10,
        studentUserId: 50,
        supervisorUserId: 101,
        defenseGrade: 95,
        isUpdate: false,
        hasSubmittedReview: false,
      });
      expect(
        notificationsService.notifyThesisStatusUpdated,
      ).not.toHaveBeenCalled();
    });

    it('clears grade and defendedAt when status changes from defended to failed', async () => {
      selectQueue.push([
        {
          id: 77,
          campaignId: 10,
          studentUserId: 50,
          supervisorUserId: 101,
          status: 'defended',
          defenseGrade: 90,
          defendedAt: '2026-06-15T12:00:00.000Z',
          titleUk: 'Тема роботи',
        },
      ]);

      await service.batchUpdateDefenseResults(1, 10, {
        items: [{ thesisId: 77, status: 'failed' }],
      });

      expect(txUpdates).toEqual([
        {
          status: 'failed',
          defenseGrade: null,
          defendedAt: null,
        },
      ]);
      expect(notificationsService.notifyDefenseGraded).not.toHaveBeenCalled();
      expect(
        notificationsService.notifyThesisStatusUpdated,
      ).toHaveBeenCalledWith({
        campaignId: 10,
        studentUserId: 50,
        prevStatus: 'defended',
        nextStatus: 'failed',
        titleChanged: false,
        nextTitleUk: 'Тема роботи',
      });
    });

    it('rejects grading in completed or draft campaigns', async () => {
      vi.mocked(
        campaignsService.assertAdminCanManageCampaign,
      ).mockResolvedValueOnce({ id: 10, status: 'completed' } as never);

      await expect(
        service.batchUpdateDefenseResults(1, 10, {
          items: [{ thesisId: 77, status: 'defended', defenseGrade: 95 }],
        }),
      ).rejects.toThrow(ConflictException);

      vi.mocked(
        campaignsService.assertAdminCanManageCampaign,
      ).mockResolvedValueOnce({ id: 10, status: 'draft' } as never);

      await expect(
        service.batchUpdateDefenseResults(1, 10, {
          items: [{ thesisId: 77, status: 'defended', defenseGrade: 95 }],
        }),
      ).rejects.toThrow(ConflictException);
    });

    it('rejects duplicate thesisId or grade for non-defended status', async () => {
      await expect(
        service.batchUpdateDefenseResults(1, 10, {
          items: [
            { thesisId: 77, status: 'defended', defenseGrade: 90 },
            { thesisId: 77, status: 'defended', defenseGrade: 95 },
          ],
        }),
      ).rejects.toThrow(BadRequestException);

      await expect(
        service.batchUpdateDefenseResults(1, 10, {
          items: [
            { thesisId: 77, status: 'ready_for_defense', defenseGrade: 88 },
          ],
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('rejects withdrawn theses', async () => {
      selectQueue.push([
        {
          id: 77,
          campaignId: 10,
          studentUserId: 50,
          supervisorUserId: 101,
          status: 'withdrawn',
          defenseGrade: null,
          defendedAt: null,
          titleUk: null,
        },
      ]);

      await expect(
        service.batchUpdateDefenseResults(1, 10, {
          items: [{ thesisId: 77, status: 'defended', defenseGrade: 90 }],
        }),
      ).rejects.toThrow(ConflictException);
    });
  });

  describe('setSupervisorDefenseReadiness', () => {
    it('allows supervisor to toggle ready_for_defense during defense phase and notifies student', async () => {
      selectQueue.push(
        [{ id: 10, status: 'defense' }],
        [
          {
            id: 77,
            campaignId: 10,
            studentUserId: 50,
            supervisorUserId: 101,
            status: 'in_progress',
            titleUk: 'Тема роботи',
          },
        ],
      );

      await service.setSupervisorDefenseReadiness(101, 10, 77, {
        readyForDefense: true,
      });

      expect(dbUpdates).toEqual([{ status: 'ready_for_defense' }]);
      expect(
        notificationsService.notifyThesisStatusUpdated,
      ).toHaveBeenCalledWith({
        campaignId: 10,
        studentUserId: 50,
        prevStatus: 'in_progress',
        nextStatus: 'ready_for_defense',
        titleChanged: false,
        nextTitleUk: 'Тема роботи',
      });
    });

    it('rejects non-owner supervisor, final statuses, and wrong campaign phase', async () => {
      selectQueue.push(
        [{ id: 10, status: 'defense' }],
        [
          {
            id: 77,
            campaignId: 10,
            studentUserId: 50,
            supervisorUserId: 999,
            status: 'in_progress',
            titleUk: null,
          },
        ],
      );

      await expect(
        service.setSupervisorDefenseReadiness(101, 10, 77, {
          readyForDefense: true,
        }),
      ).rejects.toThrow(ForbiddenException);

      selectQueue.push(
        [{ id: 10, status: 'defense' }],
        [
          {
            id: 77,
            campaignId: 10,
            studentUserId: 50,
            supervisorUserId: 101,
            status: 'defended',
            titleUk: null,
          },
        ],
      );

      await expect(
        service.setSupervisorDefenseReadiness(101, 10, 77, {
          readyForDefense: false,
        }),
      ).rejects.toThrow(ConflictException);

      selectQueue.push([{ id: 10, status: 'completed' }]);

      await expect(
        service.setSupervisorDefenseReadiness(101, 10, 77, {
          readyForDefense: true,
        }),
      ).rejects.toThrow(ConflictException);
    });
  });

  describe('sendSupervisorReviewReminders', () => {
    it('sends reminders only to graded students who have not yet submitted a review', async () => {
      selectQueue.push(
        [], // no recent cooldown notification
        [
          { id: 77, studentUserId: 50 },
          { id: 78, studentUserId: 51 },
        ],
        [{ thesisId: 77 }], // thesis 77 already submitted
      );

      const res = await service.sendSupervisorReviewReminders(1, 10);

      expect(res.sentCount).toBe(1);
      expect(
        notificationsService.notifySupervisorReviewReminder,
      ).toHaveBeenCalledWith({
        campaignId: 10,
        studentUserIds: [51],
      });
    });

    it('enforces 12-hour cooldown between reminder broadcasts', async () => {
      selectQueue.push([{ id: 999 }]);

      await expect(
        service.sendSupervisorReviewReminders(1, 10),
      ).rejects.toThrow(ConflictException);
    });

    it('returns sentCount 0 when all graded students already submitted reviews', async () => {
      selectQueue.push(
        [],
        [{ id: 77, studentUserId: 50 }],
        [{ thesisId: 77 }],
      );

      const res = await service.sendSupervisorReviewReminders(1, 10);
      expect(res.sentCount).toBe(0);
      expect(
        notificationsService.notifySupervisorReviewReminder,
      ).not.toHaveBeenCalled();
    });
  });
});
