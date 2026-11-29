import { http } from './client';
import type { AdminActor } from './orgUnits';

export const REVIEW_CRITERIA_KEY = ['review-criteria'] as const;
export const ACTIVE_REVIEW_CRITERIA_KEY = ['review-criteria', 'active'] as const;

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

export async function fetchActiveReviewCriteria(): Promise<ActiveReviewCriterionItem[]> {
    const { data } = await http.get<ActiveReviewCriterionItem[]>('/review-criteria/active');
    return data;
}

export async function fetchReviewCriteria(
    includeInactive = false,
): Promise<ReviewCriteriaListResponse> {
    const { data } = await http.get<ReviewCriteriaListResponse>('/review-criteria', {
        params: includeInactive ? { includeInactive: 'true' } : undefined,
    });
    return data;
}

export async function createReviewCriterion(payload: {
    code?: string;
    name: string;
    description?: string | null;
    direction?: CriterionDirection;
    sortOrder?: number;
}): Promise<ReviewCriterionItem> {
    const { data } = await http.post<ReviewCriterionItem>('/review-criteria', payload);
    return data;
}

export async function updateReviewCriterion(
    id: number,
    payload: {
        code?: string;
        name?: string;
        description?: string | null;
        direction?: CriterionDirection;
        sortOrder?: number;
    },
): Promise<ReviewCriterionItem> {
    const { data } = await http.patch<ReviewCriterionItem>(`/review-criteria/${id}`, payload);
    return data;
}

export async function deactivateReviewCriterion(
    id: number,
    reason?: string | null,
): Promise<ReviewCriterionItem> {
    const { data } = await http.post<ReviewCriterionItem>(
        `/review-criteria/${id}/deactivate`,
        reason ? { reason } : {},
    );
    return data;
}

export async function activateReviewCriterion(id: number): Promise<ReviewCriterionItem> {
    const { data } = await http.post<ReviewCriterionItem>(`/review-criteria/${id}/activate`);
    return data;
}

export async function deleteReviewCriterion(id: number): Promise<void> {
    await http.delete(`/review-criteria/${id}`);
}
