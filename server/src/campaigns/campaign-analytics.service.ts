import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
} from '@nestjs/common';
import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import { DRIZZLE, type DrizzleDB } from '../database/database.module.js';
import {
  campaignSelectionSessions,
  reviewCriteria,
  supervisorReviews,
  supervisorReviewScores,
  theses,
  thesisReviewSubmissions,
} from '../database/schema.js';
import type { UserRole } from '../users/users.types.js';
import { mapCampaignPgError } from './campaigns.helpers.js';
import { CampaignsService } from './campaigns.service.js';
import type {
  CampaignAnalyticsCriterion,
  CampaignAnalyticsResponse,
  CampaignSelectionSessionResponse,
  CampaignSupervisorAnalyticsItem,
  CampaignWorkspaceResponse,
} from './campaigns.types.js';
import type { SaveSelectionSessionDto } from './dto/save-selection-session.dto.js';
import type { SubmitSupervisorReviewDto } from './dto/submit-supervisor-review.dto.js';

const MAX_SESSION_STATE_BYTES = 65_536;

const ACADEMIC_CRITERIA: CampaignAnalyticsCriterion[] = [
  {
    key: 'C1',
    code: 'C1',
    name: 'Кількість наукових публікацій',
    description:
      'Загальна кількість наукових публікацій керівника (характеризує наукову активність).',
    category: 'academic',
    unit: 'публ.',
    direction: 'max',
    reviewCriterionId: null,
  },
  {
    key: 'C2',
    code: 'C2',
    name: 'Досвід наукового керівництва',
    description:
      'Сумарна кількість успішно захищених робіт під керівництвом викладача (попередні роки + система).',
    category: 'academic',
    unit: 'робіт',
    direction: 'max',
    reviewCriterionId: null,
  },
  {
    key: 'C3',
    code: 'C3',
    name: 'Середній бал захистів студентів',
    description:
      'Середня підсумкова оцінка (0–100) захищених кваліфікаційних робіт студентів цього керівника.',
    category: 'academic',
    unit: 'балів',
    direction: 'max',
    reviewCriterionId: null,
  },
  {
    key: 'C4',
    code: 'C4',
    name: 'Своєчасність виконання етапів',
    description:
      'Середній відсоток контрольних точок, виконаних студентами керівника без порушення дедлайнів.',
    category: 'academic',
    unit: '%',
    direction: 'max',
    reviewCriterionId: null,
  },
];

function roundMetric(value: number, decimals: number): number {
  const factor = Math.pow(10, decimals);
  return Math.round(value * factor) / factor;
}

@Injectable()
export class CampaignAnalyticsService {
  constructor(
    @Inject(DRIZZLE) private readonly db: DrizzleDB,
    private readonly campaignsService: CampaignsService,
  ) {}

  async getCampaignAnalytics(
    campaignId: number,
    viewerUserId: number,
    viewerRole: UserRole,
  ): Promise<CampaignAnalyticsResponse> {
    const workspace = await this.campaignsService.getWorkspace(
      campaignId,
      viewerUserId,
      viewerRole,
    );

    const participatingSupervisors = workspace.supervisors.filter(
      (s) => s.isParticipating && s.accountStatus === 'active',
    );
    const supervisorIds = participatingSupervisors.map((s) => s.userId);

    const activeCriteriaRows = await this.db
      .select({
        id: reviewCriteria.id,
        code: reviewCriteria.code,
        name: reviewCriteria.name,
        description: reviewCriteria.description,
        direction: reviewCriteria.direction,
        sortOrder: reviewCriteria.sortOrder,
      })
      .from(reviewCriteria)
      .where(eq(reviewCriteria.isActive, true))
      .orderBy(asc(reviewCriteria.sortOrder), asc(reviewCriteria.id));

    const criteria: CampaignAnalyticsCriterion[] = [
      ...ACADEMIC_CRITERIA,
      ...activeCriteriaRows.map((rc) => ({
        key: `review_${rc.id}`,
        code: rc.code,
        name: rc.name,
        description: rc.description,
        category: 'review' as const,
        unit: '/ 5',
        direction: rc.direction,
        reviewCriterionId: rc.id,
      })),
    ];

    if (supervisorIds.length === 0) {
      return {
        campaignId,
        criteria,
        supervisors: [],
      };
    }

    const activeCriterionIds = activeCriteriaRows.map((rc) => rc.id);

    // Агрегація виконується безпосередньо в PostgreSQL через GROUP BY,
    // щоб не вивантажувати тисячі сирих робіт та оцінок у памʼять Node.js.
    const [thesisAggRows, reviewCountRows, scoreAggRows] = await Promise.all([
      this.db
        .select({
          supervisorUserId: theses.supervisorUserId,
          defendedCount: sql<number>`count(*) FILTER (WHERE ${theses.status} = 'defended')::int`,
          avgDefenseGrade: sql<number | null>`avg(${theses.defenseGrade}) FILTER (WHERE ${theses.status} = 'defended' AND ${theses.defenseGrade} IS NOT NULL)::double precision`,
          avgDeadlinesMetPercent: sql<number | null>`avg(${theses.deadlinesMetPercent}) FILTER (WHERE ${theses.deadlinesMetPercent} IS NOT NULL)::double precision`,
        })
        .from(theses)
        .where(inArray(theses.supervisorUserId, supervisorIds))
        .groupBy(theses.supervisorUserId),

      this.db
        .select({
          supervisorUserId: supervisorReviews.supervisorUserId,
          reviewsCount: sql<number>`count(*)::int`,
        })
        .from(supervisorReviews)
        .where(inArray(supervisorReviews.supervisorUserId, supervisorIds))
        .groupBy(supervisorReviews.supervisorUserId),

      activeCriterionIds.length > 0
        ? this.db
            .select({
              supervisorUserId: supervisorReviews.supervisorUserId,
              criterionId: supervisorReviewScores.criterionId,
              avgScore: sql<number>`avg(${supervisorReviewScores.score})::double precision`,
              ratingsCount: sql<number>`count(*)::int`,
            })
            .from(supervisorReviewScores)
            .innerJoin(
              supervisorReviews,
              eq(supervisorReviewScores.reviewId, supervisorReviews.id),
            )
            .where(
              and(
                inArray(supervisorReviews.supervisorUserId, supervisorIds),
                inArray(
                  supervisorReviewScores.criterionId,
                  activeCriterionIds,
                ),
              ),
            )
            .groupBy(
              supervisorReviews.supervisorUserId,
              supervisorReviewScores.criterionId,
            )
        : Promise.resolve([]),
    ]);

    const thesisAggBySup = new Map(
      thesisAggRows.map((row) => [row.supervisorUserId, row]),
    );
    const reviewCountBySup = new Map(
      reviewCountRows.map((row) => [
        row.supervisorUserId,
        Number(row.reviewsCount ?? 0),
      ]),
    );

    const scoreAvgBySup = new Map<
      number,
      Map<number, { avgScore: number; ratingsCount: number }>
    >();
    for (const row of scoreAggRows) {
      const avgNum = Number(row.avgScore);
      const countNum = Number(row.ratingsCount ?? 0);
      if (!Number.isFinite(avgNum)) continue;
      let byCrit = scoreAvgBySup.get(row.supervisorUserId);
      if (!byCrit) {
        byCrit = new Map();
        scoreAvgBySup.set(row.supervisorUserId, byCrit);
      }
      byCrit.set(row.criterionId, {
        avgScore: avgNum,
        ratingsCount: Number.isFinite(countNum) && countNum > 0 ? countNum : 0,
      });
    }

    const supervisorsAnalytics: CampaignSupervisorAnalyticsItem[] =
      participatingSupervisors.map((sup) => {
        const tAgg = thesisAggBySup.get(sup.userId);
        const historicalDefendedCount = Number(tAgg?.defendedCount ?? 0);
        const reviewsCount = reviewCountBySup.get(sup.userId) ?? 0;
        const supScores = scoreAvgBySup.get(sup.userId);

        const avgGrade =
          tAgg?.avgDefenseGrade !== null && tAgg?.avgDefenseGrade !== undefined
            ? Number(tAgg.avgDefenseGrade)
            : null;
        const avgDeadlines =
          tAgg?.avgDeadlinesMetPercent !== null &&
          tAgg?.avgDeadlinesMetPercent !== undefined
            ? Number(tAgg.avgDeadlinesMetPercent)
            : null;

        const metrics: Record<string, number | null> = {
          C1: sup.publicationsCount,
          C2: sup.priorSupervisedCount + historicalDefendedCount,
          C3:
            avgGrade !== null && Number.isFinite(avgGrade)
              ? roundMetric(avgGrade, 1)
              : null,
          C4:
            avgDeadlines !== null && Number.isFinite(avgDeadlines)
              ? roundMetric(avgDeadlines, 1)
              : null,
        };

        let weightedScoreSum = 0;
        let totalRatingsCount = 0;

        for (const rc of activeCriteriaRows) {
          const scoreStat = supScores?.get(rc.id);
          if (scoreStat && scoreStat.ratingsCount > 0) {
            weightedScoreSum += scoreStat.avgScore * scoreStat.ratingsCount;
            totalRatingsCount += scoreStat.ratingsCount;
          }
          metrics[`review_${rc.id}`] =
            scoreStat !== undefined ? roundMetric(scoreStat.avgScore, 2) : null;
        }

        const overallReviewScore =
          totalRatingsCount > 0
            ? roundMetric(weightedScoreSum / totalRatingsCount, 2)
            : null;

        return {
          userId: sup.userId,
          reviewsCount,
          overallReviewScore,
          historicalDefendedCount,
          metrics,
        };
      });

    return {
      campaignId,
      criteria,
      supervisors: supervisorsAnalytics,
    };
  }

  async getSelectionSession(
    campaignId: number,
    studentUserId: number,
  ): Promise<CampaignSelectionSessionResponse> {
    await this.campaignsService.getWorkspace(
      campaignId,
      studentUserId,
      'student',
    );

    const [row] = await this.db
      .select()
      .from(campaignSelectionSessions)
      .where(
        and(
          eq(campaignSelectionSessions.campaignId, campaignId),
          eq(campaignSelectionSessions.studentUserId, studentUserId),
        ),
      )
      .limit(1);

    if (!row) {
      return {
        campaignId,
        state: null,
        updatedAt: null,
      };
    }

    return {
      campaignId,
      state:
        row.state && typeof row.state === 'object'
          ? (row.state as Record<string, unknown>)
          : null,
      updatedAt: row.updatedAt,
    };
  }

  async saveSelectionSession(
    campaignId: number,
    studentUserId: number,
    dto: SaveSelectionSessionDto,
  ): Promise<CampaignSelectionSessionResponse> {
    await this.campaignsService.getWorkspace(
      campaignId,
      studentUserId,
      'student',
    );

    const serialized = JSON.stringify(dto.state);
    if (Buffer.byteLength(serialized, 'utf8') > MAX_SESSION_STATE_BYTES) {
      throw new BadRequestException(
        'Розмір збереженої сесії вибору перевищує допустимий ліміт (64 КБ)',
      );
    }

    const [saved] = await this.db
      .insert(campaignSelectionSessions)
      .values({
        campaignId,
        studentUserId,
        state: dto.state,
      })
      .onConflictDoUpdate({
        target: [
          campaignSelectionSessions.campaignId,
          campaignSelectionSessions.studentUserId,
        ],
        set: {
          state: dto.state,
        },
      })
      .returning();

    return {
      campaignId,
      state: saved.state as Record<string, unknown>,
      updatedAt: saved.updatedAt,
    };
  }

  async submitMyThesisReview(
    campaignId: number,
    studentUserId: number,
    dto: SubmitSupervisorReviewDto,
  ): Promise<CampaignWorkspaceResponse> {
    const workspace = await this.campaignsService.getWorkspace(
      campaignId,
      studentUserId,
      'student',
    );

    const myThesis = workspace.myThesis;
    if (!myThesis) {
      throw new BadRequestException(
        'У вас немає закріпленої кваліфікаційної роботи в цій кампанії',
      );
    }

    if (myThesis.status !== 'defended') {
      throw new ConflictException(
        'Залишити анонімний відгук про керівника можна лише після захисту кваліфікаційної роботи',
      );
    }

    if (myThesis.defenseGrade === null || myThesis.defenseGrade === undefined) {
      throw new ConflictException(
        'Опитування про наукового керівника відкриється одразу після виставлення підсумкової оцінки захисту',
      );
    }

    const activeCriteriaRows = await this.db
      .select({ id: reviewCriteria.id })
      .from(reviewCriteria)
      .where(eq(reviewCriteria.isActive, true));

    if (activeCriteriaRows.length === 0) {
      throw new ConflictException(
        'Наразі в довіднику немає активних критеріїв для оцінювання керівника',
      );
    }

    const activeIdSet = new Set(activeCriteriaRows.map((c) => c.id));
    const seenIds = new Set<number>();

    for (const item of dto.scores) {
      if (!activeIdSet.has(item.criterionId)) {
        throw new BadRequestException(
          'Передано невідомий або неактивний критерій оцінювання',
        );
      }
      if (seenIds.has(item.criterionId)) {
        throw new BadRequestException(
          'У формі відгуку виявлено дублювання оцінки за одним із критеріїв',
        );
      }
      seenIds.add(item.criterionId);
    }

    if (seenIds.size !== activeIdSet.size) {
      throw new BadRequestException(
        'Будь ласка, оцініть керівника за всіма активними критеріями',
      );
    }

    const [alreadySubmitted] = await this.db
      .select({ thesisId: thesisReviewSubmissions.thesisId })
      .from(thesisReviewSubmissions)
      .where(eq(thesisReviewSubmissions.thesisId, myThesis.id))
      .limit(1);

    if (alreadySubmitted) {
      throw new ConflictException(
        'Ви вже залишили анонімний відгук за цією кваліфікаційною роботою',
      );
    }

    try {
      // Двотаблична анонімізація в одній транзакції:
      // 1) thesis_review_submissions фіксує лише факт голосування (без звʼязку з оцінками),
      // 2) supervisor_reviews + supervisor_review_scores зберігають оцінки без жодного FK на студента чи роботу.
      await this.db.transaction(async (tx) => {
        await tx.insert(thesisReviewSubmissions).values({
          thesisId: myThesis.id,
        });

        const [createdReview] = await tx
          .insert(supervisorReviews)
          .values({
            supervisorUserId: myThesis.supervisor.userId,
            comment: dto.comment ?? null,
          })
          .returning({ id: supervisorReviews.id });

        await tx.insert(supervisorReviewScores).values(
          dto.scores.map((s) => ({
            reviewId: createdReview.id,
            criterionId: s.criterionId,
            score: s.score,
          })),
        );
      });
    } catch (err) {
      mapCampaignPgError(err);
    }

    return this.campaignsService.getWorkspace(
      campaignId,
      studentUserId,
      'student',
    );
  }
}
