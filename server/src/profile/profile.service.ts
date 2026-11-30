import {
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { and, asc, desc, eq, isNotNull, sql } from 'drizzle-orm';
import type { UserRole } from '../auth/auth.service.js';
import { DRIZZLE, type DrizzleDB } from '../database/database.module.js';
import {
  reviewCriteria,
  supervisorReviews,
  supervisorReviewScores,
  supervisors,
  theses,
  users,
} from '../database/schema.js';
import type { OrgUnitType } from '../org-units/org-units.types.js';
import type { UpdateSupervisorProfileDto } from './dto/update-supervisor-profile.dto.js';

export interface ProfileOrgUnitNode {
  id: number;
  name: string;
  shortName: string | null;
  unitType: OrgUnitType;
}

export interface PublicSupervisorCriterionStat {
  id: number;
  code: string;
  name: string;
  description: string | null;
  direction: 'max' | 'min';
  sortOrder: number;
  /** Середня оцінка за критерієм за шкалою 1–5 або null, якщо оцінок ще немає */
  averageScore: number | null;
  /** Кількість анонімних оцінок за цим критерієм */
  ratingsCount: number;
}

export interface PublicSupervisorReviewComment {
  id: number;
  submittedDate: string;
  comment: string;
  averageScore: number | null;
}

export interface PublicStudentDefendedThesis {
  id: number;
  titleUk: string | null;
  defendedAt: string | null;
  supervisor: {
    userId: number;
    firstName: string;
    lastName: string;
    patronymic: string | null;
  };
}

export interface PublicUserProfileResponse {
  id: number;
  email: string;
  firstName: string;
  lastName: string;
  patronymic: string | null;
  role: UserRole;
  isActive: boolean;
  orgUnitPath: ProfileOrgUnitNode[];
  student: {
    /** Номер студентського видимий власнику, керівникам та адміністраторам */
    studentNumber: string | null;
    group: {
      id: number;
      name: string;
      enrollmentYear: number | null;
      educationalProgram: {
        id: number;
        name: string;
        degreeLevel: 'bachelor' | 'master' | 'phd';
        specialty: { code: string; name: string };
        orgUnit: ProfileOrgUnitNode;
      };
    } | null;
    defendedTheses: PublicStudentDefendedThesis[];
  } | null;
  supervisor: {
    academicDegree: string | null;
    academicTitle: string | null;
    position: string | null;
    publicationsCount: number;
    priorSupervisedCount: number;
    researchInterests: string | null;
    orgUnit: ProfileOrgUnitNode | null;
    stats: {
      historicalDefendedCount: number;
      activeThesesCount: number;
      totalSupervisedCount: number;
      avgDefenseGrade: number | null;
      avgDeadlinesMetPercent: number | null;
      reviewsCount: number;
      overallReviewScore: number | null;
    };
    reviewCriteriaStats: PublicSupervisorCriterionStat[];
    recentComments: PublicSupervisorReviewComment[];
  } | null;
  admin: {
    position: string | null;
    isSuperAdmin: boolean;
    orgUnit: ProfileOrgUnitNode | null;
  } | null;
}

function roundTo(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

@Injectable()
export class ProfileService {
  constructor(@Inject(DRIZZLE) private readonly db: DrizzleDB) {}

  /**
   * Повертає повний ланцюжок організаційної структури від кореня (університету) до вказаного підрозділу.
   */
  private async getOrgUnitPath(unitId: number): Promise<ProfileOrgUnitNode[]> {
    const result = await this.db.execute<{
      id: string | number;
      name: string;
      short_name: string | null;
      unit_type: OrgUnitType;
    }>(sql`
      WITH RECURSIVE ancestors AS (
        SELECT id, parent_id, name, short_name, unit_type, 0 AS depth
        FROM org_units
        WHERE id = ${unitId}
        UNION ALL
        SELECT ou.id, ou.parent_id, ou.name, ou.short_name, ou.unit_type, a.depth + 1
        FROM org_units ou
        INNER JOIN ancestors a ON ou.id = a.parent_id
        WHERE a.depth < 64
      )
      SELECT id, name, short_name, unit_type
      FROM ancestors
      ORDER BY depth DESC
    `);

    return result.rows.map((row) => ({
      id: Number(row.id),
      name: row.name,
      shortName: row.short_name,
      unitType: row.unit_type,
    }));
  }

  async getByUserId(userId: number) {
    const user = await this.db.query.users.findFirst({
      where: eq(users.id, userId),
      columns: {
        id: true,
        email: true,
        firstName: true,
        lastName: true,
        patronymic: true,
        role: true,
      },
      with: {
        student: {
          columns: {
            studentNumber: true,
          },
          with: {
            group: {
              columns: {
                id: true,
                name: true,
                enrollmentYear: true,
              },
              with: {
                educationalProgram: {
                  columns: {
                    id: true,
                    name: true,
                    degreeLevel: true,
                  },
                  with: {
                    specialty: {
                      columns: {
                        code: true,
                        name: true,
                      },
                    },
                    orgUnit: {
                      columns: {
                        id: true,
                        name: true,
                        shortName: true,
                        unitType: true,
                      },
                    },
                  },
                },
              },
            },
          },
        },
        supervisor: {
          columns: {
            academicDegree: true,
            academicTitle: true,
            position: true,
            publicationsCount: true,
            priorSupervisedCount: true,
            researchInterests: true,
          },
          with: {
            orgUnit: {
              columns: {
                id: true,
                name: true,
                shortName: true,
                unitType: true,
              },
            },
          },
        },
        admin: {
          columns: {
            position: true,
          },
          with: {
            orgUnit: {
              columns: {
                id: true,
                name: true,
                shortName: true,
                unitType: true,
              },
            },
          },
        },
      },
    });

    if (!user) {
      throw new UnauthorizedException('Користувача не знайдено');
    }

    const orgUnitId =
      user.student?.group?.educationalProgram?.orgUnit?.id ??
      user.supervisor?.orgUnit?.id ??
      user.admin?.orgUnit?.id ??
      null;

    const orgUnitPath =
      orgUnitId !== null ? await this.getOrgUnitPath(orgUnitId) : [];

    return {
      ...user,
      orgUnitPath,
    };
  }

  /**
   * Повертає публічний профіль будь-якого користувача (студента, наукового керівника
   * або адміністратора). Для керівника додатково агрегує статистику захистів,
   * анонімні оцінки за активними критеріями (1–5) та останні анонімні коментарі.
   */
  async getPublicUserProfile(
    targetUserId: number,
    viewer: { userId: number; role: UserRole },
  ): Promise<PublicUserProfileResponse> {
    const user = await this.db.query.users.findFirst({
      where: eq(users.id, targetUserId),
      columns: {
        id: true,
        email: true,
        firstName: true,
        lastName: true,
        patronymic: true,
        role: true,
        isActive: true,
      },
      with: {
        student: {
          columns: {
            studentNumber: true,
          },
          with: {
            group: {
              columns: {
                id: true,
                name: true,
                enrollmentYear: true,
              },
              with: {
                educationalProgram: {
                  columns: {
                    id: true,
                    name: true,
                    degreeLevel: true,
                  },
                  with: {
                    specialty: {
                      columns: {
                        code: true,
                        name: true,
                      },
                    },
                    orgUnit: {
                      columns: {
                        id: true,
                        name: true,
                        shortName: true,
                        unitType: true,
                      },
                    },
                  },
                },
              },
            },
          },
        },
        supervisor: {
          columns: {
            academicDegree: true,
            academicTitle: true,
            position: true,
            publicationsCount: true,
            priorSupervisedCount: true,
            researchInterests: true,
          },
          with: {
            orgUnit: {
              columns: {
                id: true,
                name: true,
                shortName: true,
                unitType: true,
              },
            },
          },
        },
        admin: {
          columns: {
            position: true,
          },
          with: {
            orgUnit: {
              columns: {
                id: true,
                name: true,
                shortName: true,
                unitType: true,
              },
            },
          },
        },
      },
    });

    if (!user) {
      throw new NotFoundException('Користувача не знайдено');
    }

    const canViewInactive =
      viewer.role === 'admin' || viewer.userId === user.id;
    if (!user.isActive && !canViewInactive) {
      throw new NotFoundException('Користувача не знайдено');
    }

    const orgUnitId =
      user.student?.group?.educationalProgram?.orgUnit?.id ??
      user.supervisor?.orgUnit?.id ??
      user.admin?.orgUnit?.id ??
      null;

    const orgUnitPathPromise =
      orgUnitId !== null ? this.getOrgUnitPath(orgUnitId) : Promise.resolve([]);

    if (user.role === 'supervisor' && user.supervisor) {
      const [
        orgUnitPath,
        activeCriteria,
        thesisRows,
        reviewCountRows,
        criterionScoreRows,
        recentCommentRows,
      ] = await Promise.all([
        orgUnitPathPromise,
        this.db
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
          .orderBy(asc(reviewCriteria.sortOrder), asc(reviewCriteria.id)),
        this.db
          .select({
            defendedCount: sql<number>`count(*) FILTER (WHERE ${theses.status} = 'defended')::int`,
            activeThesesCount: sql<number>`count(*) FILTER (WHERE ${theses.status} NOT IN ('defended', 'failed', 'withdrawn'))::int`,
            avgDefenseGrade: sql<number | null>`avg(${theses.defenseGrade}) FILTER (WHERE ${theses.status} = 'defended' AND ${theses.defenseGrade} IS NOT NULL)::double precision`,
            avgDeadlinesMetPercent: sql<number | null>`avg(${theses.deadlinesMetPercent}) FILTER (WHERE ${theses.deadlinesMetPercent} IS NOT NULL)::double precision`,
          })
          .from(theses)
          .where(eq(theses.supervisorUserId, targetUserId)),
        this.db
          .select({
            reviewsCount: sql<number>`count(*)::int`,
          })
          .from(supervisorReviews)
          .where(eq(supervisorReviews.supervisorUserId, targetUserId)),
        this.db
          .select({
            criterionId: supervisorReviewScores.criterionId,
            avgScore: sql<number>`avg(${supervisorReviewScores.score})::double precision`,
            ratingsCount: sql<number>`count(*)::int`,
          })
          .from(supervisorReviewScores)
          .innerJoin(
            supervisorReviews,
            eq(supervisorReviewScores.reviewId, supervisorReviews.id),
          )
          .where(eq(supervisorReviews.supervisorUserId, targetUserId))
          .groupBy(supervisorReviewScores.criterionId),
        this.db
          .select({
            id: supervisorReviews.id,
            submittedDate: supervisorReviews.submittedDate,
            comment: supervisorReviews.comment,
            averageScore: sql<number | null>`avg(${supervisorReviewScores.score})::double precision`,
          })
          .from(supervisorReviews)
          .leftJoin(
            supervisorReviewScores,
            eq(supervisorReviewScores.reviewId, supervisorReviews.id),
          )
          .where(
            and(
              eq(supervisorReviews.supervisorUserId, targetUserId),
              isNotNull(supervisorReviews.comment),
            ),
          )
          .groupBy(
            supervisorReviews.id,
            supervisorReviews.submittedDate,
            supervisorReviews.comment,
          )
          .orderBy(
            desc(supervisorReviews.submittedDate),
            desc(supervisorReviews.id),
          )
          .limit(15),
      ]);

      const thesisStat = thesisRows[0];
      const historicalDefendedCount = Number(thesisStat?.defendedCount ?? 0);
      const activeThesesCount = Number(thesisStat?.activeThesesCount ?? 0);
      const avgDefenseGrade =
        thesisStat?.avgDefenseGrade !== null &&
        thesisStat?.avgDefenseGrade !== undefined
          ? roundTo(Number(thesisStat.avgDefenseGrade), 1)
          : null;
      const avgDeadlinesMetPercent =
        thesisStat?.avgDeadlinesMetPercent !== null &&
        thesisStat?.avgDeadlinesMetPercent !== undefined
          ? roundTo(Number(thesisStat.avgDeadlinesMetPercent), 1)
          : null;

      const reviewsCount = Number(reviewCountRows[0]?.reviewsCount ?? 0);

      const scoreByCriterionId = new Map<
        number,
        { avgScore: number; ratingsCount: number }
      >();
      for (const row of criterionScoreRows) {
        scoreByCriterionId.set(Number(row.criterionId), {
          avgScore: Number(row.avgScore),
          ratingsCount: Number(row.ratingsCount),
        });
      }

      let weightedScoreSum = 0;
      let totalRatingsCount = 0;

      const reviewCriteriaStats: PublicSupervisorCriterionStat[] =
        activeCriteria.map((criterion) => {
          const scoreStat = scoreByCriterionId.get(criterion.id);
          if (scoreStat && scoreStat.ratingsCount > 0) {
            weightedScoreSum += scoreStat.avgScore * scoreStat.ratingsCount;
            totalRatingsCount += scoreStat.ratingsCount;
          }
          return {
            id: criterion.id,
            code: criterion.code,
            name: criterion.name,
            description: criterion.description,
            direction: criterion.direction,
            sortOrder: criterion.sortOrder,
            averageScore:
              scoreStat && scoreStat.ratingsCount > 0
                ? roundTo(scoreStat.avgScore, 2)
                : null,
            ratingsCount: scoreStat?.ratingsCount ?? 0,
          };
        });

      const overallReviewScore =
        totalRatingsCount > 0
          ? roundTo(weightedScoreSum / totalRatingsCount, 2)
          : null;

      const recentComments: PublicSupervisorReviewComment[] = recentCommentRows
        .filter((row): row is typeof row & { comment: string } =>
          Boolean(row.comment && row.comment.trim().length > 0),
        )
        .map((row) => ({
          id: Number(row.id),
          submittedDate: row.submittedDate,
          comment: row.comment.trim(),
          averageScore:
            row.averageScore !== null && row.averageScore !== undefined
              ? roundTo(Number(row.averageScore), 2)
              : null,
        }));

      return {
        id: user.id,
        email: user.email,
        firstName: user.firstName,
        lastName: user.lastName,
        patronymic: user.patronymic,
        role: user.role,
        isActive: user.isActive,
        orgUnitPath,
        student: null,
        supervisor: {
          academicDegree: user.supervisor.academicDegree,
          academicTitle: user.supervisor.academicTitle,
          position: user.supervisor.position,
          publicationsCount: user.supervisor.publicationsCount,
          priorSupervisedCount: user.supervisor.priorSupervisedCount,
          researchInterests: user.supervisor.researchInterests,
          orgUnit: user.supervisor.orgUnit,
          stats: {
            historicalDefendedCount,
            activeThesesCount,
            totalSupervisedCount:
              user.supervisor.priorSupervisedCount + historicalDefendedCount,
            avgDefenseGrade,
            avgDeadlinesMetPercent,
            reviewsCount,
            overallReviewScore,
          },
          reviewCriteriaStats,
          recentComments,
        },
        admin: null,
      };
    }

    if (user.role === 'student' && user.student) {
      const [orgUnitPath, defendedRows] = await Promise.all([
        orgUnitPathPromise,
        this.db
          .select({
            id: theses.id,
            titleUk: theses.titleUk,
            defendedAt: theses.defendedAt,
            supervisorUserId: users.id,
            supervisorFirstName: users.firstName,
            supervisorLastName: users.lastName,
            supervisorPatronymic: users.patronymic,
          })
          .from(theses)
          .innerJoin(users, eq(theses.supervisorUserId, users.id))
          .where(
            and(
              eq(theses.studentUserId, targetUserId),
              eq(theses.status, 'defended'),
            ),
          )
          .orderBy(desc(theses.defendedAt), desc(theses.id)),
      ]);

      const canSeeStudentNumber =
        viewer.role === 'admin' ||
        viewer.role === 'supervisor' ||
        viewer.userId === user.id;

      return {
        id: user.id,
        email: user.email,
        firstName: user.firstName,
        lastName: user.lastName,
        patronymic: user.patronymic,
        role: user.role,
        isActive: user.isActive,
        orgUnitPath,
        student: {
          studentNumber: canSeeStudentNumber
            ? user.student.studentNumber
            : null,
          group: user.student.group,
          defendedTheses: defendedRows.map((row) => ({
            id: Number(row.id),
            titleUk: row.titleUk,
            defendedAt: row.defendedAt,
            supervisor: {
              userId: Number(row.supervisorUserId),
              firstName: row.supervisorFirstName,
              lastName: row.supervisorLastName,
              patronymic: row.supervisorPatronymic,
            },
          })),
        },
        supervisor: null,
        admin: null,
      };
    }

    const orgUnitPath = await orgUnitPathPromise;

    return {
      id: user.id,
      email: user.email,
      firstName: user.firstName,
      lastName: user.lastName,
      patronymic: user.patronymic,
      role: user.role,
      isActive: user.isActive,
      orgUnitPath,
      student: null,
      supervisor: null,
      admin: user.admin
        ? {
            position: user.admin.position,
            isSuperAdmin: !user.admin.orgUnit,
            orgUnit: user.admin.orgUnit,
          }
        : null,
    };
  }

  async updateSupervisorProfile(
    userId: number,
    dto: UpdateSupervisorProfileDto,
  ) {
    const [existing] = await this.db
      .select({ userId: supervisors.userId })
      .from(supervisors)
      .where(eq(supervisors.userId, userId))
      .limit(1);

    if (!existing) {
      throw new ForbiddenException(
        'Профіль наукового керівника для цього користувача не знайдено',
      );
    }

    const patch: Partial<typeof supervisors.$inferInsert> = {};
    if (dto.publicationsCount !== undefined) {
      patch.publicationsCount = dto.publicationsCount;
    }
    if (dto.priorSupervisedCount !== undefined) {
      patch.priorSupervisedCount = dto.priorSupervisedCount;
    }
    if (dto.researchInterests !== undefined) {
      patch.researchInterests = dto.researchInterests;
    }

    if (Object.keys(patch).length > 0) {
      await this.db
        .update(supervisors)
        .set(patch)
        .where(eq(supervisors.userId, userId));
    }

    return this.getByUserId(userId);
  }
}
