import { http } from './client';
import type { UserRole } from './auth';
import type { DegreeLevel } from './educationalPrograms';
import type { OrgUnitType } from './orgUnits';

/** Ідентифікатор запиту профілю */
export const PROFILE_KEY = ['profile'] as const;

/** Ідентифікатор запиту публічного профілю будь-якого користувача */
export const publicUserProfileKey = (userId: number) =>
    ['profile', 'user', userId] as const;

export interface OrgUnit {
    id: number;
    name: string;
    shortName: string | null;
    unitType: OrgUnitType;
}

export interface UserProfile {
    id: number;
    email: string;
    firstName: string;
    lastName: string;
    patronymic: string | null;
    role: UserRole;
    /** Повний шлях оргструктури від університету до підрозділу користувача (порожній для суперадміна) */
    orgUnitPath: OrgUnit[];
    student: {
        studentNumber: string;
        group: {
            id: number;
            name: string;
            enrollmentYear: number | null;
            educationalProgram: {
                id: number;
                name: string;
                degreeLevel: DegreeLevel;
                specialty: { code: string; name: string };
                orgUnit: OrgUnit;
            };
        } | null;
    } | null;
    supervisor: {
        academicDegree: string | null;
        academicTitle: string | null;
        position: string | null;
        publicationsCount: number;
        priorSupervisedCount: number;
        researchInterests: string | null;
        orgUnit: OrgUnit | null;
    } | null;
    admin: {
        position: string | null;
        orgUnit: OrgUnit | null;
    } | null;
}

export interface PublicSupervisorCriterionStat {
    id: number;
    code: string;
    name: string;
    description: string | null;
    direction: 'max' | 'min';
    sortOrder: number;
    averageScore: number | null;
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

export interface PublicUserProfile {
    id: number;
    email: string;
    firstName: string;
    lastName: string;
    patronymic: string | null;
    role: UserRole;
    isActive: boolean;
    orgUnitPath: OrgUnit[];
    student: {
        studentNumber: string | null;
        group: {
            id: number;
            name: string;
            enrollmentYear: number | null;
            educationalProgram: {
                id: number;
                name: string;
                degreeLevel: DegreeLevel;
                specialty: { code: string; name: string };
                orgUnit: OrgUnit;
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
        orgUnit: OrgUnit | null;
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
        orgUnit: OrgUnit | null;
    } | null;
}

export async function fetchProfile(): Promise<UserProfile> {
    const { data } = await http.get<UserProfile>('/profile');
    return data;
}

export async function fetchPublicUserProfile(userId: number): Promise<PublicUserProfile> {
    const { data } = await http.get<PublicUserProfile>(`/profile/users/${userId}`);
    return data;
}

export async function updateSupervisorProfile(payload: {
    publicationsCount?: number;
    priorSupervisedCount?: number;
    researchInterests?: string | null;
}): Promise<UserProfile> {
    const { data } = await http.patch<UserProfile>('/profile/supervisor', payload);
    return data;
}
