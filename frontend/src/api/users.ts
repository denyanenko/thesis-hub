import { http } from './client';
import type { UserRole } from './auth';
import type { DegreeLevel } from './educationalPrograms';
import type { AdminActor, OrgUnitType } from './orgUnits';

export const USERS_KEY = ['users'] as const;
export const USERS_CATALOG_KEY = ['users-catalog'] as const;

export type UserAccountStatus = 'active' | 'pending_activation' | 'deactivated';

export const USER_ROLE_LABELS: Record<UserRole, string> = {
    student: 'Студент',
    supervisor: 'Науковий керівник',
    admin: 'Адміністратор',
};

export const USER_ROLE_PLURAL_LABELS: Record<UserRole, string> = {
    student: 'Студенти',
    supervisor: 'Наукові керівники',
    admin: 'Адміністратори',
};

export const USER_ROLE_BADGE_BG: Record<UserRole, string> = {
    student: 'primary',
    supervisor: 'info',
    admin: 'dark',
};

export const USER_STATUS_LABELS: Record<UserAccountStatus, string> = {
    active: 'Активний',
    pending_activation: 'Очікує активації',
    deactivated: 'Деактивований',
};

export const USER_STATUS_BADGE_BG: Record<UserAccountStatus, string> = {
    active: 'success',
    pending_activation: 'warning',
    deactivated: 'secondary',
};

export interface UserOrgUnitRef {
    id: number;
    name: string;
    shortName: string | null;
    unitType: OrgUnitType;
    isActive: boolean;
    parentId: number | null;
    parentName: string | null;
    parentShortName: string | null;
}

export interface UserStudentProfile {
    studentNumber: string;
    group: {
        id: number;
        name: string;
        enrollmentYear: number | null;
        isActive: boolean;
        program: {
            id: number;
            name: string;
            degreeLevel: DegreeLevel;
            isActive: boolean;
            specialtyCode: string;
            specialtyName: string;
            department: UserOrgUnitRef;
        };
    } | null;
}

export interface UserSupervisorProfile {
    academicDegree: string | null;
    academicTitle: string | null;
    position: string | null;
    department: UserOrgUnitRef | null;
}

export interface UserAdminProfile {
    isSuperAdmin: boolean;
    position: string | null;
    orgUnit: UserOrgUnitRef | null;
}

export interface UserListItem {
    id: number;
    email: string;
    firstName: string;
    lastName: string;
    patronymic: string | null;
    role: UserRole;
    isActive: boolean;
    status: UserAccountStatus;
    hasActiveInvitation: boolean;
    createdAt: string;
    updatedAt: string;
    student: UserStudentProfile | null;
    supervisor: UserSupervisorProfile | null;
    admin: UserAdminProfile | null;
    isSelf: boolean;
    canEdit: boolean;
    canDeactivate: boolean;
    canActivate: boolean;
    canDelete: boolean;
    deleteBlockedReason: string | null;
}

export interface UsersListStats {
    total: number;
    byRole: Record<UserRole, number>;
    byStatus: Record<UserAccountStatus, number>;
}

export interface UsersSelectedContext {
    unit: {
        id: number;
        name: string;
        shortName: string | null;
        unitType: OrgUnitType;
        isActive: boolean;
        ancestors: Array<{
            id: number;
            name: string;
            shortName: string | null;
            unitType: OrgUnitType;
        }>;
    } | null;
    program: {
        id: number;
        name: string;
        degreeLevel: DegreeLevel;
        isActive: boolean;
        specialtyCode: string;
        specialtyName: string;
        departmentId: number;
        departmentName: string;
        departmentShortName: string | null;
    } | null;
    group: {
        id: number;
        name: string;
        enrollmentYear: number | null;
        isActive: boolean;
        programId: number;
        programName: string;
        degreeLevel: DegreeLevel;
        departmentId: number;
        departmentName: string;
        departmentShortName: string | null;
    } | null;
}

export interface UsersListResponse {
    actor: AdminActor;
    items: UserListItem[];
    total: number;
    page: number;
    pageSize: number;
    totalPages: number;
    stats: UsersListStats;
    context: UsersSelectedContext;
}

export interface UsersCatalogOrgUnit {
    id: number;
    parentId: number | null;
    unitType: OrgUnitType;
    name: string;
    shortName: string | null;
    parentName: string | null;
    parentShortName: string | null;
    isActive: boolean;
    canAssignAdmin: boolean;
}

export interface UsersCatalogProgram {
    id: number;
    name: string;
    degreeLevel: DegreeLevel;
    specialtyCode: string;
    specialtyName: string;
    departmentId: number;
    departmentName: string;
    departmentShortName: string | null;
    isActive: boolean;
}

export interface UsersCatalogGroup {
    id: number;
    name: string;
    enrollmentYear: number | null;
    isActive: boolean;
    programId: number;
    programName: string;
    degreeLevel: DegreeLevel;
    specialtyCode: string;
    departmentId: number;
    departmentName: string;
    departmentShortName: string | null;
}

export interface UsersCatalogResponse {
    actor: AdminActor;
    orgUnits: UsersCatalogOrgUnit[];
    departments: UsersCatalogOrgUnit[];
    programs: UsersCatalogProgram[];
    groups: UsersCatalogGroup[];
}

export interface ListUsersParams {
    role?: UserRole;
    status?: UserAccountStatus;
    unitId?: number;
    programId?: number;
    groupId?: number;
    q?: string;
    page?: number;
    pageSize?: number;
}

export interface UpdateUserPayload {
    email?: string;
    firstName?: string;
    lastName?: string;
    patronymic?: string | null;
    studentNumber?: string;
    groupId?: number;
    orgUnitId?: number | null;
    position?: string | null;
    academicDegree?: string | null;
    academicTitle?: string | null;
}

export function formatUserFullName(user: {
    lastName: string;
    firstName: string;
    patronymic?: string | null;
}): string {
    return [user.lastName, user.firstName, user.patronymic]
        .filter((part): part is string => Boolean(part && part.trim().length > 0))
        .join(' ');
}

export async function fetchUsers(params: ListUsersParams): Promise<UsersListResponse> {
    const cleanParams: Record<string, string | number> = {};
    if (params.role) cleanParams.role = params.role;
    if (params.status) cleanParams.status = params.status;
    if (params.unitId !== undefined) cleanParams.unitId = params.unitId;
    if (params.programId !== undefined) cleanParams.programId = params.programId;
    if (params.groupId !== undefined) cleanParams.groupId = params.groupId;
    if (params.q && params.q.trim()) cleanParams.q = params.q.trim();
    if (params.page !== undefined) cleanParams.page = params.page;
    if (params.pageSize !== undefined) cleanParams.pageSize = params.pageSize;

    const { data } = await http.get<UsersListResponse>('/users', {
        params: cleanParams,
    });
    return data;
}

export async function fetchUsersCatalog(): Promise<UsersCatalogResponse> {
    const { data } = await http.get<UsersCatalogResponse>('/users/catalog');
    return data;
}

export async function updateUser(
    id: number,
    payload: UpdateUserPayload,
): Promise<UserListItem> {
    const { data } = await http.patch<UserListItem>(`/users/${id}`, payload);
    return data;
}

export async function deactivateUser(id: number): Promise<UserListItem> {
    const { data } = await http.post<UserListItem>(`/users/${id}/deactivate`);
    return data;
}

export async function activateUser(id: number): Promise<UserListItem> {
    const { data } = await http.post<UserListItem>(`/users/${id}/activate`);
    return data;
}

export async function deleteUser(id: number): Promise<{ message: string }> {
    const { data } = await http.delete<{ message: string }>(`/users/${id}`);
    return data;
}
