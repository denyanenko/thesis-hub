import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
} from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { DrizzleDB } from '../database/database.module.js';
import type { OrgScopeService } from '../org-units/org-scope.service.js';
import {
  ChatNotificationsService,
  isWithinQuietHours,
  shouldSendDigestEmail,
} from './chat-notifications.service.js';
import { ChatRealtimeService } from './chat-realtime.service.js';
import { ChatsService } from './chats.service.js';

function createQueryChain<T>(result: T) {
  const promise = Promise.resolve(result);
  const chain = Object.assign(promise, {
    from: vi.fn(),
    innerJoin: vi.fn(),
    leftJoin: vi.fn(),
    where: vi.fn(),
    orderBy: vi.fn(),
    groupBy: vi.fn(),
    limit: vi.fn(),
    returning: vi.fn(),
    values: vi.fn(),
    set: vi.fn(),
    onConflictDoNothing: vi.fn(),
    onConflictDoUpdate: vi.fn(),
  });
  chain.from.mockReturnValue(chain);
  chain.innerJoin.mockReturnValue(chain);
  chain.leftJoin.mockReturnValue(chain);
  chain.where.mockReturnValue(chain);
  chain.orderBy.mockReturnValue(chain);
  chain.groupBy.mockReturnValue(chain);
  chain.limit.mockReturnValue(chain);
  chain.returning.mockReturnValue(chain);
  chain.values.mockReturnValue(chain);
  chain.set.mockReturnValue(chain);
  chain.onConflictDoNothing.mockReturnValue(chain);
  chain.onConflictDoUpdate.mockReturnValue(chain);
  return chain;
}

describe('isWithinQuietHours', () => {
  it('returns false when disabled or start equals end', () => {
    expect(isWithinQuietHours(23, false, 22, 8)).toBe(false);
    expect(isWithinQuietHours(10, true, 10, 10)).toBe(false);
  });

  it('handles same-day spans (e.g. 9 -> 17)', () => {
    expect(isWithinQuietHours(8, true, 9, 17)).toBe(false);
    expect(isWithinQuietHours(9, true, 9, 17)).toBe(true);
    expect(isWithinQuietHours(16, true, 9, 17)).toBe(true);
    expect(isWithinQuietHours(17, true, 9, 17)).toBe(false);
  });

  it('handles overnight spans (e.g. 22 -> 8)', () => {
    expect(isWithinQuietHours(21, true, 22, 8)).toBe(false);
    expect(isWithinQuietHours(22, true, 22, 8)).toBe(true);
    expect(isWithinQuietHours(0, true, 22, 8)).toBe(true);
    expect(isWithinQuietHours(7, true, 22, 8)).toBe(true);
    expect(isWithinQuietHours(8, true, 22, 8)).toBe(false);
    expect(isWithinQuietHours(14, true, 22, 8)).toBe(false);
  });
});

describe('shouldSendDigestEmail', () => {
  const HOUR = 3_600_000;

  it('does NOT send digest immediately when a fresh message arrives after an old digest', () => {
    const nowMs = Date.UTC(2026, 4, 10, 12, 0, 0);
    expect(
      shouldSendDigestEmail({
        nowMs,
        oldestUnreadMs: nowMs - 15_000, // прийшло 15 секунд тому
        lastContactMs: nowMs - 24 * HOUR, // попередній дайджест був учора
        digestIntervalMs: 12 * HOUR,
      }),
    ).toBe(false);
  });

  it('does NOT send digest when message is old enough, but last contact was recent', () => {
    const nowMs = Date.UTC(2026, 4, 10, 12, 0, 0);
    expect(
      shouldSendDigestEmail({
        nowMs,
        oldestUnreadMs: nowMs - 14 * HOUR,
        lastContactMs: nowMs - 2 * HOUR,
        digestIntervalMs: 12 * HOUR,
      }),
    ).toBe(false);
  });

  it('sends digest once interval passed since both oldest unread and last contact', () => {
    const nowMs = Date.UTC(2026, 4, 10, 12, 0, 0);
    expect(
      shouldSendDigestEmail({
        nowMs,
        oldestUnreadMs: nowMs - 12 * HOUR,
        lastContactMs: nowMs - 24 * HOUR,
        digestIntervalMs: 12 * HOUR,
      }),
    ).toBe(true);

    expect(
      shouldSendDigestEmail({
        nowMs,
        oldestUnreadMs: nowMs - 13 * HOUR,
        lastContactMs: 0,
        digestIntervalMs: 12 * HOUR,
      }),
    ).toBe(true);
  });

  it('returns false when oldestUnreadMs is not finite', () => {
    expect(
      shouldSendDigestEmail({
        nowMs: Date.now(),
        oldestUnreadMs: Number.POSITIVE_INFINITY,
        lastContactMs: 0,
        digestIntervalMs: 12 * HOUR,
      }),
    ).toBe(false);
  });
});

describe('ChatRealtimeService', () => {
  it('tracks multi-tab presence, transitions, and focused room accurately', () => {
    const realtime = new ChatRealtimeService();

    expect(realtime.isUserOnline(10)).toBe(false);
    expect(realtime.isUserFocusingRoom(10, 5)).toBe(false);

    expect(realtime.registerSocket(10, 's1')).toBe(true);
    expect(realtime.registerSocket(10, 's2')).toBe(false);
    expect(realtime.isUserOnline(10)).toBe(true);

    realtime.setFocusedRoom('s1', 5);
    expect(realtime.isUserFocusingRoom(10, 5)).toBe(true);
    expect(realtime.isUserFocusingRoom(10, 6)).toBe(false);

    // Закриття другої вкладки не скидає фокус першої й не переводить у офлайн
    expect(realtime.unregisterSocket(10, 's2')).toBe(false);
    expect(realtime.isUserOnline(10)).toBe(true);
    expect(realtime.isUserFocusingRoom(10, 5)).toBe(true);

    // Закриття першої вкладки переводить користувача в офлайн
    expect(realtime.unregisterSocket(10, 's1')).toBe(true);
    expect(realtime.isUserOnline(10)).toBe(false);
    expect(realtime.isUserFocusingRoom(10, 5)).toBe(false);
  });
});

describe('ChatsService', () => {
  function createService(selectResults: unknown[]) {
    let selectIdx = 0;
    const db = {
      select: vi.fn(() => {
        const res = selectResults[selectIdx] ?? [];
        selectIdx += 1;
        return createQueryChain(res);
      }),
      insert: vi.fn(() => createQueryChain([])),
      update: vi.fn(() => createQueryChain([])),
      delete: vi.fn(() => createQueryChain([])),
      execute: vi.fn(() => Promise.resolve({ rows: [] })),
    } as unknown as DrizzleDB;

    const scopeService = {
      getAdminActor: vi.fn(),
    } as unknown as OrgScopeService;

    const realtime = new ChatRealtimeService();
    const notifications = {
      dispatchNewMessagePush: vi.fn(() => Promise.resolve()),
    } as unknown as ChatNotificationsService;

    const service = new ChatsService(db, scopeService, realtime, notifications);
    return { service, db, scopeService, realtime, notifications };
  }

  it('rejects non-participants from reading room messages', async () => {
    const { service } = createService([[]]);

    await expect(service.getMessages(42, 99, {})).rejects.toThrow(
      ForbiddenException,
    );
  });

  it('blocks admin from starting a direct chat with themselves', async () => {
    const { service } = createService([]);

    await expect(
      service.openOrCreateAdminDirectChat(7, { targetUserId: 7 }),
    ).rejects.toThrow(BadRequestException);
  });

  it('resolves local admin contacts: same unit, subordinate subtree, and nearest upper admin', async () => {
    // Структура: 1 (Університет, без адміна) -> 2 (Факультет, адмін #100) -> 3 (Кафедра А, поточний адмін #200)
    // Інша гілка: 1 -> 4 (Інший факультет, адмін #400) -> 5 (Кафедра Б, студент #500)
    const orgUnitsRows = [
      { id: 1, parentId: null, name: 'КПІ', shortName: 'КПІ', isActive: true },
      { id: 2, parentId: 1, name: 'ФІОТ', shortName: 'ФІОТ', isActive: true },
      { id: 3, parentId: 2, name: 'ІСТ', shortName: 'ІСТ', isActive: true },
      { id: 4, parentId: 1, name: 'ФПМ', shortName: 'ФПМ', isActive: true },
      { id: 5, parentId: 4, name: 'ПМ', shortName: 'ПМ', isActive: true },
    ];

    const upperCandidateAdmins = [
      { userId: 100, orgUnitId: 2 },
      { userId: 1, orgUnitId: null },
    ];

    const candidateUsersRows = [
      {
        id: 100,
        email: 'dean@kpi.ua',
        firstName: 'Олена',
        lastName: 'Деканенко',
        patronymic: null,
        role: 'admin',
        isActive: true,
        groupName: null,
        studentDeptId: null,
        supervisorOrgUnitId: null,
        supervisorPosition: null,
        supervisorDegree: null,
        adminOrgUnitId: 2,
        adminPosition: 'Адмін ФІОТ',
      },
      {
        id: 201,
        email: 'sup@kpi.ua',
        firstName: 'Іван',
        lastName: 'Керівник',
        patronymic: null,
        role: 'supervisor',
        isActive: true,
        groupName: null,
        studentDeptId: null,
        supervisorOrgUnitId: 3,
        supervisorPosition: 'Доцент',
        supervisorDegree: 'к.т.н.',
        adminOrgUnitId: null,
        adminPosition: null,
      },
      {
        id: 202,
        email: 'stud@kpi.ua',
        firstName: 'Петро',
        lastName: 'Студент',
        patronymic: null,
        role: 'student',
        isActive: true,
        groupName: 'ІС-21',
        studentDeptId: 3,
        supervisorOrgUnitId: null,
        supervisorPosition: null,
        supervisorDegree: null,
        adminOrgUnitId: null,
        adminPosition: null,
      },
      {
        id: 400,
        email: 'other-admin@kpi.ua',
        firstName: 'Сергій',
        lastName: 'Чужий',
        patronymic: null,
        role: 'admin',
        isActive: true,
        groupName: null,
        studentDeptId: null,
        supervisorOrgUnitId: null,
        supervisorPosition: null,
        supervisorDegree: null,
        adminOrgUnitId: 4,
        adminPosition: 'Адмін ФПМ',
      },
      {
        id: 1,
        email: 'super@kpi.ua',
        firstName: 'Головний',
        lastName: 'Адмін',
        patronymic: null,
        role: 'admin',
        isActive: true,
        groupName: null,
        studentDeptId: null,
        supervisorOrgUnitId: null,
        supervisorPosition: null,
        supervisorDegree: null,
        adminOrgUnitId: null,
        adminPosition: 'Суперадмін',
      },
    ];

    // select #0: allUnits, select #1: upperCandidateAdmins, select #2: candidateUsers, select #3: existingRooms
    const { service, scopeService } = createService([
      orgUnitsRows,
      upperCandidateAdmins,
      candidateUsersRows,
      [],
    ]);
    vi.spyOn(scopeService, 'getAdminActor').mockResolvedValue({
      userId: 200,
      orgUnitId: 3,
      isSuperAdmin: false,
      orgUnitName: 'ІСТ',
      orgUnitShortName: 'ІСТ',
      orgUnitType: 'department',
    });

    const res = await service.listAdminContacts(200);
    const ids = res.contacts.map((c) => c.id);

    // Має бачити адміна на рівень вище (#100) + керівника (#201) і студента (#202) своєї кафедри
    expect(ids).toEqual([100, 201, 202]);
    expect(res.contacts[0].relation).toBe('upper_admin');
    expect(res.contacts[1].relation).toBe('same_unit');
    expect(res.contacts[2].relation).toBe('same_unit');
    // Не бачить адміна чужого факультету (#400) та не перестрибує через #100 до суперадміна (#1)
    expect(ids).not.toContain(400);
    expect(ids).not.toContain(1);
  });

  it('falls back to superadmin as upper_admin when parent units have no active admins', async () => {
    const orgUnitsRows = [
      { id: 1, parentId: null, name: 'КПІ', shortName: 'КПІ', isActive: true },
      { id: 2, parentId: 1, name: 'ФІОТ', shortName: 'ФІОТ', isActive: true },
      { id: 3, parentId: 2, name: 'ІСТ', shortName: 'ІСТ', isActive: true },
    ];
    const upperCandidateAdmins = [{ userId: 1, orgUnitId: null }];
    const candidateUsersRows = [
      {
        id: 1,
        email: 'super@kpi.ua',
        firstName: 'Головний',
        lastName: 'Адмін',
        patronymic: null,
        role: 'admin',
        isActive: true,
        groupName: null,
        studentDeptId: null,
        supervisorOrgUnitId: null,
        supervisorPosition: null,
        supervisorDegree: null,
        adminOrgUnitId: null,
        adminPosition: 'Суперадмін',
      },
    ];

    const { service, scopeService } = createService([
      orgUnitsRows,
      upperCandidateAdmins,
      candidateUsersRows,
      [],
    ]);
    vi.spyOn(scopeService, 'getAdminActor').mockResolvedValue({
      userId: 200,
      orgUnitId: 3,
      isSuperAdmin: false,
      orgUnitName: 'ІСТ',
      orgUnitShortName: 'ІСТ',
      orgUnitType: 'department',
    });

    const res = await service.listAdminContacts(200);
    expect(res.contacts).toHaveLength(1);
    expect(res.contacts[0].id).toBe(1);
    expect(res.contacts[0].relation).toBe('upper_admin');
  });

  it('rejects opening admin direct chat with out-of-scope user via single-target check', async () => {
    const orgUnitsRows = [
      { id: 1, parentId: null, name: 'КПІ', shortName: 'КПІ', isActive: true },
      { id: 2, parentId: 1, name: 'ФІОТ', shortName: 'ФІОТ', isActive: true },
      { id: 3, parentId: 2, name: 'ІСТ', shortName: 'ІСТ', isActive: true },
      { id: 4, parentId: 1, name: 'ФПМ', shortName: 'ФПМ', isActive: true },
    ];
    // select #0: allUnits, select #1: target user (#400 from ФПМ), select #2: upperCandidateAdmins
    // Примітка: target query і resolveAdminChatScope стартують у Promise.all паралельно
    const { service, scopeService } = createService([
      orgUnitsRows,
      [
        {
          id: 400,
          role: 'admin',
          studentDeptId: null,
          supervisorOrgUnitId: null,
          adminOrgUnitId: 4,
        },
      ],
      [{ userId: 100, orgUnitId: 2 }],
    ]);
    vi.spyOn(scopeService, 'getAdminActor').mockResolvedValue({
      userId: 200,
      orgUnitId: 3,
      isSuperAdmin: false,
      orgUnitName: 'ІСТ',
      orgUnitShortName: 'ІСТ',
      orgUnitType: 'department',
    });

    await expect(
      service.openOrCreateAdminDirectChat(200, { targetUserId: 400 }),
    ).rejects.toThrow(ForbiddenException);
  });

  it('switches supervision_direct chat to read-only when request is no longer pending and no thesis exists', async () => {
    const room = {
      id: 55,
      roomType: 'supervision_direct',
      title: null,
      campaignId: 10,
      supervisorUserId: 20,
      studentUserId: 30,
      directUserLowId: null,
      directUserHighId: null,
      createdByUserId: 20,
      lastMessageAt: null,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    };
    const participant = {
      roomId: 55,
      userId: 30,
      lastReadMessageId: 0,
      lastReadAt: null,
      isMuted: false,
      lastEmailNotifiedMessageId: 0,
      lastEmailNotifiedAt: null,
      joinedAt: '2026-01-01T00:00:00.000Z',
    };

    // select #0: assertParticipantWithActiveFlag (room + participant + senderIsActive)
    // evaluateRoomsWritability: #1 campaigns, #2 peer active, #3 theses (empty), #4 pendingRequests (empty)
    const { service } = createService([
      [{ room, participant, senderIsActive: true }],
      [{ id: 10, status: 'supervisor_selection' }],
      [{ id: 20, isActive: true }],
      [],
      [],
    ]);

    await expect(
      service.sendMessage(30, 55, { content: 'Добрий день!' }),
    ).rejects.toThrow(ConflictException);
  });

  it('forbids creating a new chat for a rejected supervision request', async () => {
    // select #0: supervision request row (rejected), select #1: existing room (none)
    const { service } = createService([
      [
        {
          id: 77,
          campaignId: 10,
          studentUserId: 30,
          supervisorUserId: 20,
          status: 'rejected',
          campaignStatus: 'supervisor_selection',
        },
      ],
      [],
    ]);

    await expect(
      service.openOrCreateSupervisionRequestChat(20, 77),
    ).rejects.toThrow(ConflictException);
  });
});
