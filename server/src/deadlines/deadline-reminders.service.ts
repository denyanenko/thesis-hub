import {
  Inject,
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { AppConfigService } from '../config/app-config.service.js';
import { DRIZZLE, type DrizzleDB } from '../database/database.constants.js';
import { LOCK_NS_DB_MAINTENANCE } from '../database/database-maintenance.service.js';
import {
  campaignGroups,
  campaignStudentOverrides,
  deadlineReminderLogs,
  deadlineSubmissions,
  deadlines,
  students,
  theses,
  thesisCampaigns,
  users,
} from '../database/schema.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { DeadlinesService } from './deadlines.service.js';

export const DEADLINE_REMINDERS_LOCK_ID = 2;
export const DEADLINE_REMINDERS_INITIAL_DELAY_MS = 90_000;
export const DEADLINE_REMINDERS_INTERVAL_MS = 15 * 60 * 1000;

const HOUR_MS = 60 * 60 * 1000;

function formatKyivDate(iso: string): string {
  try {
    return new Intl.DateTimeFormat('uk-UA', {
      timeZone: 'Europe/Kyiv',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

@Injectable()
export class DeadlineRemindersService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(DeadlineRemindersService.name);
  private initialTimer: NodeJS.Timeout | null = null;
  private intervalTimer: NodeJS.Timeout | null = null;
  private running = false;

  constructor(
    @Inject(DRIZZLE) private readonly db: DrizzleDB,
    private readonly config: AppConfigService,
    private readonly notifications: NotificationsService,
    private readonly deadlinesService: DeadlinesService,
  ) {}

  onModuleInit(): void {
    if (this.config.get('NODE_ENV') === 'test') {
      return;
    }

    this.initialTimer = setTimeout(() => {
      this.initialTimer = null;
      void this.runReminderSweep();
    }, DEADLINE_REMINDERS_INITIAL_DELAY_MS);
    this.initialTimer.unref();

    this.intervalTimer = setInterval(() => {
      void this.runReminderSweep();
    }, DEADLINE_REMINDERS_INTERVAL_MS);
    this.intervalTimer.unref();
  }

  onModuleDestroy(): void {
    if (this.initialTimer) {
      clearTimeout(this.initialTimer);
      this.initialTimer = null;
    }
    if (this.intervalTimer) {
      clearInterval(this.intervalTimer);
      this.intervalTimer = null;
    }
  }

  async runReminderSweep(): Promise<boolean> {
    if (this.running) {
      return false;
    }

    this.running = true;
    try {
      const remindersToSend: Array<{
        userId: number;
        campaignId: number | null;
        title: string;
        body: string;
        actionUrl: string;
        sendEmail: boolean;
      }> = [];
      const overdueThesisIds = new Set<number>();

      const executed = await this.db.transaction(async (tx) => {
        const lockRes = await tx.execute(
          sql`SELECT pg_try_advisory_xact_lock(${LOCK_NS_DB_MAINTENANCE}, ${DEADLINE_REMINDERS_LOCK_ID}) AS acquired`,
        );
        const acquired = Boolean(
          (lockRes.rows as Array<{ acquired?: boolean }> | undefined)?.[0]
            ?.acquired,
        );
        if (!acquired) {
          return false;
        }

        const nowMs = Date.now();
        const windowStartIso = new Date(nowMs - 48 * HOUR_MS).toISOString();
        const windowEndIso = new Date(nowMs + 72 * HOUR_MS).toISOString();

        // 1. Candidate deadlines within [now - 48h, now + 72h]
        const candidateDeadlines = await tx
          .select()
          .from(deadlines)
          .where(
            and(
              sql`${deadlines.kind} <> 'info'`,
              sql`${deadlines.dueAt} >= ${windowStartIso}`,
              sql`${deadlines.dueAt} <= ${windowEndIso}`,
            ),
          );

        if (candidateDeadlines.length > 0) {
          const deadlineIds = candidateDeadlines.map((d) => d.id);
          const campaignIds = Array.from(
            new Set(
              candidateDeadlines
                .map((d) => d.campaignId)
                .filter((id): id is number => id !== null),
            ),
          );

          const [subs, campaignRows, thesisRows] = await Promise.all([
            tx
              .select()
              .from(deadlineSubmissions)
              .where(inArray(deadlineSubmissions.deadlineId, deadlineIds)),
            campaignIds.length > 0
              ? tx
                  .select({
                    id: thesisCampaigns.id,
                    status: thesisCampaigns.status,
                    name: thesisCampaigns.name,
                  })
                  .from(thesisCampaigns)
                  .where(inArray(thesisCampaigns.id, campaignIds))
              : Promise.resolve([]),
            campaignIds.length > 0
              ? tx
                  .select({
                    id: theses.id,
                    campaignId: theses.campaignId,
                    studentUserId: theses.studentUserId,
                    supervisorUserId: theses.supervisorUserId,
                    groupId: theses.groupId,
                    status: theses.status,
                  })
                  .from(theses)
                  .where(
                    and(
                      inArray(theses.campaignId, campaignIds),
                      sql`${theses.status} <> 'withdrawn'`,
                    ),
                  )
              : Promise.resolve([]),
          ]);

          const campaignMap = new Map(campaignRows.map((c) => [c.id, c]));
          const completedSet = new Set<string>();
          for (const s of subs) {
            if (s.status === 'completed') {
              completedSet.add(`${s.deadlineId}:${s.userId}`);
            }
          }

          for (const d of candidateDeadlines) {
            if (d.scope !== 'personal' && d.campaignId !== null) {
              const camp = campaignMap.get(d.campaignId);
              if (!camp || camp.status === 'draft' || camp.status === 'completed') {
                continue;
              }
            }

            const dueMs = new Date(d.dueAt).getTime();
            const diffMs = dueMs - nowMs;

            let reminderKey: 'before_72h' | 'before_24h' | 'overdue' | null =
              null;
            if (diffMs < 0) {
              reminderKey = 'overdue';
            } else if (diffMs <= 24 * HOUR_MS) {
              reminderKey = 'before_24h';
            } else if (diffMs <= 72 * HOUR_MS) {
              reminderKey = 'before_72h';
            }

            if (!reminderKey) continue;

            // Resolve recipients
            const recipientUserIds: number[] = [];
            if (d.scope === 'personal' && d.ownerUserId !== null) {
              if (!completedSet.has(`${d.id}:${d.ownerUserId}`)) {
                recipientUserIds.push(d.ownerUserId);
              }
            } else if (d.campaignId !== null) {
              for (const t of thesisRows) {
                if (t.campaignId !== d.campaignId) continue;
                if (d.scope === 'group' && t.groupId !== d.groupId) continue;
                if (
                  d.scope === 'supervisor_group' &&
                  t.supervisorUserId !== d.supervisorUserId
                ) {
                  continue;
                }
                if (d.scope === 'thesis' && t.id !== d.thesisId) continue;

                if (!completedSet.has(`${d.id}:${t.studentUserId}`)) {
                  recipientUserIds.push(t.studentUserId);
                  if (reminderKey === 'overdue' && d.countsForStats) {
                    overdueThesisIds.add(t.id);
                  }
                }
              }
            }

            const uniqueRecipients = Array.from(new Set(recipientUserIds));
            if (uniqueRecipients.length === 0) continue;

            const insertedLogs = await tx
              .insert(deadlineReminderLogs)
              .values(
                uniqueRecipients.map((uid) => ({
                  deadlineId: d.id,
                  campaignId: d.campaignId,
                  userId: uid,
                  reminderKey,
                })),
              )
              .onConflictDoNothing()
              .returning({ userId: deadlineReminderLogs.userId });

            if (insertedLogs.length === 0) continue;

            const dateStr = formatKyivDate(d.dueAt);
            const title =
              reminderKey === 'overdue'
                ? 'Прострочено дедлайн'
                : reminderKey === 'before_24h'
                  ? 'Дедлайн менш ніж за 24 години'
                  : 'Нагадування про дедлайн (за 3 дні)';
            const body =
              reminderKey === 'overdue'
                ? `Минув термін виконання етапу «${d.title}» (до ${dateStr}). Перевірте статус у календарі.`
                : `Наближається термін виконання етапу «${d.title}» (до ${dateStr}).`;
            const actionUrl = d.campaignId
              ? `/calendar?campaignId=${d.campaignId}`
              : '/calendar';
            const sendEmail = reminderKey !== 'before_72h';

            for (const row of insertedLogs) {
              remindersToSend.push({
                userId: row.userId,
                campaignId: d.campaignId,
                title,
                body,
                actionUrl,
                sendEmail,
              });
            }
          }
        }

        // 2. Virtual system reminder: 24h before selection_ends_at for unassigned students
        const selectionCampaigns = await tx
          .select()
          .from(thesisCampaigns)
          .where(
            and(
              eq(thesisCampaigns.status, 'supervisor_selection'),
              sql`${thesisCampaigns.selectionEndsAt} IS NOT NULL`,
              sql`${thesisCampaigns.selectionEndsAt} > now()`,
              sql`${thesisCampaigns.selectionEndsAt} <= ${new Date(nowMs + 24 * HOUR_MS).toISOString()}`,
            ),
          );

        for (const camp of selectionCampaigns) {
          if (!camp.selectionEndsAt) continue;

          const [cgRows, ovRows, assignedTheses] = await Promise.all([
            tx
              .select({ groupId: campaignGroups.groupId })
              .from(campaignGroups)
              .where(eq(campaignGroups.campaignId, camp.id)),
            tx
              .select({
                studentUserId: campaignStudentOverrides.studentUserId,
                overrideType: campaignStudentOverrides.overrideType,
              })
              .from(campaignStudentOverrides)
              .where(eq(campaignStudentOverrides.campaignId, camp.id)),
            tx
              .select({ studentUserId: theses.studentUserId })
              .from(theses)
              .where(eq(theses.campaignId, camp.id)),
          ]);

          const groupIds = cgRows.map((g) => g.groupId);
          const groupStudents =
            groupIds.length > 0
              ? await tx
                  .select({ userId: students.userId })
                  .from(students)
                  .innerJoin(users, eq(students.userId, users.id))
                  .where(
                    and(
                      inArray(students.groupId, groupIds),
                      eq(users.isActive, true),
                    ),
                  )
              : [];

          const eligible = new Set(groupStudents.map((s) => s.userId));
          for (const ov of ovRows) {
            if (ov.overrideType === 'include') eligible.add(ov.studentUserId);
            else eligible.delete(ov.studentUserId);
          }
          for (const t of assignedTheses) {
            eligible.delete(t.studentUserId);
          }

          const unassignedIds = Array.from(eligible);
          if (unassignedIds.length === 0) continue;

          const insertedLogs = await tx
            .insert(deadlineReminderLogs)
            .values(
              unassignedIds.map((uid) => ({
                deadlineId: null,
                campaignId: camp.id,
                userId: uid,
                reminderKey: 'selection_24h',
              })),
            )
            .onConflictDoNothing()
            .returning({ userId: deadlineReminderLogs.userId });

          const dateStr = formatKyivDate(camp.selectionEndsAt);
          for (const row of insertedLogs) {
            remindersToSend.push({
              userId: row.userId,
              campaignId: camp.id,
              title: 'Завершення вибору наукового керівника',
              body: `Менш ніж за 24 години завершується вибір наукового керівника в кампанії «${camp.name}» (до ${dateStr}). Подайте заявку, щоб встигнути у строк.`,
              actionUrl: `/campaigns/${camp.id}`,
              sendEmail: true,
            });
          }
        }

        return true;
      });

      if (!executed) {
        return false;
      }

      if (overdueThesisIds.size > 0) {
        await this.deadlinesService.recalculateThesisDeadlinesStats(
          Array.from(overdueThesisIds),
        );
      }

      if (remindersToSend.length > 0) {
        await Promise.all(
          remindersToSend.map((item) =>
            this.notifications.notifyDeadlineReminder(item),
          ),
        );
        this.logger.log(
          `Надіслано нагадувань про дедлайни: ${remindersToSend.length}`,
        );
      }

      return true;
    } catch (err) {
      this.logger.error(
        `Помилка фонової перевірки нагадувань про дедлайни: ${(err as Error).message}`,
      );
      return false;
    } finally {
      this.running = false;
    }
  }
}
