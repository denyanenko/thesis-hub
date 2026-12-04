import {
  Inject,
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { AppConfigService } from '../config/app-config.service.js';
import { DRIZZLE, type DrizzleDB } from './database.constants.js';

/**
 * Простір імен для pg_try_advisory_xact_lock фонового обслуговування БД.
 * Гарантує, що за наявності кількох інстансів бекенду очищення виконує лише один.
 */
export const LOCK_NS_DB_MAINTENANCE = 7104;
export const MAINTENANCE_CLEANUP_LOCK_ID = 1;

export const MAINTENANCE_INITIAL_DELAY_MS = 60_000;
export const MAINTENANCE_CLEANUP_INTERVAL_MS = 24 * 60 * 60 * 1000;

export const SYSTEM_NOTIFICATIONS_READ_TTL_DAYS = 90;
export const SYSTEM_NOTIFICATIONS_UNREAD_TTL_DAYS = 180;

@Injectable()
export class DatabaseMaintenanceService
  implements OnModuleInit, OnModuleDestroy
{
  private readonly logger = new Logger(DatabaseMaintenanceService.name);
  private initialTimer: NodeJS.Timeout | null = null;
  private intervalTimer: NodeJS.Timeout | null = null;
  private running = false;

  constructor(
    @Inject(DRIZZLE) private readonly db: DrizzleDB,
    private readonly config: AppConfigService,
  ) {}

  onModuleInit(): void {
    if (this.config.get('NODE_ENV') === 'test') {
      return;
    }

    this.initialTimer = setTimeout(() => {
      this.initialTimer = null;
      void this.runCleanup();
    }, MAINTENANCE_INITIAL_DELAY_MS);
    this.initialTimer.unref();

    this.intervalTimer = setInterval(() => {
      void this.runCleanup();
    }, MAINTENANCE_CLEANUP_INTERVAL_MS);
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

  /**
   * Виконує планове очищення прострочених refresh-токенів і застарілих системних сповіщень
   * через збережені процедури PostgreSQL під транзакційним advisory-блокуванням.
   * Повертає true, якщо очищення фактично виконалося, або false, якщо пропущено/сталася помилка.
   */
  async runCleanup(): Promise<boolean> {
    if (this.running) {
      return false;
    }

    this.running = true;
    try {
      const executed = await this.db.transaction(async (tx) => {
        const lockResult = await tx.execute(
          sql`SELECT pg_try_advisory_xact_lock(${LOCK_NS_DB_MAINTENANCE}, ${MAINTENANCE_CLEANUP_LOCK_ID}) AS acquired`,
        );

        const acquired = Boolean(
          (lockResult.rows as Array<{ acquired?: boolean }> | undefined)?.[0]
            ?.acquired,
        );
        if (!acquired) {
          return false;
        }

        await tx.execute(sql`CALL delete_expired_refresh_tokens()`);
        await tx.execute(
          sql`CALL delete_old_system_notifications(${SYSTEM_NOTIFICATIONS_READ_TTL_DAYS}, ${SYSTEM_NOTIFICATIONS_UNREAD_TTL_DAYS})`,
        );

        return true;
      });

      if (executed) {
        this.logger.log(
          `Планове очищення БД виконано (прострочені refresh_tokens та system_notifications > ${SYSTEM_NOTIFICATIONS_READ_TTL_DAYS}/${SYSTEM_NOTIFICATIONS_UNREAD_TTL_DAYS} дн.)`,
        );
      }

      return executed;
    } catch (err) {
      this.logger.error(
        `Помилка планового очищення БД: ${(err as Error).message}`,
      );
      return false;
    } finally {
      this.running = false;
    }
  }
}
