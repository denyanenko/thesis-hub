import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  and,
  asc,
  eq,
  inArray,
  isNotNull,
  isNull,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';
import { DRIZZLE, type DrizzleDB } from '../database/database.module.js';
import {
  admins,
  campaignSelectionSessions,
  campaignStudentOverrides,
  campaignSupervisors,
  chatMessages,
  chatParticipants,
  chatRooms,
  deadlineSubmissions,
  deadlines,
  educationalPrograms,
  groups,
  orgUnits,
  refreshTokens,
  specialties,
  students,
  supervisionRequests,
  supervisorReviews,
  supervisors,
  theses,
  userInvitations,
  users,
} from '../database/schema.js';
import type { DegreeLevel } from '../educational-programs/educational-programs.types.js';
import { OrgScopeService } from '../org-units/org-scope.service.js';
import {
  getPgErrorCode,
  getPgErrorMessage,
  type AdminActor,
  type OrgUnitType,
} from '../org-units/org-units.types.js';
import type { ListUsersQueryDto } from './dto/list-users-query.dto.js';
import type { UpdateUserDto } from './dto/update-user.dto.js';
import type {
  UserAccountStatus,
  UserListItem,
  UserOrgUnitRef,
  UserRole,
  UsersCatalogGroup,
  UsersCatalogOrgUnit,
  UsersCatalogProgram,
  UsersCatalogResponse,
  UsersListResponse,
  UsersSelectedContext,
} from './users.types.js';

interface JoinedUserRow {
  id: number;
  email: string;
  firstName: string;
  lastName: string;
  patronymic: string | null;
  role: UserRole;
  isActive: boolean;
  passwordHash: string | null;
  createdAt: string;
  updatedAt: string;
  studentNumber: string | null;
  studentGroupId: number | null;
  groupName: string | null;
  groupEnrollmentYear: number | null;
  groupIsActive: boolean | null;
  programId: number | null;
  programName: string | null;
  programDegreeLevel: DegreeLevel | null;
  programIsActive: boolean | null;
  programOrgUnitId: number | null;
  specialtyCode: string | null;
  specialtyName: string | null;
  supervisorAcademicDegree: string | null;
  supervisorAcademicTitle: string | null;
  supervisorOrgUnitId: number | null;
  supervisorPosition: string | null;
  adminOrgUnitId: number | null;
  adminPosition: string | null;
}

interface OrgUnitCompact {
  id: number;
  parentId: number | null;
  unitType: OrgUnitType;
  name: string;
  shortName: string | null;
  isActive: boolean;
}

const DEFAULT_PAGE = 1;
const DEFAULT_PAGE_SIZE = 25;
const MAX_SEARCH_TOKENS = 5;

const UNIT_TYPE_ORDER: Record<OrgUnitType, number> = {
  university: 0,
  institute: 1,
  faculty: 2,
  department: 3,
};

const DEGREE_SORT_ORDER: Record<DegreeLevel, number> = {
  bachelor: 0,
  master: 1,
  phd: 2,
};

function escapeIlike(term: string): string {
  return term.replace(/[!%_]/g, (ch) => `!${ch}`);
}

function deriveStatus(
  isActive: boolean,
  passwordHash: string | null,
): UserAccountStatus {
  if (isActive) return 'active';
  return passwordHash === null ? 'pending_activation' : 'deactivated';
}

function compareUk(a: string, b: string): number {
  return a.localeCompare(b, 'uk', { numeric: true, sensitivity: 'base' });
}

@Injectable()
export class UsersService {
  constructor(
    @Inject(DRIZZLE) private readonly db: DrizzleDB,
    private readonly scopeService: OrgScopeService,
  ) {}

  async findAll(
    actorUserId: number,
    query: ListUsersQueryDto,
  ): Promise<UsersListResponse> {
    const actor = await this.scopeService.getAdminActor(actorUserId);
    const actorScopeIds = await this.resolveActorScopeIds(actor);
    const actorScopeSet =
      actorScopeIds !== null ? new Set(actorScopeIds) : null;

    const allUnits = await this.db
      .select({
        id: orgUnits.id,
        parentId: orgUnits.parentId,
        unitType: orgUnits.unitType,
        name: orgUnits.name,
        shortName: orgUnits.shortName,
        isActive: orgUnits.isActive,
      })
      .from(orgUnits);

    const unitsById = new Map<number, OrgUnitCompact>(
      allUnits.map((unit) => [unit.id, unit]),
    );

    const context: UsersSelectedContext = {
      unit: null,
      program: null,
      group: null,
    };

    const baseConditions: SQL[] = [];

    if (actorScopeIds !== null) {
      baseConditions.push(this.buildOrgUnitFilterCondition(actorScopeIds));
    }

    if (query.unitId !== undefined) {
      const targetUnit = unitsById.get(query.unitId);
      if (!targetUnit) {
        throw new NotFoundException('Підрозділ не знайдено');
      }
      if (actorScopeSet !== null && !actorScopeSet.has(targetUnit.id)) {
        throw new ForbiddenException(
          'Недостатньо прав для перегляду користувачів цього підрозділу',
        );
      }
      const subtree = await this.scopeService.getSubtreeNodes(targetUnit.id);
      const subtreeIds = subtree.map((node) => node.id);
      baseConditions.push(this.buildOrgUnitFilterCondition(subtreeIds));

      context.unit = {
        id: targetUnit.id,
        name: targetUnit.name,
        shortName: targetUnit.shortName,
        unitType: targetUnit.unitType,
        isActive: targetUnit.isActive,
        ancestors: this.buildUnitAncestors(targetUnit.parentId, unitsById),
      };
    }

    if (query.programId !== undefined) {
      const [programRow] = await this.db
        .select({
          id: educationalPrograms.id,
          name: educationalPrograms.name,
          degreeLevel: educationalPrograms.degreeLevel,
          isActive: educationalPrograms.isActive,
          departmentId: educationalPrograms.orgUnitId,
          specialtyCode: specialties.code,
          specialtyName: specialties.name,
        })
        .from(educationalPrograms)
        .innerJoin(
          specialties,
          eq(educationalPrograms.specialtyId, specialties.id),
        )
        .where(eq(educationalPrograms.id, query.programId))
        .limit(1);

      if (!programRow) {
        throw new NotFoundException('Освітню програму не знайдено');
      }
      if (
        actorScopeSet !== null &&
        !actorScopeSet.has(programRow.departmentId)
      ) {
        throw new ForbiddenException(
          'Недостатньо прав для перегляду студентів цієї освітньої програми',
        );
      }

      const dept = unitsById.get(programRow.departmentId);
      baseConditions.push(
        and(
          eq(users.role, 'student'),
          eq(educationalPrograms.id, programRow.id),
        )!,
      );
      context.program = {
        id: programRow.id,
        name: programRow.name,
        degreeLevel: programRow.degreeLevel,
        isActive: programRow.isActive,
        specialtyCode: programRow.specialtyCode,
        specialtyName: programRow.specialtyName,
        departmentId: programRow.departmentId,
        departmentName: dept?.name ?? '',
        departmentShortName: dept?.shortName ?? null,
      };
    }

    if (query.groupId !== undefined) {
      const [groupRow] = await this.db
        .select({
          id: groups.id,
          name: groups.name,
          enrollmentYear: groups.enrollmentYear,
          isActive: groups.isActive,
          programId: educationalPrograms.id,
          programName: educationalPrograms.name,
          degreeLevel: educationalPrograms.degreeLevel,
          departmentId: educationalPrograms.orgUnitId,
        })
        .from(groups)
        .innerJoin(
          educationalPrograms,
          eq(groups.educationalProgramId, educationalPrograms.id),
        )
        .where(eq(groups.id, query.groupId))
        .limit(1);

      if (!groupRow) {
        throw new NotFoundException('Академічну групу не знайдено');
      }
      if (actorScopeSet !== null && !actorScopeSet.has(groupRow.departmentId)) {
        throw new ForbiddenException(
          'Недостатньо прав для перегляду студентів цієї академічної групи',
        );
      }

      const dept = unitsById.get(groupRow.departmentId);
      baseConditions.push(
        and(eq(users.role, 'student'), eq(groups.id, groupRow.id))!,
      );
      context.group = {
        id: groupRow.id,
        name: groupRow.name,
        enrollmentYear: groupRow.enrollmentYear,
        isActive: groupRow.isActive,
        programId: groupRow.programId,
        programName: groupRow.programName,
        degreeLevel: groupRow.degreeLevel,
        departmentId: groupRow.departmentId,
        departmentName: dept?.name ?? '',
        departmentShortName: dept?.shortName ?? null,
      };
    }

    if (query.q) {
      const searchCondition = this.buildSearchCondition(query.q);
      if (searchCondition) {
        baseConditions.push(searchCondition);
      }
    }

    const baseWhere =
      baseConditions.length > 0 ? and(...baseConditions) : undefined;

    const fullConditions: SQL[] = [...baseConditions];
    if (query.role) {
      fullConditions.push(eq(users.role, query.role));
    }
    if (query.status) {
      fullConditions.push(this.buildStatusCondition(query.status));
    }
    const fullWhere =
      fullConditions.length > 0 ? and(...fullConditions) : undefined;

    const page = query.page ?? DEFAULT_PAGE;
    const pageSize = query.pageSize ?? DEFAULT_PAGE_SIZE;
    const offset = (page - 1) * pageSize;

    const roleFilterSql = query.role
      ? sql`${users.role} = ${query.role}`
      : sql`true`;
    const statusFilterSql = this.buildStatusSqlFragment(query.status);

    const [statsRows, pageRows, activeSuperAdminCount] = await Promise.all([
      this.db
        .select({
          filteredTotal: sql<number>`count(*) filter (where ${roleFilterSql} and ${statusFilterSql})::int`,
          roleStudent: sql<number>`count(*) filter (where ${users.role} = 'student' and ${statusFilterSql})::int`,
          roleSupervisor: sql<number>`count(*) filter (where ${users.role} = 'supervisor' and ${statusFilterSql})::int`,
          roleAdmin: sql<number>`count(*) filter (where ${users.role} = 'admin' and ${statusFilterSql})::int`,
          statusActive: sql<number>`count(*) filter (where ${users.isActive} = true and ${roleFilterSql})::int`,
          statusPending: sql<number>`count(*) filter (where ${users.isActive} = false and ${users.passwordHash} is null and ${roleFilterSql})::int`,
          statusDeactivated: sql<number>`count(*) filter (where ${users.isActive} = false and ${users.passwordHash} is not null and ${roleFilterSql})::int`,
        })
        .from(users)
        .leftJoin(students, eq(students.userId, users.id))
        .leftJoin(groups, eq(groups.id, students.groupId))
        .leftJoin(
          educationalPrograms,
          eq(educationalPrograms.id, groups.educationalProgramId),
        )
        .leftJoin(supervisors, eq(supervisors.userId, users.id))
        .leftJoin(admins, eq(admins.userId, users.id))
        .where(baseWhere),

      this.selectJoinedUsersQuery()
        .where(fullWhere)
        .orderBy(asc(users.lastName), asc(users.firstName), asc(users.id))
        .limit(pageSize)
        .offset(offset),

      actor.isSuperAdmin
        ? this.countActiveSuperAdmins()
        : Promise.resolve(0),
    ]);

    const pageUserIds = pageRows.map((row) => row.id);
    const [activeInvitationUserIds, deleteBlockingReasons] = await Promise.all([
      this.getActiveInvitationUserIds(pageUserIds),
      this.getDeleteBlockingReasons(pageUserIds),
    ]);

    const statsRow = statsRows[0] ?? {
      filteredTotal: 0,
      roleStudent: 0,
      roleSupervisor: 0,
      roleAdmin: 0,
      statusActive: 0,
      statusPending: 0,
      statusDeactivated: 0,
    };

    const total = Number(statsRow.filteredTotal);
    const totalPages = Math.max(1, Math.ceil(total / pageSize));

    const items = pageRows.map((row) =>
      this.mapRowToUserListItem(
        row,
        actor,
        actorScopeSet,
        unitsById,
        activeInvitationUserIds.has(row.id),
        activeSuperAdminCount,
        deleteBlockingReasons.get(row.id) ?? null,
      ),
    );

    return {
      actor,
      items,
      total,
      page,
      pageSize,
      totalPages,
      stats: {
        total:
          Number(statsRow.roleStudent) +
          Number(statsRow.roleSupervisor) +
          Number(statsRow.roleAdmin),
        byRole: {
          student: Number(statsRow.roleStudent),
          supervisor: Number(statsRow.roleSupervisor),
          admin: Number(statsRow.roleAdmin),
        },
        byStatus: {
          active: Number(statsRow.statusActive),
          pending_activation: Number(statsRow.statusPending),
          deactivated: Number(statsRow.statusDeactivated),
        },
      },
      context,
    };
  }

  async getCatalog(actorUserId: number): Promise<UsersCatalogResponse> {
    const actor = await this.scopeService.getAdminActor(actorUserId);
    const actorScopeIds = await this.resolveActorScopeIds(actor);
    const actorScopeSet =
      actorScopeIds !== null ? new Set(actorScopeIds) : null;

    const [allUnits, allPrograms, allSpecialties, allGroups] =
      await Promise.all([
        this.db
          .select({
            id: orgUnits.id,
            parentId: orgUnits.parentId,
            unitType: orgUnits.unitType,
            name: orgUnits.name,
            shortName: orgUnits.shortName,
            isActive: orgUnits.isActive,
          })
          .from(orgUnits),
        this.db.select().from(educationalPrograms),
        this.db.select().from(specialties),
        this.db.select().from(groups),
      ]);

    const unitsById = new Map(allUnits.map((unit) => [unit.id, unit]));
    const specialtiesById = new Map(allSpecialties.map((s) => [s.id, s]));

    const scopedOrgUnits: UsersCatalogOrgUnit[] = allUnits
      .filter((unit) => actorScopeSet === null || actorScopeSet.has(unit.id))
      .map((unit) => {
        const parent =
          unit.parentId !== null ? unitsById.get(unit.parentId) : undefined;
        return {
          id: unit.id,
          parentId: unit.parentId,
          unitType: unit.unitType,
          name: unit.name,
          shortName: unit.shortName,
          parentName: parent?.name ?? null,
          parentShortName: parent?.shortName ?? null,
          isActive: unit.isActive,
          canAssignAdmin:
            actor.isSuperAdmin ||
            (actor.orgUnitId !== null && unit.id !== actor.orgUnitId),
        };
      })
      .sort((a, b) => {
        if (a.isActive !== b.isActive) return a.isActive ? -1 : 1;
        const typeCmp =
          UNIT_TYPE_ORDER[a.unitType] - UNIT_TYPE_ORDER[b.unitType];
        if (typeCmp !== 0) return typeCmp;
        const parentCmp = compareUk(a.parentName ?? '', b.parentName ?? '');
        if (parentCmp !== 0) return parentCmp;
        return compareUk(a.name, b.name);
      });

    const departments = scopedOrgUnits.filter(
      (unit) => unit.unitType === 'department',
    );

    const programsById = new Map<number, UsersCatalogProgram>();
    const scopedPrograms: UsersCatalogProgram[] = [];

    for (const program of allPrograms) {
      if (actorScopeSet !== null && !actorScopeSet.has(program.orgUnitId)) {
        continue;
      }
      const dept = unitsById.get(program.orgUnitId);
      const spec = specialtiesById.get(program.specialtyId);
      if (!dept || !spec) continue;

      const item: UsersCatalogProgram = {
        id: program.id,
        name: program.name,
        degreeLevel: program.degreeLevel,
        specialtyCode: spec.code,
        specialtyName: spec.name,
        departmentId: dept.id,
        departmentName: dept.name,
        departmentShortName: dept.shortName,
        isActive: program.isActive,
      };
      programsById.set(program.id, item);
      scopedPrograms.push(item);
    }

    scopedPrograms.sort((a, b) => {
      if (a.isActive !== b.isActive) return a.isActive ? -1 : 1;
      const specCmp = compareUk(a.specialtyCode, b.specialtyCode);
      if (specCmp !== 0) return specCmp;
      const degCmp =
        DEGREE_SORT_ORDER[a.degreeLevel] - DEGREE_SORT_ORDER[b.degreeLevel];
      if (degCmp !== 0) return degCmp;
      return compareUk(a.name, b.name);
    });

    const scopedGroups: UsersCatalogGroup[] = [];
    for (const group of allGroups) {
      const program = programsById.get(group.educationalProgramId);
      if (!program) continue;

      scopedGroups.push({
        id: group.id,
        name: group.name,
        enrollmentYear: group.enrollmentYear,
        isActive: group.isActive,
        programId: program.id,
        programName: program.name,
        degreeLevel: program.degreeLevel,
        specialtyCode: program.specialtyCode,
        departmentId: program.departmentId,
        departmentName: program.departmentName,
        departmentShortName: program.departmentShortName,
      });
    }

    scopedGroups.sort((a, b) => {
      if (a.isActive !== b.isActive) return a.isActive ? -1 : 1;
      return compareUk(a.name, b.name);
    });

    return {
      actor,
      orgUnits: scopedOrgUnits,
      departments,
      programs: scopedPrograms,
      groups: scopedGroups,
    };
  }

  async findOne(actorUserId: number, targetUserId: number): Promise<UserListItem> {
    const actor = await this.scopeService.getAdminActor(actorUserId);
    const actorScopeIds = await this.resolveActorScopeIds(actor);
    const actorScopeSet =
      actorScopeIds !== null ? new Set(actorScopeIds) : null;

    const row = await this.loadVisibleTargetRow(
      actor,
      actorScopeSet,
      targetUserId,
    );

    return this.hydrateSingleUser(row, actor, actorScopeSet);
  }

  async update(
    actorUserId: number,
    targetUserId: number,
    dto: UpdateUserDto,
  ): Promise<UserListItem> {
    const actor = await this.scopeService.getAdminActor(actorUserId);
    const actorScopeIds = await this.resolveActorScopeIds(actor);
    const actorScopeSet =
      actorScopeIds !== null ? new Set(actorScopeIds) : null;

    const target = await this.loadVisibleTargetRow(
      actor,
      actorScopeSet,
      targetUserId,
    );

    if (target.id === actor.userId) {
      throw new BadRequestException(
        'Власний обліковий запис потрібно редагувати у розділі «Профіль»',
      );
    }

    this.assertCanManageTarget(actor, actorScopeSet, target);
    this.assertRoleFieldsMatch(target.role, dto);

    const userPatch: Partial<typeof users.$inferInsert> = {};

    if (dto.email !== undefined && dto.email !== target.email) {
      const activeInvites = await this.getActiveInvitationUserIds([target.id]);
      if (activeInvites.has(target.id)) {
        throw new ConflictException(
          'Неможливо змінити email, доки є активне запрошення. Відкличте запрошення та надішліть нове на правильну адресу.',
        );
      }
      userPatch.email = dto.email;
    }
    if (dto.firstName !== undefined && dto.firstName !== target.firstName) {
      userPatch.firstName = dto.firstName;
    }
    if (dto.lastName !== undefined && dto.lastName !== target.lastName) {
      userPatch.lastName = dto.lastName;
    }
    if (dto.patronymic !== undefined && dto.patronymic !== target.patronymic) {
      userPatch.patronymic = dto.patronymic;
    }

    const studentPatch: Partial<typeof students.$inferInsert> = {};
    const supervisorPatch: Partial<typeof supervisors.$inferInsert> = {};
    const adminPatch: Partial<typeof admins.$inferInsert> = {};

    if (target.role === 'student') {
      if (
        dto.studentNumber !== undefined &&
        dto.studentNumber !== target.studentNumber
      ) {
        studentPatch.studentNumber = dto.studentNumber;
      }
      if (
        dto.groupId !== undefined &&
        dto.groupId !== target.studentGroupId
      ) {
        const [targetGroup] = await this.db
          .select({
            id: groups.id,
            isActive: groups.isActive,
            departmentId: educationalPrograms.orgUnitId,
          })
          .from(groups)
          .innerJoin(
            educationalPrograms,
            eq(groups.educationalProgramId, educationalPrograms.id),
          )
          .where(eq(groups.id, dto.groupId))
          .limit(1);

        if (!targetGroup) {
          throw new BadRequestException('Обрану академічну групу не знайдено');
        }
        if (!targetGroup.isActive) {
          throw new BadRequestException(
            'Неможливо перевести студента до архівної (неактивної) групи',
          );
        }
        if (
          actorScopeSet !== null &&
          !actorScopeSet.has(targetGroup.departmentId)
        ) {
          throw new ForbiddenException(
            'Недостатньо прав для переведення студента до групи іншого підрозділу',
          );
        }
        studentPatch.groupId = targetGroup.id;
      }
    } else if (target.role === 'supervisor') {
      if (dto.orgUnitId !== undefined) {
        if (dto.orgUnitId === null) {
          throw new BadRequestException(
            'Науковий керівник має бути прив’язаний до кафедри',
          );
        }
        if (dto.orgUnitId !== target.supervisorOrgUnitId) {
          const [unit] = await this.db
            .select({
              id: orgUnits.id,
              unitType: orgUnits.unitType,
              isActive: orgUnits.isActive,
            })
            .from(orgUnits)
            .where(eq(orgUnits.id, dto.orgUnitId))
            .limit(1);

          if (!unit) {
            throw new BadRequestException('Обрану кафедру не знайдено');
          }
          if (unit.unitType !== 'department') {
            throw new BadRequestException(
              'Науковий керівник може бути прив’язаний лише до кафедри',
            );
          }
          if (!unit.isActive) {
            throw new BadRequestException(
              'Неможливо перевести наукового керівника на неактивну кафедру',
            );
          }
          if (actorScopeSet !== null && !actorScopeSet.has(unit.id)) {
            throw new ForbiddenException(
              'Недостатньо прав для переведення керівника до іншої кафедри',
            );
          }
          supervisorPatch.orgUnitId = unit.id;
        }
      }
      if (
        dto.position !== undefined &&
        dto.position !== target.supervisorPosition
      ) {
        supervisorPatch.position = dto.position;
      }
      if (
        dto.academicDegree !== undefined &&
        dto.academicDegree !== target.supervisorAcademicDegree
      ) {
        supervisorPatch.academicDegree = dto.academicDegree;
      }
      if (
        dto.academicTitle !== undefined &&
        dto.academicTitle !== target.supervisorAcademicTitle
      ) {
        supervisorPatch.academicTitle = dto.academicTitle;
      }
    } else if (target.role === 'admin') {
      if (
        dto.orgUnitId !== undefined &&
        dto.orgUnitId !== target.adminOrgUnitId
      ) {
        if (dto.orgUnitId === null) {
          if (!actor.isSuperAdmin) {
            throw new ForbiddenException(
              'Лише головний адміністратор може призначати головного адміністратора',
            );
          }
          adminPatch.orgUnitId = null;
        } else {
          const [unit] = await this.db
            .select({
              id: orgUnits.id,
              isActive: orgUnits.isActive,
            })
            .from(orgUnits)
            .where(eq(orgUnits.id, dto.orgUnitId))
            .limit(1);

          if (!unit) {
            throw new BadRequestException('Обраний підрозділ не знайдено');
          }
          if (!unit.isActive) {
            throw new BadRequestException(
              'Неможливо призначити адміністратора на неактивний підрозділ',
            );
          }
          if (!actor.isSuperAdmin) {
            if (
              actorScopeSet === null ||
              !actorScopeSet.has(unit.id) ||
              unit.id === actor.orgUnitId
            ) {
              throw new ForbiddenException(
                'Адміністратора можна призначити лише на підпорядкований підрозділ',
              );
            }
          }
          if (target.adminOrgUnitId === null && target.isActive) {
            const activeSuperAdmins = await this.countActiveSuperAdmins();
            if (activeSuperAdmins <= 1) {
              throw new ConflictException(
                'Неможливо понизити останнього активного головного адміністратора',
              );
            }
          }
          adminPatch.orgUnitId = unit.id;
        }
      }
      if (
        dto.position !== undefined &&
        dto.position !== target.adminPosition
      ) {
        adminPatch.position = dto.position;
      }
    }

    const hasUserPatch = Object.keys(userPatch).length > 0;
    const hasStudentPatch = Object.keys(studentPatch).length > 0;
    const hasSupervisorPatch = Object.keys(supervisorPatch).length > 0;
    const hasAdminPatch = Object.keys(adminPatch).length > 0;

    if (
      hasUserPatch ||
      hasStudentPatch ||
      hasSupervisorPatch ||
      hasAdminPatch
    ) {
      try {
        await this.db.transaction(async (tx) => {
          if (hasUserPatch) {
            await tx
              .update(users)
              .set(userPatch)
              .where(eq(users.id, target.id));
          }
          if (hasStudentPatch) {
            await tx
              .update(students)
              .set(studentPatch)
              .where(eq(students.userId, target.id));
          }
          if (hasSupervisorPatch) {
            await tx
              .update(supervisors)
              .set(supervisorPatch)
              .where(eq(supervisors.userId, target.id));
          }
          if (hasAdminPatch) {
            await tx
              .update(admins)
              .set(adminPatch)
              .where(eq(admins.userId, target.id));
          }
        });
      } catch (err) {
        this.mapPgError(err);
      }
    }

    const refreshed = await this.loadVisibleTargetRow(
      actor,
      actorScopeSet,
      targetUserId,
    );
    return this.hydrateSingleUser(refreshed, actor, actorScopeSet);
  }

  async deactivate(
    actorUserId: number,
    targetUserId: number,
  ): Promise<UserListItem> {
    const actor = await this.scopeService.getAdminActor(actorUserId);
    const actorScopeIds = await this.resolveActorScopeIds(actor);
    const actorScopeSet =
      actorScopeIds !== null ? new Set(actorScopeIds) : null;

    const target = await this.loadVisibleTargetRow(
      actor,
      actorScopeSet,
      targetUserId,
    );

    if (target.id === actor.userId) {
      throw new BadRequestException(
        'Неможливо деактивувати власний обліковий запис',
      );
    }

    this.assertCanManageTarget(actor, actorScopeSet, target);

    if (!target.isActive) {
      throw new ConflictException('Обліковий запис уже неактивний');
    }

    if (target.role === 'admin' && target.adminOrgUnitId === null) {
      const activeSuperAdmins = await this.countActiveSuperAdmins();
      if (activeSuperAdmins <= 1) {
        throw new ConflictException(
          'Неможливо деактивувати останнього активного головного адміністратора',
        );
      }
    }

    try {
      await this.db.transaction(async (tx) => {
        await tx
          .update(users)
          .set({ isActive: false })
          .where(eq(users.id, target.id));

        await tx
          .update(refreshTokens)
          .set({ isRevoked: true })
          .where(
            and(
              eq(refreshTokens.userId, target.id),
              eq(refreshTokens.isRevoked, false),
            ),
          );
      });
    } catch (err) {
      this.mapPgError(err);
    }

    const refreshed = await this.loadVisibleTargetRow(
      actor,
      actorScopeSet,
      targetUserId,
    );
    return this.hydrateSingleUser(refreshed, actor, actorScopeSet);
  }

  async activate(
    actorUserId: number,
    targetUserId: number,
  ): Promise<UserListItem> {
    const actor = await this.scopeService.getAdminActor(actorUserId);
    const actorScopeIds = await this.resolveActorScopeIds(actor);
    const actorScopeSet =
      actorScopeIds !== null ? new Set(actorScopeIds) : null;

    const target = await this.loadVisibleTargetRow(
      actor,
      actorScopeSet,
      targetUserId,
    );

    if (target.id === actor.userId) {
      throw new BadRequestException(
        'Неможливо змінювати статус власного облікового запису',
      );
    }

    this.assertCanManageTarget(actor, actorScopeSet, target);

    if (target.isActive) {
      throw new ConflictException('Обліковий запис уже активний');
    }

    if (target.passwordHash === null) {
      throw new ConflictException(
        'Користувач ще не активував обліковий запис за запрошенням і не встановив пароль. Надішліть запрошення повторно в розділі «Запрошення».',
      );
    }

    try {
      await this.db
        .update(users)
        .set({ isActive: true })
        .where(eq(users.id, target.id));
    } catch (err) {
      this.mapPgError(err);
    }

    const refreshed = await this.loadVisibleTargetRow(
      actor,
      actorScopeSet,
      targetUserId,
    );
    return this.hydrateSingleUser(refreshed, actor, actorScopeSet);
  }

  /**
   * Фізично видаляє неактивованого (`pending_activation`) або деактивованого (`deactivated`)
   * користувача, якщо з ним не пов'язані предметні записи (кваліфікаційні роботи, заявки тощо).
   *
   * Активні акаунти заборонено видаляти напряму (двоетапний захист: спершу деактивація).
   * Невикористані запрошення автоматично відкликаються в тій самій транзакції.
   */
  async remove(actorUserId: number, targetUserId: number): Promise<void> {
    const actor = await this.scopeService.getAdminActor(actorUserId);
    const actorScopeIds = await this.resolveActorScopeIds(actor);
    const actorScopeSet =
      actorScopeIds !== null ? new Set(actorScopeIds) : null;

    const target = await this.loadVisibleTargetRow(
      actor,
      actorScopeSet,
      targetUserId,
    );

    if (target.id === actor.userId) {
      throw new BadRequestException(
        'Неможливо видалити власний обліковий запис',
      );
    }

    this.assertCanManageTarget(actor, actorScopeSet, target);

    if (target.isActive) {
      throw new ConflictException(
        'Активний обліковий запис неможливо видалити напряму. Спочатку деактивуйте його.',
      );
    }

    const blockingReasons = await this.getDeleteBlockingReasons([target.id]);
    const blockingReason = blockingReasons.get(target.id);
    if (blockingReason) {
      throw new ConflictException(blockingReason);
    }

    try {
      await this.db.transaction(async (tx) => {
        // Відкликаємо всі неприйняті й невідкликані запрошення цього користувача
        // (обов'язково для дотримання CHECK-обмеження chk_user_invitations_pending_requires_user)
        await tx
          .update(userInvitations)
          .set({
            revokedAt: new Date().toISOString(),
            userId: null,
          })
          .where(
            and(
              eq(userInvitations.userId, target.id),
              isNull(userInvitations.acceptedAt),
              isNull(userInvitations.revokedAt),
            ),
          );

        // Додаткова перевірка isActive = false захищає від гонки станів, якщо інший адмін
        // активував користувача між читанням та видаленням.
        const deleted = await tx
          .delete(users)
          .where(and(eq(users.id, target.id), eq(users.isActive, false)))
          .returning({ id: users.id });

        if (deleted.length === 0) {
          throw new ConflictException(
            'Неможливо видалити користувача: його статус було змінено. Оновіть список і спробуйте ще раз.',
          );
        }
      });
    } catch (err) {
      if (err instanceof ConflictException) {
        throw err;
      }
      this.mapPgError(err, 'delete');
    }
  }

  private async resolveActorScopeIds(
    actor: AdminActor,
  ): Promise<number[] | null> {
    if (actor.isSuperAdmin || actor.orgUnitId === null) {
      return null;
    }
    const subtree = await this.scopeService.getSubtreeNodes(actor.orgUnitId);
    return subtree.map((node) => node.id);
  }

  private buildOrgUnitFilterCondition(unitIds: number[]): SQL {
    if (unitIds.length === 0) {
      return sql`false`;
    }
    return or(
      and(
        eq(users.role, 'student'),
        inArray(educationalPrograms.orgUnitId, unitIds),
      ),
      and(eq(users.role, 'supervisor'), inArray(supervisors.orgUnitId, unitIds)),
      and(eq(users.role, 'admin'), inArray(admins.orgUnitId, unitIds)),
    )!;
  }

  private buildStatusCondition(status: UserAccountStatus): SQL {
    if (status === 'active') {
      return eq(users.isActive, true);
    }
    if (status === 'pending_activation') {
      return and(eq(users.isActive, false), isNull(users.passwordHash))!;
    }
    return and(eq(users.isActive, false), isNotNull(users.passwordHash))!;
  }

  private buildStatusSqlFragment(status?: UserAccountStatus): SQL {
    if (status === 'active') {
      return sql`${users.isActive} = true`;
    }
    if (status === 'pending_activation') {
      return sql`${users.isActive} = false and ${users.passwordHash} is null`;
    }
    if (status === 'deactivated') {
      return sql`${users.isActive} = false and ${users.passwordHash} is not null`;
    }
    return sql`true`;
  }

  private buildSearchCondition(rawQuery: string): SQL | undefined {
    const tokens = rawQuery
      .trim()
      .split(/\s+/)
      .filter((t) => t.length > 0)
      .slice(0, MAX_SEARCH_TOKENS);

    if (tokens.length === 0) return undefined;

    const tokenConditions = tokens.map((token) => {
      const pattern = `%${escapeIlike(token)}%`;
      return or(
        sql`${users.lastName} ILIKE ${pattern} ESCAPE '!'`,
        sql`${users.firstName} ILIKE ${pattern} ESCAPE '!'`,
        sql`COALESCE(${users.patronymic}, '') ILIKE ${pattern} ESCAPE '!'`,
        sql`${users.email} ILIKE ${pattern} ESCAPE '!'`,
        sql`COALESCE(${students.studentNumber}, '') ILIKE ${pattern} ESCAPE '!'`,
        sql`COALESCE(${groups.name}, '') ILIKE ${pattern} ESCAPE '!'`,
        sql`COALESCE(${supervisors.position}, '') ILIKE ${pattern} ESCAPE '!'`,
        sql`COALESCE(${admins.position}, '') ILIKE ${pattern} ESCAPE '!'`,
      )!;
    });

    return and(...tokenConditions);
  }

  private selectJoinedUsersQuery() {
    return this.db
      .select({
        id: users.id,
        email: users.email,
        firstName: users.firstName,
        lastName: users.lastName,
        patronymic: users.patronymic,
        role: users.role,
        isActive: users.isActive,
        passwordHash: users.passwordHash,
        createdAt: users.createdAt,
        updatedAt: users.updatedAt,
        studentNumber: students.studentNumber,
        studentGroupId: students.groupId,
        groupName: groups.name,
        groupEnrollmentYear: groups.enrollmentYear,
        groupIsActive: groups.isActive,
        programId: educationalPrograms.id,
        programName: educationalPrograms.name,
        programDegreeLevel: educationalPrograms.degreeLevel,
        programIsActive: educationalPrograms.isActive,
        programOrgUnitId: educationalPrograms.orgUnitId,
        specialtyCode: specialties.code,
        specialtyName: specialties.name,
        supervisorAcademicDegree: supervisors.academicDegree,
        supervisorAcademicTitle: supervisors.academicTitle,
        supervisorOrgUnitId: supervisors.orgUnitId,
        supervisorPosition: supervisors.position,
        adminOrgUnitId: admins.orgUnitId,
        adminPosition: admins.position,
      })
      .from(users)
      .leftJoin(students, eq(students.userId, users.id))
      .leftJoin(groups, eq(groups.id, students.groupId))
      .leftJoin(
        educationalPrograms,
        eq(educationalPrograms.id, groups.educationalProgramId),
      )
      .leftJoin(
        specialties,
        eq(specialties.id, educationalPrograms.specialtyId),
      )
      .leftJoin(supervisors, eq(supervisors.userId, users.id))
      .leftJoin(admins, eq(admins.userId, users.id));
  }

  private async loadVisibleTargetRow(
    actor: AdminActor,
    actorScopeSet: Set<number> | null,
    targetUserId: number,
  ): Promise<JoinedUserRow> {
    const [row] = await this.selectJoinedUsersQuery()
      .where(eq(users.id, targetUserId))
      .limit(1);

    if (!row) {
      throw new NotFoundException('Користувача не знайдено');
    }

    if (!actor.isSuperAdmin && actorScopeSet !== null) {
      const targetUnitId = this.getRowOrgUnitId(row);
      if (targetUnitId === null || !actorScopeSet.has(targetUnitId)) {
        throw new ForbiddenException(
          'Недостатньо прав для перегляду цього користувача',
        );
      }
    }

    return row;
  }

  private getRowOrgUnitId(row: JoinedUserRow): number | null {
    if (row.role === 'student') return row.programOrgUnitId;
    if (row.role === 'supervisor') return row.supervisorOrgUnitId;
    return row.adminOrgUnitId;
  }

  private canManageTarget(
    actor: AdminActor,
    actorScopeSet: Set<number> | null,
    row: JoinedUserRow,
  ): boolean {
    if (row.id === actor.userId) return false;
    if (actor.isSuperAdmin) return true;
    if (actorScopeSet === null || actor.orgUnitId === null) return false;

    const targetUnitId = this.getRowOrgUnitId(row);
    if (targetUnitId === null || !actorScopeSet.has(targetUnitId)) {
      return false;
    }

    if (row.role === 'admin' && targetUnitId === actor.orgUnitId) {
      return false;
    }

    return true;
  }

  private assertCanManageTarget(
    actor: AdminActor,
    actorScopeSet: Set<number> | null,
    row: JoinedUserRow,
  ): void {
    if (!this.canManageTarget(actor, actorScopeSet, row)) {
      if (
        row.role === 'admin' &&
        !actor.isSuperAdmin &&
        row.adminOrgUnitId === actor.orgUnitId
      ) {
        throw new ForbiddenException(
          'Недостатньо прав для керування адміністратором того ж рівня підрозділу',
        );
      }
      throw new ForbiddenException(
        'Недостатньо прав для керування цим користувачем',
      );
    }
  }

  private assertRoleFieldsMatch(role: UserRole, dto: UpdateUserDto): void {
    if (role === 'student') {
      if (
        dto.orgUnitId !== undefined ||
        dto.position !== undefined ||
        dto.academicDegree !== undefined ||
        dto.academicTitle !== undefined
      ) {
        throw new BadRequestException(
          'Поля підрозділу, посади, ступеня чи звання не застосовуються до студентів',
        );
      }
    } else if (role === 'supervisor') {
      if (dto.studentNumber !== undefined || dto.groupId !== undefined) {
        throw new BadRequestException(
          'Номер студентського квитка та академічна група не застосовуються до керівників',
        );
      }
    } else if (role === 'admin') {
      if (
        dto.studentNumber !== undefined ||
        dto.groupId !== undefined ||
        dto.academicDegree !== undefined ||
        dto.academicTitle !== undefined
      ) {
        throw new BadRequestException(
          'Поля студента або наукового ступеня/звання не застосовуються до адміністраторів',
        );
      }
    }
  }

  private async countActiveSuperAdmins(): Promise<number> {
    const [row] = await this.db
      .select({ total: sql<number>`count(*)::int` })
      .from(admins)
      .innerJoin(users, eq(admins.userId, users.id))
      .where(and(isNull(admins.orgUnitId), eq(users.isActive, true)));

    return Number(row?.total ?? 0);
  }

  private async getActiveInvitationUserIds(
    userIds: number[],
  ): Promise<Set<number>> {
    if (userIds.length === 0) return new Set();

    const rows = await this.db
      .select({ userId: userInvitations.userId })
      .from(userInvitations)
      .where(
        and(
          inArray(userInvitations.userId, userIds),
          isNull(userInvitations.acceptedAt),
          isNull(userInvitations.revokedAt),
          sql`${userInvitations.expiresAt} > now()`,
        ),
      );

    return new Set(
      rows
        .map((r) => r.userId)
        .filter((id): id is number => typeof id === 'number'),
    );
  }

  /**
   * Повертає мапу причин блокування фізичного видалення користувачів через наявність
   * пов’язаних предметних записів (кваліфікаційні роботи, заявки до керівників,
   * відгуки студентів, сесії вибору керівника, робочі чати, дедлайни тощо).
   *
   * При додаванні нових предметних таблиць із зовнішніми ключами на `users` / `students` /
   * `supervisors` / `admins` (із `ON DELETE RESTRICT`) обов’язково доповнити цей метод,
   * щоб UI та API завчасно блокували видалення із зрозумілою причиною (див. AGENTS.md §6).
   */
  private async getDeleteBlockingReasons(
    userIds: number[],
  ): Promise<Map<number, string>> {
    const reasons = new Map<number, string>();
    if (userIds.length === 0) {
      return reasons;
    }

    const [
      thesisRows,
      requestRows,
      reviewRows,
      selectionSessionRows,
      overrideRows,
      supervisorSettingRows,
      chatParticipantRows,
      chatMessageRows,
      chatRoomRows,
      deadlineRows,
      deadlineSubmissionRows,
    ] = await Promise.all([
      this.db
        .select({
          studentUserId: theses.studentUserId,
          supervisorUserId: theses.supervisorUserId,
        })
        .from(theses)
        .where(
          or(
            inArray(theses.studentUserId, userIds),
            inArray(theses.supervisorUserId, userIds),
          ),
        ),
      this.db
        .select({
          studentUserId: supervisionRequests.studentUserId,
          supervisorUserId: supervisionRequests.supervisorUserId,
        })
        .from(supervisionRequests)
        .where(
          or(
            inArray(supervisionRequests.studentUserId, userIds),
            inArray(supervisionRequests.supervisorUserId, userIds),
          ),
        ),
      this.db
        .select({ supervisorUserId: supervisorReviews.supervisorUserId })
        .from(supervisorReviews)
        .where(inArray(supervisorReviews.supervisorUserId, userIds)),
      this.db
        .select({ studentUserId: campaignSelectionSessions.studentUserId })
        .from(campaignSelectionSessions)
        .where(inArray(campaignSelectionSessions.studentUserId, userIds)),
      this.db
        .select({ studentUserId: campaignStudentOverrides.studentUserId })
        .from(campaignStudentOverrides)
        .where(inArray(campaignStudentOverrides.studentUserId, userIds)),
      this.db
        .select({ supervisorUserId: campaignSupervisors.supervisorUserId })
        .from(campaignSupervisors)
        .where(inArray(campaignSupervisors.supervisorUserId, userIds)),
      this.db
        .select({ userId: chatParticipants.userId })
        .from(chatParticipants)
        .where(inArray(chatParticipants.userId, userIds)),
      this.db
        .select({ senderUserId: chatMessages.senderUserId })
        .from(chatMessages)
        .where(inArray(chatMessages.senderUserId, userIds)),
      this.db
        .select({
          createdByUserId: chatRooms.createdByUserId,
          supervisorUserId: chatRooms.supervisorUserId,
          studentUserId: chatRooms.studentUserId,
          directUserLowId: chatRooms.directUserLowId,
          directUserHighId: chatRooms.directUserHighId,
        })
        .from(chatRooms)
        .where(
          or(
            inArray(chatRooms.createdByUserId, userIds),
            inArray(chatRooms.supervisorUserId, userIds),
            inArray(chatRooms.studentUserId, userIds),
            inArray(chatRooms.directUserLowId, userIds),
            inArray(chatRooms.directUserHighId, userIds),
          ),
        ),
      this.db
        .select({
          createdByUserId: deadlines.createdByUserId,
          ownerUserId: deadlines.ownerUserId,
          supervisorUserId: deadlines.supervisorUserId,
        })
        .from(deadlines)
        .where(
          or(
            inArray(deadlines.createdByUserId, userIds),
            inArray(deadlines.ownerUserId, userIds),
            inArray(deadlines.supervisorUserId, userIds),
          ),
        ),
      this.db
        .select({
          userId: deadlineSubmissions.userId,
          reviewedByUserId: deadlineSubmissions.reviewedByUserId,
        })
        .from(deadlineSubmissions)
        .where(
          or(
            inArray(deadlineSubmissions.userId, userIds),
            inArray(deadlineSubmissions.reviewedByUserId, userIds),
          ),
        ),
    ]);

    const userIdSet = new Set(userIds);

    for (const row of thesisRows) {
      if (userIdSet.has(row.studentUserId)) {
        reasons.set(
          row.studentUserId,
          'Неможливо видалити студента, оскільки з ним пов’язана кваліфікаційна робота в кампанії. Залиште обліковий запис деактивованим.',
        );
      }
      if (userIdSet.has(row.supervisorUserId)) {
        reasons.set(
          row.supervisorUserId,
          'Неможливо видалити наукового керівника, оскільки за ним закріплені кваліфікаційні роботи в кампаніях. Залиште обліковий запис деактивованим.',
        );
      }
    }

    for (const row of requestRows) {
      if (userIdSet.has(row.studentUserId) && !reasons.has(row.studentUserId)) {
        reasons.set(
          row.studentUserId,
          'Неможливо видалити студента, оскільки з ним пов’язані заявки на наукове керівництво. Залиште обліковий запис деактивованим.',
        );
      }
      if (
        userIdSet.has(row.supervisorUserId) &&
        !reasons.has(row.supervisorUserId)
      ) {
        reasons.set(
          row.supervisorUserId,
          'Неможливо видалити наукового керівника, оскільки з ним пов’язані заявки студентів на керівництво. Залиште обліковий запис деактивованим.',
        );
      }
    }

    for (const row of reviewRows) {
      if (!reasons.has(row.supervisorUserId)) {
        reasons.set(
          row.supervisorUserId,
          'Неможливо видалити наукового керівника, оскільки для нього збережено анонімні відгуки студентів. Залиште обліковий запис деактивованим.',
        );
      }
    }

    for (const row of selectionSessionRows) {
      if (!reasons.has(row.studentUserId)) {
        reasons.set(
          row.studentUserId,
          'Неможливо видалити студента, оскільки для нього збережено сесію вибору керівника в кампанії. Залиште обліковий запис деактивованим.',
        );
      }
    }

    for (const row of overrideRows) {
      if (!reasons.has(row.studentUserId)) {
        reasons.set(
          row.studentUserId,
          'Неможливо видалити студента, оскільки для нього задані індивідуальні правила участі в кампаніях. Спочатку приберіть їх у кампанії або залиште акаунт деактивованим.',
        );
      }
    }

    for (const row of supervisorSettingRows) {
      if (!reasons.has(row.supervisorUserId)) {
        reasons.set(
          row.supervisorUserId,
          'Неможливо видалити наукового керівника, оскільки для нього задані налаштування участі або квоти в кампаніях. Спочатку скиньте їх у кампанії або залиште акаунт деактивованим.',
        );
      }
    }

    const chatBlockedMessage =
      'Неможливо видалити користувача, оскільки для нього збережено історію робочих чатів або повідомлень. Залиште обліковий запис деактивованим.';

    for (const row of chatParticipantRows) {
      if (!reasons.has(row.userId)) {
        reasons.set(row.userId, chatBlockedMessage);
      }
    }

    for (const row of chatMessageRows) {
      if (!reasons.has(row.senderUserId)) {
        reasons.set(row.senderUserId, chatBlockedMessage);
      }
    }

    for (const row of chatRoomRows) {
      const relatedIds = [
        row.createdByUserId,
        row.supervisorUserId,
        row.studentUserId,
        row.directUserLowId,
        row.directUserHighId,
      ];
      for (const id of relatedIds) {
        if (id !== null && userIdSet.has(id) && !reasons.has(id)) {
          reasons.set(id, chatBlockedMessage);
        }
      }
    }

    const deadlineBlockedMessage =
      'Неможливо видалити користувача, оскільки з ним пов’язані дедлайни або позначки їх виконання. Залиште обліковий запис деактивованим.';

    for (const row of deadlineRows) {
      const relatedIds = [
        row.createdByUserId,
        row.ownerUserId,
        row.supervisorUserId,
      ];
      for (const id of relatedIds) {
        if (id !== null && userIdSet.has(id) && !reasons.has(id)) {
          reasons.set(id, deadlineBlockedMessage);
        }
      }
    }

    for (const row of deadlineSubmissionRows) {
      const relatedIds = [row.userId, row.reviewedByUserId];
      for (const id of relatedIds) {
        if (id !== null && userIdSet.has(id) && !reasons.has(id)) {
          reasons.set(id, deadlineBlockedMessage);
        }
      }
    }

    return reasons;
  }

  private async hydrateSingleUser(
    row: JoinedUserRow,
    actor: AdminActor,
    actorScopeSet: Set<number> | null,
  ): Promise<UserListItem> {
    const [
      allUnits,
      activeInvites,
      activeSuperAdminCount,
      deleteBlockingReasons,
    ] = await Promise.all([
      this.db
        .select({
          id: orgUnits.id,
          parentId: orgUnits.parentId,
          unitType: orgUnits.unitType,
          name: orgUnits.name,
          shortName: orgUnits.shortName,
          isActive: orgUnits.isActive,
        })
        .from(orgUnits),
      this.getActiveInvitationUserIds([row.id]),
      actor.isSuperAdmin ? this.countActiveSuperAdmins() : Promise.resolve(0),
      this.getDeleteBlockingReasons([row.id]),
    ]);

    const unitsById = new Map<number, OrgUnitCompact>(
      allUnits.map((unit) => [unit.id, unit]),
    );

    return this.mapRowToUserListItem(
      row,
      actor,
      actorScopeSet,
      unitsById,
      activeInvites.has(row.id),
      activeSuperAdminCount,
      deleteBlockingReasons.get(row.id) ?? null,
    );
  }

  private buildOrgUnitRef(
    unitId: number | null,
    unitsById: Map<number, OrgUnitCompact>,
  ): UserOrgUnitRef | null {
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

  private buildUnitAncestors(
    startParentId: number | null,
    unitsById: Map<number, OrgUnitCompact>,
  ): Array<{
    id: number;
    name: string;
    shortName: string | null;
    unitType: OrgUnitType;
  }> {
    const result: Array<{
      id: number;
      name: string;
      shortName: string | null;
      unitType: OrgUnitType;
    }> = [];
    const visited = new Set<number>();
    let currentId = startParentId;

    while (currentId !== null && !visited.has(currentId)) {
      visited.add(currentId);
      const unit = unitsById.get(currentId);
      if (!unit) break;
      result.push({
        id: unit.id,
        name: unit.name,
        shortName: unit.shortName,
        unitType: unit.unitType,
      });
      currentId = unit.parentId;
    }

    return result.reverse();
  }

  private mapRowToUserListItem(
    row: JoinedUserRow,
    actor: AdminActor,
    actorScopeSet: Set<number> | null,
    unitsById: Map<number, OrgUnitCompact>,
    hasActiveInvitation: boolean,
    activeSuperAdminCount: number,
    domainDeleteBlockedReason: string | null,
  ): UserListItem {
    const status = deriveStatus(row.isActive, row.passwordHash);
    const isSelf = row.id === actor.userId;
    const manageable = this.canManageTarget(actor, actorScopeSet, row);
    const isLastActiveSuperAdmin =
      row.role === 'admin' &&
      row.adminOrgUnitId === null &&
      row.isActive &&
      activeSuperAdminCount <= 1;

    let canDelete = false;
    let deleteBlockedReason: string | null = null;
    if (isSelf) {
      deleteBlockedReason = 'Неможливо видалити власний обліковий запис';
    } else if (!manageable) {
      deleteBlockedReason = 'Недостатньо прав для видалення цього користувача';
    } else if (row.isActive) {
      deleteBlockedReason =
        'Спочатку деактивуйте обліковий запис, щоб його можна було видалити';
    } else if (domainDeleteBlockedReason) {
      deleteBlockedReason = domainDeleteBlockedReason;
    } else {
      canDelete = true;
    }

    const studentDepartment = this.buildOrgUnitRef(
      row.programOrgUnitId,
      unitsById,
    );

    const studentProfile =
      row.role === 'student'
        ? {
            studentNumber: row.studentNumber ?? '',
            group:
              row.studentGroupId !== null &&
              row.groupName !== null &&
              row.programId !== null &&
              row.programName !== null &&
              row.programDegreeLevel !== null &&
              studentDepartment !== null
                ? {
                    id: row.studentGroupId,
                    name: row.groupName,
                    enrollmentYear: row.groupEnrollmentYear,
                    isActive: Boolean(row.groupIsActive),
                    program: {
                      id: row.programId,
                      name: row.programName,
                      degreeLevel: row.programDegreeLevel,
                      isActive: Boolean(row.programIsActive),
                      specialtyCode: row.specialtyCode ?? '',
                      specialtyName: row.specialtyName ?? '',
                      department: studentDepartment,
                    },
                  }
                : null,
          }
        : null;

    const supervisorProfile =
      row.role === 'supervisor'
        ? {
            academicDegree: row.supervisorAcademicDegree,
            academicTitle: row.supervisorAcademicTitle,
            position: row.supervisorPosition,
            department: this.buildOrgUnitRef(
              row.supervisorOrgUnitId,
              unitsById,
            ),
          }
        : null;

    const adminProfile =
      row.role === 'admin'
        ? {
            isSuperAdmin: row.adminOrgUnitId === null,
            position: row.adminPosition,
            orgUnit: this.buildOrgUnitRef(row.adminOrgUnitId, unitsById),
          }
        : null;

    return {
      id: row.id,
      email: row.email,
      firstName: row.firstName,
      lastName: row.lastName,
      patronymic: row.patronymic,
      role: row.role,
      isActive: row.isActive,
      status,
      hasActiveInvitation,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
      student: studentProfile,
      supervisor: supervisorProfile,
      admin: adminProfile,
      isSelf,
      canEdit: manageable,
      canDeactivate: manageable && row.isActive && !isLastActiveSuperAdmin,
      canActivate: manageable && status === 'deactivated',
      canDelete,
      deleteBlockedReason,
    };
  }

  private mapPgError(
    err: unknown,
    context: 'write' | 'delete' = 'write',
  ): never {
    const code = getPgErrorCode(err);
    const message = getPgErrorMessage(err) ?? '';

    if (code === '23505') {
      if (message.includes('users_email_key') || message.includes('(email)')) {
        throw new ConflictException(
          'Користувач із такою електронною поштою вже існує',
        );
      }
      if (
        message.includes('students_student_number_key') ||
        message.includes('(student_number)')
      ) {
        throw new ConflictException(
          'Студент із таким номером студентського квитка вже існує',
        );
      }
      throw new ConflictException(
        'Запис із такими унікальними даними вже існує',
      );
    }

    if (code === '23503') {
      if (context === 'delete') {
        throw new ConflictException(
          'Неможливо видалити користувача, оскільки з ним пов’язані записи в системі (наприклад, кваліфікаційні роботи, заявки або документи). Залиште обліковий запис деактивованим.',
        );
      }
      throw new BadRequestException('Пов’язаний запис не знайдено');
    }

    if (code === '23514' || code === 'P0001') {
      if (message.includes('chk_users_active_requires_password')) {
        throw new ConflictException(
          'Неможливо активувати користувача без встановленого пароля',
        );
      }
      if (message.includes('department')) {
        throw new BadRequestException(
          'Науковий керівник може бути прив’язаний лише до кафедри',
        );
      }
      throw new BadRequestException(
        'Операція порушує обмеження цілісності даних',
      );
    }

    throw err;
  }
}
