import {
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { and, desc, eq, inArray, lt, sql } from 'drizzle-orm';
import type {
  CampaignStudentOverrideType,
  ThesisStatus,
} from '../campaigns/campaigns.types.js';
import {
  ChatNotificationsService,
  getCurrentKyivHour,
  isWithinQuietHours,
} from '../chats/chat-notifications.service.js';
import { ChatRealtimeService } from '../chats/chat-realtime.service.js';
import { AppConfigService } from '../config/app-config.service.js';
import { DRIZZLE, type DrizzleDB } from '../database/database.module.js';
import {
  systemNotifications,
  thesisCampaigns,
  userNotificationPreferences,
  users,
} from '../database/schema.js';
import { MailService } from '../mail/mail.service.js';
import type {
  SystemNotificationItem,
  SystemNotificationsListResponse,
  SystemNotificationType,
  SystemNotificationUnreadCountResponse,
} from './notifications.types.js';
import type { ListNotificationsQueryDto } from './dto/notifications.dto.js';

export interface NotificationDeliveryPolicy {
  toast: boolean;
  push: boolean;
  email: boolean;
}

/**
 * Політика доставки системних сповіщень за каналами:
 * - Ключові події заявок та призначень: дзвіночок + спливаюче сповіщення + Web Push + Email.
 * - Помірні події (оновлення статусу/теми КР, індивідуальний виняток): дзвіночок + toast + Web Push
 *   (email для статусу КР надсилається лише для фінальних станів через emailOverride).
 * - Тихі події (відкликання активної заявки, зміна квоти/участі керівника): лише дзвіночок у системі.
 */
export const SYSTEM_NOTIFICATION_DELIVERY_POLICY: Record<
  SystemNotificationType,
  NotificationDeliveryPolicy
> = {
  supervision_request_received: { toast: true, push: true, email: true },
  supervision_request_accepted: { toast: true, push: true, email: true },
  supervision_request_rejected: { toast: true, push: true, email: true },
  supervision_request_expired: { toast: true, push: true, email: true },
  thesis_assigned: { toast: true, push: true, email: true },
  thesis_unassigned: { toast: true, push: true, email: true },
  thesis_status_updated: { toast: true, push: true, email: false },
  campaign_student_override: { toast: true, push: true, email: false },
  supervision_request_withdrawn: { toast: false, push: false, email: false },
  campaign_supervisor_updated: { toast: false, push: false, email: false },
};

const THESIS_STATUS_LABELS_UK: Record<ThesisStatus, string> = {
  assigned: 'Керівника призначено',
  topic_submitted: 'Тему подано на затвердження',
  topic_approved: 'Тему затверджено',
  in_progress: 'Виконання роботи',
  ready_for_defense: 'Допущено до захисту',
  defended: 'Захищено',
  failed: 'Не захищено',
  withdrawn: 'Знято з участі',
};

const FINAL_THESIS_STATUSES = new Set<ThesisStatus>([
  'defended',
  'failed',
  'withdrawn',
]);

export interface CreateSystemNotificationInput {
  userId: number;
  type: SystemNotificationType;
  title: string;
  body: string;
  actionUrl?: string | null;
  campaignId?: number | null;
  emailOverride?: boolean;
  actionLabel?: string;
}

export interface QueueCascadeNotificationInput {
  campaignId: number;
  expired: Array<{
    studentUserId: number;
    supervisorUserId: number;
    reason: string;
  }>;
  promoted: Array<{
    studentUserId: number;
    supervisorUserId: number;
    proposedTitleUk: string | null;
  }>;
}

function clampText(value: string, maxLength: number): string {
  const trimmed = value.trim();
  if (trimmed.length <= maxLength) return trimmed;
  return `${trimmed.slice(0, maxLength - 1).trimEnd()}…`;
}

function formatFullName(user: {
  lastName: string;
  firstName: string;
  patronymic?: string | null;
}): string {
  return [user.lastName, user.firstName, user.patronymic]
    .filter((part): part is string => Boolean(part && part.trim()))
    .join(' ')
    .trim();
}

function formatShortName(user: {
  firstName: string;
  lastName: string;
}): string {
  return [user.firstName, user.lastName].filter(Boolean).join(' ').trim();
}

function toNotificationItem(
  row: typeof systemNotifications.$inferSelect,
): SystemNotificationItem {
  return {
    id: row.id,
    type: row.type,
    title: row.title,
    body: row.body,
    actionUrl: row.actionUrl,
    campaignId: row.campaignId,
    isRead: row.isRead,
    readAt: row.readAt,
    createdAt: row.createdAt,
  };
}

@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);

  constructor(
    @Inject(DRIZZLE) private readonly db: DrizzleDB,
    private readonly config: AppConfigService,
    private readonly mailService: MailService,
    private readonly realtime: ChatRealtimeService,
    private readonly chatNotifications: ChatNotificationsService,
  ) {}

  async listForUser(
    userId: number,
    query: ListNotificationsQueryDto,
  ): Promise<SystemNotificationsListResponse> {
    const limit = query.limit ?? 20;
    const conditions = [eq(systemNotifications.userId, userId)];

    if (query.unreadOnly) {
      conditions.push(eq(systemNotifications.isRead, false));
    }
    if (query.beforeId !== undefined) {
      conditions.push(lt(systemNotifications.id, query.beforeId));
    }

    const [rows, unreadCount] = await Promise.all([
      this.db
        .select()
        .from(systemNotifications)
        .where(and(...conditions))
        .orderBy(desc(systemNotifications.id))
        .limit(limit + 1),
      this.countUnread(userId),
    ]);

    const hasMore = rows.length > limit;
    const pageRows = hasMore ? rows.slice(0, limit) : rows;

    return {
      items: pageRows.map(toNotificationItem),
      unreadCount,
      hasMore,
    };
  }

  async getUnreadCount(
    userId: number,
  ): Promise<SystemNotificationUnreadCountResponse> {
    const unreadCount = await this.countUnread(userId);
    return { unreadCount };
  }

  async markAsRead(
    userId: number,
    notificationId: number,
  ): Promise<{ notification: SystemNotificationItem; unreadCount: number }> {
    const [existing] = await this.db
      .select()
      .from(systemNotifications)
      .where(
        and(
          eq(systemNotifications.id, notificationId),
          eq(systemNotifications.userId, userId),
        ),
      )
      .limit(1);

    if (!existing) {
      throw new NotFoundException('Сповіщення не знайдено');
    }

    let updatedRow = existing;
    if (!existing.isRead) {
      const nowIso = new Date().toISOString();
      const [updated] = await this.db
        .update(systemNotifications)
        .set({ isRead: true, readAt: nowIso })
        .where(
          and(
            eq(systemNotifications.id, notificationId),
            eq(systemNotifications.userId, userId),
          ),
        )
        .returning();
      if (updated) {
        updatedRow = updated;
      }
    }

    const unreadCount = await this.countUnread(userId);
    this.realtime.emitSystemNotificationRead(userId, {
      notificationId: updatedRow.id,
      unreadCount,
    });

    return {
      notification: toNotificationItem(updatedRow),
      unreadCount,
    };
  }

  async markAllAsRead(
    userId: number,
  ): Promise<{ updatedCount: number; unreadCount: number }> {
    const nowIso = new Date().toISOString();
    const updated = await this.db
      .update(systemNotifications)
      .set({ isRead: true, readAt: nowIso })
      .where(
        and(
          eq(systemNotifications.userId, userId),
          eq(systemNotifications.isRead, false),
        ),
      )
      .returning({ id: systemNotifications.id });

    this.realtime.emitSystemNotificationRead(userId, {
      notificationId: null,
      unreadCount: 0,
    });

    return {
      updatedCount: updated.length,
      unreadCount: 0,
    };
  }

  /**
   * Створює запис у журналі сповіщень та виконує доставку по активних каналах
   * (WebSocket, Web Push, Email) відповідно до політики події та налаштувань користувача.
   * Помилки зовнішніх каналів логуються і не переривають основну бізнес-операцію.
   */
  async createAndDispatch(
    input: CreateSystemNotificationInput,
  ): Promise<SystemNotificationItem | null> {
    const title = clampText(input.title, 200);
    const body = clampText(input.body, 1000);
    const actionUrl = input.actionUrl
      ? clampText(input.actionUrl, 300)
      : null;

    if (!title || !body) {
      return null;
    }

    const policy = SYSTEM_NOTIFICATION_DELIVERY_POLICY[input.type];
    const shouldPush = policy.push;
    const shouldEmail = input.emailOverride ?? policy.email;

    try {
      const [inserted] = await this.db
        .insert(systemNotifications)
        .values({
          userId: input.userId,
          type: input.type,
          title,
          body,
          actionUrl,
          campaignId: input.campaignId ?? null,
        })
        .returning();

      if (!inserted) {
        return null;
      }

      const item = toNotificationItem(inserted);

      this.realtime.emitSystemNotification(input.userId, {
        notification: item,
        showToast: policy.toast,
      });

      const externalDeliveries: Array<Promise<void>> = [];

      if (shouldPush) {
        externalDeliveries.push(
          this.chatNotifications
            .dispatchSystemEventPush({
              userId: input.userId,
              title,
              body,
              url: actionUrl ?? '/campaigns',
              tag: `thesis-hub-sys-${item.id}`,
            })
            .catch((err) => {
              this.logger.warn(
                `Помилка Web Push системного сповіщення #${item.id}: ${(err as Error).message}`,
              );
            }),
        );
      }

      if (shouldEmail) {
        externalDeliveries.push(
          this.dispatchSystemEventEmail({
            userId: input.userId,
            title,
            body,
            actionUrl,
            actionLabel: input.actionLabel,
          }).catch((err) => {
            this.logger.warn(
              `Помилка Email системного сповіщення #${item.id}: ${(err as Error).message}`,
            );
          }),
        );
      }

      if (externalDeliveries.length > 0) {
        await Promise.all(externalDeliveries);
      }

      return item;
    } catch (err) {
      this.logger.warn(
        `Не вдалося створити системне сповіщення (${input.type}) для користувача #${input.userId}: ${(err as Error).message}`,
      );
      return null;
    }
  }

  async notifySupervisionRequestReceived(params: {
    campaignId: number;
    supervisorUserId: number;
    studentUserId: number;
    proposedTitleUk: string | null;
    fromQueue?: boolean;
  }): Promise<void> {
    const context = await this.loadNamesContext(params.campaignId, [
      params.studentUserId,
    ]);
    if (!context) return;

    const studentName =
      context.userNames.get(params.studentUserId) ?? 'Студент';
    const titleSuffix = params.proposedTitleUk?.trim()
      ? ` Запропонована тема: «${clampText(params.proposedTitleUk, 200)}».`
      : '';
    const queueNote = params.fromQueue
      ? ' Заявка автоматично перейшла з черги пріоритетів і потребує вашого розгляду.'
      : '';

    await this.createAndDispatch({
      userId: params.supervisorUserId,
      type: 'supervision_request_received',
      title: 'Нова заявка на керівництво',
      body: `Студент ${studentName} подав(-ла) заявку на керівництво в кампанії «${context.campaignName}».${titleSuffix}${queueNote}`,
      actionUrl: `/campaigns/${params.campaignId}`,
      campaignId: params.campaignId,
      actionLabel: 'Розглянути заявку',
    });
  }

  async notifySupervisionRequestAccepted(params: {
    campaignId: number;
    studentUserId: number;
    supervisorUserId: number;
    comment?: string | null;
  }): Promise<void> {
    const context = await this.loadNamesContext(params.campaignId, [
      params.supervisorUserId,
    ]);
    if (!context) return;

    const supervisorName =
      context.userNames.get(params.supervisorUserId) ?? 'Науковий керівник';
    const commentLine = params.comment?.trim()
      ? ` Коментар керівника: «${clampText(params.comment, 300)}».`
      : '';

    await this.createAndDispatch({
      userId: params.studentUserId,
      type: 'supervision_request_accepted',
      title: 'Заявку на керівництво прийнято',
      body: `${supervisorName} прийняв(-ла) вашу заявку в кампанії «${context.campaignName}» та закріплений(-а) вашим науковим керівником.${commentLine}`,
      actionUrl: `/campaigns/${params.campaignId}`,
      campaignId: params.campaignId,
      actionLabel: 'Відкрити кампанію',
    });
  }

  async notifySupervisionRequestRejected(params: {
    campaignId: number;
    studentUserId: number;
    supervisorUserId: number;
    comment?: string | null;
    promotedSupervisorUserId?: number | null;
  }): Promise<void> {
    const userIds = [params.supervisorUserId];
    if (params.promotedSupervisorUserId) {
      userIds.push(params.promotedSupervisorUserId);
    }
    const context = await this.loadNamesContext(params.campaignId, userIds);
    if (!context) return;

    const supervisorName =
      context.userNames.get(params.supervisorUserId) ?? 'Науковий керівник';
    const commentLine = params.comment?.trim()
      ? ` Коментар: «${clampText(params.comment, 300)}».`
      : '';

    let queueLine: string;
    if (params.promotedSupervisorUserId) {
      const nextSupervisorName =
        context.userNames.get(params.promotedSupervisorUserId) ??
        'наступного керівника';
      queueLine = ` Наступну заявку з вашої черги автоматично активовано та надіслано керівнику ${nextSupervisorName}.`;
    } else {
      queueLine =
        ' У вашій черзі немає інших активних заявок — оберіть іншого наукового керівника.';
    }

    await this.createAndDispatch({
      userId: params.studentUserId,
      type: 'supervision_request_rejected',
      title: 'Заявку на керівництво відхилено',
      body: `${supervisorName} відхилив(-ла) вашу заявку в кампанії «${context.campaignName}».${commentLine}${queueLine}`,
      actionUrl: `/campaigns/${params.campaignId}`,
      campaignId: params.campaignId,
      actionLabel: 'Переглянути чергу заявок',
    });
  }

  async notifySupervisionRequestWithdrawn(params: {
    campaignId: number;
    supervisorUserId: number;
    studentUserId: number;
  }): Promise<void> {
    const context = await this.loadNamesContext(params.campaignId, [
      params.studentUserId,
    ]);
    if (!context) return;

    const studentName =
      context.userNames.get(params.studentUserId) ?? 'Студент';

    await this.createAndDispatch({
      userId: params.supervisorUserId,
      type: 'supervision_request_withdrawn',
      title: 'Студент відкликав заявку',
      body: `${studentName} відкликав(-ла) свою активну заявку на керівництво в кампанії «${context.campaignName}».`,
      actionUrl: `/campaigns/${params.campaignId}`,
      campaignId: params.campaignId,
    });
  }

  async notifyQueueCascade(
    input: QueueCascadeNotificationInput,
  ): Promise<void> {
    if (input.expired.length === 0 && input.promoted.length === 0) {
      return;
    }

    const userIdSet = new Set<number>();
    for (const item of input.expired) {
      userIdSet.add(item.studentUserId);
      userIdSet.add(item.supervisorUserId);
    }
    for (const item of input.promoted) {
      userIdSet.add(item.studentUserId);
      userIdSet.add(item.supervisorUserId);
    }

    const context = await this.loadNamesContext(
      input.campaignId,
      Array.from(userIdSet),
    );
    if (!context) return;

    const promotedByStudent = new Map<
      number,
      { supervisorUserId: number; proposedTitleUk: string | null }
    >();
    for (const item of input.promoted) {
      promotedByStudent.set(item.studentUserId, {
        supervisorUserId: item.supervisorUserId,
        proposedTitleUk: item.proposedTitleUk,
      });
    }

    const tasks: Array<Promise<unknown>> = [];

    for (const item of input.expired) {
      const supervisorName =
        context.userNames.get(item.supervisorUserId) ?? 'Науковий керівник';
      const promoted = promotedByStudent.get(item.studentUserId);
      const nextStepNote = promoted
        ? ` Наступну заявку з вашої черги автоматично надіслано керівнику ${context.userNames.get(promoted.supervisorUserId) ?? 'із черги'}.`
        : ' У вашій черзі не залишилося доступних заявок — оберіть іншого керівника.';

      tasks.push(
        this.createAndDispatch({
          userId: item.studentUserId,
          type: 'supervision_request_expired',
          title: 'Заявку скасовано автоматично',
          body: `Ваша заявка до керівника ${supervisorName} у кампанії «${context.campaignName}» втратила актуальність (${item.reason}).${nextStepNote}`,
          actionUrl: `/campaigns/${input.campaignId}`,
          campaignId: input.campaignId,
          actionLabel: 'Переглянути заявки',
        }),
      );
    }

    for (const item of input.promoted) {
      const studentName =
        context.userNames.get(item.studentUserId) ?? 'Студент';
      const titleSuffix = item.proposedTitleUk?.trim()
        ? ` Запропонована тема: «${clampText(item.proposedTitleUk, 200)}».`
        : '';

      tasks.push(
        this.createAndDispatch({
          userId: item.supervisorUserId,
          type: 'supervision_request_received',
          title: 'Нова заявка на керівництво',
          body: `Студент ${studentName} подав(-ла) заявку на керівництво в кампанії «${context.campaignName}».${titleSuffix} Заявка автоматично перейшла з черги пріоритетів і потребує вашого розгляду.`,
          actionUrl: `/campaigns/${input.campaignId}`,
          campaignId: input.campaignId,
          actionLabel: 'Розглянути заявку',
        }),
      );
    }

    await Promise.all(tasks);
  }

  async notifyThesisAssigned(params: {
    campaignId: number;
    studentUserId: number;
    supervisorUserId: number;
    titleUk?: string | null;
    isReassignment?: boolean;
    previousSupervisorUserId?: number | null;
  }): Promise<void> {
    const userIds = [params.studentUserId, params.supervisorUserId];
    if (params.previousSupervisorUserId) {
      userIds.push(params.previousSupervisorUserId);
    }
    const context = await this.loadNamesContext(params.campaignId, userIds);
    if (!context) return;

    const studentName =
      context.userNames.get(params.studentUserId) ?? 'Студент';
    const supervisorName =
      context.userNames.get(params.supervisorUserId) ?? 'Науковий керівник';
    const titleNote = params.titleUk?.trim()
      ? ` Тема роботи: «${clampText(params.titleUk, 220)}».`
      : '';

    const tasks: Array<Promise<unknown>> = [];

    if (params.isReassignment) {
      tasks.push(
        this.createAndDispatch({
          userId: params.studentUserId,
          type: 'thesis_assigned',
          title: 'Змінено наукового керівника',
          body: `Адміністратор призначив вам нового наукового керівника — ${supervisorName} — у кампанії «${context.campaignName}».${titleNote}`,
          actionUrl: `/campaigns/${params.campaignId}`,
          campaignId: params.campaignId,
          actionLabel: 'Переглянути роботу',
        }),
      );

      tasks.push(
        this.createAndDispatch({
          userId: params.supervisorUserId,
          type: 'thesis_assigned',
          title: 'Закріплено студента для керівництва',
          body: `Адміністратор перепризначив вам студента ${studentName} у кампанії «${context.campaignName}».${titleNote}`,
          actionUrl: `/campaigns/${params.campaignId}`,
          campaignId: params.campaignId,
          actionLabel: 'Відкрити кампанію',
        }),
      );

      if (
        params.previousSupervisorUserId &&
        params.previousSupervisorUserId !== params.supervisorUserId
      ) {
        tasks.push(
          this.createAndDispatch({
            userId: params.previousSupervisorUserId,
            type: 'thesis_unassigned',
            title: 'Знято закріплення студента',
            body: `Адміністратор перепризначив студента ${studentName} іншому керівнику в кампанії «${context.campaignName}».`,
            actionUrl: `/campaigns/${params.campaignId}`,
            campaignId: params.campaignId,
            actionLabel: 'Відкрити кампанію',
          }),
        );
      }
    } else {
      tasks.push(
        this.createAndDispatch({
          userId: params.studentUserId,
          type: 'thesis_assigned',
          title: 'Призначено наукового керівника',
          body: `Адміністратор призначив вам наукового керівника ${supervisorName} у кампанії «${context.campaignName}».${titleNote}`,
          actionUrl: `/campaigns/${params.campaignId}`,
          campaignId: params.campaignId,
          actionLabel: 'Переглянути роботу',
        }),
      );

      tasks.push(
        this.createAndDispatch({
          userId: params.supervisorUserId,
          type: 'thesis_assigned',
          title: 'Закріплено студента для керівництва',
          body: `Адміністратор закріпив за вами студента ${studentName} у кампанії «${context.campaignName}».${titleNote}`,
          actionUrl: `/campaigns/${params.campaignId}`,
          campaignId: params.campaignId,
          actionLabel: 'Відкрити кампанію',
        }),
      );
    }

    await Promise.all(tasks);
  }

  async notifyThesisUnassigned(params: {
    campaignId: number;
    studentUserId: number;
    supervisorUserId: number;
  }): Promise<void> {
    const context = await this.loadNamesContext(params.campaignId, [
      params.studentUserId,
      params.supervisorUserId,
    ]);
    if (!context) return;

    const studentName =
      context.userNames.get(params.studentUserId) ?? 'Студент';
    const supervisorName =
      context.userNames.get(params.supervisorUserId) ?? 'Науковий керівник';

    await Promise.all([
      this.createAndDispatch({
        userId: params.studentUserId,
        type: 'thesis_unassigned',
        title: 'Закріплення керівника знято',
        body: `Адміністратор зняв закріплення за керівником ${supervisorName} у кампанії «${context.campaignName}». За потреби ви можете подати нові заявки.`,
        actionUrl: `/campaigns/${params.campaignId}`,
        campaignId: params.campaignId,
        actionLabel: 'Перейти до кампанії',
      }),
      this.createAndDispatch({
        userId: params.supervisorUserId,
        type: 'thesis_unassigned',
        title: 'Знято закріплення студента',
        body: `Адміністратор зняв закріплення студента ${studentName} за вами у кампанії «${context.campaignName}». Місце у вашій квоті звільнилося.`,
        actionUrl: `/campaigns/${params.campaignId}`,
        campaignId: params.campaignId,
        actionLabel: 'Перейти до кампанії',
      }),
    ]);
  }

  async notifyThesisStatusUpdated(params: {
    campaignId: number;
    studentUserId: number;
    prevStatus: ThesisStatus;
    nextStatus: ThesisStatus;
    titleChanged: boolean;
    nextTitleUk: string | null;
  }): Promise<void> {
    const statusChanged = params.prevStatus !== params.nextStatus;
    if (!statusChanged && !params.titleChanged) return;

    const context = await this.loadNamesContext(params.campaignId, []);
    if (!context) return;

    const statusLabel = THESIS_STATUS_LABELS_UK[params.nextStatus];
    const parts: string[] = [];

    if (statusChanged) {
      parts.push(
        `Статус вашої кваліфікаційної роботи в кампанії «${context.campaignName}» змінено на «${statusLabel}».`,
      );
    } else {
      parts.push(
        `Адміністратор оновив назву вашої кваліфікаційної роботи в кампанії «${context.campaignName}».`,
      );
    }

    if (params.titleChanged && params.nextTitleUk?.trim()) {
      parts.push(`Актуальна тема: «${clampText(params.nextTitleUk, 220)}».`);
    }

    if (statusChanged && params.nextStatus === 'defended') {
      parts.push(
        'Вітаємо із захистом! Ви вже можете залишити анонімний відгук про співпрацю з науковим керівником на сторінці кампанії.',
      );
    }

    const title = statusChanged
      ? `Статус роботи: ${statusLabel}`
      : 'Оновлено тему кваліфікаційної роботи';

    const shouldSendEmail =
      statusChanged && FINAL_THESIS_STATUSES.has(params.nextStatus);

    await this.createAndDispatch({
      userId: params.studentUserId,
      type: 'thesis_status_updated',
      title,
      body: parts.join(' '),
      actionUrl: `/campaigns/${params.campaignId}`,
      campaignId: params.campaignId,
      emailOverride: shouldSendEmail,
      actionLabel:
        params.nextStatus === 'defended'
          ? 'Залишити анонімний відгук'
          : 'Переглянути роботу',
    });
  }

  async notifyCampaignStudentOverride(params: {
    campaignId: number;
    studentUserId: number;
    overrideType: CampaignStudentOverrideType;
    reason?: string | null;
  }): Promise<void> {
    const context = await this.loadNamesContext(params.campaignId, []);
    if (!context) return;

    const reasonLine = params.reason?.trim()
      ? ` Причина: ${clampText(params.reason, 300)}.`
      : '';

    if (params.overrideType === 'include') {
      await this.createAndDispatch({
        userId: params.studentUserId,
        type: 'campaign_student_override',
        title: 'Вас додано до кампанії кваліфікаційних робіт',
        body: `Адміністратор індивідуально включив(-ла) вас до списку учасників кампанії «${context.campaignName}».${reasonLine}`,
        actionUrl: `/campaigns/${params.campaignId}`,
        campaignId: params.campaignId,
      });
    } else {
      await this.createAndDispatch({
        userId: params.studentUserId,
        type: 'campaign_student_override',
        title: 'Вас виключено з кампанії кваліфікаційних робіт',
        body: `Адміністратор виключив(-ла) вас зі списку учасників кампанії «${context.campaignName}».${reasonLine}`,
        actionUrl: '/campaigns',
        campaignId: params.campaignId,
      });
    }
  }

  async notifyCampaignSupervisorUpdated(params: {
    campaignId: number;
    supervisorUserId: number;
    kind: 'invited' | 'disabled' | 'enabled' | 'quota_changed' | 'reset';
    maxStudents?: number | null;
  }): Promise<void> {
    const context = await this.loadNamesContext(params.campaignId, []);
    if (!context) return;

    let title = 'Оновлено налаштування участі в кампанії';
    let body: string;

    const quotaLabel =
      params.maxStudents !== null && params.maxStudents !== undefined
        ? `${params.maxStudents}`
        : 'типова квота кампанії';

    switch (params.kind) {
      case 'invited':
        title = 'Вас залучено до кампанії кваліфікаційних робіт';
        body = `Адміністратор додав вас як керівника до кампанії «${context.campaignName}» (квота: ${quotaLabel}).`;
        break;
      case 'disabled':
        title = 'Участь у кампанії вимкнено';
        body = `Адміністратор вимкнув вашу участь у кампанії «${context.campaignName}».`;
        break;
      case 'enabled':
        title = 'Участь у кампанії відновлено';
        body = `Адміністратор відновив вашу участь у кампанії «${context.campaignName}» (квота: ${quotaLabel}).`;
        break;
      case 'quota_changed':
        title = 'Змінено квоту наукового керівника';
        body = `Адміністратор оновив вашу квоту в кампанії «${context.campaignName}»: ${quotaLabel}.`;
        break;
      case 'reset':
        title = 'Скинуто індивідуальні налаштування в кампанії';
        body = `Адміністратор скинув індивідуальні налаштування вашої участі в кампанії «${context.campaignName}» до стандартних.`;
        break;
    }

    await this.createAndDispatch({
      userId: params.supervisorUserId,
      type: 'campaign_supervisor_updated',
      title,
      body,
      actionUrl:
        params.kind === 'disabled'
          ? '/campaigns'
          : `/campaigns/${params.campaignId}`,
      campaignId: params.campaignId,
    });
  }

  private async countUnread(userId: number): Promise<number> {
    const [row] = await this.db
      .select({ total: sql<number>`count(*)::int` })
      .from(systemNotifications)
      .where(
        and(
          eq(systemNotifications.userId, userId),
          eq(systemNotifications.isRead, false),
        ),
      );
    return Number(row?.total ?? 0);
  }

  private async dispatchSystemEventEmail(params: {
    userId: number;
    title: string;
    body: string;
    actionUrl: string | null;
    actionLabel?: string;
  }): Promise<void> {
    const [userRow, prefRow] = await Promise.all([
      this.db
        .select({
          email: users.email,
          firstName: users.firstName,
          lastName: users.lastName,
          isActive: users.isActive,
        })
        .from(users)
        .where(eq(users.id, params.userId))
        .limit(1),
      this.db
        .select()
        .from(userNotificationPreferences)
        .where(eq(userNotificationPreferences.userId, params.userId))
        .limit(1),
    ]);

    const user = userRow[0];
    if (!user || !user.isActive) return;

    const pref = prefRow[0];
    const systemEventsEmailEnabled = pref?.systemEventsEmailEnabled ?? true;
    if (!systemEventsEmailEnabled) return;

    const quiet = isWithinQuietHours(
      getCurrentKyivHour(),
      pref?.quietHoursEnabled ?? false,
      pref?.quietHoursStart ?? 22,
      pref?.quietHoursEnd ?? 8,
    );
    if (quiet) return;

    const frontendUrl = this.config
      .get('FRONTEND_URL')
      .replace(/\/+$/, '');
    const actionLink = params.actionUrl
      ? `${frontendUrl}${params.actionUrl.startsWith('/') ? '' : '/'}${params.actionUrl}`
      : null;

    await this.mailService.sendSystemEventNotificationEmail(user.email, {
      recipientName: formatShortName(user),
      title: params.title,
      body: params.body,
      actionLink,
      actionLabel: params.actionLabel,
      settingsLink: `${frontendUrl}/profile`,
    });
  }

  private async loadNamesContext(
    campaignId: number,
    userIds: number[],
  ): Promise<{ campaignName: string; userNames: Map<number, string> } | null> {
    const uniqueUserIds = Array.from(new Set(userIds));

    const [campaignRows, userRows] = await Promise.all([
      this.db
        .select({ name: thesisCampaigns.name })
        .from(thesisCampaigns)
        .where(eq(thesisCampaigns.id, campaignId))
        .limit(1),
      uniqueUserIds.length > 0
        ? this.db
            .select({
              id: users.id,
              firstName: users.firstName,
              lastName: users.lastName,
              patronymic: users.patronymic,
            })
            .from(users)
            .where(inArray(users.id, uniqueUserIds))
        : Promise.resolve([]),
    ]);

    const campaign = campaignRows[0];
    if (!campaign) return null;

    const userNames = new Map<number, string>();
    for (const u of userRows) {
      userNames.set(u.id, formatFullName(u));
    }

    return {
      campaignName: campaign.name,
      userNames,
    };
  }
}
