import { NotFoundException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { ChatNotificationsService } from '../chats/chat-notifications.service.js';
import type { ChatRealtimeService } from '../chats/chat-realtime.service.js';
import type { AppConfigService } from '../config/app-config.service.js';
import type { DrizzleDB } from '../database/database.module.js';
import type { MailService } from '../mail/mail.service.js';
import {
  NotificationsService,
  SYSTEM_NOTIFICATION_DELIVERY_POLICY,
} from './notifications.service.js';

function createMocks() {
  const insertedRow = {
    id: 42,
    userId: 7,
    type: 'supervision_request_received' as const,
    title: 'Нова заявка на керівництво',
    body: 'Студент подав заявку.',
    actionUrl: '/campaigns/5',
    campaignId: 5,
    isRead: false,
    readAt: null,
    createdAt: '2026-04-01T10:00:00.000Z',
  };

  const insertReturning = vi.fn().mockResolvedValue([insertedRow]);
  const insertValues = vi.fn().mockReturnValue({ returning: insertReturning });
  const insert = vi.fn().mockReturnValue({ values: insertValues });

  const selectResults: unknown[][] = [];
  const select = vi.fn().mockImplementation(() => {
    const nextResult = selectResults.shift() ?? [];
    const chain = {
      from: vi.fn().mockReturnThis(),
      where: vi.fn().mockReturnThis(),
      orderBy: vi.fn().mockReturnThis(),
      limit: vi.fn().mockResolvedValue(nextResult),
      then: (resolve: (val: unknown) => void) => resolve(nextResult),
    };
    return chain;
  });

  const updateReturning = vi.fn().mockResolvedValue([]);
  const update = vi.fn().mockReturnValue({
    set: vi.fn().mockReturnValue({
      where: vi.fn().mockReturnValue({
        returning: updateReturning,
      }),
    }),
  });

  const db = {
    insert,
    select,
    update,
  } as unknown as DrizzleDB;

  const config = {
    get: vi.fn((key: string) => {
      if (key === 'FRONTEND_URL') return 'http://localhost:5173/';
      return undefined;
    }),
  } as unknown as AppConfigService;

  const sendSystemEventNotificationEmail = vi
    .fn()
    .mockResolvedValue(undefined);
  const mailService = {
    sendSystemEventNotificationEmail,
  } as unknown as MailService;

  const emitSystemNotification = vi.fn();
  const emitSystemNotificationRead = vi.fn();
  const realtime = {
    emitSystemNotification,
    emitSystemNotificationRead,
  } as unknown as ChatRealtimeService;

  const dispatchSystemEventPush = vi.fn().mockResolvedValue(undefined);
  const chatNotifications = {
    dispatchSystemEventPush,
  } as unknown as ChatNotificationsService;

  const service = new NotificationsService(
    db,
    config,
    mailService,
    realtime,
    chatNotifications,
  );

  return {
    service,
    insertedRow,
    insert,
    insertValues,
    insertReturning,
    selectResults,
    updateReturning,
    sendSystemEventNotificationEmail,
    emitSystemNotification,
    emitSystemNotificationRead,
    dispatchSystemEventPush,
  };
}

describe('NotificationsService', () => {
  it('має коректну багаторівневу політику доставки для всіх типів подій', () => {
    expect(
      SYSTEM_NOTIFICATION_DELIVERY_POLICY.supervision_request_received,
    ).toEqual({
      toast: true,
      push: true,
      email: true,
    });
    expect(
      SYSTEM_NOTIFICATION_DELIVERY_POLICY.campaign_student_override,
    ).toEqual({
      toast: true,
      push: true,
      email: false,
    });
    expect(
      SYSTEM_NOTIFICATION_DELIVERY_POLICY.supervision_request_withdrawn,
    ).toEqual({
      toast: false,
      push: false,
      email: false,
    });
    expect(
      SYSTEM_NOTIFICATION_DELIVERY_POLICY.campaign_supervisor_updated,
    ).toEqual({
      toast: false,
      push: false,
      email: false,
    });
    expect(
      SYSTEM_NOTIFICATION_DELIVERY_POLICY.campaign_status_changed,
    ).toEqual({
      toast: false,
      push: false,
      email: false,
    });
  });

  it('доставляє повне сповіщення (WS toast + Web Push + Email) для нової заявки', async () => {
    const mocks = createMocks();
    mocks.selectResults.push(
      [
        {
          email: 'supervisor@kpi.ua',
          firstName: 'Іван',
          lastName: 'Петренко',
          isActive: true,
        },
      ],
      [
        {
          userId: 7,
          systemEventsEmailEnabled: true,
          quietHoursEnabled: false,
          quietHoursStart: 22,
          quietHoursEnd: 8,
        },
      ],
    );

    const item = await mocks.service.createAndDispatch({
      userId: 7,
      type: 'supervision_request_received',
      title: 'Нова заявка на керівництво',
      body: 'Студент подав заявку.',
      actionUrl: '/campaigns/5',
      campaignId: 5,
    });

    expect(item?.id).toBe(42);
    expect(mocks.emitSystemNotification).toHaveBeenCalledWith(7, {
      notification: expect.objectContaining({ id: 42 }),
      showToast: true,
    });
    expect(mocks.dispatchSystemEventPush).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 7,
        url: '/campaigns/5',
      }),
    );
    expect(mocks.sendSystemEventNotificationEmail).toHaveBeenCalledWith(
      'supervisor@kpi.ua',
      expect.objectContaining({
        recipientName: 'Іван Петренко',
        actionLink: 'http://localhost:5173/campaigns/5',
      }),
    );
  });

  it('не надсилає toast, Web Push та Email для тихих подій (лише дзвіночок)', async () => {
    const mocks = createMocks();
    mocks.insertReturning.mockResolvedValueOnce([
      {
        ...mocks.insertedRow,
        type: 'supervision_request_withdrawn',
        title: 'Студент відкликав заявку',
      },
    ]);

    await mocks.service.createAndDispatch({
      userId: 7,
      type: 'supervision_request_withdrawn',
      title: 'Студент відкликав заявку',
      body: 'Студент відкликав активну заявку.',
      actionUrl: '/campaigns/5',
      campaignId: 5,
    });

    expect(mocks.emitSystemNotification).toHaveBeenCalledWith(7, {
      notification: expect.objectContaining({
        type: 'supervision_request_withdrawn',
      }),
      showToast: false,
    });
    expect(mocks.dispatchSystemEventPush).not.toHaveBeenCalled();
    expect(mocks.sendSystemEventNotificationEmail).not.toHaveBeenCalled();
  });

  it('створює масове тихе сповіщення про зміну етапу кампанії батчем (без toast, Push та Email) і ігнорує перехід у draft', async () => {
    const mocks = createMocks();

    await mocks.service.notifyCampaignStatusChanged({
      campaignId: 5,
      campaignName: 'ІСТ — Бакалаври 2025/2026',
      prevStatus: 'supervisor_selection',
      nextStatus: 'draft',
      recipientUserIds: [10, 11],
    });

    expect(mocks.insert).not.toHaveBeenCalled();
    expect(mocks.emitSystemNotification).not.toHaveBeenCalled();

    mocks.insertReturning.mockResolvedValueOnce([
      {
        ...mocks.insertedRow,
        id: 101,
        userId: 10,
        type: 'campaign_status_changed',
        title: 'Розпочато етап вибору керівника',
      },
      {
        ...mocks.insertedRow,
        id: 102,
        userId: 11,
        type: 'campaign_status_changed',
        title: 'Розпочато етап вибору керівника',
      },
    ]);

    await mocks.service.notifyCampaignStatusChanged({
      campaignId: 5,
      campaignName: 'ІСТ — Бакалаври 2025/2026',
      prevStatus: 'draft',
      nextStatus: 'supervisor_selection',
      recipientUserIds: [10, 11, 10],
    });

    expect(mocks.insert).toHaveBeenCalledTimes(1);
    expect(mocks.insertValues).toHaveBeenCalledWith([
      expect.objectContaining({
        userId: 10,
        type: 'campaign_status_changed',
        campaignId: 5,
        actionUrl: '/campaigns/5',
      }),
      expect.objectContaining({
        userId: 11,
        type: 'campaign_status_changed',
        campaignId: 5,
        actionUrl: '/campaigns/5',
      }),
    ]);
    expect(mocks.emitSystemNotification).toHaveBeenCalledTimes(2);
    expect(mocks.emitSystemNotification).toHaveBeenNthCalledWith(1, 10, {
      notification: expect.objectContaining({ id: 101 }),
      showToast: false,
    });
    expect(mocks.emitSystemNotification).toHaveBeenNthCalledWith(2, 11, {
      notification: expect.objectContaining({ id: 102 }),
      showToast: false,
    });
    expect(mocks.dispatchSystemEventPush).not.toHaveBeenCalled();
    expect(mocks.sendSystemEventNotificationEmail).not.toHaveBeenCalled();
  });

  it('не надсилає Email, якщо користувач вимкнув systemEventsEmailEnabled', async () => {
    const mocks = createMocks();
    mocks.selectResults.push(
      [
        {
          email: 'supervisor@kpi.ua',
          firstName: 'Іван',
          lastName: 'Петренко',
          isActive: true,
        },
      ],
      [
        {
          userId: 7,
          systemEventsEmailEnabled: false,
          quietHoursEnabled: false,
          quietHoursStart: 22,
          quietHoursEnd: 8,
        },
      ],
    );

    await mocks.service.createAndDispatch({
      userId: 7,
      type: 'supervision_request_accepted',
      title: 'Заявку прийнято',
      body: 'Керівник прийняв вашу заявку.',
      actionUrl: '/campaigns/5',
      campaignId: 5,
    });

    expect(mocks.dispatchSystemEventPush).toHaveBeenCalledTimes(1);
    expect(mocks.sendSystemEventNotificationEmail).not.toHaveBeenCalled();
  });

  it('викидає NotFoundException при спробі позначити чуже або неіснуюче сповіщення', async () => {
    const mocks = createMocks();
    mocks.selectResults.push([]);

    await expect(mocks.service.markAsRead(7, 999)).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('позначає всі сповіщення як прочитані та синхронізує лічильник через WS', async () => {
    const mocks = createMocks();
    mocks.updateReturning.mockResolvedValueOnce([{ id: 1 }, { id: 2 }]);

    const res = await mocks.service.markAllAsRead(7);

    expect(res).toEqual({ updatedCount: 2, unreadCount: 0 });
    expect(mocks.emitSystemNotificationRead).toHaveBeenCalledWith(7, {
      notificationId: null,
      unreadCount: 0,
    });
  });
});
