import {
  BadRequestException,
  Inject,
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { and, eq, inArray, sql } from 'drizzle-orm';
import webPush from 'web-push';
import { AppConfigService } from '../config/app-config.service.js';
import { DRIZZLE, type DrizzleDB } from '../database/database.module.js';
import {
  chatParticipants,
  pushSubscriptions,
  userNotificationPreferences,
} from '../database/schema.js';
import { MailService } from '../mail/mail.service.js';
import { ChatRealtimeService } from './chat-realtime.service.js';
import type {
  ChatEmailMode,
  UserNotificationPreferencesResponse,
} from './chats.types.js';
import type {
  UpdateNotificationPreferencesDto,
  UpsertPushSubscriptionDto,
} from './dto/chats.dto.js';

const DEFAULT_PREFERENCES = {
  inAppToastsEnabled: true,
  soundEnabled: false,
  webPushEnabled: true,
  emailMode: 'instant_and_digest' as ChatEmailMode,
  emailInstantDelayMinutes: 2,
  emailDigestIntervalHours: 12,
  systemEventsEmailEnabled: true,
  quietHoursEnabled: false,
  quietHoursStart: 22,
  quietHoursEnd: 8,
};

const EMAIL_SWEEP_INTERVAL_MS = 60_000;
const KYIV_TIMEZONE = 'Europe/Kyiv';

interface PushNotificationPayload {
  title: string;
  body: string;
  url: string;
  tag: string;
  roomId?: number;
}

interface UnreadEmailCandidateRow {
  room_id: string | number;
  user_id: string | number;
  email: string;
  recipient_first_name: string;
  recipient_last_name: string;
  room_type: string;
  room_title: string | null;
  campaign_name: string | null;
  peer_first_name: string | null;
  peer_last_name: string | null;
  last_read_message_id: string | number;
  last_email_notified_message_id: string | number;
  last_email_notified_at: string | null;
  first_unread_created_at: string;
  latest_unread_id: string | number;
  latest_unread_content: string;
  latest_sender_first_name: string;
  latest_sender_last_name: string;
  unread_count: string | number;
  email_mode: ChatEmailMode;
  email_instant_delay_minutes: number;
  email_digest_interval_hours: number;
  quiet_hours_enabled: boolean;
  quiet_hours_start: number;
  quiet_hours_end: number;
  last_digest_email_at: string | null;
}

export function isWithinQuietHours(
  hour: number,
  enabled: boolean,
  start: number,
  end: number,
): boolean {
  if (!enabled || start === end) return false;
  if (start < end) {
    return hour >= start && hour < end;
  }
  return hour >= start || hour < end;
}

/**
 * Перевіряє, чи настав час надсилати зведений дайджест-нагадування:
 * інтервал має минути і від останнього надісланого листа, і від появи
 * найстарішого поточного непрочитаного повідомлення (щоб свіже повідомлення
 * не запускало дайджест миттєво через стару дату попереднього дайджесту).
 */
export function shouldSendDigestEmail(params: {
  nowMs: number;
  oldestUnreadMs: number;
  lastContactMs: number;
  digestIntervalMs: number;
}): boolean {
  if (!Number.isFinite(params.oldestUnreadMs)) return false;
  const referenceMs = Math.max(params.lastContactMs, params.oldestUnreadMs);
  return params.nowMs - referenceMs >= params.digestIntervalMs;
}

export function getCurrentKyivHour(now: Date = new Date()): number {
  const formatted = new Intl.DateTimeFormat('en-US', {
    timeZone: KYIV_TIMEZONE,
    hour: 'numeric',
    hourCycle: 'h23',
  }).format(now);
  const parsed = Number.parseInt(formatted, 10);
  return Number.isNaN(parsed) ? now.getHours() : parsed % 24;
}

function truncatePreview(text: string, maxLength = 160): string {
  const singleLine = text.replace(/\s+/g, ' ').trim();
  if (singleLine.length <= maxLength) return singleLine;
  return `${singleLine.slice(0, maxLength - 1).trimEnd()}…`;
}

function formatShortPersonName(firstName: string, lastName: string): string {
  return [firstName, lastName].filter(Boolean).join(' ').trim();
}

@Injectable()
export class ChatNotificationsService
  implements OnModuleInit, OnModuleDestroy
{
  private readonly logger = new Logger(ChatNotificationsService.name);
  private readonly webPushConfigured: boolean;
  private readonly vapidPublicKey: string | null;
  private sweepTimer: NodeJS.Timeout | null = null;
  private isSweeping = false;

  constructor(
    @Inject(DRIZZLE) private readonly db: DrizzleDB,
    private readonly config: AppConfigService,
    private readonly mailService: MailService,
    private readonly realtime: ChatRealtimeService,
  ) {
    const publicKey = this.config.get('VAPID_PUBLIC_KEY')?.trim() || null;
    const privateKey = this.config.get('VAPID_PRIVATE_KEY')?.trim() || null;
    const subject =
      this.config.get('VAPID_SUBJECT')?.trim() ||
      'mailto:no-reply@thesis-hub.local';

    if (publicKey && privateKey) {
      try {
        webPush.setVapidDetails(subject, publicKey, privateKey);
        this.webPushConfigured = true;
        this.vapidPublicKey = publicKey;
      } catch (err) {
        this.logger.warn(
          `Не вдалося ініціалізувати VAPID-ключі для Web Push: ${(err as Error).message}`,
        );
        this.webPushConfigured = false;
        this.vapidPublicKey = null;
      }
    } else {
      this.webPushConfigured = false;
      this.vapidPublicKey = null;
    }
  }

  onModuleInit(): void {
    if (this.config.get('NODE_ENV') === 'test') {
      return;
    }

    if (this.webPushConfigured) {
      this.logger.log('Web Push (VAPID) активовано');
    } else {
      this.logger.log(
        'Web Push (VAPID) вимкнено: задайте VAPID_PUBLIC_KEY та VAPID_PRIVATE_KEY у .env для активації',
      );
    }

    this.sweepTimer = setInterval(() => {
      void this.runEmailNotificationSweep();
    }, EMAIL_SWEEP_INTERVAL_MS);
    this.sweepTimer.unref();
  }

  onModuleDestroy(): void {
    if (this.sweepTimer) {
      clearInterval(this.sweepTimer);
      this.sweepTimer = null;
    }
  }

  async getPreferences(
    userId: number,
  ): Promise<UserNotificationPreferencesResponse> {
    const [prefRow, subRows] = await Promise.all([
      this.db
        .select()
        .from(userNotificationPreferences)
        .where(eq(userNotificationPreferences.userId, userId))
        .limit(1),
      this.db
        .select({ id: pushSubscriptions.id })
        .from(pushSubscriptions)
        .where(eq(pushSubscriptions.userId, userId)),
    ]);

    const pref = prefRow[0];

    return {
      inAppToastsEnabled:
        pref?.inAppToastsEnabled ?? DEFAULT_PREFERENCES.inAppToastsEnabled,
      soundEnabled: pref?.soundEnabled ?? DEFAULT_PREFERENCES.soundEnabled,
      webPushEnabled:
        pref?.webPushEnabled ?? DEFAULT_PREFERENCES.webPushEnabled,
      emailMode: pref?.emailMode ?? DEFAULT_PREFERENCES.emailMode,
      emailInstantDelayMinutes:
        pref?.emailInstantDelayMinutes ??
        DEFAULT_PREFERENCES.emailInstantDelayMinutes,
      emailDigestIntervalHours:
        pref?.emailDigestIntervalHours ??
        DEFAULT_PREFERENCES.emailDigestIntervalHours,
      systemEventsEmailEnabled:
        pref?.systemEventsEmailEnabled ??
        DEFAULT_PREFERENCES.systemEventsEmailEnabled,
      quietHoursEnabled:
        pref?.quietHoursEnabled ?? DEFAULT_PREFERENCES.quietHoursEnabled,
      quietHoursStart:
        pref?.quietHoursStart ?? DEFAULT_PREFERENCES.quietHoursStart,
      quietHoursEnd: pref?.quietHoursEnd ?? DEFAULT_PREFERENCES.quietHoursEnd,
      webPushConfigured: this.webPushConfigured,
      vapidPublicKey: this.vapidPublicKey,
      activePushSubscriptionsCount: subRows.length,
    };
  }

  async updatePreferences(
    userId: number,
    dto: UpdateNotificationPreferencesDto,
  ): Promise<UserNotificationPreferencesResponse> {
    const current = await this.getPreferences(userId);

    const nextValues = {
      userId,
      inAppToastsEnabled: dto.inAppToastsEnabled ?? current.inAppToastsEnabled,
      soundEnabled: dto.soundEnabled ?? current.soundEnabled,
      webPushEnabled: dto.webPushEnabled ?? current.webPushEnabled,
      emailMode: dto.emailMode ?? current.emailMode,
      emailInstantDelayMinutes:
        dto.emailInstantDelayMinutes ?? current.emailInstantDelayMinutes,
      emailDigestIntervalHours:
        dto.emailDigestIntervalHours ?? current.emailDigestIntervalHours,
      systemEventsEmailEnabled:
        dto.systemEventsEmailEnabled ?? current.systemEventsEmailEnabled,
      quietHoursEnabled: dto.quietHoursEnabled ?? current.quietHoursEnabled,
      quietHoursStart: dto.quietHoursStart ?? current.quietHoursStart,
      quietHoursEnd: dto.quietHoursEnd ?? current.quietHoursEnd,
    };

    await this.db
      .insert(userNotificationPreferences)
      .values(nextValues)
      .onConflictDoUpdate({
        target: userNotificationPreferences.userId,
        set: {
          inAppToastsEnabled: nextValues.inAppToastsEnabled,
          soundEnabled: nextValues.soundEnabled,
          webPushEnabled: nextValues.webPushEnabled,
          emailMode: nextValues.emailMode,
          emailInstantDelayMinutes: nextValues.emailInstantDelayMinutes,
          emailDigestIntervalHours: nextValues.emailDigestIntervalHours,
          systemEventsEmailEnabled: nextValues.systemEventsEmailEnabled,
          quietHoursEnabled: nextValues.quietHoursEnabled,
          quietHoursStart: nextValues.quietHoursStart,
          quietHoursEnd: nextValues.quietHoursEnd,
        },
      });

    return this.getPreferences(userId);
  }

  async upsertPushSubscription(
    userId: number,
    dto: UpsertPushSubscriptionDto,
    userAgent: string | null,
  ): Promise<{ activePushSubscriptionsCount: number }> {
    if (!this.webPushConfigured) {
      throw new BadRequestException(
        'Web Push-сповіщення наразі не налаштовані на сервері (відсутні VAPID-ключі)',
      );
    }

    await this.db
      .insert(pushSubscriptions)
      .values({
        userId,
        endpoint: dto.endpoint.trim(),
        p256dh: dto.keys.p256dh.trim(),
        auth: dto.keys.auth.trim(),
        userAgent: userAgent ? userAgent.slice(0, 500) : null,
      })
      .onConflictDoUpdate({
        target: pushSubscriptions.endpoint,
        set: {
          userId,
          p256dh: dto.keys.p256dh.trim(),
          auth: dto.keys.auth.trim(),
          userAgent: userAgent ? userAgent.slice(0, 500) : null,
        },
      });

    const subs = await this.db
      .select({ id: pushSubscriptions.id })
      .from(pushSubscriptions)
      .where(eq(pushSubscriptions.userId, userId));

    return { activePushSubscriptionsCount: subs.length };
  }

  async deletePushSubscription(
    userId: number,
    endpoint: string,
  ): Promise<{ activePushSubscriptionsCount: number }> {
    await this.db
      .delete(pushSubscriptions)
      .where(
        and(
          eq(pushSubscriptions.userId, userId),
          eq(pushSubscriptions.endpoint, endpoint.trim()),
        ),
      );

    const subs = await this.db
      .select({ id: pushSubscriptions.id })
      .from(pushSubscriptions)
      .where(eq(pushSubscriptions.userId, userId));

    return { activePushSubscriptionsCount: subs.length };
  }

  async sendTestWebPush(
    userId: number,
  ): Promise<{ delivered: number; failed: number }> {
    if (!this.webPushConfigured) {
      throw new BadRequestException(
        'Web Push-сповіщення наразі не налаштовані на сервері',
      );
    }

    const subs = await this.db
      .select()
      .from(pushSubscriptions)
      .where(eq(pushSubscriptions.userId, userId));

    if (subs.length === 0) {
      throw new BadRequestException(
        'Для вашого акаунта ще не підключено жодного браузера для Web Push',
      );
    }

    const payload: PushNotificationPayload = {
      title: 'Thesis Hub — тестове сповіщення',
      body: 'Web Push працює коректно! Ви отримуватимете сповіщення про нові повідомлення та події в кампаніях.',
      url: '/chats',
      tag: 'thesis-hub-test',
      roomId: 0,
    };

    return this.dispatchPushToSubscriptions(subs, payload);
  }

  /**
   * Надсилає Web Push про важливу системну подію одному користувачу,
   * дотримуючись його налаштувань Web Push та «тихих годин».
   */
  async dispatchSystemEventPush(params: {
    userId: number;
    title: string;
    body: string;
    url: string;
    tag: string;
  }): Promise<void> {
    if (!this.webPushConfigured) return;

    const [prefRow, subsRows] = await Promise.all([
      this.db
        .select()
        .from(userNotificationPreferences)
        .where(eq(userNotificationPreferences.userId, params.userId))
        .limit(1),
      this.db
        .select()
        .from(pushSubscriptions)
        .where(eq(pushSubscriptions.userId, params.userId)),
    ]);

    if (subsRows.length === 0) return;

    const pref = prefRow[0];
    const webPushEnabled =
      pref?.webPushEnabled ?? DEFAULT_PREFERENCES.webPushEnabled;
    if (!webPushEnabled) return;

    const quiet = isWithinQuietHours(
      getCurrentKyivHour(),
      pref?.quietHoursEnabled ?? DEFAULT_PREFERENCES.quietHoursEnabled,
      pref?.quietHoursStart ?? DEFAULT_PREFERENCES.quietHoursStart,
      pref?.quietHoursEnd ?? DEFAULT_PREFERENCES.quietHoursEnd,
    );
    if (quiet) return;

    const payload: PushNotificationPayload = {
      title: params.title,
      body: truncatePreview(params.body, 180),
      url: params.url,
      tag: params.tag,
    };

    await this.dispatchPushToSubscriptions(subsRows, payload);
  }

  /**
   * Надсилає Web Push усім учасникам кімнати (крім відправника), які:
   * - не вимкнули сповіщення для цього чату (`is_muted = false`);
   * - не знаходяться зараз безпосередньо в цьому чаті онлайн;
   * - мають увімкнений Web Push і не в «тихих годинах».
   */
  async dispatchNewMessagePush(params: {
    roomId: number;
    roomTitleForUser: (userId: number) => string;
    senderUserId: number;
    senderName: string;
    content: string;
    recipientParticipants: Array<{ userId: number; isMuted: boolean }>;
  }): Promise<void> {
    if (!this.webPushConfigured) return;

    const eligibleUserIds = params.recipientParticipants
      .filter(
        (p) =>
          p.userId !== params.senderUserId &&
          !p.isMuted &&
          !this.realtime.isUserFocusingRoom(p.userId, params.roomId),
      )
      .map((p) => p.userId);

    if (eligibleUserIds.length === 0) return;

    const [prefsRows, subsRows] = await Promise.all([
      this.db
        .select()
        .from(userNotificationPreferences)
        .where(inArray(userNotificationPreferences.userId, eligibleUserIds)),
      this.db
        .select()
        .from(pushSubscriptions)
        .where(inArray(pushSubscriptions.userId, eligibleUserIds)),
    ]);

    if (subsRows.length === 0) return;

    const prefsByUser = new Map(prefsRows.map((p) => [p.userId, p]));
    const subsByUser = new Map<number, typeof subsRows>();
    for (const sub of subsRows) {
      const list = subsByUser.get(sub.userId) ?? [];
      list.push(sub);
      subsByUser.set(sub.userId, list);
    }

    const currentHour = getCurrentKyivHour();
    const preview = truncatePreview(params.content, 140);

    await Promise.all(
      eligibleUserIds.map(async (uid) => {
        const userSubs = subsByUser.get(uid);
        if (!userSubs || userSubs.length === 0) return;

        const pref = prefsByUser.get(uid);
        const webPushEnabled =
          pref?.webPushEnabled ?? DEFAULT_PREFERENCES.webPushEnabled;
        if (!webPushEnabled) return;

        const quiet = isWithinQuietHours(
          currentHour,
          pref?.quietHoursEnabled ?? DEFAULT_PREFERENCES.quietHoursEnabled,
          pref?.quietHoursStart ?? DEFAULT_PREFERENCES.quietHoursStart,
          pref?.quietHoursEnd ?? DEFAULT_PREFERENCES.quietHoursEnd,
        );
        if (quiet) return;

        const roomTitle = params.roomTitleForUser(uid);
        const payload: PushNotificationPayload = {
          title: roomTitle,
          body: `${params.senderName}: ${preview}`,
          url: `/chats/${params.roomId}`,
          tag: `thesis-hub-chat-${params.roomId}`,
          roomId: params.roomId,
        };

        await this.dispatchPushToSubscriptions(userSubs, payload);
      }),
    );
  }

  private async dispatchPushToSubscriptions(
    subs: Array<{
      id: number;
      endpoint: string;
      p256dh: string;
      auth: string;
    }>,
    payload: PushNotificationPayload,
  ): Promise<{ delivered: number; failed: number }> {
    const serialized = JSON.stringify(payload);
    let delivered = 0;
    let failed = 0;
    const staleIds: number[] = [];

    await Promise.all(
      subs.map(async (sub) => {
        try {
          await webPush.sendNotification(
            {
              endpoint: sub.endpoint,
              keys: { p256dh: sub.p256dh, auth: sub.auth },
            },
            serialized,
            { TTL: 3600 },
          );
          delivered += 1;
        } catch (err) {
          failed += 1;
          const statusCode = (err as { statusCode?: number }).statusCode;
          if (statusCode === 404 || statusCode === 410) {
            staleIds.push(sub.id);
          } else {
            this.logger.warn(
              `Помилка надсилання Web Push (id=${sub.id}): ${(err as Error).message}`,
            );
          }
        }
      }),
    );

    if (staleIds.length > 0) {
      await this.db
        .delete(pushSubscriptions)
        .where(inArray(pushSubscriptions.id, staleIds));
    }

    return { delivered, failed };
  }

  /**
   * Періодичний прохід email-доставки:
   * 1) Перше непрочитане повідомлення в чаті (після короткої затримки, якщо користувач не в чаті) -> 1 лист;
   *    наступні повідомлення не дублюються окремими листами, поки користувач не прочитає чат.
   * 2) Дайджест-нагадування раз на N годин, якщо у користувача досі лишилися непрочитані повідомлення.
   */
  async runEmailNotificationSweep(): Promise<void> {
    if (this.isSweeping) return;
    this.isSweeping = true;

    try {
      const result = await this.db.execute<Record<string, unknown>>(sql`
        WITH unread_stats AS (
          SELECT
            cp.room_id,
            cp.user_id,
            cp.last_read_message_id,
            cp.last_email_notified_message_id,
            cp.last_email_notified_at,
            MIN(cm.created_at) AS first_unread_created_at,
            MAX(cm.id) AS latest_unread_id,
            COUNT(*)::int AS unread_count
          FROM chat_participants cp
          INNER JOIN chat_rooms cr_active
            ON cr_active.id = cp.room_id
           AND cr_active.last_message_at IS NOT NULL
          INNER JOIN chat_messages cm
            ON cm.room_id = cp.room_id
           AND cm.id > cp.last_read_message_id
           AND cm.sender_user_id <> cp.user_id
           AND cm.deleted_at IS NULL
          WHERE cp.is_muted = FALSE
          GROUP BY
            cp.room_id,
            cp.user_id,
            cp.last_read_message_id,
            cp.last_email_notified_message_id,
            cp.last_email_notified_at
        )
        SELECT
          us.room_id,
          us.user_id,
          u.email,
          u.first_name AS recipient_first_name,
          u.last_name AS recipient_last_name,
          cr.room_type,
          cr.title AS room_title,
          tc.name AS campaign_name,
          peer.first_name AS peer_first_name,
          peer.last_name AS peer_last_name,
          us.last_read_message_id,
          us.last_email_notified_message_id,
          us.last_email_notified_at,
          us.first_unread_created_at,
          us.latest_unread_id,
          latest_msg.content AS latest_unread_content,
          sender.first_name AS latest_sender_first_name,
          sender.last_name AS latest_sender_last_name,
          us.unread_count,
          COALESCE(pref.email_mode, 'instant_and_digest'::chat_email_mode) AS email_mode,
          COALESCE(pref.email_instant_delay_minutes, 2) AS email_instant_delay_minutes,
          COALESCE(pref.email_digest_interval_hours, 12) AS email_digest_interval_hours,
          COALESCE(pref.quiet_hours_enabled, FALSE) AS quiet_hours_enabled,
          COALESCE(pref.quiet_hours_start, 22) AS quiet_hours_start,
          COALESCE(pref.quiet_hours_end, 8) AS quiet_hours_end,
          pref.last_digest_email_at
        FROM unread_stats us
        INNER JOIN users u ON u.id = us.user_id AND u.is_active = TRUE
        INNER JOIN chat_rooms cr ON cr.id = us.room_id
        LEFT JOIN thesis_campaigns tc ON tc.id = cr.campaign_id
        INNER JOIN chat_messages latest_msg ON latest_msg.id = us.latest_unread_id
        INNER JOIN users sender ON sender.id = latest_msg.sender_user_id
        LEFT JOIN user_notification_preferences pref ON pref.user_id = us.user_id
        LEFT JOIN users peer ON peer.id = CASE
          WHEN cr.room_type = 'supervision_direct' THEN
            CASE WHEN us.user_id = cr.supervisor_user_id THEN cr.student_user_id ELSE cr.supervisor_user_id END
          WHEN cr.room_type = 'admin_direct' THEN
            CASE WHEN us.user_id = cr.direct_user_low_id THEN cr.direct_user_high_id ELSE cr.direct_user_low_id END
          ELSE NULL
        END
        WHERE COALESCE(pref.email_mode, 'instant_and_digest'::chat_email_mode) <> 'off'
      `);

      const rows = result.rows as unknown as UnreadEmailCandidateRow[];
      if (rows.length === 0) return;

      const now = new Date();
      const nowMs = now.getTime();
      const currentHour = getCurrentKyivHour(now);
      const frontendUrl = this.config
        .get('FRONTEND_URL')
        .replace(/\/+$/, '');

      const byUser = new Map<number, UnreadEmailCandidateRow[]>();
      for (const row of rows) {
        const uid = Number(row.user_id);
        const list = byUser.get(uid) ?? [];
        list.push(row);
        byUser.set(uid, list);
      }

      for (const [userId, userRows] of byUser.entries()) {
        const sample = userRows[0];
        if (
          isWithinQuietHours(
            currentHour,
            Boolean(sample.quiet_hours_enabled),
            Number(sample.quiet_hours_start),
            Number(sample.quiet_hours_end),
          )
        ) {
          continue;
        }

        const recipientName = formatShortPersonName(
          sample.recipient_first_name,
          sample.recipient_last_name,
        );
        const emailMode = sample.email_mode;
        const instantDelayMs =
          Number(sample.email_instant_delay_minutes) * 60_000;
        const digestIntervalMs =
          Number(sample.email_digest_interval_hours) * 3_600_000;

        let sentInstantInThisSweep = false;

        if (emailMode === 'instant_and_digest') {
          for (const row of userRows) {
            const roomId = Number(row.room_id);
            const lastReadId = Number(row.last_read_message_id);
            const lastNotifiedId = Number(row.last_email_notified_message_id);
            const latestUnreadId = Number(row.latest_unread_id);

            if (lastNotifiedId > lastReadId) {
              continue;
            }

            if (this.realtime.isUserFocusingRoom(userId, roomId)) {
              continue;
            }

            const firstUnreadMs = new Date(
              row.first_unread_created_at,
            ).getTime();
            if (nowMs - firstUnreadMs < instantDelayMs) {
              continue;
            }

            const roomTitle = this.resolveRoomDisplayTitle(row);
            const senderName = formatShortPersonName(
              row.latest_sender_first_name,
              row.latest_sender_last_name,
            );

            try {
              await this.mailService.sendChatNewMessageEmail(sample.email, {
                recipientName,
                senderName,
                roomTitle,
                messagePreview: truncatePreview(row.latest_unread_content, 240),
                unreadCountInRoom: Number(row.unread_count),
                chatLink: `${frontendUrl}/chats/${roomId}`,
                settingsLink: `${frontendUrl}/profile`,
              });

              await this.db
                .update(chatParticipants)
                .set({
                  lastEmailNotifiedMessageId: latestUnreadId,
                  lastEmailNotifiedAt: now.toISOString(),
                })
                .where(
                  and(
                    eq(chatParticipants.roomId, roomId),
                    eq(chatParticipants.userId, userId),
                  ),
                );

              sentInstantInThisSweep = true;
            } catch (err) {
              this.logger.warn(
                `Не вдалося надіслати email-сповіщення про чат ${roomId} користувачу ${userId}: ${(err as Error).message}`,
              );
            }
          }
        }

        if (sentInstantInThisSweep) {
          continue;
        }

        const nonFocusedRooms = userRows.filter(
          (row) => !this.realtime.isUserFocusingRoom(userId, Number(row.room_id)),
        );
        if (nonFocusedRooms.length === 0) continue;

        const oldestUnreadMs = nonFocusedRooms.reduce((minMs, row) => {
          const ts = new Date(row.first_unread_created_at).getTime();
          return Math.min(minMs, ts);
        }, Number.POSITIVE_INFINITY);

        let lastContactMs = sample.last_digest_email_at
          ? new Date(sample.last_digest_email_at).getTime()
          : 0;

        if (emailMode === 'instant_and_digest') {
          for (const row of nonFocusedRooms) {
            if (row.last_email_notified_at) {
              const notifiedMs = new Date(row.last_email_notified_at).getTime();
              if (notifiedMs > lastContactMs) {
                lastContactMs = notifiedMs;
              }
            }
          }
        }

        if (
          !shouldSendDigestEmail({
            nowMs,
            oldestUnreadMs,
            lastContactMs,
            digestIntervalMs,
          })
        ) {
          continue;
        }

        const totalUnread = nonFocusedRooms.reduce(
          (acc, row) => acc + Number(row.unread_count),
          0,
        );

        try {
          await this.mailService.sendChatUnreadDigestEmail(sample.email, {
            recipientName,
            totalUnread,
            rooms: nonFocusedRooms.slice(0, 10).map((row) => ({
              roomTitle: this.resolveRoomDisplayTitle(row),
              unreadCount: Number(row.unread_count),
              lastSenderName: formatShortPersonName(
                row.latest_sender_first_name,
                row.latest_sender_last_name,
              ),
              lastMessagePreview: truncatePreview(
                row.latest_unread_content,
                140,
              ),
              chatLink: `${frontendUrl}/chats/${Number(row.room_id)}`,
            })),
            chatsLink: `${frontendUrl}/chats`,
            settingsLink: `${frontendUrl}/profile`,
          });

          await this.db
            .insert(userNotificationPreferences)
            .values({
              userId,
              lastDigestEmailAt: now.toISOString(),
            })
            .onConflictDoUpdate({
              target: userNotificationPreferences.userId,
              set: {
                lastDigestEmailAt: now.toISOString(),
              },
            });
        } catch (err) {
          this.logger.warn(
            `Не вдалося надіслати email-дайджест користувачу ${userId}: ${(err as Error).message}`,
          );
        }
      }
    } catch (err) {
      this.logger.error(
        `Помилка фонового проходу email-сповіщень чату: ${(err as Error).message}`,
      );
    } finally {
      this.isSweeping = false;
    }
  }

  private resolveRoomDisplayTitle(row: UnreadEmailCandidateRow): string {
    if (row.room_type === 'supervisor_group') {
      return row.room_title || row.campaign_name || 'Груповий чат керівника';
    }
    if (row.peer_first_name || row.peer_last_name) {
      const peerName = formatShortPersonName(
        row.peer_first_name ?? '',
        row.peer_last_name ?? '',
      );
      if (row.room_type === 'supervision_direct' && row.campaign_name) {
        return `${peerName} (${row.campaign_name})`;
      }
      return peerName;
    }
    return row.room_title || `Чат №${row.room_id}`;
  }
}
