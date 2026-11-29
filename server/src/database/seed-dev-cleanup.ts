import 'dotenv/config';
import { rm } from 'node:fs/promises';
import path from 'node:path';
import { eq, ilike, inArray, or } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';

import * as schema from './schema.js';
import {
  campaignSelectionSessions,
  campaignStudentOverrides,
  campaignSupervisors,
  supervisionRequests,
  supervisorReviews,
  theses,
  thesisCampaigns,
  thesisReviewSubmissions,
  users,
} from './schema.js';
import { getDevSeedConfig } from './seed-dev/seed-dev.utils.js';

const HISTORICAL_CAMPAIGN_NAME = '[DEV] Історична кампанія захистів';

async function runDevCleanup() {
  const config = getDevSeedConfig();
  console.log(
    `🧹 [DEV] Видалення тестових користувачів з доменом @${config.emailDomain} та пов’язаних dev-даних...`,
  );

  const pool = new Pool({ connectionString: config.databaseUrl });
  const db = drizzle(pool, { schema });

  try {
    const devUsers = await db
      .select({ id: users.id, role: users.role })
      .from(users)
      .where(ilike(users.email, `%@${config.emailDomain}`));

    const devUserIds = devUsers.map((u) => u.id);

    const deleted = await db.transaction(async (tx) => {
      if (devUserIds.length > 0) {
        const devTheses = await tx
          .select({ id: theses.id })
          .from(theses)
          .where(
            or(
              inArray(theses.studentUserId, devUserIds),
              inArray(theses.supervisorUserId, devUserIds),
            ),
          );
        const devThesisIds = devTheses.map((t) => t.id);

        if (devThesisIds.length > 0) {
          await tx
            .delete(thesisReviewSubmissions)
            .where(inArray(thesisReviewSubmissions.thesisId, devThesisIds));
          await tx.delete(theses).where(inArray(theses.id, devThesisIds));
        }

        await tx
          .delete(supervisionRequests)
          .where(
            or(
              inArray(supervisionRequests.studentUserId, devUserIds),
              inArray(supervisionRequests.supervisorUserId, devUserIds),
            ),
          );

        await tx
          .delete(supervisorReviews)
          .where(inArray(supervisorReviews.supervisorUserId, devUserIds));

        await tx
          .delete(campaignSelectionSessions)
          .where(inArray(campaignSelectionSessions.studentUserId, devUserIds));

        await tx
          .delete(campaignStudentOverrides)
          .where(inArray(campaignStudentOverrides.studentUserId, devUserIds));

        await tx
          .delete(campaignSupervisors)
          .where(inArray(campaignSupervisors.supervisorUserId, devUserIds));
      }

      await tx
        .delete(thesisCampaigns)
        .where(eq(thesisCampaigns.name, HISTORICAL_CAMPAIGN_NAME));

      if (devUserIds.length === 0) {
        return [];
      }

      return tx
        .delete(users)
        .where(inArray(users.id, devUserIds))
        .returning({ id: users.id, role: users.role });
    });

    const adminCount = deleted.filter((u) => u.role === 'admin').length;
    const supervisorCount = deleted.filter(
      (u) => u.role === 'supervisor',
    ).length;
    const studentCount = deleted.filter((u) => u.role === 'student').length;

    await Promise.all([
      rm(path.join(config.outputDir, 'dev-admins.md'), { force: true }),
      rm(path.join(config.outputDir, 'dev-supervisors.md'), { force: true }),
      rm(path.join(config.outputDir, 'dev-students.md'), { force: true }),
    ]);

    console.log(
      `✅ [DEV] Видалено користувачів: ${deleted.length} (адмінів: ${adminCount}, керівників: ${supervisorCount}, студентів: ${studentCount}).`,
    );
  } catch (error) {
    console.error('❌ Помилка під час очищення dev-користувачів:', error);
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
}

runDevCleanup().catch((err) => {
  console.error('❌ Критична помилка запуску seed-dev-cleanup:', err);
  process.exit(1);
});
