import type { AdminActor } from '../org-units/org-units.types.js';

export type CriterionDirection = 'max' | 'min';

export interface ReviewCriterionItem {
  id: number;
  code: string;
  name: string;
  description: string | null;
  direction: CriterionDirection;
  sortOrder: number;
  isActive: boolean;
  deactivatedAt: string | null;
  deactivationReason: string | null;
  createdAt: string;
  updatedAt: string;
  scoresCount: number;
  canManage: boolean;
  canDelete: boolean;
}

export interface ReviewCriteriaListResponse {
  actor: AdminActor;
  criteria: ReviewCriterionItem[];
}

export interface ActiveReviewCriterionItem {
  id: number;
  code: string;
  name: string;
  description: string | null;
  direction: CriterionDirection;
  sortOrder: number;
}
