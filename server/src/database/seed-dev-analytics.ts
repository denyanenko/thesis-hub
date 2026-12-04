import 'dotenv/config';
import { asc, eq, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';

import * as schema from './schema.js';
import {
  educationalPrograms,
  groups,
  orgUnits,
  reviewCriteria,
  students,
  supervisorReviews,
  supervisorReviewScores,
  supervisors,
  theses,
  thesisCampaigns,
  users,
} from './schema.js';
import { chunkArray, getDevSeedConfig } from './seed-dev/seed-dev.utils.js';

const HISTORICAL_CAMPAIGN_NAME = '[DEV] Історична кампанія захистів';
const HISTORICAL_ACADEMIC_YEAR = '2024/2025';

const RESEARCH_INTERESTS_POOL = [
  'Веб-системи високого навантаження, мікросервісна архітектура, хмарні обчислення',
  'Машинне навчання, аналіз даних, рекомендаційні системи, комп’ютерний зір',
  'Кібербезпека, криптографічний захист інформації, аудит веб-застосунків',
  'Розподілені системи, бази даних, оптимізація SQL-запитів та аналітика даних',
  'Системи підтримки прийняття рішень, багатокритеріальний аналіз, математичне моделювання',
  'Мобільна розробка, кросплатформні інтерфейси, UX-дослідження',
  'Інтернет речей (IoT), вбудовані системи, обробка сигналів у реальному часі',
  'Автоматизація тестування, DevOps-практики, безперервна інтеграція та доставка',
  'Обробка природної мови (NLP), великі мовні моделі, інтелектуальні асистенти',
  'Проєктування інформаційних систем ЗВО, цифровізація освітніх процесів',
];

const SAMPLE_THESIS_TITLES = [
  'Інформаційна система підтримки прийняття рішень у навчальному процесі',
  'Веб-застосунок для аналізу та візуалізації академічних показників',
  'Мікросервісна платформа автоматизації розподілу ресурсів',
  'Методи машинного навчання для прогнозування успішності студентів',
  'Система моніторингу та виявлення аномалій у веб-трафіку',
  'Інтелектуальний асистент для підбору освітніх траєкторій',
  'Кросплатформний застосунок планування та контролю етапів проєктів',
  'Оптимізація сховищ даних для аналітичних систем реального часу',
];

const ANONYMOUS_COMMENTS = [
  'Чіткий графік консультацій і конструктивні зауваження на кожному етапі.',
  'Дуже допомогли рекомендації щодо структури розділів та підготовки до захисту.',
  'Оперативний зворотний зв’язок і висока залученість у наукову складову роботи.',
  'Вимогливий керівник, але це дозволило суттєво покращити якість диплома.',
  null,
  null,
];

function seededRandom(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

function clampInt(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, Math.round(val)));
}

async function runDevAnalyticsSeed() {
  const config = getDevSeedConfig();
  console.log(
    '🌱 [DEV] Запуск сіду аналітики, профілів керівників та анонімних відгуків (TOPSIS)...',
  );

  const pool = new Pool({ connectionString: config.databaseUrl });
  const db = drizzle(pool, { schema });

  try {
    const [allSupervisors, activeCriteria, existingReviewedSupervisors] =
      await Promise.all([
        db
          .select({
            userId: supervisors.userId,
            orgUnitId: supervisors.orgUnitId,
            position: supervisors.position,
            academicDegree: supervisors.academicDegree,
            publicationsCount: supervisors.publicationsCount,
            priorSupervisedCount: supervisors.priorSupervisedCount,
            researchInterests: supervisors.researchInterests,
            isActive: users.isActive,
          })
          .from(supervisors)
          .innerJoin(users, eq(supervisors.userId, users.id)),
        db
          .select({
            id: reviewCriteria.id,
            code: reviewCriteria.code,
          })
          .from(reviewCriteria)
          .where(eq(reviewCriteria.isActive, true))
          .orderBy(asc(reviewCriteria.sortOrder), asc(reviewCriteria.id)),
        db
          .selectDistinct({
            supervisorUserId: supervisorReviews.supervisorUserId,
          })
          .from(supervisorReviews),
      ]);

    const activeSupervisors = allSupervisors.filter((s) => s.isActive);
    if (activeSupervisors.length === 0) {
      console.log(
        '⚠️ У базі немає активних наукових керівників. Спочатку запустіть `pnpm seed:dev:supervisors`.',
      );
      return;
    }

    const rand = seededRandom(20260417);

    // 1. Заповнюємо профілі керівників (публікації, базовий досвід, наукові інтереси) пакетним UPDATE
    const profileUpdates: Array<{
      userId: number;
      publicationsCount: number;
      priorSupervisedCount: number;
      researchInterests: string;
    }> = [];

    for (let idx = 0; idx < activeSupervisors.length; idx += 1) {
      const sup = activeSupervisors[idx];
      if (
        sup.publicationsCount > 0 ||
        sup.priorSupervisedCount > 0 ||
        sup.researchInterests !== null
      ) {
        continue;
      }

      const posLower = (sup.position ?? '').toLowerCase();
      const degLower = (sup.academicDegree ?? '').toLowerCase();
      const isSenior =
        posLower.includes('професор') ||
        posLower.includes('завідувач') ||
        degLower.includes('доктор');
      const isMid =
        posLower.includes('доцент') ||
        degLower.includes('кандидат') ||
        degLower.includes('філософії');

      const pubCount = isSenior
        ? clampInt(35 + rand() * 55, 25, 110)
        : isMid
          ? clampInt(12 + rand() * 30, 8, 48)
          : clampInt(2 + rand() * 12, 1, 18);

      const priorCount = isSenior
        ? clampInt(18 + rand() * 38, 12, 65)
        : isMid
          ? clampInt(6 + rand() * 20, 4, 32)
          : clampInt(rand() * 7, 0, 10);

      const interests =
        RESEARCH_INTERESTS_POOL[idx % RESEARCH_INTERESTS_POOL.length];

      profileUpdates.push({
        userId: sup.userId,
        publicationsCount: pubCount,
        priorSupervisedCount: priorCount,
        researchInterests: interests,
      });
    }

    for (const batch of chunkArray(profileUpdates, 500)) {
      const valuesSql = sql.join(
        batch.map(
          (item) =>
            sql`(${item.userId}::bigint, ${item.publicationsCount}::integer, ${item.priorSupervisedCount}::integer, ${item.researchInterests}::text)`,
        ),
        sql`, `,
      );
      await db.execute(sql`
        UPDATE supervisors AS s
        SET
          publications_count = v.publications_count,
          prior_supervised_count = v.prior_supervised_count,
          research_interests = v.research_interests
        FROM (VALUES ${valuesSql}) AS v(user_id, publications_count, prior_supervised_count, research_interests)
        WHERE s.user_id = v.user_id
      `);
    }
    const updatedProfiles = profileUpdates.length;

    // 2. Генеруємо анонімні відгуки (залишаємо ~15% керівників без відгуків для тесту «холодного старту» у TOPSIS)
    const reviewedSupIds = new Set(
      existingReviewedSupervisors.map((r) => r.supervisorUserId),
    );
    let createdReviewsCount = 0;

    if (activeCriteria.length > 0) {
      const reviewBatch: Array<{
        supervisorUserId: number;
        submittedDate: string;
        comment: string | null;
        archetype: number;
      }> = [];

      for (let idx = 0; idx < activeSupervisors.length; idx += 1) {
        const sup = activeSupervisors[idx];
        if (reviewedSupIds.has(sup.userId)) continue;

        // Кожен 7-й керівник лишається без відгуків для перевірки ручного/авто заповнення пропусків у TOPSIS
        if (idx % 7 === 6) continue;

        const archetype = idx % 4; // 0: науковий, 1: комунікаційний, 2: результативний, 3: збалансований
        const numReviews = 2 + Math.floor(rand() * 4); // 2..5 відгуків

        for (let r = 0; r < numReviews; r += 1) {
          const day = String(10 + Math.floor(rand() * 18)).padStart(2, '0');
          const month = rand() > 0.5 ? '06' : '01';
          const year = month === '06' ? '2025' : '2026';
          const comment =
            ANONYMOUS_COMMENTS[
              Math.floor(rand() * ANONYMOUS_COMMENTS.length)
            ];
          reviewBatch.push({
            supervisorUserId: sup.userId,
            submittedDate: `${year}-${month}-${day}`,
            comment,
            archetype,
          });
        }
      }

      for (const batch of chunkArray(reviewBatch, 250)) {
        const inserted = await db
          .insert(supervisorReviews)
          .values(
            batch.map((item) => ({
              supervisorUserId: item.supervisorUserId,
              submittedDate: item.submittedDate,
              comment: item.comment,
            })),
          )
          .returning({ id: supervisorReviews.id });

        const scoreValues: Array<{
          reviewId: number;
          criterionId: number;
          score: number;
        }> = [];

        for (let i = 0; i < inserted.length; i += 1) {
          const reviewId = inserted[i].id;
          const archetype = batch[i].archetype;

          for (const crit of activeCriteria) {
            const code = crit.code.toUpperCase();
            let base = 3.8;
            if (archetype === 0) {
              // Науковий фокус
              base = code === 'C11' || code === 'C7' ? 4.7 : 3.6;
            } else if (archetype === 1) {
              // Комфортна комунікація
              base =
                code === 'C5' ||
                code === 'C6' ||
                code === 'C9' ||
                code === 'C10'
                  ? 4.7
                  : 3.8;
            } else if (archetype === 2) {
              // Орієнтація на результат
              base = code === 'C7' || code === 'C8' ? 4.6 : 4.0;
            } else {
              // Збалансований
              base = 4.2;
            }

            const jitter = (rand() - 0.5) * 1.4;
            scoreValues.push({
              reviewId,
              criterionId: crit.id,
              score: clampInt(base + jitter, 2, 5),
            });
          }
        }

        for (const scoreChunk of chunkArray(scoreValues, 1000)) {
          await db.insert(supervisorReviewScores).values(scoreChunk);
        }
        createdReviewsCount += inserted.length;
      }
    }

    // 3. Історична завершена кампанія на перших 3 кафедрах з керівниками та студентами (для реальної статистики захистів і дедлайнів + тесту форми відгуку)
    let createdHistoricalTheses = 0;
    const activeDepartments = await db
      .select({ id: orgUnits.id, name: orgUnits.name })
      .from(orgUnits)
      .where(eq(orgUnits.unitType, 'department'));

    const existingHistCampaigns = await db
      .select({ id: thesisCampaigns.id, orgUnitId: thesisCampaigns.orgUnitId })
      .from(thesisCampaigns)
      .where(eq(thesisCampaigns.name, HISTORICAL_CAMPAIGN_NAME));

    if (existingHistCampaigns.length === 0 && activeDepartments.length > 0) {
      const supByDept = new Map<number, typeof activeSupervisors>();
      for (const s of activeSupervisors) {
        if (s.orgUnitId === null) continue;
        const list = supByDept.get(s.orgUnitId) ?? [];
        list.push(s);
        supByDept.set(s.orgUnitId, list);
      }

      const deptStudents = await db
        .select({
          userId: students.userId,
          groupId: students.groupId,
          departmentId: educationalPrograms.orgUnitId,
          degreeLevel: educationalPrograms.degreeLevel,
          isActive: users.isActive,
        })
        .from(students)
        .innerJoin(users, eq(students.userId, users.id))
        .innerJoin(groups, eq(students.groupId, groups.id))
        .innerJoin(
          educationalPrograms,
          eq(groups.educationalProgramId, educationalPrograms.id),
        );

      const studentsByDept = new Map<number, typeof deptStudents>();
      for (const st of deptStudents) {
        if (!st.isActive) continue;
        const list = studentsByDept.get(st.departmentId) ?? [];
        list.push(st);
        studentsByDept.set(st.departmentId, list);
      }

      // Створюємо історичну кампанію для перших 3 кафедр, де є і керівники, і студенти
      let seededDepts = 0;
      for (const dept of activeDepartments) {
        if (seededDepts >= 3) break;
        const deptSups = supByDept.get(dept.id) ?? [];
        const deptSts = studentsByDept.get(dept.id) ?? [];
        if (deptSups.length < 3 || deptSts.length < 5) continue;

        const degreeLevel = deptSts[0].degreeLevel;
        const [campaign] = await db
          .insert(thesisCampaigns)
          .values({
            orgUnitId: dept.id,
            name: HISTORICAL_CAMPAIGN_NAME,
            degreeLevel,
            academicYear: HISTORICAL_ACADEMIC_YEAR,
            status: 'completed',
            description:
              'Демонстраційна архівна кампанія для формування історичної статистики (середній бал захистів та своєчасність виконання етапів).',
            completedAt: '2025-06-30T15:00:00.000Z',
          })
          .returning({ id: thesisCampaigns.id });

        // Використовуємо до 30 студентів і розподіляємо між ~80% керівників кафедри
        const sampleStudents = deptSts.slice(0, Math.min(30, deptSts.length));
        const eligibleSups = deptSups.filter((_, i) => i % 6 !== 5);

        const thesesValues = sampleStudents.map((st, idx) => {
          const sup = eligibleSups[idx % eligibleSups.length];
          const archetype = idx % 4;
          const gradeBase = archetype === 2 ? 93 : archetype === 0 ? 89 : 84;
          const deadlineBase = archetype === 2 ? 95 : archetype === 1 ? 92 : 85;

          return {
            campaignId: campaign.id,
            studentUserId: st.userId,
            supervisorUserId: sup.userId,
            groupId: st.groupId,
            status: 'defended' as const,
            titleUk: SAMPLE_THESIS_TITLES[idx % SAMPLE_THESIS_TITLES.length],
            defenseGrade: clampInt(gradeBase + (rand() - 0.5) * 14, 70, 100),
            deadlinesMetPercent: clampInt(
              deadlineBase + (rand() - 0.5) * 18,
              65,
              100,
            ),
            assignedAt: '2024-10-15T10:00:00.000Z',
            defendedAt: '2025-06-20T12:00:00.000Z',
          };
        });

        await db.insert(theses).values(thesesValues);
        createdHistoricalTheses += thesesValues.length;
        seededDepts += 1;
      }
    }

    // 4. Заповнюємо лише порожні оцінки/дедлайни для вже існуючих захищених робіт
    const existingDefended = await db
      .select({
        id: theses.id,
        defenseGrade: theses.defenseGrade,
        deadlinesMetPercent: theses.deadlinesMetPercent,
      })
      .from(theses)
      .where(eq(theses.status, 'defended'));

    const toBackfill = existingDefended.filter(
      (t) => t.defenseGrade === null || t.deadlinesMetPercent === null,
    );
    for (const row of toBackfill) {
      await db
        .update(theses)
        .set({
          defenseGrade:
            row.defenseGrade ?? clampInt(78 + rand() * 21, 70, 100),
          deadlinesMetPercent:
            row.deadlinesMetPercent ?? clampInt(75 + rand() * 25, 65, 100),
        })
        .where(eq(theses.id, row.id));
    }

    console.log(
      `✅ [DEV] Сід аналітики завершено: оновлено профілів керівників — ${updatedProfiles}, додано анонімних відгуків — ${createdReviewsCount}, створено історичних захищених робіт — ${createdHistoricalTheses}.`,
    );
  } finally {
    await pool.end();
  }
}

runDevAnalyticsSeed().catch((err) => {
  console.error('❌ Помилка під час запуску seed:dev:analytics:', err);
  process.exit(1);
});
