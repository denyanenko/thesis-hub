import type { DegreeLevel } from '../educational-programs/educational-programs.types.js';
import type { AdminActor, OrgUnitType } from '../org-units/org-units.types.js';

export type UserRole = 'student' | 'supervisor' | 'admin';

export type UserAccountStatus = 'active' | 'pending_activation' | 'deactivated';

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
