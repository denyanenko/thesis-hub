import { BadRequestException, ConflictException } from '@nestjs/common';
import {
  getPgErrorCode,
  getPgErrorMessage,
  type OrgUnitType,
} from '../org-units/org-units.types.js';
import type { UserAccountStatus, UserRole } from '../users/users.types.js';
import type {
  CampaignMyThesisSummary,
  CampaignOrgUnitRef,
  CampaignStatus,
  SupervisionRequestStatus,
  WorkspaceUiMode,
} from './campaigns.types.js';

export interface OrgUnitCompact {
  id: number;
  parentId: number | null;
  unitType: OrgUnitType;
  name: string;
  shortName: string | null;
  isActive: boolean;
}

export const UNIT_TYPE_ORDER: Record<OrgUnitType, number> = {
  university: 0,
  institute: 1,
  faculty: 2,
  department: 3,
};

export const CAMPAIGN_STATUS_ORDER: Record<CampaignStatus, number> = {
  supervisor_selection: 0,
  in_progress: 1,
  defense: 2,
  draft: 3,
  completed: 4,
};

export const SUPERVISION_REQUEST_STATUS_ORDER: Record<
  SupervisionRequestStatus,
  number
> = {
  pending: 0,
  queued: 1,
  accepted: 2,
  rejected: 3,
  withdrawn: 4,
  expired: 5,
};

export function compareUk(a: string, b: string): number {
  return a.localeCompare(b, 'uk', { numeric: true, sensitivity: 'base' });
}

export function deriveAccountStatus(
  isActive: boolean,
  passwordHash: string | null,
): UserAccountStatus {
  if (isActive) return 'active';
  return passwordHash === null ? 'pending_activation' : 'deactivated';
}

export function escapeIlike(term: string): string {
  return term.replace(/[!%_]/g, (ch) => `!${ch}`);
}

export function buildChildrenMap(
  units: OrgUnitCompact[],
): Map<number, number[]> {
  const map = new Map<number, number[]>();
  for (const u of units) {
    if (u.parentId !== null) {
      const children = map.get(u.parentId) ?? [];
      children.push(u.id);
      map.set(u.parentId, children);
    }
  }
  return map;
}

export function collectSubtreeIds(
  rootId: number,
  childrenMap: Map<number, number[]>,
): Set<number> {
  const result = new Set<number>();
  const queue = [rootId];
  while (queue.length > 0) {
    const current = queue.shift()!;
    if (result.has(current)) continue;
    result.add(current);
    const children = childrenMap.get(current);
    if (children) {
      for (const childId of children) {
        if (!result.has(childId)) {
          queue.push(childId);
        }
      }
    }
  }
  return result;
}

export function buildOrgUnitRef(
  unitId: number | null,
  unitsById: Map<number, OrgUnitCompact>,
): CampaignOrgUnitRef | null {
  if (unitId === null) return null;
  const unit = unitsById.get(unitId);
  if (!unit) return null;
  const parent =
    unit.parentId !== null ? unitsById.get(unit.parentId) : undefined;
  return {
    id: unit.id,
    name: unit.name,
    shortName: unit.shortName,
    unitType: unit.unitType,
    isActive: unit.isActive,
    parentId: unit.parentId,
    parentName: parent?.name ?? null,
    parentShortName: parent?.shortName ?? null,
  };
}

export function computeWorkspaceUiMode(
  role: UserRole,
  campaignStatus: CampaignStatus,
  myThesis: CampaignMyThesisSummary | null,
): WorkspaceUiMode {
  if (role === 'admin') return 'admin_manage';

  if (role === 'supervisor') {
    if (campaignStatus === 'draft') return 'supervisor_preparation';
    if (campaignStatus === 'supervisor_selection') {
      return 'supervisor_selection';
    }
    if (campaignStatus === 'in_progress') return 'supervisor_in_progress';
    if (campaignStatus === 'defense') return 'supervisor_defense';
    return 'supervisor_completed';
  }

  if (campaignStatus === 'draft') return 'student_preparation';
  if (campaignStatus === 'completed') return 'student_completed';

  if (!myThesis) {
    return campaignStatus === 'supervisor_selection'
      ? 'student_selection'
      : 'student_unassigned_locked';
  }

  if (myThesis.status === 'defended' || myThesis.status === 'failed') {
    return 'student_completed';
  }
  if (
    campaignStatus === 'defense' ||
    myThesis.status === 'ready_for_defense'
  ) {
    return 'student_defense';
  }
  return 'student_work_in_progress';
}

export function validateCampaignDates(dates: {
  selectionStartsAt: string | null;
  selectionEndsAt: string | null;
  defenseStartsAt: string | null;
  defenseEndsAt: string | null;
}): void {
  if (
    dates.selectionStartsAt &&
    dates.selectionEndsAt &&
    Date.parse(dates.selectionEndsAt) <= Date.parse(dates.selectionStartsAt)
  ) {
    throw new BadRequestException(
      'Дата завершення вибору керівника має бути пізнішою за дату початку',
    );
  }
  if (
    dates.defenseStartsAt &&
    dates.defenseEndsAt &&
    Date.parse(dates.defenseEndsAt) <= Date.parse(dates.defenseStartsAt)
  ) {
    throw new BadRequestException(
      'Дата завершення захисту має бути пізнішою за дату початку',
    );
  }
}

export function mapCampaignPgError(
  err: unknown,
  context: 'write' | 'delete' = 'write',
): never {
  const code = getPgErrorCode(err);
  const message = getPgErrorMessage(err) ?? '';

  if (code === '23505') {
    if (
      message.includes('thesis_campaigns_org_unit_id_name_academic_year_key')
    ) {
      throw new ConflictException(
        'Кампанія з такою назвою в цьому підрозділі та навчальному році вже існує',
      );
    }
    if (message.includes('theses_campaign_id_student_user_id_key')) {
      throw new ConflictException(
        'Для цього студента вже існує кваліфікаційна робота в цій кампанії',
      );
    }
    if (
      message.includes('uq_supervision_requests_active_pair') ||
      message.includes('uq_supervision_requests_pending_pair')
    ) {
      throw new ConflictException(
        'Цього наукового керівника вже додано до вашої черги заявок',
      );
    }
    if (message.includes('uq_supervision_requests_one_pending_per_student')) {
      throw new ConflictException(
        'У вас уже є активна заявка на розгляді. Оновіть сторінку та спробуйте ще раз.',
      );
    }
    if (message.includes('thesis_review_submissions_pkey')) {
      throw new ConflictException(
        'Ви вже залишили анонімний відгук за цією кваліфікаційною роботою',
      );
    }
    throw new ConflictException(
      'Запис із такими унікальними даними вже існує',
    );
  }

  if (code === '23503') {
    if (context === 'delete') {
      throw new ConflictException(
        'Неможливо видалити запис, оскільки на нього посилаються пов’язані дані',
      );
    }
    throw new BadRequestException('Пов’язаний запис не знайдено');
  }

  if (code === '23514' || code === 'P0001') {
    if (message.includes('degree level')) {
      throw new BadRequestException(
        'Освітній рівень групи не відповідає освітньому рівню кампанії',
      );
    }
    if (message.includes('subtree')) {
      throw new BadRequestException(
        'Група не належить до підрозділу цієї кампанії',
      );
    }
    if (message.includes('inactive org unit')) {
      throw new BadRequestException(
        'Неможливо прив’язати кампанію до неактивного підрозділу',
      );
    }
    if (message.includes('without defense grade')) {
      throw new ConflictException(
        'Опитування про наукового керівника відкриється одразу після виставлення підсумкової оцінки захисту',
      );
    }
    if (message.includes('Cannot submit supervisor review')) {
      throw new ConflictException(
        'Залишити анонімний відгук про керівника можна лише після захисту кваліфікаційної роботи',
      );
    }
    if (message.includes('chk_theses_defense_grade_requires_defended')) {
      throw new BadRequestException(
        'Оцінку захисту можна вказати лише для роботи зі статусом «Захищено»',
      );
    }
    if (message.includes('chk_theses_defense_grade_range')) {
      throw new BadRequestException(
        'Оцінка захисту має бути в межах від 0 до 100',
      );
    }
    throw new BadRequestException(
      'Операція порушує обмеження цілісності даних',
    );
  }

  throw err;
}
