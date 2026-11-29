import { randomBytes } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { asc, eq, sql } from 'drizzle-orm';
import { DRIZZLE, type DrizzleDB } from '../database/database.module.js';
import {
  reviewCriteria,
  supervisorReviewScores,
} from '../database/schema.js';
import { OrgScopeService } from '../org-units/org-scope.service.js';
import {
  getPgErrorCode,
  getPgErrorMessage,
} from '../org-units/org-units.types.js';
import type { CreateReviewCriterionDto } from './dto/create-review-criterion.dto.js';
import type { DeactivateReviewCriterionDto } from './dto/deactivate-review-criterion.dto.js';
import type { UpdateReviewCriterionDto } from './dto/update-review-criterion.dto.js';
import type {
  ActiveReviewCriterionItem,
  ReviewCriteriaListResponse,
  ReviewCriterionItem,
} from './review-criteria.types.js';

const SUPER_ADMIN_ONLY_MESSAGE =
  'Керувати довідником критеріїв оцінювання керівників може лише головний адміністратор';

const RESERVED_ACADEMIC_CODES = new Set(['C1', 'C2', 'C3', 'C4']);

@Injectable()
export class ReviewCriteriaService {
  constructor(
    @Inject(DRIZZLE) private readonly db: DrizzleDB,
    private readonly scopeService: OrgScopeService,
  ) {}

  async findActivePublic(): Promise<ActiveReviewCriterionItem[]> {
    const rows = await this.db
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

    return rows;
  }

  async findAll(
    userId: number,
    includeInactive: boolean,
  ): Promise<ReviewCriteriaListResponse> {
    const actor = await this.scopeService.getAdminActor(userId);

    const [rows, scoreCountsRows] = await Promise.all([
      this.db
        .select()
        .from(reviewCriteria)
        .orderBy(asc(reviewCriteria.sortOrder), asc(reviewCriteria.id)),
      this.db
        .select({
          criterionId: supervisorReviewScores.criterionId,
          count: sql<number>`count(*)::int`,
        })
        .from(supervisorReviewScores)
        .groupBy(supervisorReviewScores.criterionId),
    ]);

    const scoresByCriterion = new Map(
      scoreCountsRows.map((row) => [row.criterionId, row.count]),
    );

    const items: ReviewCriterionItem[] = rows.map((row) => {
      const scoresCount = scoresByCriterion.get(row.id) ?? 0;
      return {
        id: row.id,
        code: row.code,
        name: row.name,
        description: row.description,
        direction: row.direction,
        sortOrder: row.sortOrder,
        isActive: row.isActive,
        deactivatedAt: row.deactivatedAt,
        deactivationReason: row.deactivationReason,
        createdAt: row.createdAt,
        updatedAt: row.updatedAt,
        scoresCount,
        canManage: actor.isSuperAdmin,
        canDelete: actor.isSuperAdmin && scoresCount === 0,
      };
    });

    return {
      actor,
      criteria: includeInactive
        ? items
        : items.filter((item) => item.isActive),
    };
  }

  async create(
    userId: number,
    dto: CreateReviewCriterionDto,
  ): Promise<ReviewCriterionItem> {
    const actor = await this.scopeService.getAdminActor(userId);
    this.scopeService.assertSuperAdmin(actor, SUPER_ADMIN_ONLY_MESSAGE);

    const code = dto.code ?? this.generateInternalCode();
    if (dto.code !== undefined) {
      this.assertCodeNotReserved(dto.code);
    }

    try {
      const [created] = await this.db
        .insert(reviewCriteria)
        .values({
          code,
          name: dto.name,
          description: dto.description ?? null,
          direction: dto.direction ?? 'max',
          sortOrder: dto.sortOrder ?? 100,
          isActive: true,
        })
        .returning();

      return {
        ...created,
        scoresCount: 0,
        canManage: true,
        canDelete: true,
      };
    } catch (err) {
      this.rethrowPgError(err, dto.code);
    }
  }

  async update(
    userId: number,
    id: number,
    dto: UpdateReviewCriterionDto,
  ): Promise<ReviewCriterionItem> {
    const actor = await this.scopeService.getAdminActor(userId);
    this.scopeService.assertSuperAdmin(actor, SUPER_ADMIN_ONLY_MESSAGE);

    const existing = await this.requireById(id);

    const patch: Partial<typeof reviewCriteria.$inferInsert> = {};
    if (dto.code !== undefined) {
      this.assertCodeNotReserved(dto.code);
      patch.code = dto.code;
    }
    if (dto.name !== undefined) patch.name = dto.name;
    if (dto.description !== undefined) patch.description = dto.description;
    if (dto.direction !== undefined) patch.direction = dto.direction;
    if (dto.sortOrder !== undefined) patch.sortOrder = dto.sortOrder;

    if (Object.keys(patch).length === 0) {
      return this.hydrateSingle(existing, actor.isSuperAdmin);
    }

    try {
      const [updated] = await this.db
        .update(reviewCriteria)
        .set(patch)
        .where(eq(reviewCriteria.id, id))
        .returning();

      return this.hydrateSingle(updated, actor.isSuperAdmin);
    } catch (err) {
      this.rethrowPgError(err, dto.code ?? existing.code);
    }
  }

  async deactivate(
    userId: number,
    id: number,
    dto: DeactivateReviewCriterionDto,
  ): Promise<ReviewCriterionItem> {
    const actor = await this.scopeService.getAdminActor(userId);
    this.scopeService.assertSuperAdmin(actor, SUPER_ADMIN_ONLY_MESSAGE);

    const existing = await this.requireById(id);
    if (!existing.isActive) {
      throw new ConflictException('Критерій уже деактивовано');
    }

    const [updated] = await this.db
      .update(reviewCriteria)
      .set({
        isActive: false,
        deactivatedAt: new Date().toISOString(),
        deactivationReason: dto.reason ?? null,
      })
      .where(eq(reviewCriteria.id, id))
      .returning();

    return this.hydrateSingle(updated, actor.isSuperAdmin);
  }

  async activate(userId: number, id: number): Promise<ReviewCriterionItem> {
    const actor = await this.scopeService.getAdminActor(userId);
    this.scopeService.assertSuperAdmin(actor, SUPER_ADMIN_ONLY_MESSAGE);

    const existing = await this.requireById(id);
    if (existing.isActive) {
      throw new ConflictException('Критерій уже активний');
    }

    const [updated] = await this.db
      .update(reviewCriteria)
      .set({
        isActive: true,
        deactivatedAt: null,
        deactivationReason: null,
      })
      .where(eq(reviewCriteria.id, id))
      .returning();

    return this.hydrateSingle(updated, actor.isSuperAdmin);
  }

  async remove(userId: number, id: number): Promise<void> {
    const actor = await this.scopeService.getAdminActor(userId);
    this.scopeService.assertSuperAdmin(actor, SUPER_ADMIN_ONLY_MESSAGE);

    await this.requireById(id);

    const [usage] = await this.db
      .select({ count: sql<number>`count(*)::int` })
      .from(supervisorReviewScores)
      .where(eq(supervisorReviewScores.criterionId, id));

    if ((usage?.count ?? 0) > 0) {
      throw new ConflictException(
        'Неможливо видалити критерій, за яким уже збережено оцінки у відгуках студентів. Натомість деактивуйте його, щоб зберегти історичну статистику.',
      );
    }

    try {
      await this.db.delete(reviewCriteria).where(eq(reviewCriteria.id, id));
    } catch (err) {
      this.rethrowPgError(err);
    }
  }

  private generateInternalCode(): string {
    return `CRIT_${randomBytes(6).toString('hex').toUpperCase()}`;
  }

  private assertCodeNotReserved(code: string): void {
    if (RESERVED_ACADEMIC_CODES.has(code.trim().toUpperCase())) {
      throw new BadRequestException(
        `Код «${code}» зарезервовано для вбудованих академічних критеріїв (C1–C4).`,
      );
    }
  }

  private async requireById(id: number) {
    const [row] = await this.db
      .select()
      .from(reviewCriteria)
      .where(eq(reviewCriteria.id, id))
      .limit(1);

    if (!row) {
      throw new NotFoundException('Критерій оцінювання не знайдено');
    }
    return row;
  }

  private async hydrateSingle(
    row: typeof reviewCriteria.$inferSelect,
    isSuperAdmin: boolean,
  ): Promise<ReviewCriterionItem> {
    const [usage] = await this.db
      .select({ count: sql<number>`count(*)::int` })
      .from(supervisorReviewScores)
      .where(eq(supervisorReviewScores.criterionId, row.id));
    const scoresCount = usage?.count ?? 0;

    return {
      ...row,
      scoresCount,
      canManage: isSuperAdmin,
      canDelete: isSuperAdmin && scoresCount === 0,
    };
  }

  private rethrowPgError(err: unknown, code?: string): never {
    const pgCode = getPgErrorCode(err);
    if (pgCode === '23505') {
      throw new ConflictException(
        code
          ? `Критерій із кодом «${code}» уже існує`
          : 'Критерій із таким кодом уже існує',
      );
    }
    if (pgCode === '23503') {
      throw new ConflictException(
        'Неможливо видалити критерій, оскільки на нього посилаються оцінки студентів',
      );
    }
    if (pgCode === '23514') {
      throw new BadRequestException(
        getPgErrorMessage(err) ?? 'Некоректні параметри критерію оцінювання',
      );
    }
    throw err;
  }
}
