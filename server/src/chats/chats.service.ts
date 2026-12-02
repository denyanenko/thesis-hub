import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  and,
  asc,
  desc,
  eq,
  gt,
  ilike,
  inArray,
  isNull,
  lt,
  ne,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';
import { DRIZZLE, type DrizzleDB } from '../database/database.module.js';
import {
  admins,
  campaignSupervisors,
  chatMessages,
  chatParticipants,
  chatRooms,
  educationalPrograms,
  groups,
  orgUnits,
  students,
  supervisionRequests,
  supervisors,
  theses,
  thesisCampaigns,
  users,
} from '../database/schema.js';
import { OrgScopeService } from '../org-units/org-scope.service.js';
import { getPgErrorCode } from '../org-units/org-units.types.js';
import type { UserRole } from '../users/users.types.js';
import { ChatNotificationsService } from './chat-notifications.service.js';
import { ChatRealtimeService } from './chat-realtime.service.js';
import type {
  AdminChatContactItem,
  AdminChatContactRelation,
  AdminChatContactsResponse,
  ChatContextKind,
  ChatMessageItem,
  ChatMessagesPageResponse,
  ChatRoomDetailResponse,
  ChatRoomListItem,
  ChatRoomsListResponse,
  ChatUnreadSummaryResponse,
  ChatUserSummary,
} from './chats.types.js';
import type {
  CreateAdminDirectChatDto,
  CreateSupervisorGroupChatDto,
  ListMessagesQueryDto,
  SendMessageDto,
} from './dto/chats.dto.js';

type RoomRow = typeof chatRooms.$inferSelect;
type ParticipantRow = typeof chatParticipants.$inferSelect;

interface RoomWritability {
  contextKind: ChatContextKind;
  canSend: boolean;
  readOnlyReason: string | null;
}

interface OrgUnitCompact {
  id: number;
  parentId: number | null;
  name: string;
  shortName: string | null;
  isActive: boolean;
}

interface JoinedUserRow {
  id: number;
  email: string;
  firstName: string;
  lastName: string;
  patronymic: string | null;
  role: UserRole;
  isActive: boolean;
  groupName: string | null;
  studentDeptId: number | null;
  supervisorOrgUnitId: number | null;
  supervisorPosition: string | null;
  supervisorDegree: string | null;
  adminOrgUnitId: number | null;
  adminPosition: string | null;
}

interface HydratedUserInfo extends ChatUserSummary {
  email: string;
  orgUnitId: number | null;
  orgUnitName: string | null;
  isSuperAdmin: boolean;
}

interface AdminChatScope {
  isSuperAdmin: boolean;
  myUnitId: number | null;
  subtreeIds: number[];
  subtreeIdSet: Set<number>;
  upperAdminIds: number[];
  upperAdminIdSet: Set<number>;
  allUnits: OrgUnitCompact[];
  unitsById: Map<number, OrgUnitCompact>;
}

const DEFAULT_MESSAGES_LIMIT = 40;
const ADMIN_CONTACTS_LIMIT = 150;

function compareUk(a: string, b: string): number {
  return a.localeCompare(b, 'uk', { numeric: true, sensitivity: 'base' });
}

function formatFullName(user: {
  firstName: string;
  lastName: string;
  patronymic?: string | null;
}): string {
  return [user.lastName, user.firstName, user.patronymic]
    .filter(Boolean)
    .join(' ');
}

function formatShortName(user: {
  firstName: string;
  lastName: string;
}): string {
  return [user.firstName, user.lastName].filter(Boolean).join(' ');
}

function escapeLikePattern(value: string): string {
  return value
    .replaceAll('\\', '\\\\')
    .replaceAll('%', '\\%')
    .replaceAll('_', '\\_');
}

function resolveUserOrgUnitId(row: {
  role: UserRole;
  studentDeptId: number | null;
  supervisorOrgUnitId: number | null;
  adminOrgUnitId: number | null;
}): number | null {
  if (row.role === 'student') return row.studentDeptId;
  if (row.role === 'supervisor') return row.supervisorOrgUnitId;
  return row.adminOrgUnitId;
}

function hydrateJoinedUserRow(
  row: JoinedUserRow,
  unitsById: Map<number, { name: string; shortName: string | null }>,
): HydratedUserInfo {
  const unitId = resolveUserOrgUnitId(row);
  const unit = unitId !== null ? unitsById.get(unitId) : undefined;
  const unitLabel = unit ? unit.shortName?.trim() || unit.name : null;

  let subtitle: string | null = null;
  if (row.role === 'student') {
    subtitle = [
      row.groupName ? `Група ${row.groupName}` : 'Студент',
      unitLabel,
    ]
      .filter(Boolean)
      .join(' · ');
  } else if (row.role === 'supervisor') {
    subtitle =
      [row.supervisorPosition ?? row.supervisorDegree, unitLabel]
        .filter(Boolean)
        .join(' · ') || 'Науковий керівник';
  } else {
    const isSuperAdmin = row.adminOrgUnitId === null;
    subtitle = isSuperAdmin
      ? row.adminPosition
        ? `Головний адмін · ${row.adminPosition}`
        : 'Головний адміністратор'
      : [row.adminPosition ?? 'Адміністратор', unitLabel]
          .filter(Boolean)
          .join(' · ');
  }

  return {
    id: row.id,
    email: row.email,
    firstName: row.firstName,
    lastName: row.lastName,
    patronymic: row.patronymic,
    role: row.role,
    isActive: row.isActive,
    subtitle,
    orgUnitId: unitId,
    orgUnitName: unit?.name ?? null,
    isSuperAdmin: row.role === 'admin' && row.adminOrgUnitId === null,
  };
}

function collectSubtreeIds(
  rootId: number,
  allUnits: OrgUnitCompact[],
): Set<number> {
  const childrenMap = new Map<number, number[]>();
  for (const unit of allUnits) {
    if (unit.parentId !== null) {
      const list = childrenMap.get(unit.parentId) ?? [];
      list.push(unit.id);
      childrenMap.set(unit.parentId, list);
    }
  }

  const visited = new Set<number>([rootId]);
  const queue = [rootId];
  while (queue.length > 0) {
    const current = queue.shift()!;
    const children = childrenMap.get(current) ?? [];
    for (const childId of children) {
      if (!visited.has(childId)) {
        visited.add(childId);
        queue.push(childId);
      }
    }
  }

  return visited;
}

@Injectable()
export class ChatsService {
  constructor(
    @Inject(DRIZZLE) private readonly db: DrizzleDB,
    private readonly scopeService: OrgScopeService,
    private readonly realtime: ChatRealtimeService,
    private readonly notifications: ChatNotificationsService,
  ) {}

  async getUnreadSummary(userId: number): Promise<ChatUnreadSummaryResponse> {
    const result = await this.db.execute<{ total_unread: string | number }>(sql`
      SELECT COUNT(*)::int AS total_unread
      FROM chat_participants cp
      INNER JOIN chat_messages cm
        ON cm.room_id = cp.room_id
       AND cm.id > cp.last_read_message_id
       AND cm.sender_user_id <> cp.user_id
       AND cm.deleted_at IS NULL
      WHERE cp.user_id = ${userId}
    `);

    const totalUnread = Number(result.rows[0]?.total_unread ?? 0);
    return { totalUnread };
  }

  async listRooms(userId: number): Promise<ChatRoomsListResponse> {
    const participations = await this.db
      .select({
        participant: chatParticipants,
        room: chatRooms,
      })
      .from(chatParticipants)
      .innerJoin(chatRooms, eq(chatParticipants.roomId, chatRooms.id))
      .where(eq(chatParticipants.userId, userId))
      .orderBy(
        sql`${chatRooms.lastMessageAt} DESC NULLS LAST`,
        desc(chatRooms.id),
      );

    if (participations.length === 0) {
      return { rooms: [], totalUnread: 0 };
    }

    const hydrated = await this.hydrateRoomListItems(
      userId,
      participations.map((row) => ({
        room: row.room,
        participant: row.participant,
      })),
    );

    const totalUnread = hydrated.reduce((sum, r) => sum + r.unreadCount, 0);
    return { rooms: hydrated, totalUnread };
  }

  async getRoomDetail(
    userId: number,
    roomId: number,
  ): Promise<ChatRoomDetailResponse> {
    const { room, participant } = await this.assertParticipant(userId, roomId);
    const [baseItem] = await this.hydrateRoomListItems(userId, [
      { room, participant },
    ]);

    const participantRows = await this.db
      .select({
        userId: chatParticipants.userId,
        joinedAt: chatParticipants.joinedAt,
      })
      .from(chatParticipants)
      .where(eq(chatParticipants.roomId, roomId));

    const userMap = await this.loadUserSummaries(
      participantRows.map((p) => p.userId),
    );

    const participants = participantRows
      .map((p) => {
        const info = userMap.get(p.userId);
        if (!info) return null;
        return {
          id: info.id,
          firstName: info.firstName,
          lastName: info.lastName,
          patronymic: info.patronymic,
          role: info.role,
          isActive: info.isActive,
          subtitle: info.subtitle,
          joinedAt: p.joinedAt,
          isOnline: this.realtime.isUserOnline(info.id),
        };
      })
      .filter((item): item is NonNullable<typeof item> => item !== null)
      .sort((a, b) => {
        // Керівник / адміни зверху, далі за прізвищем
        const roleRank = (r: UserRole) =>
          r === 'supervisor' ? 0 : r === 'admin' ? 1 : 2;
        const diff = roleRank(a.role) - roleRank(b.role);
        if (diff !== 0) return diff;
        return compareUk(formatFullName(a), formatFullName(b));
      });

    return {
      ...baseItem,
      participants,
    };
  }

  async getMessages(
    userId: number,
    roomId: number,
    query: ListMessagesQueryDto,
  ): Promise<ChatMessagesPageResponse> {
    const { participant } = await this.assertParticipant(userId, roomId);
    const limit = query.limit ?? DEFAULT_MESSAGES_LIMIT;
    const lastReadMessageId = participant.lastReadMessageId;

    let rawMessages: Array<typeof chatMessages.$inferSelect> = [];
    let hasOlder = false;
    let hasNewer = false;
    let firstUnreadMessageId: number | null = null;

    if (query.beforeId !== undefined) {
      const rows = await this.db
        .select()
        .from(chatMessages)
        .where(
          and(
            eq(chatMessages.roomId, roomId),
            lt(chatMessages.id, query.beforeId),
            isNull(chatMessages.deletedAt),
          ),
        )
        .orderBy(desc(chatMessages.id))
        .limit(limit + 1);

      hasOlder = rows.length > limit;
      rawMessages = (hasOlder ? rows.slice(0, limit) : rows).reverse();
      hasNewer = true;
    } else if (query.afterId !== undefined) {
      const rows = await this.db
        .select()
        .from(chatMessages)
        .where(
          and(
            eq(chatMessages.roomId, roomId),
            gt(chatMessages.id, query.afterId),
            isNull(chatMessages.deletedAt),
          ),
        )
        .orderBy(asc(chatMessages.id))
        .limit(limit + 1);

      hasNewer = rows.length > limit;
      rawMessages = hasNewer ? rows.slice(0, limit) : rows;
      hasOlder = true;
    } else if (query.aroundUnread) {
      // Перевіряємо, чи є взагалі непрочитані повідомлення від інших учасників
      const [firstUnreadRow] = await this.db
        .select({ id: chatMessages.id })
        .from(chatMessages)
        .where(
          and(
            eq(chatMessages.roomId, roomId),
            gt(chatMessages.id, lastReadMessageId),
            ne(chatMessages.senderUserId, userId),
            isNull(chatMessages.deletedAt),
          ),
        )
        .orderBy(asc(chatMessages.id))
        .limit(1);

      if (firstUnreadRow) {
        firstUnreadMessageId = firstUnreadRow.id;
        const olderCount = Math.max(8, Math.floor(limit / 3));
        const newerCount = Math.max(12, limit - olderCount);

        const [olderRows, newerRows] = await Promise.all([
          this.db
            .select()
            .from(chatMessages)
            .where(
              and(
                eq(chatMessages.roomId, roomId),
                lt(chatMessages.id, firstUnreadRow.id),
                isNull(chatMessages.deletedAt),
              ),
            )
            .orderBy(desc(chatMessages.id))
            .limit(olderCount + 1),
          this.db
            .select()
            .from(chatMessages)
            .where(
              and(
                eq(chatMessages.roomId, roomId),
                gt(chatMessages.id, firstUnreadRow.id - 1),
                isNull(chatMessages.deletedAt),
              ),
            )
            .orderBy(asc(chatMessages.id))
            .limit(newerCount + 1),
        ]);

        hasOlder = olderRows.length > olderCount;
        hasNewer = newerRows.length > newerCount;

        const slicedOlder = (
          hasOlder ? olderRows.slice(0, olderCount) : olderRows
        ).reverse();
        const slicedNewer = hasNewer
          ? newerRows.slice(0, newerCount)
          : newerRows;

        rawMessages = [...slicedOlder, ...slicedNewer];
      } else {
        const rows = await this.db
          .select()
          .from(chatMessages)
          .where(
            and(eq(chatMessages.roomId, roomId), isNull(chatMessages.deletedAt)),
          )
          .orderBy(desc(chatMessages.id))
          .limit(limit + 1);

        hasOlder = rows.length > limit;
        hasNewer = false;
        rawMessages = (hasOlder ? rows.slice(0, limit) : rows).reverse();
      }
    } else {
      const rows = await this.db
        .select()
        .from(chatMessages)
        .where(
          and(eq(chatMessages.roomId, roomId), isNull(chatMessages.deletedAt)),
        )
        .orderBy(desc(chatMessages.id))
        .limit(limit + 1);

      hasOlder = rows.length > limit;
      hasNewer = false;
      rawMessages = (hasOlder ? rows.slice(0, limit) : rows).reverse();
    }

    const senderIds = [...new Set(rawMessages.map((m) => m.senderUserId))];
    const userMap = await this.loadUserSummaries(senderIds);

    const messages: ChatMessageItem[] = rawMessages.map((m) => ({
      id: m.id,
      roomId: m.roomId,
      content: m.content,
      clientMessageId: m.clientMessageId,
      createdAt: m.createdAt,
      editedAt: m.editedAt,
      sender: this.toUserSummary(userMap.get(m.senderUserId), m.senderUserId),
    }));

    return {
      roomId,
      messages,
      hasOlder,
      hasNewer,
      lastReadMessageId,
      firstUnreadMessageId,
    };
  }

  async sendMessage(
    userId: number,
    roomId: number,
    dto: SendMessageDto,
  ): Promise<ChatMessageItem> {
    const content = dto.content.trim();
    if (!content) {
      throw new BadRequestException('Повідомлення не може бути порожнім');
    }

    // Об'єднана перевірка: участь у кімнаті + активність облікового запису відправника
    const { room, senderIsActive } = await this.assertParticipantWithActiveFlag(
      userId,
      roomId,
    );

    if (!senderIsActive) {
      throw new ForbiddenException('Ваш обліковий запис деактивовано');
    }

    const writability = await this.evaluateSingleRoomWritability(userId, room);
    if (!writability.canSend) {
      throw new ConflictException(
        writability.readOnlyReason ??
          'Надсилання повідомлень у цей чат наразі недоступне',
      );
    }

    // Ідемпотентність через унікальний частковий індекс client_message_id (без зайвого попереднього SELECT)
    let inserted: typeof chatMessages.$inferSelect;
    try {
      const [row] = await this.db
        .insert(chatMessages)
        .values({
          roomId,
          senderUserId: userId,
          content,
          clientMessageId: dto.clientMessageId ?? null,
        })
        .returning();
      inserted = row;
    } catch (err) {
      if (getPgErrorCode(err) === '23505' && dto.clientMessageId) {
        const [dup] = await this.db
          .select()
          .from(chatMessages)
          .where(
            and(
              eq(chatMessages.roomId, roomId),
              eq(chatMessages.senderUserId, userId),
              eq(chatMessages.clientMessageId, dto.clientMessageId),
            ),
          )
          .limit(1);
        if (dup) {
          const userMap = await this.loadUserSummaries([dup.senderUserId]);
          return {
            id: dup.id,
            roomId: dup.roomId,
            content: dup.content,
            clientMessageId: dup.clientMessageId,
            createdAt: dup.createdAt,
            editedAt: dup.editedAt,
            sender: this.toUserSummary(
              userMap.get(dup.senderUserId),
              dup.senderUserId,
            ),
          };
        }
      }
      throw err;
    }

    // Паралельно оновлюємо курсор прочитаного для відправника та завантажуємо учасників і назву кампанії
    const [, participantRows, campaignRow] = await Promise.all([
      this.db
        .update(chatParticipants)
        .set({
          lastReadMessageId: sql`GREATEST(${chatParticipants.lastReadMessageId}, ${inserted.id})`,
          lastReadAt: inserted.createdAt,
        })
        .where(
          and(
            eq(chatParticipants.roomId, roomId),
            eq(chatParticipants.userId, userId),
          ),
        ),
      this.db
        .select({
          userId: chatParticipants.userId,
          isMuted: chatParticipants.isMuted,
        })
        .from(chatParticipants)
        .where(eq(chatParticipants.roomId, roomId)),
      room.campaignId
        ? this.db
            .select({ name: thesisCampaigns.name })
            .from(thesisCampaigns)
            .where(eq(thesisCampaigns.id, room.campaignId))
            .limit(1)
        : Promise.resolve([]),
    ]);

    const userIdsToLoad = [...new Set(participantRows.map((p) => p.userId))];
    const userMap = await this.loadUserSummaries(userIdsToLoad);
    const senderSummary = this.toUserSummary(userMap.get(userId), userId);

    const messageItem: ChatMessageItem = {
      id: inserted.id,
      roomId: inserted.roomId,
      content: inserted.content,
      clientMessageId: inserted.clientMessageId,
      createdAt: inserted.createdAt,
      editedAt: inserted.editedAt,
      sender: senderSummary,
    };

    const campaignName = campaignRow[0]?.name ?? null;
    const resolveTitleFor = (recipientId: number): string => {
      if (room.roomType === 'supervisor_group') {
        return room.title || campaignName || 'Груповий чат керівника';
      }
      const peerId = this.getDirectPeerId(room, recipientId);
      const peerInfo = peerId ? userMap.get(peerId) : undefined;
      if (peerInfo) {
        const name = formatShortName(peerInfo);
        if (room.roomType === 'supervision_direct' && campaignName) {
          return `${name} · ${campaignName}`;
        }
        return name;
      }
      return room.title || `Чат №${room.id}`;
    };

    // Розсилаємо подію кожному учаснику з його персональним заголовком кімнати та прапорцем isMuted
    for (const participant of participantRows) {
      this.realtime.emitNewMessage([participant.userId], {
        roomId: room.id,
        roomTitle: resolveTitleFor(participant.userId),
        roomType: room.roomType,
        isMuted: participant.isMuted,
        message: messageItem,
      });
    }

    // Асинхронно відправляємо Web Push усім, хто зараз не в цьому чаті
    void this.notifications.dispatchNewMessagePush({
      roomId: room.id,
      roomTitleForUser: resolveTitleFor,
      senderUserId: userId,
      senderName: formatShortName(senderSummary),
      content: messageItem.content,
      recipientParticipants: participantRows,
    });

    return messageItem;
  }

  async markAsRead(
    userId: number,
    roomId: number,
    messageId: number,
  ): Promise<{ roomId: number; lastReadMessageId: number }> {
    await this.assertParticipant(userId, roomId);

    // Перевіряємо, що messageId справді належить цьому чату (захист від IDOR)
    const [targetMsg] = await this.db
      .select({ id: chatMessages.id })
      .from(chatMessages)
      .where(
        and(eq(chatMessages.id, messageId), eq(chatMessages.roomId, roomId)),
      )
      .limit(1);

    if (!targetMsg) {
      throw new NotFoundException('Повідомлення у цьому чаті не знайдено');
    }

    const [updated] = await this.db
      .update(chatParticipants)
      .set({
        lastReadMessageId: sql`GREATEST(${chatParticipants.lastReadMessageId}, ${messageId})`,
        lastReadAt: new Date().toISOString(),
      })
      .where(
        and(
          eq(chatParticipants.roomId, roomId),
          eq(chatParticipants.userId, userId),
        ),
      )
      .returning({
        lastReadMessageId: chatParticipants.lastReadMessageId,
      });

    const nextLastReadId = updated?.lastReadMessageId ?? messageId;

    this.realtime.emitReadSync(userId, {
      roomId,
      lastReadMessageId: nextLastReadId,
    });

    return { roomId, lastReadMessageId: nextLastReadId };
  }

  async toggleMute(
    userId: number,
    roomId: number,
    isMuted: boolean,
  ): Promise<{ roomId: number; isMuted: boolean }> {
    await this.assertParticipant(userId, roomId);

    await this.db
      .update(chatParticipants)
      .set({ isMuted })
      .where(
        and(
          eq(chatParticipants.roomId, roomId),
          eq(chatParticipants.userId, userId),
        ),
      );

    return { roomId, isMuted };
  }

  async broadcastTyping(
    userId: number,
    roomId: number,
    isTyping: boolean,
  ): Promise<void> {
    const [membership] = await this.db
      .select({ userId: chatParticipants.userId })
      .from(chatParticipants)
      .where(
        and(
          eq(chatParticipants.roomId, roomId),
          eq(chatParticipants.userId, userId),
        ),
      )
      .limit(1);

    if (!membership) return;

    const [participants, userRows] = await Promise.all([
      this.db
        .select({ userId: chatParticipants.userId })
        .from(chatParticipants)
        .where(eq(chatParticipants.roomId, roomId)),
      this.db
        .select({ firstName: users.firstName, lastName: users.lastName })
        .from(users)
        .where(eq(users.id, userId))
        .limit(1),
    ]);

    const otherUserIds = participants
      .map((p) => p.userId)
      .filter((id) => id !== userId);
    if (otherUserIds.length === 0) return;

    const userName = userRows[0]
      ? formatShortName(userRows[0])
      : 'Співрозмовник';

    this.realtime.emitTyping(otherUserIds, {
      roomId,
      userId,
      userName,
      isTyping,
    });
  }

  /**
   * Сповіщає лише онлайн-співрозмовників із прямих чатів про зміну статусу присутності користувача.
   */
  async broadcastPresence(userId: number, isOnline: boolean): Promise<void> {
    const directRooms = await this.db
      .select({
        roomType: chatRooms.roomType,
        supervisorUserId: chatRooms.supervisorUserId,
        studentUserId: chatRooms.studentUserId,
        directUserLowId: chatRooms.directUserLowId,
        directUserHighId: chatRooms.directUserHighId,
      })
      .from(chatRooms)
      .where(
        or(
          and(
            eq(chatRooms.roomType, 'supervision_direct'),
            or(
              eq(chatRooms.supervisorUserId, userId),
              eq(chatRooms.studentUserId, userId),
            ),
          ),
          and(
            eq(chatRooms.roomType, 'admin_direct'),
            or(
              eq(chatRooms.directUserLowId, userId),
              eq(chatRooms.directUserHighId, userId),
            ),
          ),
        ),
      );

    if (directRooms.length === 0) return;

    const onlinePeers = new Set<number>();
    for (const r of directRooms) {
      let peerId: number | null = null;
      if (r.roomType === 'supervision_direct') {
        peerId =
          r.supervisorUserId === userId ? r.studentUserId : r.supervisorUserId;
      } else if (r.roomType === 'admin_direct') {
        peerId =
          r.directUserLowId === userId ? r.directUserHighId : r.directUserLowId;
      }
      if (
        peerId !== null &&
        peerId !== userId &&
        this.realtime.isUserOnline(peerId)
      ) {
        onlinePeers.add(peerId);
      }
    }

    if (onlinePeers.size > 0) {
      this.realtime.emitPresence([...onlinePeers], { userId, isOnline });
    }
  }

  /**
   * Керівник ініціює чат зі студентом під час розгляду його активної (`pending`) заявки.
   * Студент сам викликати цей метод не може (контролюється @Roles('supervisor')).
   */
  async openOrCreateSupervisionRequestChat(
    supervisorUserId: number,
    requestId: number,
  ): Promise<ChatRoomDetailResponse> {
    const [requestRow] = await this.db
      .select({
        id: supervisionRequests.id,
        campaignId: supervisionRequests.campaignId,
        studentUserId: supervisionRequests.studentUserId,
        supervisorUserId: supervisionRequests.supervisorUserId,
        status: supervisionRequests.status,
        campaignStatus: thesisCampaigns.status,
      })
      .from(supervisionRequests)
      .innerJoin(
        thesisCampaigns,
        eq(supervisionRequests.campaignId, thesisCampaigns.id),
      )
      .where(
        and(
          eq(supervisionRequests.id, requestId),
          eq(supervisionRequests.supervisorUserId, supervisorUserId),
        ),
      )
      .limit(1);

    if (!requestRow || requestRow.status === 'queued') {
      throw new NotFoundException('Заявку на керівництво не знайдено');
    }

    // Якщо чат уже був створений раніше — повертаємо його навіть якщо заявка вже завершена
    const existingRoom = await this.findSupervisionDirectRoom(
      requestRow.campaignId,
      requestRow.supervisorUserId,
      requestRow.studentUserId,
    );

    if (existingRoom) {
      await this.ensureParticipants(existingRoom.id, [
        requestRow.supervisorUserId,
        requestRow.studentUserId,
      ]);
      return this.getRoomDetail(supervisorUserId, existingRoom.id);
    }

    if (requestRow.status !== 'pending' && requestRow.status !== 'accepted') {
      throw new ConflictException(
        'Розпочати новий чат за заявкою можна лише поки вона перебуває на розгляді',
      );
    }

    if (requestRow.campaignStatus === 'completed') {
      throw new ConflictException(
        'Неможливо створити новий чат у завершеній кампанії',
      );
    }

    const room = await this.ensureSupervisionDirectRoom(
      requestRow.campaignId,
      requestRow.supervisorUserId,
      requestRow.studentUserId,
      supervisorUserId,
    );

    return this.getRoomDetail(supervisorUserId, room.id);
  }

  /**
   * Керівник або студент відкриває існуючий чи створює чат за кваліфікаційною роботою.
   */
  async openOrCreateThesisChat(
    actorUserId: number,
    thesisId: number,
  ): Promise<ChatRoomDetailResponse> {
    const [thesisRow] = await this.db
      .select({
        id: theses.id,
        campaignId: theses.campaignId,
        studentUserId: theses.studentUserId,
        supervisorUserId: theses.supervisorUserId,
      })
      .from(theses)
      .where(eq(theses.id, thesisId))
      .limit(1);

    if (!thesisRow) {
      throw new NotFoundException('Кваліфікаційну роботу не знайдено');
    }

    if (
      thesisRow.supervisorUserId !== actorUserId &&
      thesisRow.studentUserId !== actorUserId
    ) {
      throw new ForbiddenException(
        'У вас немає доступу до чату цієї кваліфікаційної роботи',
      );
    }

    const room = await this.ensureSupervisionDirectRoom(
      thesisRow.campaignId,
      thesisRow.supervisorUserId,
      thesisRow.studentUserId,
      actorUserId,
    );

    return this.getRoomDetail(actorUserId, room.id);
  }

  /**
   * Керівник створює або відкриває єдиний груповий чат з усіма своїми підопічними
   * у межах конкретної кампанії.
   */
  async openOrCreateSupervisorGroupChat(
    supervisorUserId: number,
    campaignId: number,
    dto: CreateSupervisorGroupChatDto,
  ): Promise<ChatRoomDetailResponse> {
    const [campaign] = await this.db
      .select({
        id: thesisCampaigns.id,
        name: thesisCampaigns.name,
        academicYear: thesisCampaigns.academicYear,
        status: thesisCampaigns.status,
      })
      .from(thesisCampaigns)
      .where(eq(thesisCampaigns.id, campaignId))
      .limit(1);

    if (!campaign) {
      throw new NotFoundException('Кампанію кваліфікаційних робіт не знайдено');
    }

    // Перевіряємо, що керівник має хоча б одного активного підопічного або бере участь у кампанії
    const [activeTheses, supervisorSetting] = await Promise.all([
      this.db
        .select({ studentUserId: theses.studentUserId })
        .from(theses)
        .where(
          and(
            eq(theses.campaignId, campaignId),
            eq(theses.supervisorUserId, supervisorUserId),
            ne(theses.status, 'withdrawn'),
          ),
        ),
      this.db
        .select({ supervisorUserId: campaignSupervisors.supervisorUserId })
        .from(campaignSupervisors)
        .where(
          and(
            eq(campaignSupervisors.campaignId, campaignId),
            eq(campaignSupervisors.supervisorUserId, supervisorUserId),
          ),
        )
        .limit(1),
    ]);

    const existing = await this.findSupervisorGroupRoom(
      campaignId,
      supervisorUserId,
    );

    if (existing) {
      if (dto.title && dto.title !== existing.title) {
        await this.db
          .update(chatRooms)
          .set({ title: dto.title })
          .where(eq(chatRooms.id, existing.id));
      }
      await this.syncSupervisorGroupMembers(campaignId, supervisorUserId);
      return this.getRoomDetail(supervisorUserId, existing.id);
    }

    if (campaign.status === 'completed') {
      throw new ConflictException(
        'Неможливо створити груповий чат у завершеній кампанії',
      );
    }

    if (activeTheses.length === 0 && supervisorSetting.length === 0) {
      throw new ForbiddenException(
        'Ви не берете участі як керівник у цій кампанії',
      );
    }

    if (activeTheses.length === 0) {
      throw new ConflictException(
        'У вас ще немає закріплених підопічних у цій кампанії для створення групового чату',
      );
    }

    const title =
      dto.title?.trim() ||
      `Підопічні · ${campaign.name} (${campaign.academicYear})`;

    let room: RoomRow;
    try {
      const [inserted] = await this.db
        .insert(chatRooms)
        .values({
          roomType: 'supervisor_group',
          title,
          campaignId,
          supervisorUserId,
          studentUserId: null,
          directUserLowId: null,
          directUserHighId: null,
          createdByUserId: supervisorUserId,
        })
        .returning();
      room = inserted;
    } catch (err) {
      if (getPgErrorCode(err) === '23505') {
        const raced = await this.findSupervisorGroupRoom(
          campaignId,
          supervisorUserId,
        );
        if (!raced) throw err;
        room = raced;
      } else {
        throw err;
      }
    }

    const memberIds = [
      supervisorUserId,
      ...activeTheses.map((t) => t.studentUserId),
    ];
    await this.ensureParticipants(room.id, memberIds);

    this.realtime.emitRoomUpdated(memberIds, {
      roomId: room.id,
      reason: 'created',
    });

    return this.getRoomDetail(supervisorUserId, room.id);
  }

  /**
   * Список контактів, яким поточний адміністратор має право написати:
   * - головний адмін: будь-якому активному користувачу;
   * - локальний адмін: усім активним користувачам на своєму рівні і нижче
   *   + активним адмінам на рівень вище (найближчий батьківський підрозділ з адмінами або superadmin).
   *
   * Фільтрація за областю доступу, пошуковими токенами та обмеженням LIMIT виконуються у SQL.
   */
  async listAdminContacts(
    adminUserId: number,
    search?: string,
  ): Promise<AdminChatContactsResponse> {
    const scope = await this.resolveAdminChatScope(adminUserId);

    const whereConditions: SQL[] = [
      eq(users.isActive, true),
      ne(users.id, adminUserId),
    ];

    if (!scope.isSuperAdmin) {
      const scopeClauses: SQL[] = [];
      if (scope.subtreeIds.length > 0) {
        scopeClauses.push(
          inArray(educationalPrograms.orgUnitId, scope.subtreeIds),
          inArray(supervisors.orgUnitId, scope.subtreeIds),
          inArray(admins.orgUnitId, scope.subtreeIds),
        );
      }
      if (scope.upperAdminIds.length > 0) {
        scopeClauses.push(inArray(users.id, scope.upperAdminIds));
      }
      if (scopeClauses.length === 0) {
        return { contacts: [] };
      }
      whereConditions.push(or(...scopeClauses)!);
    }

    const normalizedSearch = search?.trim().toLowerCase() ?? '';
    const tokens = normalizedSearch
      ? normalizedSearch.split(/\s+/).filter(Boolean).slice(0, 5)
      : [];

    for (const token of tokens) {
      const pattern = `%${escapeLikePattern(token)}%`;
      const tokenClauses: SQL[] = [
        ilike(users.lastName, pattern),
        ilike(users.firstName, pattern),
        ilike(users.patronymic, pattern),
        ilike(users.email, pattern),
        ilike(groups.name, pattern),
        ilike(supervisors.position, pattern),
        ilike(supervisors.academicDegree, pattern),
        ilike(admins.position, pattern),
      ];

      const matchedUnitIds = scope.allUnits
        .filter(
          (u) =>
            u.name.toLowerCase().includes(token) ||
            (u.shortName?.toLowerCase().includes(token) ?? false),
        )
        .map((u) => u.id);

      if (matchedUnitIds.length > 0) {
        tokenClauses.push(
          inArray(educationalPrograms.orgUnitId, matchedUnitIds),
          inArray(supervisors.orgUnitId, matchedUnitIds),
          inArray(admins.orgUnitId, matchedUnitIds),
        );
      }

      whereConditions.push(or(...tokenClauses)!);
    }

    const relationOrderSql = scope.isSuperAdmin
      ? null
      : scope.upperAdminIds.length > 0
        ? sql<number>`CASE
            WHEN ${inArray(users.id, scope.upperAdminIds)} THEN 0
            WHEN COALESCE(${educationalPrograms.orgUnitId}, ${supervisors.orgUnitId}, ${admins.orgUnitId}) = ${scope.myUnitId} THEN 1
            ELSE 2
          END`
        : sql<number>`CASE
            WHEN COALESCE(${educationalPrograms.orgUnitId}, ${supervisors.orgUnitId}, ${admins.orgUnitId}) = ${scope.myUnitId} THEN 1
            ELSE 2
          END`;

    const contactsQuery = this.db
      .select({
        id: users.id,
        email: users.email,
        firstName: users.firstName,
        lastName: users.lastName,
        patronymic: users.patronymic,
        role: users.role,
        isActive: users.isActive,
        groupName: groups.name,
        studentDeptId: educationalPrograms.orgUnitId,
        supervisorOrgUnitId: supervisors.orgUnitId,
        supervisorPosition: supervisors.position,
        supervisorDegree: supervisors.academicDegree,
        adminOrgUnitId: admins.orgUnitId,
        adminPosition: admins.position,
      })
      .from(users)
      .leftJoin(students, eq(students.userId, users.id))
      .leftJoin(groups, eq(groups.id, students.groupId))
      .leftJoin(
        educationalPrograms,
        eq(educationalPrograms.id, groups.educationalProgramId),
      )
      .leftJoin(supervisors, eq(supervisors.userId, users.id))
      .leftJoin(admins, eq(admins.userId, users.id))
      .where(and(...whereConditions));

    const orderedContactsQuery = relationOrderSql
      ? contactsQuery
          .orderBy(
            asc(relationOrderSql),
            asc(users.lastName),
            asc(users.firstName),
          )
          .limit(ADMIN_CONTACTS_LIMIT)
      : contactsQuery
          .orderBy(asc(users.lastName), asc(users.firstName))
          .limit(ADMIN_CONTACTS_LIMIT);

    const [candidateRows, existingRooms] = await Promise.all([
      orderedContactsQuery,
      this.db
        .select({
          id: chatRooms.id,
          lowId: chatRooms.directUserLowId,
          highId: chatRooms.directUserHighId,
        })
        .from(chatRooms)
        .where(
          and(
            eq(chatRooms.roomType, 'admin_direct'),
            or(
              eq(chatRooms.directUserLowId, adminUserId),
              eq(chatRooms.directUserHighId, adminUserId),
            ),
          ),
        ),
    ]);

    const existingRoomByPeer = new Map<number, number>();
    for (const r of existingRooms) {
      const peerId = r.lowId === adminUserId ? r.highId : r.lowId;
      if (peerId !== null) {
        existingRoomByPeer.set(peerId, r.id);
      }
    }

    const relationRank: Record<AdminChatContactRelation, number> = {
      upper_admin: 0,
      same_unit: 1,
      subordinate: 2,
      any: 3,
    };

    const contacts: AdminChatContactItem[] = [];
    for (const row of candidateRows) {
      const relation = this.classifyAdminContactRelation(row, scope);
      if (!relation) continue;

      const hydrated = hydrateJoinedUserRow(row, scope.unitsById);
      contacts.push({
        id: hydrated.id,
        firstName: hydrated.firstName,
        lastName: hydrated.lastName,
        patronymic: hydrated.patronymic,
        email: hydrated.email,
        role: hydrated.role,
        subtitle: hydrated.subtitle,
        orgUnitName: hydrated.orgUnitName,
        relation,
        existingRoomId: existingRoomByPeer.get(hydrated.id) ?? null,
      });
    }

    contacts.sort((a, b) => {
      const relDiff = relationRank[a.relation] - relationRank[b.relation];
      if (relDiff !== 0) return relDiff;
      return compareUk(formatFullName(a), formatFullName(b));
    });

    return { contacts };
  }

  async openOrCreateAdminDirectChat(
    adminUserId: number,
    dto: CreateAdminDirectChatDto,
  ): Promise<ChatRoomDetailResponse> {
    if (dto.targetUserId === adminUserId) {
      throw new BadRequestException('Неможливо створити чат із самим собою');
    }

    const allowed = await this.isTargetEligibleForAdminChat(
      adminUserId,
      dto.targetUserId,
    );

    if (!allowed) {
      throw new ForbiddenException(
        'Ви можете ініціювати чат лише з активними користувачами вашого рівня та нижче, або з адміністратором на рівень вище',
      );
    }

    const lowId = Math.min(adminUserId, dto.targetUserId);
    const highId = Math.max(adminUserId, dto.targetUserId);

    const [existing] = await this.db
      .select()
      .from(chatRooms)
      .where(
        and(
          eq(chatRooms.roomType, 'admin_direct'),
          eq(chatRooms.directUserLowId, lowId),
          eq(chatRooms.directUserHighId, highId),
        ),
      )
      .limit(1);

    let room = existing;
    let wasCreated = false;

    if (!room) {
      try {
        const [inserted] = await this.db
          .insert(chatRooms)
          .values({
            roomType: 'admin_direct',
            title: null,
            campaignId: null,
            supervisorUserId: null,
            studentUserId: null,
            directUserLowId: lowId,
            directUserHighId: highId,
            createdByUserId: adminUserId,
          })
          .returning();
        room = inserted;
        wasCreated = true;
      } catch (err) {
        if (getPgErrorCode(err) === '23505') {
          const [raced] = await this.db
            .select()
            .from(chatRooms)
            .where(
              and(
                eq(chatRooms.roomType, 'admin_direct'),
                eq(chatRooms.directUserLowId, lowId),
                eq(chatRooms.directUserHighId, highId),
              ),
            )
            .limit(1);
          if (!raced) throw err;
          room = raced;
        } else {
          throw err;
        }
      }
    }

    await this.ensureParticipants(room.id, [adminUserId, dto.targetUserId]);

    if (wasCreated) {
      this.realtime.emitRoomUpdated([adminUserId, dto.targetUserId], {
        roomId: room.id,
        reason: 'created',
      });
    }

    return this.getRoomDetail(adminUserId, room.id);
  }

  // ==========================================================================
  // Хуки життєвого циклу кампаній (викликаються з CampaignsService / CampaignRequestsService)
  // ==========================================================================

  /**
   * Викликається після затвердження заявки або ручного закріплення студента за керівником:
   * - автоматично створює (або реактивує) 1-на-1 чат керівника зі студентом;
   * - якщо у керівника вже є груповий чат у цій кампанії — автоматично додає студента.
   */
  async onThesisAssigned(
    campaignId: number,
    supervisorUserId: number,
    studentUserId: number,
    actorUserId: number,
  ): Promise<void> {
    await this.ensureSupervisionDirectRoom(
      campaignId,
      supervisorUserId,
      studentUserId,
      actorUserId,
    );
    await this.syncSupervisorGroupMembers(campaignId, supervisorUserId);
  }

  async onThesisUpdated(params: {
    campaignId: number;
    studentUserId: number;
    prevSupervisorUserId: number;
    nextSupervisorUserId: number;
    nextStatus: string;
    actorUserId: number;
  }): Promise<void> {
    const {
      campaignId,
      studentUserId,
      prevSupervisorUserId,
      nextSupervisorUserId,
      nextStatus,
      actorUserId,
    } = params;

    if (prevSupervisorUserId !== nextSupervisorUserId) {
      const oldRoom = await this.findSupervisionDirectRoom(
        campaignId,
        prevSupervisorUserId,
        studentUserId,
      );
      if (oldRoom) {
        this.realtime.emitRoomUpdated([prevSupervisorUserId, studentUserId], {
          roomId: oldRoom.id,
          reason: 'status_changed',
        });
      }
      await this.syncSupervisorGroupMembers(campaignId, prevSupervisorUserId);
    }

    if (nextStatus !== 'withdrawn') {
      await this.ensureSupervisionDirectRoom(
        campaignId,
        nextSupervisorUserId,
        studentUserId,
        actorUserId,
      );
    } else {
      const room = await this.findSupervisionDirectRoom(
        campaignId,
        nextSupervisorUserId,
        studentUserId,
      );
      if (room) {
        this.realtime.emitRoomUpdated([nextSupervisorUserId, studentUserId], {
          roomId: room.id,
          reason: 'status_changed',
        });
      }
    }

    await this.syncSupervisorGroupMembers(campaignId, nextSupervisorUserId);
  }

  async onThesisRemoved(
    campaignId: number,
    supervisorUserId: number,
    studentUserId: number,
  ): Promise<void> {
    const directRoom = await this.findSupervisionDirectRoom(
      campaignId,
      supervisorUserId,
      studentUserId,
    );
    if (directRoom) {
      this.realtime.emitRoomUpdated([supervisorUserId, studentUserId], {
        roomId: directRoom.id,
        reason: 'status_changed',
      });
    }
    await this.syncSupervisorGroupMembers(campaignId, supervisorUserId);
  }

  async onSupervisionRequestStatusChanged(
    campaignId: number,
    supervisorUserId: number,
    studentUserId: number,
  ): Promise<void> {
    const room = await this.findSupervisionDirectRoom(
      campaignId,
      supervisorUserId,
      studentUserId,
    );
    if (room) {
      this.realtime.emitRoomUpdated([supervisorUserId, studentUserId], {
        roomId: room.id,
        reason: 'status_changed',
      });
    }
  }

  async onCampaignStatusChanged(campaignId: number): Promise<void> {
    const rooms = await this.db
      .select({ id: chatRooms.id })
      .from(chatRooms)
      .where(eq(chatRooms.campaignId, campaignId));

    if (rooms.length === 0) return;

    const roomIds = rooms.map((r) => r.id);
    const participants = await this.db
      .select({
        roomId: chatParticipants.roomId,
        userId: chatParticipants.userId,
      })
      .from(chatParticipants)
      .where(inArray(chatParticipants.roomId, roomIds));

    const byRoom = new Map<number, number[]>();
    for (const p of participants) {
      const list = byRoom.get(p.roomId) ?? [];
      list.push(p.userId);
      byRoom.set(p.roomId, list);
    }

    for (const [roomId, userIds] of byRoom.entries()) {
      this.realtime.emitRoomUpdated(userIds, {
        roomId,
        reason: 'status_changed',
      });
    }
  }

  // ==========================================================================
  // Внутрішні хелпери
  // ==========================================================================

  private async ensureSupervisionDirectRoom(
    campaignId: number,
    supervisorUserId: number,
    studentUserId: number,
    createdByUserId: number,
  ): Promise<RoomRow> {
    let room = await this.findSupervisionDirectRoom(
      campaignId,
      supervisorUserId,
      studentUserId,
    );
    let wasCreated = false;

    if (!room) {
      try {
        const [inserted] = await this.db
          .insert(chatRooms)
          .values({
            roomType: 'supervision_direct',
            title: null,
            campaignId,
            supervisorUserId,
            studentUserId,
            directUserLowId: null,
            directUserHighId: null,
            createdByUserId,
          })
          .returning();
        room = inserted;
        wasCreated = true;
      } catch (err) {
        if (getPgErrorCode(err) === '23505') {
          const raced = await this.findSupervisionDirectRoom(
            campaignId,
            supervisorUserId,
            studentUserId,
          );
          if (!raced) throw err;
          room = raced;
        } else {
          throw err;
        }
      }
    }

    await this.ensureParticipants(room.id, [supervisorUserId, studentUserId]);

    this.realtime.emitRoomUpdated([supervisorUserId, studentUserId], {
      roomId: room.id,
      reason: wasCreated ? 'created' : 'status_changed',
    });

    return room;
  }

  private async findSupervisionDirectRoom(
    campaignId: number,
    supervisorUserId: number,
    studentUserId: number,
  ): Promise<RoomRow | undefined> {
    const [row] = await this.db
      .select()
      .from(chatRooms)
      .where(
        and(
          eq(chatRooms.roomType, 'supervision_direct'),
          eq(chatRooms.campaignId, campaignId),
          eq(chatRooms.supervisorUserId, supervisorUserId),
          eq(chatRooms.studentUserId, studentUserId),
        ),
      )
      .limit(1);
    return row;
  }

  private async findSupervisorGroupRoom(
    campaignId: number,
    supervisorUserId: number,
  ): Promise<RoomRow | undefined> {
    const [row] = await this.db
      .select()
      .from(chatRooms)
      .where(
        and(
          eq(chatRooms.roomType, 'supervisor_group'),
          eq(chatRooms.campaignId, campaignId),
          eq(chatRooms.supervisorUserId, supervisorUserId),
        ),
      )
      .limit(1);
    return row;
  }

  private async syncSupervisorGroupMembers(
    campaignId: number,
    supervisorUserId: number,
  ): Promise<void> {
    const groupRoom = await this.findSupervisorGroupRoom(
      campaignId,
      supervisorUserId,
    );
    if (!groupRoom) return;

    const [activeTheses, existingParticipants] = await Promise.all([
      this.db
        .select({ studentUserId: theses.studentUserId })
        .from(theses)
        .where(
          and(
            eq(theses.campaignId, campaignId),
            eq(theses.supervisorUserId, supervisorUserId),
            ne(theses.status, 'withdrawn'),
          ),
        ),
      this.db
        .select({ userId: chatParticipants.userId })
        .from(chatParticipants)
        .where(eq(chatParticipants.roomId, groupRoom.id)),
    ]);

    const desiredSet = new Set<number>([
      supervisorUserId,
      ...activeTheses.map((t) => t.studentUserId),
    ]);
    const existingSet = new Set<number>(
      existingParticipants.map((p) => p.userId),
    );

    const toAdd = [...desiredSet].filter((id) => !existingSet.has(id));
    const toRemove = [...existingSet].filter(
      (id) => !desiredSet.has(id) && id !== supervisorUserId,
    );

    if (toAdd.length > 0) {
      await this.ensureParticipants(groupRoom.id, toAdd);
    }

    if (toRemove.length > 0) {
      await this.db
        .delete(chatParticipants)
        .where(
          and(
            eq(chatParticipants.roomId, groupRoom.id),
            inArray(chatParticipants.userId, toRemove),
          ),
        );
    }

    if (toAdd.length > 0 || toRemove.length > 0) {
      const affected = [...new Set([...desiredSet, ...existingSet])];
      this.realtime.emitRoomUpdated(affected, {
        roomId: groupRoom.id,
        reason: 'members_changed',
      });
    }
  }

  private async ensureParticipants(
    roomId: number,
    userIds: number[],
  ): Promise<void> {
    const uniqueIds = [...new Set(userIds)];
    if (uniqueIds.length === 0) return;

    await this.db
      .insert(chatParticipants)
      .values(uniqueIds.map((userId) => ({ roomId, userId })))
      .onConflictDoNothing();
  }

  private async assertParticipant(
    userId: number,
    roomId: number,
  ): Promise<{ room: RoomRow; participant: ParticipantRow }> {
    const [row] = await this.db
      .select({
        room: chatRooms,
        participant: chatParticipants,
      })
      .from(chatParticipants)
      .innerJoin(chatRooms, eq(chatParticipants.roomId, chatRooms.id))
      .where(
        and(
          eq(chatParticipants.roomId, roomId),
          eq(chatParticipants.userId, userId),
        ),
      )
      .limit(1);

    if (!row) {
      throw new ForbiddenException('У вас немає доступу до цього чату');
    }

    return row;
  }

  private async assertParticipantWithActiveFlag(
    userId: number,
    roomId: number,
  ): Promise<{
    room: RoomRow;
    participant: ParticipantRow;
    senderIsActive: boolean;
  }> {
    const [row] = await this.db
      .select({
        room: chatRooms,
        participant: chatParticipants,
        senderIsActive: users.isActive,
      })
      .from(chatParticipants)
      .innerJoin(chatRooms, eq(chatParticipants.roomId, chatRooms.id))
      .innerJoin(users, eq(chatParticipants.userId, users.id))
      .where(
        and(
          eq(chatParticipants.roomId, roomId),
          eq(chatParticipants.userId, userId),
        ),
      )
      .limit(1);

    if (!row) {
      throw new ForbiddenException('У вас немає доступу до цього чату');
    }

    return row;
  }

  private getDirectPeerId(room: RoomRow, userId: number): number | null {
    if (room.roomType === 'supervision_direct') {
      if (room.supervisorUserId === userId) return room.studentUserId;
      if (room.studentUserId === userId) return room.supervisorUserId;
      return null;
    }
    if (room.roomType === 'admin_direct') {
      if (room.directUserLowId === userId) return room.directUserHighId;
      if (room.directUserHighId === userId) return room.directUserLowId;
      return null;
    }
    return null;
  }

  private async evaluateSingleRoomWritability(
    userId: number,
    room: RoomRow,
  ): Promise<RoomWritability> {
    const map = await this.evaluateRoomsWritability(userId, [room]);
    return (
      map.get(room.id) ?? {
        contextKind: 'admin_direct',
        canSend: false,
        readOnlyReason: 'Чат недоступний',
      }
    );
  }

  private async evaluateRoomsWritability(
    userId: number,
    rooms: RoomRow[],
  ): Promise<Map<number, RoomWritability>> {
    const result = new Map<number, RoomWritability>();
    if (rooms.length === 0) return result;

    const campaignIds = [
      ...new Set(
        rooms
          .map((r) => r.campaignId)
          .filter((id): id is number => id !== null),
      ),
    ];

    const peerIds = [
      ...new Set(
        rooms
          .map((r) => this.getDirectPeerId(r, userId))
          .filter((id): id is number => id !== null),
      ),
    ];

    const supervisionRooms = rooms.filter(
      (r) =>
        r.roomType === 'supervision_direct' &&
        r.campaignId !== null &&
        r.supervisorUserId !== null &&
        r.studentUserId !== null,
    );

    const supervisionCampaignIds = [
      ...new Set(supervisionRooms.map((r) => r.campaignId!)),
    ];
    const supervisionSupervisorIds = [
      ...new Set(supervisionRooms.map((r) => r.supervisorUserId!)),
    ];
    const supervisionStudentIds = [
      ...new Set(supervisionRooms.map((r) => r.studentUserId!)),
    ];

    const [campaignRows, peerRows, thesisRows, pendingRequestRows] =
      await Promise.all([
        campaignIds.length > 0
          ? this.db
              .select({
                id: thesisCampaigns.id,
                status: thesisCampaigns.status,
              })
              .from(thesisCampaigns)
              .where(inArray(thesisCampaigns.id, campaignIds))
          : Promise.resolve([]),
        peerIds.length > 0
          ? this.db
              .select({ id: users.id, isActive: users.isActive })
              .from(users)
              .where(inArray(users.id, peerIds))
          : Promise.resolve([]),
        supervisionRooms.length > 0
          ? this.db
              .select({
                campaignId: theses.campaignId,
                supervisorUserId: theses.supervisorUserId,
                studentUserId: theses.studentUserId,
                status: theses.status,
              })
              .from(theses)
              .where(
                and(
                  inArray(theses.campaignId, supervisionCampaignIds),
                  inArray(theses.supervisorUserId, supervisionSupervisorIds),
                  inArray(theses.studentUserId, supervisionStudentIds),
                ),
              )
          : Promise.resolve([]),
        supervisionRooms.length > 0
          ? this.db
              .select({
                campaignId: supervisionRequests.campaignId,
                supervisorUserId: supervisionRequests.supervisorUserId,
                studentUserId: supervisionRequests.studentUserId,
              })
              .from(supervisionRequests)
              .where(
                and(
                  inArray(
                    supervisionRequests.campaignId,
                    supervisionCampaignIds,
                  ),
                  inArray(
                    supervisionRequests.supervisorUserId,
                    supervisionSupervisorIds,
                  ),
                  inArray(
                    supervisionRequests.studentUserId,
                    supervisionStudentIds,
                  ),
                  eq(supervisionRequests.status, 'pending'),
                ),
              )
          : Promise.resolve([]),
      ]);

    const campaignStatusById = new Map(
      campaignRows.map((c) => [c.id, c.status]),
    );
    const peerActiveById = new Map(peerRows.map((p) => [p.id, p.isActive]));

    const activeThesisTriples = new Set<string>();
    const withdrawnThesisTriples = new Set<string>();
    for (const t of thesisRows) {
      const key = `${t.campaignId}:${t.supervisorUserId}:${t.studentUserId}`;
      if (t.status === 'withdrawn') {
        withdrawnThesisTriples.add(key);
      } else {
        activeThesisTriples.add(key);
      }
    }

    const pendingRequestTriples = new Set<string>(
      pendingRequestRows.map(
        (req) =>
          `${req.campaignId}:${req.supervisorUserId}:${req.studentUserId}`,
      ),
    );

    for (const room of rooms) {
      if (room.roomType === 'supervisor_group') {
        const cStatus = room.campaignId
          ? campaignStatusById.get(room.campaignId)
          : undefined;
        if (cStatus === 'completed') {
          result.set(room.id, {
            contextKind: 'supervisor_group',
            canSend: false,
            readOnlyReason:
              'Кампанію завершено — груповий чат доступний лише для перегляду історії',
          });
        } else {
          result.set(room.id, {
            contextKind: 'supervisor_group',
            canSend: true,
            readOnlyReason: null,
          });
        }
        continue;
      }

      const peerId = this.getDirectPeerId(room, userId);
      const peerIsActive = peerId !== null ? peerActiveById.get(peerId) : true;

      if (room.roomType === 'admin_direct') {
        if (peerIsActive === false) {
          result.set(room.id, {
            contextKind: 'admin_direct',
            canSend: false,
            readOnlyReason:
              'Обліковий запис співрозмовника деактивовано — чат доступний лише для перегляду',
          });
        } else {
          result.set(room.id, {
            contextKind: 'admin_direct',
            canSend: true,
            readOnlyReason: null,
          });
        }
        continue;
      }

      // supervision_direct
      const tripleKey = `${room.campaignId}:${room.supervisorUserId}:${room.studentUserId}`;
      const cStatus = room.campaignId
        ? campaignStatusById.get(room.campaignId)
        : undefined;
      const hasActiveThesis = activeThesisTriples.has(tripleKey);
      const hasWithdrawnThesis = withdrawnThesisTriples.has(tripleKey);
      const hasPendingRequest = pendingRequestTriples.has(tripleKey);

      const contextKind: ChatContextKind = hasActiveThesis
        ? 'thesis_supervision'
        : 'supervision_request';

      if (cStatus === 'completed') {
        result.set(room.id, {
          contextKind,
          canSend: false,
          readOnlyReason:
            'Кампанію завершено — чат доступний лише для перегляду історії',
        });
      } else if (peerIsActive === false) {
        result.set(room.id, {
          contextKind,
          canSend: false,
          readOnlyReason:
            'Обліковий запис співрозмовника деактивовано — чат доступний лише для перегляду',
        });
      } else if (hasActiveThesis || hasPendingRequest) {
        result.set(room.id, {
          contextKind,
          canSend: true,
          readOnlyReason: null,
        });
      } else if (hasWithdrawnThesis) {
        result.set(room.id, {
          contextKind: 'thesis_supervision',
          canSend: false,
          readOnlyReason:
            'Роботу знято з участі — чат переведено в режим лише для читання',
        });
      } else {
        result.set(room.id, {
          contextKind: 'supervision_request',
          canSend: false,
          readOnlyReason:
            'Заявку відхилено, відкликано або вона втратила актуальність — чат переведено в режим лише для читання',
        });
      }
    }

    return result;
  }

  private async hydrateRoomListItems(
    userId: number,
    entries: Array<{ room: RoomRow; participant: ParticipantRow }>,
  ): Promise<ChatRoomListItem[]> {
    if (entries.length === 0) return [];

    const rooms = entries.map((e) => e.room);
    const roomIds = rooms.map((r) => r.id);

    const campaignIds = [
      ...new Set(
        rooms
          .map((r) => r.campaignId)
          .filter((id): id is number => id !== null),
      ),
    ];

    const peerIds = [
      ...new Set(
        rooms
          .map((r) => this.getDirectPeerId(r, userId))
          .filter((id): id is number => id !== null),
      ),
    ];

    const [
      writabilityMap,
      campaignRows,
      participantCountRows,
      unreadRows,
      lastMessageRows,
    ] = await Promise.all([
      this.evaluateRoomsWritability(userId, rooms),
      campaignIds.length > 0
        ? this.db
            .select({
              id: thesisCampaigns.id,
              name: thesisCampaigns.name,
              academicYear: thesisCampaigns.academicYear,
            })
            .from(thesisCampaigns)
            .where(inArray(thesisCampaigns.id, campaignIds))
        : Promise.resolve([]),
      this.db
        .select({
          roomId: chatParticipants.roomId,
          count: sql<number>`count(*)::int`,
        })
        .from(chatParticipants)
        .where(inArray(chatParticipants.roomId, roomIds))
        .groupBy(chatParticipants.roomId),
      this.db.execute<{
        room_id: string | number;
        unread_count: string | number;
      }>(sql`
        SELECT cp.room_id, COUNT(cm.id)::int AS unread_count
        FROM chat_participants cp
        LEFT JOIN chat_messages cm
          ON cm.room_id = cp.room_id
         AND cm.id > cp.last_read_message_id
         AND cm.sender_user_id <> cp.user_id
         AND cm.deleted_at IS NULL
        WHERE cp.user_id = ${userId}
          AND cp.room_id IN (${sql.join(
            roomIds.map((id) => sql`${id}`),
            sql`, `,
          )})
        GROUP BY cp.room_id
      `),
      this.db.execute<{
        room_id: string | number;
        id: string | number;
        content: string;
        created_at: string;
        sender_user_id: string | number;
      }>(sql`
        SELECT DISTINCT ON (cm.room_id)
          cm.room_id,
          cm.id,
          cm.content,
          cm.created_at,
          cm.sender_user_id
        FROM chat_messages cm
        WHERE cm.room_id IN (${sql.join(
          roomIds.map((id) => sql`${id}`),
          sql`, `,
        )})
          AND cm.deleted_at IS NULL
        ORDER BY cm.room_id, cm.id DESC
      `),
    ]);

    const lastMessageSenderIds = lastMessageRows.rows.map((r) =>
      Number(r.sender_user_id),
    );
    const userMap = await this.loadUserSummaries([
      ...peerIds,
      ...lastMessageSenderIds,
    ]);

    const campaignById = new Map(campaignRows.map((c) => [c.id, c]));
    const countByRoom = new Map(
      participantCountRows.map((r) => [r.roomId, Number(r.count)]),
    );
    const unreadByRoom = new Map(
      unreadRows.rows.map((r) => [Number(r.room_id), Number(r.unread_count)]),
    );
    const lastMsgByRoom = new Map(
      lastMessageRows.rows.map((r) => [Number(r.room_id), r]),
    );

    return entries.map(({ room, participant }) => {
      const writability = writabilityMap.get(room.id) ?? {
        contextKind: 'admin_direct' as ChatContextKind,
        canSend: false,
        readOnlyReason: null,
      };
      const campaign = room.campaignId
        ? campaignById.get(room.campaignId) ?? null
        : null;
      const peerId = this.getDirectPeerId(room, userId);
      const peerInfo = peerId !== null ? userMap.get(peerId) ?? null : null;
      const peer: ChatUserSummary | null = peerInfo
        ? {
            id: peerInfo.id,
            firstName: peerInfo.firstName,
            lastName: peerInfo.lastName,
            patronymic: peerInfo.patronymic,
            role: peerInfo.role,
            isActive: peerInfo.isActive,
            subtitle: peerInfo.subtitle,
          }
        : null;

      let title: string;
      let subtitle: string | null = null;
      if (room.roomType === 'supervisor_group') {
        title =
          room.title ||
          (campaign ? `Підопічні · ${campaign.name}` : 'Груповий чат');
        const pCount = countByRoom.get(room.id) ?? 0;
        subtitle = campaign
          ? `${campaign.name} (${campaign.academicYear}) · учасників: ${pCount}`
          : `Учасників: ${pCount}`;
      } else if (peer) {
        title = formatFullName(peer);
        if (room.roomType === 'supervision_direct' && campaign) {
          subtitle = peer.subtitle
            ? `${peer.subtitle} · ${campaign.name}`
            : `${campaign.name} (${campaign.academicYear})`;
        } else {
          subtitle = peer.subtitle;
        }
      } else {
        title = room.title || `Чат №${room.id}`;
      }

      const rawLast = lastMsgByRoom.get(room.id);
      const lastSender = rawLast
        ? userMap.get(Number(rawLast.sender_user_id))
        : undefined;

      return {
        id: room.id,
        roomType: room.roomType,
        contextKind: writability.contextKind,
        title,
        subtitle,
        campaignId: room.campaignId,
        campaignName: campaign?.name ?? null,
        campaignAcademicYear: campaign?.academicYear ?? null,
        peer,
        participantsCount: countByRoom.get(room.id) ?? 0,
        canSend: writability.canSend,
        readOnlyReason: writability.readOnlyReason,
        isMuted: participant.isMuted,
        unreadCount: unreadByRoom.get(room.id) ?? 0,
        lastReadMessageId: participant.lastReadMessageId,
        lastMessageAt: room.lastMessageAt,
        lastMessage: rawLast
          ? {
              id: Number(rawLast.id),
              content: rawLast.content,
              createdAt: rawLast.created_at,
              senderId: Number(rawLast.sender_user_id),
              senderName: lastSender
                ? formatShortName(lastSender)
                : 'Користувач',
            }
          : null,
        createdAt: room.createdAt,
      };
    });
  }

  private async loadUserSummaries(
    userIds: number[],
  ): Promise<Map<number, HydratedUserInfo>> {
    const uniqueIds = [...new Set(userIds)];
    const map = new Map<number, HydratedUserInfo>();
    if (uniqueIds.length === 0) return map;

    const rows = await this.db
      .select({
        id: users.id,
        email: users.email,
        firstName: users.firstName,
        lastName: users.lastName,
        patronymic: users.patronymic,
        role: users.role,
        isActive: users.isActive,
        groupName: groups.name,
        studentDeptId: educationalPrograms.orgUnitId,
        supervisorOrgUnitId: supervisors.orgUnitId,
        supervisorPosition: supervisors.position,
        supervisorDegree: supervisors.academicDegree,
        adminOrgUnitId: admins.orgUnitId,
        adminPosition: admins.position,
      })
      .from(users)
      .leftJoin(students, eq(students.userId, users.id))
      .leftJoin(groups, eq(groups.id, students.groupId))
      .leftJoin(
        educationalPrograms,
        eq(educationalPrograms.id, groups.educationalProgramId),
      )
      .leftJoin(supervisors, eq(supervisors.userId, users.id))
      .leftJoin(admins, eq(admins.userId, users.id))
      .where(inArray(users.id, uniqueIds));

    const orgUnitIds = [
      ...new Set(
        rows
          .map((r) => resolveUserOrgUnitId(r))
          .filter((id): id is number => id !== null),
      ),
    ];

    const unitRows =
      orgUnitIds.length > 0
        ? await this.db
            .select({
              id: orgUnits.id,
              name: orgUnits.name,
              shortName: orgUnits.shortName,
            })
            .from(orgUnits)
            .where(inArray(orgUnits.id, orgUnitIds))
        : [];
    const unitById = new Map(unitRows.map((u) => [u.id, u]));

    for (const row of rows) {
      map.set(row.id, hydrateJoinedUserRow(row, unitById));
    }

    return map;
  }

  private toUserSummary(
    info: HydratedUserInfo | undefined,
    fallbackId: number,
  ): ChatUserSummary {
    if (info) {
      return {
        id: info.id,
        firstName: info.firstName,
        lastName: info.lastName,
        patronymic: info.patronymic,
        role: info.role,
        isActive: info.isActive,
        subtitle: info.subtitle,
      };
    }
    return {
      id: fallbackId,
      firstName: 'Користувач',
      lastName: `#${fallbackId}`,
      patronymic: null,
      role: 'student',
      isActive: false,
      subtitle: null,
    };
  }

  /**
   * Обчислює область допустимих контактів для адміністратора без завантаження всіх користувачів ЗВО:
   * - superadmin: доступ до всіх активних користувачів;
   * - локальний адмін підрозділу X:
   *   1) піддерево X (рівень X і нижче);
   *   2) активні адміни на найближчому батьківському рівні (або головні адміни, якщо вище локальних адмінів немає).
   */
  private async resolveAdminChatScope(
    adminUserId: number,
  ): Promise<AdminChatScope> {
    const [actor, allUnits] = await Promise.all([
      this.scopeService.getAdminActor(adminUserId),
      this.db
        .select({
          id: orgUnits.id,
          parentId: orgUnits.parentId,
          name: orgUnits.name,
          shortName: orgUnits.shortName,
          isActive: orgUnits.isActive,
        })
        .from(orgUnits),
    ]);

    const unitsById = new Map<number, OrgUnitCompact>(
      allUnits.map((u) => [u.id, u]),
    );

    if (actor.isSuperAdmin || actor.orgUnitId === null) {
      return {
        isSuperAdmin: true,
        myUnitId: null,
        subtreeIds: [],
        subtreeIdSet: new Set<number>(),
        upperAdminIds: [],
        upperAdminIdSet: new Set<number>(),
        allUnits,
        unitsById,
      };
    }

    const myUnitId = actor.orgUnitId;
    const subtreeIdSet = collectSubtreeIds(myUnitId, allUnits);

    // Збираємо ланцюжок батьківських підрозділів знизу вгору
    const ancestorIds: number[] = [];
    const visitedAncestors = new Set<number>([myUnitId]);
    let cursorParentId = unitsById.get(myUnitId)?.parentId ?? null;
    while (cursorParentId !== null && !visitedAncestors.has(cursorParentId)) {
      visitedAncestors.add(cursorParentId);
      ancestorIds.push(cursorParentId);
      cursorParentId = unitsById.get(cursorParentId)?.parentId ?? null;
    }

    // Завантажуємо лише активних адмінів на батьківських рівнях або головних адмінів
    const upperCandidateRows = await this.db
      .select({
        userId: admins.userId,
        orgUnitId: admins.orgUnitId,
      })
      .from(admins)
      .innerJoin(users, eq(users.id, admins.userId))
      .where(
        and(
          eq(users.isActive, true),
          ne(users.id, adminUserId),
          ancestorIds.length > 0
            ? or(
                inArray(admins.orgUnitId, ancestorIds),
                isNull(admins.orgUnitId),
              )
            : isNull(admins.orgUnitId),
        ),
      );

    const activeAdminsByUnit = new Map<number | null, number[]>();
    for (const row of upperCandidateRows) {
      const list = activeAdminsByUnit.get(row.orgUnitId) ?? [];
      list.push(row.userId);
      activeAdminsByUnit.set(row.orgUnitId, list);
    }

    const upperAdminIdSet = new Set<number>();
    for (const ancestorId of ancestorIds) {
      const adminsAtLevel = activeAdminsByUnit.get(ancestorId);
      if (adminsAtLevel && adminsAtLevel.length > 0) {
        for (const id of adminsAtLevel) upperAdminIdSet.add(id);
        break;
      }
    }

    if (upperAdminIdSet.size === 0) {
      const superAdmins = activeAdminsByUnit.get(null) ?? [];
      for (const id of superAdmins) upperAdminIdSet.add(id);
    }

    return {
      isSuperAdmin: false,
      myUnitId,
      subtreeIds: [...subtreeIdSet],
      subtreeIdSet,
      upperAdminIds: [...upperAdminIdSet],
      upperAdminIdSet,
      allUnits,
      unitsById,
    };
  }

  private classifyAdminContactRelation(
    row: {
      id: number;
      role: UserRole;
      studentDeptId: number | null;
      supervisorOrgUnitId: number | null;
      adminOrgUnitId: number | null;
    },
    scope: AdminChatScope,
  ): AdminChatContactRelation | null {
    if (scope.isSuperAdmin) return 'any';
    if (scope.upperAdminIdSet.has(row.id)) return 'upper_admin';

    const unitId = resolveUserOrgUnitId(row);
    if (unitId !== null && scope.subtreeIdSet.has(unitId)) {
      return unitId === scope.myUnitId ? 'same_unit' : 'subordinate';
    }
    return null;
  }

  /**
   * Точкова перевірка права адміністратора написати конкретному користувачу (без сканування таблиці users).
   */
  private async isTargetEligibleForAdminChat(
    adminUserId: number,
    targetUserId: number,
  ): Promise<boolean> {
    const [scope, targetRows] = await Promise.all([
      this.resolveAdminChatScope(adminUserId),
      this.db
        .select({
          id: users.id,
          role: users.role,
          studentDeptId: educationalPrograms.orgUnitId,
          supervisorOrgUnitId: supervisors.orgUnitId,
          adminOrgUnitId: admins.orgUnitId,
        })
        .from(users)
        .leftJoin(students, eq(students.userId, users.id))
        .leftJoin(groups, eq(groups.id, students.groupId))
        .leftJoin(
          educationalPrograms,
          eq(educationalPrograms.id, groups.educationalProgramId),
        )
        .leftJoin(supervisors, eq(supervisors.userId, users.id))
        .leftJoin(admins, eq(admins.userId, users.id))
        .where(and(eq(users.id, targetUserId), eq(users.isActive, true)))
        .limit(1),
    ]);

    const target = targetRows[0];
    if (!target) return false;

    return this.classifyAdminContactRelation(target, scope) !== null;
  }
}
