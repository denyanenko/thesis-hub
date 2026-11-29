import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { and, desc, eq, inArray, or, sql } from 'drizzle-orm';
import { DRIZZLE, type DrizzleDB } from '../database/database.module.js';
import {
  campaignGroups,
  campaignStudentOverrides,
  campaignSupervisors,
  educationalPrograms,
  groups,
  orgUnits,
  specialties,
  students,
  supervisors,
  theses,
  thesisCampaigns,
  users,
} from '../database/schema.js';
import type { DegreeLevel } from '../educational-programs/educational-programs.types.js';
import { OrgScopeService } from '../org-units/org-scope.service.js';
import type { AdminActor } from '../org-units/org-units.types.js';
import type { UserAccountStatus, UserRole } from '../users/users.types.js';
import {
  buildChildrenMap,
  buildOrgUnitRef,
  CAMPAIGN_STATUS_ORDER,
  collectSubtreeIds,
  compareUk,
  computeWorkspaceUiMode,
  deriveAccountStatus,
  escapeIlike,
  mapCampaignPgError,
  UNIT_TYPE_ORDER,
  validateCampaignDates,
  type OrgUnitCompact,
} from './campaigns.helpers.js';
import type {
  BulkCreateCampaignsResponse,
  CampaignCandidateStudent,
  CampaignCandidateSupervisor,
  CampaignCatalogDepartment,
  CampaignCatalogGroup,
  CampaignCatalogOrgUnit,
  CampaignCatalogResponse,
  CampaignGroupItem,
  CampaignListItem,
  CampaignMySupervisorSummary,
  CampaignMyThesisSummary,
  CampaignParticipantItem,
  CampaignsListResponse,
  CampaignStatsSummary,
  CampaignStatus,
  CampaignStudentOverrideType,
  CampaignSupervisorItem,
  CampaignSupervisorThesisItem,
  CampaignWorkspaceResponse,
} from './campaigns.types.js';
import type { AssignThesisDto } from './dto/assign-thesis.dto.js';
import type { CreateCampaignDto } from './dto/create-campaign.dto.js';
import type { ListCampaignsQueryDto } from './dto/list-campaigns-query.dto.js';
import type { ManageCampaignGroupsDto } from './dto/manage-campaign-groups.dto.js';
import type { UpdateCampaignStatusDto } from './dto/update-campaign-status.dto.js';
import type { UpdateCampaignDto } from './dto/update-campaign.dto.js';
import type { UpdateMySupervisorQuotaDto } from './dto/update-my-supervisor-quota.dto.js';
import type { UpdateThesisDto } from './dto/update-thesis.dto.js';
import type { UpsertCampaignSupervisorDto } from './dto/upsert-campaign-supervisor.dto.js';
import type { UpsertStudentOverrideDto } from './dto/upsert-student-override.dto.js';

interface CampaignRow {
  id: number;
  orgUnitId: number;
  name: string;
  degreeLevel: DegreeLevel;
  academicYear: string;
  status: CampaignStatus;
  description: string | null;
  defaultSupervisorQuota: number | null;
  maxActiveRequests: number;
  selectionStartsAt: string | null;
  selectionEndsAt: string | null;
  defenseStartsAt: string | null;
  defenseEndsAt: string | null;
  completedAt: string | null;
  createdByUserId: number | null;
  createdAt: string;
  updatedAt: string;
}

@Injectable()
export class CampaignsService {
  constructor(
    @Inject(DRIZZLE) private readonly db: DrizzleDB,
    private readonly scopeService: OrgScopeService,
  ) {}

  async getCatalog(actorUserId: number): Promise<CampaignCatalogResponse> {
    const actor = await this.scopeService.getAdminActor(actorUserId);
    const actorScopeSet = await this.resolveAdminScopeSet(actor);

    const [
      allUnits,
      allPrograms,
      allSpecialties,
      allGroups,
      studentCountsRows,
      supervisorCountsRows,
    ] = await Promise.all([
      this.loadAllOrgUnits(),
      this.db.select().from(educationalPrograms),
      this.db.select().from(specialties),
      this.db.select().from(groups),
      this.db
        .select({
          groupId: students.groupId,
          total: sql<number>`count(*)::int`,
          active: sql<number>`count(*) filter (where ${users.isActive} = true)::int`,
        })
        .from(students)
        .innerJoin(users, eq(students.userId, users.id))
        .groupBy(students.groupId),
      this.db
        .select({
          orgUnitId: supervisors.orgUnitId,
          active: sql<number>`count(*) filter (where ${users.isActive} = true)::int`,
        })
        .from(supervisors)
        .innerJoin(users, eq(supervisors.userId, users.id))
        .groupBy(supervisors.orgUnitId),
    ]);

    const unitsById = new Map(allUnits.map((u) => [u.id, u]));
    const childrenMap = buildChildrenMap(allUnits);
    const specialtiesById = new Map(allSpecialties.map((s) => [s.id, s]));

    const studentCountsByGroup = new Map<
      number,
      { total: number; active: number }
    >();
    for (const row of studentCountsRows) {
      if (row.groupId !== null) {
        studentCountsByGroup.set(row.groupId, {
          total: Number(row.total),
          active: Number(row.active),
        });
      }
    }

    const activeSupByDept = new Map<number, number>();
    for (const row of supervisorCountsRows) {
      if (row.orgUnitId !== null) {
        activeSupByDept.set(row.orgUnitId, Number(row.active));
      }
    }

    const scopedActiveUnits = allUnits.filter(
      (u) => u.isActive && (actorScopeSet === null || actorScopeSet.has(u.id)),
    );

    const catalogOrgUnits: CampaignCatalogOrgUnit[] = scopedActiveUnits
      .map((u) => {
        const parent = u.parentId !== null ? unitsById.get(u.parentId) : undefined;
        const subtreeIds = collectSubtreeIds(u.id, childrenMap);
        const activeDepartmentIds = Array.from(subtreeIds).filter((id) => {
          const node = unitsById.get(id);
          return (
            node !== undefined &&
            node.isActive &&
            node.unitType === 'department' &&
            (actorScopeSet === null || actorScopeSet.has(id))
          );
        });

        return {
          id: u.id,
          parentId: u.parentId,
          unitType: u.unitType,
          name: u.name,
          shortName: u.shortName,
          parentName: parent?.name ?? null,
          parentShortName: parent?.shortName ?? null,
          activeDepartmentIds,
        };
      })
      .sort((a, b) => {
        const typeCmp = UNIT_TYPE_ORDER[a.unitType] - UNIT_TYPE_ORDER[b.unitType];
        if (typeCmp !== 0) return typeCmp;
        const parentCmp = compareUk(a.parentName ?? '', b.parentName ?? '');
        if (parentCmp !== 0) return parentCmp;
        return compareUk(a.name, b.name);
      });

    const programsById = new Map(allPrograms.map((p) => [p.id, p]));
    const activeGroupsCountByDept = new Map<number, Record<DegreeLevel, number>>();

    const catalogGroups: CampaignCatalogGroup[] = [];
    for (const group of allGroups) {
      if (!group.isActive) continue;
      const program = programsById.get(group.educationalProgramId);
      if (!program) continue;
      if (actorScopeSet !== null && !actorScopeSet.has(program.orgUnitId)) {
        continue;
      }
      const dept = unitsById.get(program.orgUnitId);
      const spec = specialtiesById.get(program.specialtyId);
      if (!dept || !spec) continue;

      const counts = studentCountsByGroup.get(group.id) ?? {
        total: 0,
        active: 0,
      };
      catalogGroups.push({
        id: group.id,
        name: group.name,
        enrollmentYear: group.enrollmentYear,
        degreeLevel: program.degreeLevel,
        programId: program.id,
        programName: program.name,
        specialtyCode: spec.code,
        departmentId: dept.id,
        departmentName: dept.name,
        departmentShortName: dept.shortName,
        studentsTotal: counts.total,
        activeStudentsCount: counts.active,
      });

      const deptCounter = activeGroupsCountByDept.get(dept.id) ?? {
        bachelor: 0,
        master: 0,
        phd: 0,
      };
      deptCounter[program.degreeLevel] += 1;
      activeGroupsCountByDept.set(dept.id, deptCounter);
    }

    catalogGroups.sort((a, b) => compareUk(a.name, b.name));

    const catalogDepartments: CampaignCatalogDepartment[] = scopedActiveUnits
      .filter((u) => u.unitType === 'department')
      .map((dept) => {
        const parent =
          dept.parentId !== null ? unitsById.get(dept.parentId) : undefined;
        return {
          id: dept.id,
          parentId: dept.parentId,
          name: dept.name,
          shortName: dept.shortName,
          parentName: parent?.name ?? null,
          parentShortName: parent?.shortName ?? null,
          activeGroupsCountByDegree: activeGroupsCountByDept.get(dept.id) ?? {
            bachelor: 0,
            master: 0,
            phd: 0,
          },
          activeSupervisorsCount: activeSupByDept.get(dept.id) ?? 0,
        };
      })
      .sort((a, b) => {
        const parentCmp = compareUk(a.parentName ?? '', b.parentName ?? '');
        if (parentCmp !== 0) return parentCmp;
        return compareUk(a.name, b.name);
      });

    return {
      actor,
      orgUnits: catalogOrgUnits,
      departments: catalogDepartments,
      groups: catalogGroups,
    };
  }

  async findAll(
    viewerUserId: number,
    viewerRole: UserRole,
    query: ListCampaignsQueryDto,
  ): Promise<CampaignsListResponse> {
    const allUnits = await this.loadAllOrgUnits();
    const unitsById = new Map(allUnits.map((u) => [u.id, u]));
    const childrenMap = buildChildrenMap(allUnits);

    let actor: AdminActor | null = null;
    let adminScopeSet: Set<number> | null = null;

    if (viewerRole === 'admin') {
      actor = await this.scopeService.getAdminActor(viewerUserId);
      adminScopeSet = await this.resolveAdminScopeSet(actor);
    }

    const allCampaignRows = await this.db
      .select()
      .from(thesisCampaigns)
      .orderBy(desc(thesisCampaigns.academicYear), desc(thesisCampaigns.createdAt));

    let candidateRows: CampaignRow[] = allCampaignRows;

    if (viewerRole === 'admin' && adminScopeSet !== null) {
      candidateRows = candidateRows.filter((c) => adminScopeSet.has(c.orgUnitId));
    }

    if (query.orgUnitId !== undefined) {
      const targetUnit = unitsById.get(query.orgUnitId);
      if (!targetUnit) {
        throw new NotFoundException('Підрозділ не знайдено');
      }
      if (
        viewerRole === 'admin' &&
        adminScopeSet !== null &&
        !adminScopeSet.has(targetUnit.id)
      ) {
        throw new ForbiddenException(
          'Недостатньо прав для перегляду кампаній цього підрозділу',
        );
      }
      const filterSubtree = collectSubtreeIds(targetUnit.id, childrenMap);
      candidateRows = candidateRows.filter((c) => filterSubtree.has(c.orgUnitId));
    }

    let studentGroupId: number | null = null;
    let supervisorDeptId: number | null = null;

    if (viewerRole === 'student') {
      const [studentRow] = await this.db
        .select({ groupId: students.groupId })
        .from(students)
        .where(eq(students.userId, viewerUserId))
        .limit(1);
      studentGroupId = studentRow?.groupId ?? null;
    } else if (viewerRole === 'supervisor') {
      const [supRow] = await this.db
        .select({ orgUnitId: supervisors.orgUnitId })
        .from(supervisors)
        .where(eq(supervisors.userId, viewerUserId))
        .limit(1);
      supervisorDeptId = supRow?.orgUnitId ?? null;
    }

    const hydratedAll = await this.hydrateCampaignListItems(
      candidateRows,
      viewerUserId,
      viewerRole,
      actor,
      adminScopeSet,
      unitsById,
      childrenMap,
      studentGroupId,
      supervisorDeptId,
    );

    const academicYears = Array.from(
      new Set(hydratedAll.map((item) => item.academicYear)),
    ).sort((a, b) => b.localeCompare(a));

    let filtered = hydratedAll;
    if (query.status) {
      filtered = filtered.filter((c) => c.status === query.status);
    }
    if (query.degreeLevel) {
      filtered = filtered.filter((c) => c.degreeLevel === query.degreeLevel);
    }
    if (query.academicYear) {
      filtered = filtered.filter((c) => c.academicYear === query.academicYear);
    }
    if (query.q) {
      const needle = query.q.toLocaleLowerCase('uk');
      filtered = filtered.filter(
        (c) =>
          c.name.toLocaleLowerCase('uk').includes(needle) ||
          c.orgUnit.name.toLocaleLowerCase('uk').includes(needle) ||
          (c.orgUnit.shortName ?? '').toLocaleLowerCase('uk').includes(needle) ||
          c.academicYear.includes(needle),
      );
    }

    filtered.sort((a, b) => {
      const statusCmp =
        CAMPAIGN_STATUS_ORDER[a.status] - CAMPAIGN_STATUS_ORDER[b.status];
      if (statusCmp !== 0) return statusCmp;
      const yearCmp = b.academicYear.localeCompare(a.academicYear);
      if (yearCmp !== 0) return yearCmp;
      return compareUk(a.name, b.name);
    });

    return {
      viewerRole,
      actor,
      items: filtered,
      academicYears,
    };
  }

  async create(
    actorUserId: number,
    dto: CreateCampaignDto,
  ): Promise<BulkCreateCampaignsResponse> {
    const actor = await this.scopeService.getAdminActor(actorUserId);
    const adminScopeSet = await this.resolveAdminScopeSet(actor);

    validateCampaignDates({
      selectionStartsAt: dto.selectionStartsAt ?? null,
      selectionEndsAt: dto.selectionEndsAt ?? null,
      defenseStartsAt: dto.defenseStartsAt ?? null,
      defenseEndsAt: dto.defenseEndsAt ?? null,
    });

    const allUnits = await this.loadAllOrgUnits();
    const unitsById = new Map(allUnits.map((u) => [u.id, u]));
    const childrenMap = buildChildrenMap(allUnits);

    const rootUnit = unitsById.get(dto.orgUnitId);
    if (!rootUnit) {
      throw new BadRequestException('Обраний підрозділ не знайдено');
    }
    if (!rootUnit.isActive) {
      throw new BadRequestException(
        'Неможливо створити кампанію для неактивного підрозділу',
      );
    }
    if (adminScopeSet !== null && !adminScopeSet.has(rootUnit.id)) {
      throw new ForbiddenException(
        'Недостатньо прав для створення кампанії в цьому підрозділі',
      );
    }

    const mode = dto.mode ?? 'single';
    const rootSubtreeIds = collectSubtreeIds(rootUnit.id, childrenMap);

    interface CampaignPlan {
      orgUnitId: number;
      name: string;
      groupIds: number[];
    }

    const plans: CampaignPlan[] = [];

    if (mode === 'single') {
      const groupIds = dto.groupIds ?? [];
      if (groupIds.length > 0) {
        await this.assertGroupsEligibleForOrgUnit(
          groupIds,
          rootSubtreeIds,
          dto.degreeLevel,
        );
      }
      plans.push({
        orgUnitId: rootUnit.id,
        name: dto.name,
        groupIds,
      });
    } else {
      const deptIds = dto.departmentIds ?? [];
      if (deptIds.length === 0) {
        throw new BadRequestException(
          'Оберіть принаймні одну кафедру для створення окремих кампаній',
        );
      }

      const departments: OrgUnitCompact[] = [];
      for (const deptId of deptIds) {
        const dept = unitsById.get(deptId);
        if (!dept) {
          throw new BadRequestException(`Кафедру #${deptId} не знайдено`);
        }
        if (dept.unitType !== 'department') {
          throw new BadRequestException(
            `Підрозділ «${dept.name}» не є кафедрою`,
          );
        }
        if (!dept.isActive) {
          throw new BadRequestException(
            `Кафедра «${dept.name}» неактивна — створення кампанії неможливе`,
          );
        }
        if (
          !rootSubtreeIds.has(dept.id) ||
          (adminScopeSet !== null && !adminScopeSet.has(dept.id))
        ) {
          throw new ForbiddenException(
            `Кафедра «${dept.name}» не входить до обраного підрозділу або вашої зони відповідальності`,
          );
        }
        departments.push(dept);
      }

      const autoAttachGroups = dto.autoAttachDepartmentGroups === true;
      const groupsByDept = new Map<number, number[]>();

      if (autoAttachGroups) {
        const autoAttachConditions = [
          eq(groups.isActive, true),
          eq(educationalPrograms.degreeLevel, dto.degreeLevel),
          inArray(educationalPrograms.orgUnitId, deptIds),
        ];
        if (
          dto.autoAttachEnrollmentYear !== undefined &&
          dto.autoAttachEnrollmentYear !== null
        ) {
          autoAttachConditions.push(
            eq(groups.enrollmentYear, dto.autoAttachEnrollmentYear),
          );
        }

        const matchingGroups = await this.db
          .select({
            groupId: groups.id,
            departmentId: educationalPrograms.orgUnitId,
          })
          .from(groups)
          .innerJoin(
            educationalPrograms,
            eq(groups.educationalProgramId, educationalPrograms.id),
          )
          .where(and(...autoAttachConditions));

        for (const row of matchingGroups) {
          const list = groupsByDept.get(row.departmentId) ?? [];
          list.push(row.groupId);
          groupsByDept.set(row.departmentId, list);
        }
      }

      const prependDept = dto.prependDepartmentName !== false;
      for (const dept of departments) {
        const label = dept.shortName?.trim() || dept.name;
        const alreadyPrefixed = dto.name
          .toLocaleLowerCase('uk')
          .startsWith(label.toLocaleLowerCase('uk'));
        const finalName =
          prependDept && !alreadyPrefixed ? `${label} — ${dto.name}` : dto.name;

        plans.push({
          orgUnitId: dept.id,
          name: finalName,
          groupIds: groupsByDept.get(dept.id) ?? [],
        });
      }
    }

    let createdRows: CampaignRow[] = [];
    try {
      createdRows = await this.db.transaction(async (tx) => {
        const insertedCampaigns: CampaignRow[] = [];

        for (const plan of plans) {
          const [created] = await tx
            .insert(thesisCampaigns)
            .values({
              orgUnitId: plan.orgUnitId,
              name: plan.name,
              degreeLevel: dto.degreeLevel,
              academicYear: dto.academicYear,
              description: dto.description ?? null,
              defaultSupervisorQuota:
                dto.defaultSupervisorQuota !== undefined
                  ? dto.defaultSupervisorQuota
                  : null,
              maxActiveRequests: dto.maxActiveRequests ?? 3,
              selectionStartsAt: dto.selectionStartsAt ?? null,
              selectionEndsAt: dto.selectionEndsAt ?? null,
              defenseStartsAt: dto.defenseStartsAt ?? null,
              defenseEndsAt: dto.defenseEndsAt ?? null,
              createdByUserId: actorUserId,
            })
            .returning();

          if (plan.groupIds.length > 0) {
            await tx.insert(campaignGroups).values(
              plan.groupIds.map((groupId) => ({
                campaignId: created.id,
                groupId,
              })),
            );
          }

          insertedCampaigns.push(created);
        }

        return insertedCampaigns;
      });
    } catch (err) {
      mapCampaignPgError(err);
    }

    const hydrated = await this.hydrateCampaignListItems(
      createdRows,
      actorUserId,
      'admin',
      actor,
      adminScopeSet,
      unitsById,
      childrenMap,
      null,
      null,
    );

    return {
      created: hydrated,
      count: hydrated.length,
    };
  }

  async getWorkspace(
    campaignId: number,
    viewerUserId: number,
    viewerRole: UserRole,
  ): Promise<CampaignWorkspaceResponse> {
    const campaign = await this.loadCampaignOrThrow(campaignId);
    const allUnits = await this.loadAllOrgUnits();
    const unitsById = new Map(allUnits.map((u) => [u.id, u]));
    const childrenMap = buildChildrenMap(allUnits);
    const campaignSubtreeIds = collectSubtreeIds(
      campaign.orgUnitId,
      childrenMap,
    );

    let actor: AdminActor | null = null;
    let adminScopeSet: Set<number> | null = null;
    if (viewerRole === 'admin') {
      actor = await this.scopeService.getAdminActor(viewerUserId);
      adminScopeSet = await this.resolveAdminScopeSet(actor);
      if (adminScopeSet !== null && !adminScopeSet.has(campaign.orgUnitId)) {
        throw new ForbiddenException(
          'Недостатньо прав для перегляду цієї кампанії',
        );
      }
    }

    const [
      attachedGroupRows,
      overrideRows,
      supervisorOverrideRows,
      thesisRows,
      subtreeSupervisorsRows,
    ] = await Promise.all([
      this.db
        .select({
          groupId: campaignGroups.groupId,
          addedAt: campaignGroups.addedAt,
          name: groups.name,
          enrollmentYear: groups.enrollmentYear,
          isActive: groups.isActive,
          programId: educationalPrograms.id,
          programName: educationalPrograms.name,
          specialtyCode: specialties.code,
          departmentId: educationalPrograms.orgUnitId,
        })
        .from(campaignGroups)
        .innerJoin(groups, eq(campaignGroups.groupId, groups.id))
        .innerJoin(
          educationalPrograms,
          eq(groups.educationalProgramId, educationalPrograms.id),
        )
        .innerJoin(
          specialties,
          eq(educationalPrograms.specialtyId, specialties.id),
        )
        .where(eq(campaignGroups.campaignId, campaign.id)),

      this.db
        .select()
        .from(campaignStudentOverrides)
        .where(eq(campaignStudentOverrides.campaignId, campaign.id)),

      this.db
        .select()
        .from(campaignSupervisors)
        .where(eq(campaignSupervisors.campaignId, campaign.id)),

      this.db
        .select()
        .from(theses)
        .where(eq(theses.campaignId, campaign.id)),

      this.db
        .select({
          userId: supervisors.userId,
          academicDegree: supervisors.academicDegree,
          academicTitle: supervisors.academicTitle,
          position: supervisors.position,
          orgUnitId: supervisors.orgUnitId,
          email: users.email,
          firstName: users.firstName,
          lastName: users.lastName,
          patronymic: users.patronymic,
          isActive: users.isActive,
          passwordHash: users.passwordHash,
        })
        .from(supervisors)
        .innerJoin(users, eq(supervisors.userId, users.id))
        .where(inArray(supervisors.orgUnitId, Array.from(campaignSubtreeIds))),
    ]);

    const attachedGroupIds = attachedGroupRows.map((g) => g.groupId);
    const extraStudentIds = Array.from(
      new Set([
        ...overrideRows.map((o) => o.studentUserId),
        ...thesisRows.map((t) => t.studentUserId),
      ]),
    );

    const studentQueryConditions = [];
    if (attachedGroupIds.length > 0) {
      studentQueryConditions.push(inArray(students.groupId, attachedGroupIds));
    }
    if (extraStudentIds.length > 0) {
      studentQueryConditions.push(inArray(students.userId, extraStudentIds));
    }

    const relevantStudentsRows =
      studentQueryConditions.length > 0
        ? await this.db
            .select({
              userId: students.userId,
              studentNumber: students.studentNumber,
              groupId: students.groupId,
              groupName: groups.name,
              departmentId: educationalPrograms.orgUnitId,
              email: users.email,
              firstName: users.firstName,
              lastName: users.lastName,
              patronymic: users.patronymic,
              isActive: users.isActive,
              passwordHash: users.passwordHash,
            })
            .from(students)
            .innerJoin(users, eq(students.userId, users.id))
            .leftJoin(groups, eq(students.groupId, groups.id))
            .leftJoin(
              educationalPrograms,
              eq(groups.educationalProgramId, educationalPrograms.id),
            )
            .where(or(...studentQueryConditions))
        : [];

    const subtreeSupIds = new Set(subtreeSupervisorsRows.map((s) => s.userId));
    const extraSupervisorIds = Array.from(
      new Set([
        ...supervisorOverrideRows.map((s) => s.supervisorUserId),
        ...thesisRows.map((t) => t.supervisorUserId),
      ]),
    ).filter((id) => !subtreeSupIds.has(id));

    const extraSupervisorsRows =
      extraSupervisorIds.length > 0
        ? await this.db
            .select({
              userId: supervisors.userId,
              academicDegree: supervisors.academicDegree,
              academicTitle: supervisors.academicTitle,
              position: supervisors.position,
              orgUnitId: supervisors.orgUnitId,
              email: users.email,
              firstName: users.firstName,
              lastName: users.lastName,
              patronymic: users.patronymic,
              isActive: users.isActive,
              passwordHash: users.passwordHash,
            })
            .from(supervisors)
            .innerJoin(users, eq(supervisors.userId, users.id))
            .where(inArray(supervisors.userId, extraSupervisorIds))
        : [];

    const allSupervisorRows = [
      ...subtreeSupervisorsRows,
      ...extraSupervisorsRows,
    ];
    const supervisorRowById = new Map(
      allSupervisorRows.map((s) => [s.userId, s]),
    );
    const supervisorOverrideById = new Map(
      supervisorOverrideRows.map((o) => [o.supervisorUserId, o]),
    );

    const activeThesesBySupervisor = new Map<number, number>();
    const thesisByStudentId = new Map<number, (typeof thesisRows)[number]>();
    for (const t of thesisRows) {
      thesisByStudentId.set(t.studentUserId, t);
      if (t.status !== 'withdrawn') {
        activeThesesBySupervisor.set(
          t.supervisorUserId,
          (activeThesesBySupervisor.get(t.supervisorUserId) ?? 0) + 1,
        );
      }
    }

    const fullSupervisorsList: CampaignSupervisorItem[] = allSupervisorRows
      .map((s) => {
        const isFromSubtree = subtreeSupIds.has(s.userId);
        const override = supervisorOverrideById.get(s.userId);
        const accountStatus = deriveAccountStatus(s.isActive, s.passwordHash);
        const assignedCount = activeThesesBySupervisor.get(s.userId) ?? 0;

        if (
          accountStatus === 'deactivated' &&
          !override &&
          assignedCount === 0
        ) {
          return null;
        }

        const isParticipating = override
          ? override.isParticipating
          : isFromSubtree && accountStatus === 'active';
        const effectiveQuota =
          override && override.maxStudents !== null
            ? override.maxStudents
            : campaign.defaultSupervisorQuota;
        const remainingSlots =
          effectiveQuota !== null
            ? Math.max(0, effectiveQuota - assignedCount)
            : null;

        return {
          userId: s.userId,
          email: s.email,
          firstName: s.firstName,
          lastName: s.lastName,
          patronymic: s.patronymic,
          accountStatus,
          academicDegree: s.academicDegree,
          academicTitle: s.academicTitle,
          position: s.position,
          department: buildOrgUnitRef(s.orgUnitId, unitsById),
          isFromSubtree,
          isExternal: !isFromSubtree,
          hasOverride: Boolean(override),
          isParticipating,
          overrideMaxStudents: override?.maxStudents ?? null,
          effectiveQuota,
          note: override?.note ?? null,
          assignedCount,
          remainingSlots,
        };
      })
      .filter((item): item is CampaignSupervisorItem => item !== null)
      .sort((a, b) => {
        if (a.isParticipating !== b.isParticipating) {
          return a.isParticipating ? -1 : 1;
        }
        const ln = compareUk(a.lastName, b.lastName);
        if (ln !== 0) return ln;
        return compareUk(a.firstName, b.firstName);
      });

    const overrideByStudentId = new Map(
      overrideRows.map((o) => [o.studentUserId, o]),
    );
    const attachedGroupIdSet = new Set(attachedGroupIds);

    const buildThesisSummary = (
      thesis: (typeof thesisRows)[number] | undefined,
    ): CampaignMyThesisSummary | null => {
      if (!thesis) return null;
      const sup = supervisorRowById.get(thesis.supervisorUserId);
      const supDept =
        sup && sup.orgUnitId !== null
          ? unitsById.get(sup.orgUnitId)
          : undefined;
      return {
        id: thesis.id,
        status: thesis.status,
        titleUk: thesis.titleUk,
        titleEn: thesis.titleEn,
        assignedAt: thesis.assignedAt,
        defendedAt: thesis.defendedAt,
        supervisor: {
          userId: thesis.supervisorUserId,
          firstName: sup?.firstName ?? '',
          lastName: sup?.lastName ?? '',
          patronymic: sup?.patronymic ?? null,
          email: sup?.email ?? '',
          academicDegree: sup?.academicDegree ?? null,
          academicTitle: sup?.academicTitle ?? null,
          position: sup?.position ?? null,
          departmentName: supDept?.name ?? null,
          departmentShortName: supDept?.shortName ?? null,
        },
      };
    };

    const participants: CampaignParticipantItem[] = [];
    const excludedStudents: CampaignParticipantItem[] = [];

    for (const s of relevantStudentsRows) {
      const accountStatus = deriveAccountStatus(s.isActive, s.passwordHash);
      const override = overrideByStudentId.get(s.userId);
      const thesis = thesisByStudentId.get(s.userId);
      const inAttachedGroup =
        s.groupId !== null && attachedGroupIdSet.has(s.groupId);

      if (accountStatus === 'deactivated' && !thesis && !override) {
        continue;
      }

      const dept =
        s.departmentId !== null ? unitsById.get(s.departmentId) : undefined;

      const baseItem: Omit<CampaignParticipantItem, 'eligibilitySource'> = {
        userId: s.userId,
        email: s.email,
        firstName: s.firstName,
        lastName: s.lastName,
        patronymic: s.patronymic,
        accountStatus,
        studentNumber: s.studentNumber,
        groupId: s.groupId,
        groupName: s.groupName,
        departmentShortName: dept?.shortName ?? dept?.name ?? null,
        overrideType: override?.overrideType ?? null,
        overrideReason: override?.reason ?? null,
        thesis: buildThesisSummary(thesis),
      };

      if (override?.overrideType === 'exclude' && !thesis) {
        excludedStudents.push({
          ...baseItem,
          eligibilitySource: 'group',
        });
        continue;
      }

      if (thesis) {
        participants.push({
          ...baseItem,
          eligibilitySource: inAttachedGroup
            ? 'group'
            : override?.overrideType === 'include'
              ? 'include_override'
              : 'thesis_only',
        });
      } else if (inAttachedGroup) {
        participants.push({
          ...baseItem,
          eligibilitySource: 'group',
        });
      } else if (override?.overrideType === 'include') {
        participants.push({
          ...baseItem,
          eligibilitySource: 'include_override',
        });
      }
    }

    const sortParticipants = (
      a: CampaignParticipantItem,
      b: CampaignParticipantItem,
    ) => {
      const grp = compareUk(a.groupName ?? 'ЯЯЯ', b.groupName ?? 'ЯЯЯ');
      if (grp !== 0) return grp;
      const ln = compareUk(a.lastName, b.lastName);
      if (ln !== 0) return ln;
      return compareUk(a.firstName, b.firstName);
    };
    participants.sort(sortParticipants);
    excludedStudents.sort(sortParticipants);

    const myParticipant =
      viewerRole === 'student'
        ? participants.find((p) => p.userId === viewerUserId)
        : undefined;
    const myThesis = myParticipant?.thesis ?? null;

    const mySupervisorItem =
      viewerRole === 'supervisor'
        ? fullSupervisorsList.find((s) => s.userId === viewerUserId)
        : undefined;

    if (viewerRole === 'student') {
      if (!myParticipant) {
        throw new ForbiddenException(
          'Ви не належите до списку учасників цієї кампанії',
        );
      }
      if (campaign.status === 'draft' && !myThesis) {
        throw new ForbiddenException(
          'Ця кампанія ще перебуває на етапі підготовки',
        );
      }
      if (campaign.status === 'completed' && !myThesis) {
        throw new ForbiddenException(
          'Ця кампанія вже завершена, і у вас немає закріпленої роботи в її межах',
        );
      }
    }

    if (viewerRole === 'supervisor') {
      if (
        !mySupervisorItem ||
        (!mySupervisorItem.isParticipating && mySupervisorItem.assignedCount === 0)
      ) {
        throw new ForbiddenException('Ви не берете участі в цій кампанії');
      }
    }

    const groupStatsMap = new Map<
      number,
      { total: number; active: number; pending: number; assigned: number }
    >();
    for (const p of participants) {
      if (p.groupId === null) continue;
      const entry = groupStatsMap.get(p.groupId) ?? {
        total: 0,
        active: 0,
        pending: 0,
        assigned: 0,
      };
      entry.total += 1;
      if (p.accountStatus === 'active') entry.active += 1;
      if (p.accountStatus === 'pending_activation') entry.pending += 1;
      if (p.thesis && p.thesis.status !== 'withdrawn') entry.assigned += 1;
      groupStatsMap.set(p.groupId, entry);
    }

    const groupItems: CampaignGroupItem[] = attachedGroupRows
      .map((g) => {
        const dept = unitsById.get(g.departmentId);
        const st = groupStatsMap.get(g.groupId) ?? {
          total: 0,
          active: 0,
          pending: 0,
          assigned: 0,
        };
        return {
          groupId: g.groupId,
          name: g.name,
          enrollmentYear: g.enrollmentYear,
          isActive: g.isActive,
          addedAt: g.addedAt,
          programId: g.programId,
          programName: g.programName,
          specialtyCode: g.specialtyCode,
          departmentId: g.departmentId,
          departmentName: dept?.name ?? '',
          departmentShortName: dept?.shortName ?? null,
          studentsTotal: st.total,
          activeStudentsCount: st.active,
          pendingStudentsCount: st.pending,
          assignedCount: st.assigned,
        };
      })
      .sort((a, b) => compareUk(a.name, b.name));

    const participatingActiveSupervisors = fullSupervisorsList.filter(
      (s) => s.isParticipating && s.accountStatus === 'active',
    );
    const hasUnlimitedQuota = participatingActiveSupervisors.some(
      (s) => s.effectiveQuota === null,
    );
    const totalSupervisorQuota =
      participatingActiveSupervisors.length === 0
        ? 0
        : hasUnlimitedQuota
          ? null
          : participatingActiveSupervisors.reduce(
              (sum, s) => sum + (s.effectiveQuota ?? 0),
              0,
            );

    const activeStudentsCount = participants.filter(
      (p) => p.accountStatus === 'active',
    ).length;
    const pendingStudentsCount = participants.filter(
      (p) => p.accountStatus === 'pending_activation',
    ).length;
    const assignedStudentsCount = participants.filter(
      (p) => p.thesis !== null && p.thesis.status !== 'withdrawn',
    ).length;
    const unassignedStudentsCount = Math.max(
      0,
      participants.length - assignedStudentsCount,
    );

    const stats: CampaignStatsSummary = {
      groupsCount: groupItems.length,
      eligibleStudentsCount: participants.length,
      activeStudentsCount,
      pendingStudentsCount,
      assignedStudentsCount,
      unassignedStudentsCount,
      participatingSupervisorsCount: participatingActiveSupervisors.length,
      totalSupervisorQuota,
    };

    const canEditOwnQuota =
      campaign.status === 'draft' || campaign.status === 'supervisor_selection';

    const mySupervisorSummary: CampaignMySupervisorSummary | null =
      mySupervisorItem
        ? {
            isParticipating: mySupervisorItem.isParticipating,
            isExternal: mySupervisorItem.isExternal,
            overrideMaxStudents: mySupervisorItem.overrideMaxStudents,
            effectiveQuota: mySupervisorItem.effectiveQuota,
            note: mySupervisorItem.note,
            assignedCount: mySupervisorItem.assignedCount,
            remainingSlots: mySupervisorItem.remainingSlots,
            canEditQuota: mySupervisorItem.isParticipating && canEditOwnQuota,
          }
        : null;

    const mySupervisedTheses: CampaignSupervisorThesisItem[] =
      viewerRole === 'supervisor'
        ? participants
            .filter(
              (p) =>
                p.thesis !== null && p.thesis.supervisor.userId === viewerUserId,
            )
            .map((p) => ({
              id: p.thesis!.id,
              status: p.thesis!.status,
              titleUk: p.thesis!.titleUk,
              titleEn: p.thesis!.titleEn,
              assignedAt: p.thesis!.assignedAt,
              defendedAt: p.thesis!.defendedAt,
              student: {
                userId: p.userId,
                firstName: p.firstName,
                lastName: p.lastName,
                patronymic: p.patronymic,
                email: p.email,
                studentNumber: p.studentNumber,
                groupName: p.groupName,
              },
            }))
        : [];

    const warnings: string[] = [];
    if (viewerRole === 'admin') {
      if (participants.length === 0) {
        warnings.push(
          'До кампанії ще не підключено жодного студента (додайте академічні групи або окремих студентів).',
        );
      }
      if (participatingActiveSupervisors.length === 0) {
        warnings.push(
          'У пулі кампанії немає жодного активного наукового керівника.',
        );
      } else if (
        totalSupervisorQuota !== null &&
        totalSupervisorQuota < participants.length
      ) {
        warnings.push(
          `Сумарна квота керівників (${totalSupervisorQuota}) менша за кількість студентів у кампанії (${participants.length}).`,
        );
      }
      if (
        unassignedStudentsCount > 0 &&
        (campaign.status === 'supervisor_selection' ||
          campaign.status === 'in_progress')
      ) {
        warnings.push(
          `Без закріпленого керівника залишаються ${unassignedStudentsCount} студентів.`,
        );
      }
      if (pendingStudentsCount > 0 && campaign.status !== 'completed') {
        warnings.push(
          `${pendingStudentsCount} студентів із підключених груп ще не активували акаунт за запрошенням (щойно вони активуються — автоматично отримають доступ).`,
        );
      }
    }

    const orgUnitRef = buildOrgUnitRef(campaign.orgUnitId, unitsById)!;
    const canManage =
      viewerRole === 'admin' &&
      (adminScopeSet === null || adminScopeSet.has(campaign.orgUnitId));

    const campaignItem: CampaignListItem = {
      id: campaign.id,
      name: campaign.name,
      degreeLevel: campaign.degreeLevel,
      academicYear: campaign.academicYear,
      status: campaign.status,
      description: campaign.description,
      defaultSupervisorQuota: campaign.defaultSupervisorQuota,
      maxActiveRequests: campaign.maxActiveRequests,
      selectionStartsAt: campaign.selectionStartsAt,
      selectionEndsAt: campaign.selectionEndsAt,
      defenseStartsAt: campaign.defenseStartsAt,
      defenseEndsAt: campaign.defenseEndsAt,
      completedAt: campaign.completedAt,
      createdAt: campaign.createdAt,
      updatedAt: campaign.updatedAt,
      orgUnit: orgUnitRef,
      stats,
      myThesis,
      mySupervisor: mySupervisorSummary,
      canManage,
      canDelete:
        canManage && campaign.status === 'draft' && thesisRows.length === 0,
    };

    const uiMode = computeWorkspaceUiMode(
      viewerRole,
      campaign.status,
      myThesis,
    );

    const visibleSupervisors =
      viewerRole === 'admin'
        ? fullSupervisorsList
        : participatingActiveSupervisors;

    return {
      viewerRole,
      uiMode,
      campaign: campaignItem,
      groups: viewerRole === 'admin' ? groupItems : [],
      supervisors: visibleSupervisors,
      participants: viewerRole === 'admin' ? participants : [],
      excludedStudents: viewerRole === 'admin' ? excludedStudents : [],
      myThesis,
      mySupervisor: mySupervisorSummary,
      mySupervisedTheses,
      warnings,
    };
  }

  async update(
    actorUserId: number,
    campaignId: number,
    dto: UpdateCampaignDto,
  ): Promise<CampaignWorkspaceResponse> {
    const campaign = await this.assertAdminCanManageCampaign(
      actorUserId,
      campaignId,
    );

    if (campaign.status === 'completed') {
      throw new ConflictException(
        'Завершену кампанію неможливо редагувати. За потреби спершу переведіть її на попередній етап.',
      );
    }

    validateCampaignDates({
      selectionStartsAt:
        dto.selectionStartsAt !== undefined
          ? dto.selectionStartsAt
          : campaign.selectionStartsAt,
      selectionEndsAt:
        dto.selectionEndsAt !== undefined
          ? dto.selectionEndsAt
          : campaign.selectionEndsAt,
      defenseStartsAt:
        dto.defenseStartsAt !== undefined
          ? dto.defenseStartsAt
          : campaign.defenseStartsAt,
      defenseEndsAt:
        dto.defenseEndsAt !== undefined
          ? dto.defenseEndsAt
          : campaign.defenseEndsAt,
    });

    const patch: Partial<typeof thesisCampaigns.$inferInsert> = {};
    if (dto.name !== undefined) patch.name = dto.name;
    if (dto.description !== undefined) patch.description = dto.description;
    if (dto.defaultSupervisorQuota !== undefined) {
      patch.defaultSupervisorQuota = dto.defaultSupervisorQuota;
    }
    if (dto.maxActiveRequests !== undefined) {
      patch.maxActiveRequests = dto.maxActiveRequests;
    }
    if (dto.selectionStartsAt !== undefined) {
      patch.selectionStartsAt = dto.selectionStartsAt;
    }
    if (dto.selectionEndsAt !== undefined) {
      patch.selectionEndsAt = dto.selectionEndsAt;
    }
    if (dto.defenseStartsAt !== undefined) {
      patch.defenseStartsAt = dto.defenseStartsAt;
    }
    if (dto.defenseEndsAt !== undefined) {
      patch.defenseEndsAt = dto.defenseEndsAt;
    }

    if (Object.keys(patch).length > 0) {
      try {
        await this.db
          .update(thesisCampaigns)
          .set(patch)
          .where(eq(thesisCampaigns.id, campaign.id));
      } catch (err) {
        mapCampaignPgError(err);
      }
    }

    return this.getWorkspace(campaign.id, actorUserId, 'admin');
  }

  async updateStatus(
    actorUserId: number,
    campaignId: number,
    dto: UpdateCampaignStatusDto,
  ): Promise<CampaignWorkspaceResponse> {
    const campaign = await this.assertAdminCanManageCampaign(
      actorUserId,
      campaignId,
    );

    if (campaign.status === dto.status) {
      return this.getWorkspace(campaign.id, actorUserId, 'admin');
    }

    try {
      await this.db
        .update(thesisCampaigns)
        .set({ status: dto.status })
        .where(eq(thesisCampaigns.id, campaign.id));
    } catch (err) {
      mapCampaignPgError(err);
    }

    return this.getWorkspace(campaign.id, actorUserId, 'admin');
  }

  async remove(actorUserId: number, campaignId: number): Promise<void> {
    const campaign = await this.assertAdminCanManageCampaign(
      actorUserId,
      campaignId,
    );

    if (campaign.status !== 'draft') {
      throw new ConflictException(
        'Видалити можна лише кампанію в статусі «Чернетка»',
      );
    }

    const [thesisCountRow] = await this.db
      .select({ total: sql<number>`count(*)::int` })
      .from(theses)
      .where(eq(theses.campaignId, campaign.id));

    if (Number(thesisCountRow?.total ?? 0) > 0) {
      throw new ConflictException(
        'Неможливо видалити кампанію, у якій вже є закріплені кваліфікаційні роботи',
      );
    }

    try {
      await this.db
        .delete(thesisCampaigns)
        .where(eq(thesisCampaigns.id, campaign.id));
    } catch (err) {
      mapCampaignPgError(err, 'delete');
    }
  }

  async attachGroups(
    actorUserId: number,
    campaignId: number,
    dto: ManageCampaignGroupsDto,
  ): Promise<CampaignWorkspaceResponse> {
    const campaign = await this.assertAdminCanManageCampaign(
      actorUserId,
      campaignId,
    );

    if (campaign.status === 'completed') {
      throw new ConflictException(
        'Неможливо змінювати склад груп у завершеній кампанії',
      );
    }

    const allUnits = await this.loadAllOrgUnits();
    const childrenMap = buildChildrenMap(allUnits);
    const campaignSubtreeIds = collectSubtreeIds(
      campaign.orgUnitId,
      childrenMap,
    );

    await this.assertGroupsEligibleForOrgUnit(
      dto.groupIds,
      campaignSubtreeIds,
      campaign.degreeLevel,
    );

    try {
      await this.db
        .insert(campaignGroups)
        .values(
          dto.groupIds.map((groupId) => ({
            campaignId: campaign.id,
            groupId,
          })),
        )
        .onConflictDoNothing();
    } catch (err) {
      mapCampaignPgError(err);
    }

    return this.getWorkspace(campaign.id, actorUserId, 'admin');
  }

  async detachGroup(
    actorUserId: number,
    campaignId: number,
    groupId: number,
  ): Promise<CampaignWorkspaceResponse> {
    const campaign = await this.assertAdminCanManageCampaign(
      actorUserId,
      campaignId,
    );

    if (campaign.status === 'completed') {
      throw new ConflictException(
        'Неможливо змінювати склад груп у завершеній кампанії',
      );
    }

    await this.db
      .delete(campaignGroups)
      .where(
        and(
          eq(campaignGroups.campaignId, campaign.id),
          eq(campaignGroups.groupId, groupId),
        ),
      );

    return this.getWorkspace(campaign.id, actorUserId, 'admin');
  }

  async upsertStudentOverride(
    actorUserId: number,
    campaignId: number,
    studentUserId: number,
    dto: UpsertStudentOverrideDto,
  ): Promise<CampaignWorkspaceResponse> {
    const campaign = await this.assertAdminCanManageCampaign(
      actorUserId,
      campaignId,
    );

    if (campaign.status === 'completed') {
      throw new ConflictException(
        'Неможливо змінювати правила участі у завершеній кампанії',
      );
    }

    const [studentRow] = await this.db
      .select({ userId: students.userId })
      .from(students)
      .where(eq(students.userId, studentUserId))
      .limit(1);

    if (!studentRow) {
      throw new NotFoundException('Студента не знайдено');
    }

    if (dto.overrideType === 'exclude') {
      const [existingThesis] = await this.db
        .select({ id: theses.id, status: theses.status })
        .from(theses)
        .where(
          and(
            eq(theses.campaignId, campaign.id),
            eq(theses.studentUserId, studentUserId),
          ),
        )
        .limit(1);

      if (existingThesis && existingThesis.status !== 'withdrawn') {
        throw new ConflictException(
          'У студента вже є закріплена робота в цій кампанії. Спочатку зніміть призначення або переведіть роботу в статус «Знято з участі».',
        );
      }
    }

    try {
      await this.db
        .insert(campaignStudentOverrides)
        .values({
          campaignId: campaign.id,
          studentUserId,
          overrideType: dto.overrideType,
          reason: dto.reason ?? null,
        })
        .onConflictDoUpdate({
          target: [
            campaignStudentOverrides.campaignId,
            campaignStudentOverrides.studentUserId,
          ],
          set: {
            overrideType: dto.overrideType,
            reason: dto.reason ?? null,
          },
        });
    } catch (err) {
      mapCampaignPgError(err);
    }

    return this.getWorkspace(campaign.id, actorUserId, 'admin');
  }

  async removeStudentOverride(
    actorUserId: number,
    campaignId: number,
    studentUserId: number,
  ): Promise<CampaignWorkspaceResponse> {
    const campaign = await this.assertAdminCanManageCampaign(
      actorUserId,
      campaignId,
    );

    if (campaign.status === 'completed') {
      throw new ConflictException(
        'Неможливо змінювати правила участі у завершеній кампанії',
      );
    }

    await this.db
      .delete(campaignStudentOverrides)
      .where(
        and(
          eq(campaignStudentOverrides.campaignId, campaign.id),
          eq(campaignStudentOverrides.studentUserId, studentUserId),
        ),
      );

    return this.getWorkspace(campaign.id, actorUserId, 'admin');
  }

  async updateMyQuota(
    supervisorUserId: number,
    campaignId: number,
    dto: UpdateMySupervisorQuotaDto,
  ): Promise<CampaignWorkspaceResponse> {
    const campaign = await this.loadCampaignOrThrow(campaignId);

    if (
      campaign.status !== 'draft' &&
      campaign.status !== 'supervisor_selection'
    ) {
      throw new ConflictException(
        'Змінювати власну квоту можна лише на етапах «Підготовка» та «Вибір керівника»',
      );
    }

    const workspace = await this.getWorkspace(
      campaign.id,
      supervisorUserId,
      'supervisor',
    );

    if (!workspace.mySupervisor || !workspace.mySupervisor.isParticipating) {
      throw new ForbiddenException(
        'Адміністратор вимкнув вашу участь у цій кампанії — редагування квоти недоступне',
      );
    }

    const nextMaxStudents =
      dto.maxStudents !== undefined
        ? dto.maxStudents
        : workspace.mySupervisor.overrideMaxStudents;
    const nextEffectiveQuota =
      nextMaxStudents !== null
        ? nextMaxStudents
        : campaign.defaultSupervisorQuota;

    if (
      nextEffectiveQuota !== null &&
      nextEffectiveQuota < workspace.mySupervisor.assignedCount
    ) {
      if (nextMaxStudents === null) {
        throw new BadRequestException(
          `Типова квота кампанії (${nextEffectiveQuota}) менша за кількість уже закріплених за вами студентів (${workspace.mySupervisor.assignedCount}). Вкажіть квоту не менше ${workspace.mySupervisor.assignedCount}.`,
        );
      }
      throw new BadRequestException(
        `Квота (${nextMaxStudents}) не може бути меншою за кількість уже закріплених за вами студентів (${workspace.mySupervisor.assignedCount})`,
      );
    }

    const nextNote =
      dto.note !== undefined ? dto.note : workspace.mySupervisor.note;

    try {
      await this.db
        .insert(campaignSupervisors)
        .values({
          campaignId: campaign.id,
          supervisorUserId,
          isParticipating: true,
          maxStudents: nextMaxStudents,
          note: nextNote,
        })
        .onConflictDoUpdate({
          target: [
            campaignSupervisors.campaignId,
            campaignSupervisors.supervisorUserId,
          ],
          set: {
            maxStudents: nextMaxStudents,
            note: nextNote,
          },
        });
    } catch (err) {
      mapCampaignPgError(err);
    }

    return this.getWorkspace(campaign.id, supervisorUserId, 'supervisor');
  }

  async upsertSupervisorSetting(
    actorUserId: number,
    campaignId: number,
    supervisorUserId: number,
    dto: UpsertCampaignSupervisorDto,
  ): Promise<CampaignWorkspaceResponse> {
    const campaign = await this.assertAdminCanManageCampaign(
      actorUserId,
      campaignId,
    );

    if (campaign.status === 'completed') {
      throw new ConflictException(
        'Неможливо змінювати налаштування керівників у завершеній кампанії',
      );
    }

    const [supRow] = await this.db
      .select({ userId: supervisors.userId })
      .from(supervisors)
      .where(eq(supervisors.userId, supervisorUserId))
      .limit(1);

    if (!supRow) {
      throw new NotFoundException('Наукового керівника не знайдено');
    }

    const [existingOverride] = await this.db
      .select()
      .from(campaignSupervisors)
      .where(
        and(
          eq(campaignSupervisors.campaignId, campaign.id),
          eq(campaignSupervisors.supervisorUserId, supervisorUserId),
        ),
      )
      .limit(1);

    const nextIsParticipating =
      dto.isParticipating ?? existingOverride?.isParticipating ?? true;
    const nextMaxStudents =
      dto.maxStudents !== undefined
        ? dto.maxStudents
        : (existingOverride?.maxStudents ?? null);
    const nextNote =
      dto.note !== undefined ? dto.note : (existingOverride?.note ?? null);

    try {
      await this.db
        .insert(campaignSupervisors)
        .values({
          campaignId: campaign.id,
          supervisorUserId,
          isParticipating: nextIsParticipating,
          maxStudents: nextMaxStudents,
          note: nextNote,
        })
        .onConflictDoUpdate({
          target: [
            campaignSupervisors.campaignId,
            campaignSupervisors.supervisorUserId,
          ],
          set: {
            isParticipating: nextIsParticipating,
            maxStudents: nextMaxStudents,
            note: nextNote,
          },
        });
    } catch (err) {
      mapCampaignPgError(err);
    }

    return this.getWorkspace(campaign.id, actorUserId, 'admin');
  }

  async removeSupervisorSetting(
    actorUserId: number,
    campaignId: number,
    supervisorUserId: number,
  ): Promise<CampaignWorkspaceResponse> {
    const campaign = await this.assertAdminCanManageCampaign(
      actorUserId,
      campaignId,
    );

    if (campaign.status === 'completed') {
      throw new ConflictException(
        'Неможливо змінювати налаштування керівників у завершеній кампанії',
      );
    }

    await this.db
      .delete(campaignSupervisors)
      .where(
        and(
          eq(campaignSupervisors.campaignId, campaign.id),
          eq(campaignSupervisors.supervisorUserId, supervisorUserId),
        ),
      );

    return this.getWorkspace(campaign.id, actorUserId, 'admin');
  }

  async searchCandidateStudents(
    actorUserId: number,
    campaignId: number,
    rawQuery?: string,
  ): Promise<CampaignCandidateStudent[]> {
    const campaign = await this.assertAdminCanManageCampaign(
      actorUserId,
      campaignId,
    );
    const workspace = await this.getWorkspace(campaign.id, actorUserId, 'admin');
    const eligibleIds = new Set(workspace.participants.map((p) => p.userId));

    const trimmed = rawQuery?.trim() ?? '';
    const pattern = trimmed.length > 0 ? `%${escapeIlike(trimmed)}%` : null;

    const rows = await this.db
      .select({
        userId: students.userId,
        studentNumber: students.studentNumber,
        groupId: students.groupId,
        groupName: groups.name,
        degreeLevel: educationalPrograms.degreeLevel,
        deptShortName: orgUnits.shortName,
        deptName: orgUnits.name,
        email: users.email,
        firstName: users.firstName,
        lastName: users.lastName,
        patronymic: users.patronymic,
        isActive: users.isActive,
        passwordHash: users.passwordHash,
      })
      .from(students)
      .innerJoin(users, eq(students.userId, users.id))
      .leftJoin(groups, eq(students.groupId, groups.id))
      .leftJoin(
        educationalPrograms,
        eq(groups.educationalProgramId, educationalPrograms.id),
      )
      .leftJoin(orgUnits, eq(educationalPrograms.orgUnitId, orgUnits.id))
      .where(
        and(
          or(eq(users.isActive, true), sql`${users.passwordHash} IS NULL`),
          pattern
            ? or(
                sql`${users.lastName} ILIKE ${pattern} ESCAPE '!'`,
                sql`${users.firstName} ILIKE ${pattern} ESCAPE '!'`,
                sql`${users.email} ILIKE ${pattern} ESCAPE '!'`,
                sql`${students.studentNumber} ILIKE ${pattern} ESCAPE '!'`,
                sql`COALESCE(${groups.name}, '') ILIKE ${pattern} ESCAPE '!'`,
              )
            : sql`true`,
        ),
      )
      .limit(25);

    return rows
      .map((r) => ({
        userId: r.userId,
        email: r.email,
        firstName: r.firstName,
        lastName: r.lastName,
        patronymic: r.patronymic,
        accountStatus: deriveAccountStatus(r.isActive, r.passwordHash),
        studentNumber: r.studentNumber,
        groupId: r.groupId,
        groupName: r.groupName,
        degreeLevel: r.degreeLevel,
        departmentShortName: r.deptShortName ?? r.deptName ?? null,
        alreadyEligible: eligibleIds.has(r.userId),
      }))
      .sort((a, b) => compareUk(a.lastName, b.lastName));
  }

  async searchCandidateSupervisors(
    actorUserId: number,
    campaignId: number,
    rawQuery?: string,
  ): Promise<CampaignCandidateSupervisor[]> {
    const campaign = await this.assertAdminCanManageCampaign(
      actorUserId,
      campaignId,
    );
    const workspace = await this.getWorkspace(campaign.id, actorUserId, 'admin');
    const poolIds = new Set(workspace.supervisors.map((s) => s.userId));

    const trimmed = rawQuery?.trim() ?? '';
    const pattern = trimmed.length > 0 ? `%${escapeIlike(trimmed)}%` : null;

    const rows = await this.db
      .select({
        userId: supervisors.userId,
        academicDegree: supervisors.academicDegree,
        academicTitle: supervisors.academicTitle,
        position: supervisors.position,
        deptName: orgUnits.name,
        deptShortName: orgUnits.shortName,
        email: users.email,
        firstName: users.firstName,
        lastName: users.lastName,
        patronymic: users.patronymic,
        isActive: users.isActive,
        passwordHash: users.passwordHash,
      })
      .from(supervisors)
      .innerJoin(users, eq(supervisors.userId, users.id))
      .leftJoin(orgUnits, eq(supervisors.orgUnitId, orgUnits.id))
      .where(
        and(
          eq(users.isActive, true),
          pattern
            ? or(
                sql`${users.lastName} ILIKE ${pattern} ESCAPE '!'`,
                sql`${users.firstName} ILIKE ${pattern} ESCAPE '!'`,
                sql`${users.email} ILIKE ${pattern} ESCAPE '!'`,
                sql`COALESCE(${orgUnits.name}, '') ILIKE ${pattern} ESCAPE '!'`,
                sql`COALESCE(${orgUnits.shortName}, '') ILIKE ${pattern} ESCAPE '!'`,
              )
            : sql`true`,
        ),
      )
      .limit(25);

    return rows
      .map((r) => ({
        userId: r.userId,
        email: r.email,
        firstName: r.firstName,
        lastName: r.lastName,
        patronymic: r.patronymic,
        accountStatus: deriveAccountStatus(r.isActive, r.passwordHash),
        academicDegree: r.academicDegree,
        academicTitle: r.academicTitle,
        position: r.position,
        departmentName: r.deptName,
        departmentShortName: r.deptShortName,
        alreadyInPool: poolIds.has(r.userId),
      }))
      .sort((a, b) => compareUk(a.lastName, b.lastName));
  }

  async assignThesis(
    actorUserId: number,
    campaignId: number,
    dto: AssignThesisDto,
  ): Promise<CampaignWorkspaceResponse> {
    const campaign = await this.assertAdminCanManageCampaign(
      actorUserId,
      campaignId,
    );

    if (campaign.status === 'completed') {
      throw new ConflictException(
        'Неможливо призначати керівника у завершеній кампанії',
      );
    }

    const workspace = await this.getWorkspace(campaign.id, actorUserId, 'admin');

    const participant = workspace.participants.find(
      (p) => p.userId === dto.studentUserId,
    );
    if (!participant) {
      throw new BadRequestException(
        'Студент не належить до списку учасників цієї кампанії',
      );
    }
    if (participant.thesis) {
      throw new ConflictException(
        'Для цього студента вже створено запис кваліфікаційної роботи в цій кампанії',
      );
    }

    const supervisor = workspace.supervisors.find(
      (s) => s.userId === dto.supervisorUserId,
    );
    if (!supervisor) {
      throw new BadRequestException(
        'Обраний керівник не входить до пулу цієї кампанії (за потреби додайте його як зовнішнього керівника)',
      );
    }
    if (supervisor.accountStatus !== 'active') {
      throw new BadRequestException(
        'Неможливо призначити неактивного або неактивованого керівника',
      );
    }
    if (!supervisor.isParticipating) {
      throw new BadRequestException(
        'Обраний керівник виключений із цієї кампанії',
      );
    }
    if (
      !dto.ignoreQuota &&
      supervisor.effectiveQuota !== null &&
      supervisor.assignedCount >= supervisor.effectiveQuota
    ) {
      throw new ConflictException(
        `Квоту керівника (${supervisor.effectiveQuota}) вже вичерпано. Збільште квоту або увімкніть ручне перевищення квоти.`,
      );
    }

    try {
      await this.db.insert(theses).values({
        campaignId: campaign.id,
        studentUserId: participant.userId,
        supervisorUserId: supervisor.userId,
        groupId: participant.groupId,
        status: 'assigned',
        titleUk: dto.titleUk ?? null,
        titleEn: dto.titleEn ?? null,
      });
    } catch (err) {
      mapCampaignPgError(err);
    }

    return this.getWorkspace(campaign.id, actorUserId, 'admin');
  }

  async updateThesis(
    actorUserId: number,
    campaignId: number,
    thesisId: number,
    dto: UpdateThesisDto,
  ): Promise<CampaignWorkspaceResponse> {
    const campaign = await this.assertAdminCanManageCampaign(
      actorUserId,
      campaignId,
    );

    if (campaign.status === 'completed') {
      throw new ConflictException(
        'Неможливо редагувати роботи у завершеній кампанії',
      );
    }

    const [existing] = await this.db
      .select()
      .from(theses)
      .where(and(eq(theses.id, thesisId), eq(theses.campaignId, campaign.id)))
      .limit(1);

    if (!existing) {
      throw new NotFoundException('Кваліфікаційну роботу не знайдено');
    }

    const patch: Partial<typeof theses.$inferInsert> = {};

    if (
      dto.supervisorUserId !== undefined &&
      dto.supervisorUserId !== existing.supervisorUserId
    ) {
      const workspace = await this.getWorkspace(
        campaign.id,
        actorUserId,
        'admin',
      );
      const nextSupervisor = workspace.supervisors.find(
        (s) => s.userId === dto.supervisorUserId,
      );
      if (!nextSupervisor) {
        throw new BadRequestException(
          'Обраний керівник не входить до пулу цієї кампанії',
        );
      }
      if (nextSupervisor.accountStatus !== 'active') {
        throw new BadRequestException(
          'Неможливо призначити неактивного керівника',
        );
      }
      if (!nextSupervisor.isParticipating) {
        throw new BadRequestException(
          'Обраний керівник виключений із цієї кампанії',
        );
      }
      if (
        !dto.ignoreQuota &&
        nextSupervisor.effectiveQuota !== null &&
        nextSupervisor.assignedCount >= nextSupervisor.effectiveQuota
      ) {
        throw new ConflictException(
          `Квоту керівника (${nextSupervisor.effectiveQuota}) вже вичерпано`,
        );
      }
      patch.supervisorUserId = nextSupervisor.userId;
    }

    if (dto.status !== undefined) patch.status = dto.status;
    if (dto.titleUk !== undefined) patch.titleUk = dto.titleUk;
    if (dto.titleEn !== undefined) patch.titleEn = dto.titleEn;

    if (Object.keys(patch).length > 0) {
      try {
        await this.db
          .update(theses)
          .set(patch)
          .where(eq(theses.id, existing.id));
      } catch (err) {
        mapCampaignPgError(err);
      }
    }

    return this.getWorkspace(campaign.id, actorUserId, 'admin');
  }

  async removeThesis(
    actorUserId: number,
    campaignId: number,
    thesisId: number,
  ): Promise<CampaignWorkspaceResponse> {
    const campaign = await this.assertAdminCanManageCampaign(
      actorUserId,
      campaignId,
    );

    if (campaign.status === 'completed') {
      throw new ConflictException(
        'Неможливо видаляти закріплення у завершеній кампанії',
      );
    }

    const [existing] = await this.db
      .select()
      .from(theses)
      .where(and(eq(theses.id, thesisId), eq(theses.campaignId, campaign.id)))
      .limit(1);

    if (!existing) {
      throw new NotFoundException('Кваліфікаційну роботу не знайдено');
    }

    if (existing.status !== 'assigned') {
      throw new ConflictException(
        'Видалити закріплення можна лише у статусі «Керівника призначено». Для робіт на наступних етапах використовуйте статус «Знято з участі».',
      );
    }

    try {
      await this.db.delete(theses).where(eq(theses.id, existing.id));
    } catch (err) {
      mapCampaignPgError(err, 'delete');
    }

    return this.getWorkspace(campaign.id, actorUserId, 'admin');
  }

  private async hydrateCampaignListItems(
    rows: CampaignRow[],
    viewerUserId: number,
    viewerRole: UserRole,
    actor: AdminActor | null,
    adminScopeSet: Set<number> | null,
    unitsById: Map<number, OrgUnitCompact>,
    childrenMap: Map<number, number[]>,
    studentGroupId: number | null,
    supervisorDeptId: number | null,
  ): Promise<CampaignListItem[]> {
    if (rows.length === 0) return [];

    const campaignIds = rows.map((r) => r.id);

    const [
      allCampaignGroups,
      allOverrides,
      allSupOverrides,
      allTheses,
      allStudents,
      allSupervisors,
    ] = await Promise.all([
      this.db
        .select()
        .from(campaignGroups)
        .where(inArray(campaignGroups.campaignId, campaignIds)),
      this.db
        .select()
        .from(campaignStudentOverrides)
        .where(inArray(campaignStudentOverrides.campaignId, campaignIds)),
      this.db
        .select()
        .from(campaignSupervisors)
        .where(inArray(campaignSupervisors.campaignId, campaignIds)),
      this.db
        .select()
        .from(theses)
        .where(inArray(theses.campaignId, campaignIds)),
      this.db
        .select({
          userId: students.userId,
          groupId: students.groupId,
          isActive: users.isActive,
          passwordHash: users.passwordHash,
        })
        .from(students)
        .innerJoin(users, eq(students.userId, users.id)),
      this.db
        .select({
          userId: supervisors.userId,
          orgUnitId: supervisors.orgUnitId,
          academicDegree: supervisors.academicDegree,
          academicTitle: supervisors.academicTitle,
          position: supervisors.position,
          firstName: users.firstName,
          lastName: users.lastName,
          patronymic: users.patronymic,
          email: users.email,
          isActive: users.isActive,
          passwordHash: users.passwordHash,
        })
        .from(supervisors)
        .innerJoin(users, eq(supervisors.userId, users.id)),
    ]);

    const studentsByGroup = new Map<
      number,
      Array<{ userId: number; status: UserAccountStatus }>
    >();
    const studentStatusById = new Map<number, UserAccountStatus>();
    for (const s of allStudents) {
      const st = deriveAccountStatus(s.isActive, s.passwordHash);
      studentStatusById.set(s.userId, st);
      if (s.groupId !== null && st !== 'deactivated') {
        const list = studentsByGroup.get(s.groupId) ?? [];
        list.push({ userId: s.userId, status: st });
        studentsByGroup.set(s.groupId, list);
      }
    }

    const supervisorsById = new Map(allSupervisors.map((s) => [s.userId, s]));
    const activeSupervisorsByDept = new Map<number, number[]>();
    for (const s of allSupervisors) {
      if (s.isActive && s.orgUnitId !== null) {
        const list = activeSupervisorsByDept.get(s.orgUnitId) ?? [];
        list.push(s.userId);
        activeSupervisorsByDept.set(s.orgUnitId, list);
      }
    }

    const groupsByCampaign = new Map<number, Set<number>>();
    for (const cg of allCampaignGroups) {
      const set = groupsByCampaign.get(cg.campaignId) ?? new Set<number>();
      set.add(cg.groupId);
      groupsByCampaign.set(cg.campaignId, set);
    }

    const overridesByCampaign = new Map<
      number,
      Map<number, CampaignStudentOverrideType>
    >();
    for (const ov of allOverrides) {
      const map =
        overridesByCampaign.get(ov.campaignId) ??
        new Map<number, CampaignStudentOverrideType>();
      map.set(ov.studentUserId, ov.overrideType);
      overridesByCampaign.set(ov.campaignId, map);
    }

    const supOverridesByCampaign = new Map<
      number,
      Map<
        number,
        {
          isParticipating: boolean;
          maxStudents: number | null;
          note: string | null;
        }
      >
    >();
    for (const sov of allSupOverrides) {
      const map =
        supOverridesByCampaign.get(sov.campaignId) ??
        new Map<
          number,
          {
            isParticipating: boolean;
            maxStudents: number | null;
            note: string | null;
          }
        >();
      map.set(sov.supervisorUserId, {
        isParticipating: sov.isParticipating,
        maxStudents: sov.maxStudents,
        note: sov.note,
      });
      supOverridesByCampaign.set(sov.campaignId, map);
    }

    const thesesByCampaign = new Map<number, typeof allTheses>();
    for (const t of allTheses) {
      const list = thesesByCampaign.get(t.campaignId) ?? [];
      list.push(t);
      thesesByCampaign.set(t.campaignId, list);
    }

    const items: CampaignListItem[] = [];

    for (const c of rows) {
      const cGroups = groupsByCampaign.get(c.id) ?? new Set<number>();
      const cOverrides =
        overridesByCampaign.get(c.id) ??
        new Map<number, CampaignStudentOverrideType>();
      const cSupOverrides =
        supOverridesByCampaign.get(c.id) ??
        new Map<
          number,
          {
            isParticipating: boolean;
            maxStudents: number | null;
            note: string | null;
          }
        >();
      const cTheses = thesesByCampaign.get(c.id) ?? [];
      const thesisByStudent = new Map(cTheses.map((t) => [t.studentUserId, t]));

      const subtreeIds = collectSubtreeIds(c.orgUnitId, childrenMap);
      const subtreeActiveSupIds = new Set<number>();
      for (const unitId of subtreeIds) {
        const deptSups = activeSupervisorsByDept.get(unitId);
        if (deptSups) {
          for (const supId of deptSups) {
            subtreeActiveSupIds.add(supId);
          }
        }
      }

      const activeThesesBySup = new Map<number, number>();
      for (const t of cTheses) {
        if (t.status !== 'withdrawn') {
          activeThesesBySup.set(
            t.supervisorUserId,
            (activeThesesBySup.get(t.supervisorUserId) ?? 0) + 1,
          );
        }
      }

      const participatingSupIds = new Set<number>();
      for (const supId of subtreeActiveSupIds) {
        const ov = cSupOverrides.get(supId);
        if (!ov || ov.isParticipating) {
          participatingSupIds.add(supId);
        }
      }
      for (const [supId, ov] of cSupOverrides.entries()) {
        if (ov.isParticipating && supervisorsById.get(supId)?.isActive) {
          participatingSupIds.add(supId);
        }
      }

      let myThesis: CampaignMyThesisSummary | null = null;
      let mySupervisor: CampaignMySupervisorSummary | null = null;

      if (viewerRole === 'student') {
        const ownThesis = thesisByStudent.get(viewerUserId);
        const ownOverride = cOverrides.get(viewerUserId);
        const inGroup = studentGroupId !== null && cGroups.has(studentGroupId);
        const isEligible =
          Boolean(ownThesis) ||
          ((inGroup || ownOverride === 'include') && ownOverride !== 'exclude');

        if (!isEligible) continue;
        if (c.status === 'draft' && !ownThesis) continue;
        if (c.status === 'completed' && !ownThesis) continue;

        if (ownThesis) {
          const sup = supervisorsById.get(ownThesis.supervisorUserId);
          const supDept =
            sup && sup.orgUnitId !== null
              ? unitsById.get(sup.orgUnitId)
              : undefined;
          myThesis = {
            id: ownThesis.id,
            status: ownThesis.status,
            titleUk: ownThesis.titleUk,
            titleEn: ownThesis.titleEn,
            assignedAt: ownThesis.assignedAt,
            defendedAt: ownThesis.defendedAt,
            supervisor: {
              userId: ownThesis.supervisorUserId,
              firstName: sup?.firstName ?? '',
              lastName: sup?.lastName ?? '',
              patronymic: sup?.patronymic ?? null,
              email: sup?.email ?? '',
              academicDegree: sup?.academicDegree ?? null,
              academicTitle: sup?.academicTitle ?? null,
              position: sup?.position ?? null,
              departmentName: supDept?.name ?? null,
              departmentShortName: supDept?.shortName ?? null,
            },
          };
        }
      } else if (viewerRole === 'supervisor') {
        const isFromSubtree =
          supervisorDeptId !== null && subtreeIds.has(supervisorDeptId);
        const ov = cSupOverrides.get(viewerUserId);
        const isParticipating = ov ? ov.isParticipating : isFromSubtree;
        const assignedCount = activeThesesBySup.get(viewerUserId) ?? 0;

        if (!isParticipating && assignedCount === 0) continue;

        const effectiveQuota =
          ov && ov.maxStudents !== null
            ? ov.maxStudents
            : c.defaultSupervisorQuota;
        mySupervisor = {
          isParticipating,
          isExternal: !isFromSubtree,
          overrideMaxStudents: ov?.maxStudents ?? null,
          effectiveQuota,
          note: ov?.note ?? null,
          assignedCount,
          remainingSlots:
            effectiveQuota !== null
              ? Math.max(0, effectiveQuota - assignedCount)
              : null,
          canEditQuota:
            isParticipating &&
            (c.status === 'draft' || c.status === 'supervisor_selection'),
        };
      }

      const eligibleStudents = new Map<number, UserAccountStatus>();
      for (const gid of cGroups) {
        const groupStudents = studentsByGroup.get(gid) ?? [];
        for (const gs of groupStudents) {
          if (cOverrides.get(gs.userId) !== 'exclude') {
            eligibleStudents.set(gs.userId, gs.status);
          }
        }
      }
      for (const [sid, ovType] of cOverrides.entries()) {
        if (ovType === 'include') {
          eligibleStudents.set(sid, studentStatusById.get(sid) ?? 'active');
        }
      }
      for (const t of cTheses) {
        eligibleStudents.set(
          t.studentUserId,
          studentStatusById.get(t.studentUserId) ?? 'active',
        );
      }

      let activeStudentsCount = 0;
      let pendingStudentsCount = 0;
      let assignedStudentsCount = 0;
      for (const [sid, st] of eligibleStudents.entries()) {
        if (st === 'active') activeStudentsCount += 1;
        else if (st === 'pending_activation') pendingStudentsCount += 1;
        const thesis = thesisByStudent.get(sid);
        if (thesis && thesis.status !== 'withdrawn') {
          assignedStudentsCount += 1;
        }
      }

      let totalSupervisorQuota: number | null = 0;
      if (participatingSupIds.size > 0) {
        let sum = 0;
        let unlimited = false;
        for (const supId of participatingSupIds) {
          const ov = cSupOverrides.get(supId);
          const q =
            ov && ov.maxStudents !== null
              ? ov.maxStudents
              : c.defaultSupervisorQuota;
          if (q === null) {
            unlimited = true;
            break;
          }
          sum += q;
        }
        totalSupervisorQuota = unlimited ? null : sum;
      }

      const orgUnitRef = buildOrgUnitRef(c.orgUnitId, unitsById);
      if (!orgUnitRef) continue;

      const canManage =
        viewerRole === 'admin' &&
        actor !== null &&
        (adminScopeSet === null || adminScopeSet.has(c.orgUnitId));

      items.push({
        id: c.id,
        name: c.name,
        degreeLevel: c.degreeLevel,
        academicYear: c.academicYear,
        status: c.status,
        description: c.description,
        defaultSupervisorQuota: c.defaultSupervisorQuota,
        maxActiveRequests: c.maxActiveRequests,
        selectionStartsAt: c.selectionStartsAt,
        selectionEndsAt: c.selectionEndsAt,
        defenseStartsAt: c.defenseStartsAt,
        defenseEndsAt: c.defenseEndsAt,
        completedAt: c.completedAt,
        createdAt: c.createdAt,
        updatedAt: c.updatedAt,
        orgUnit: orgUnitRef,
        stats: {
          groupsCount: cGroups.size,
          eligibleStudentsCount: eligibleStudents.size,
          activeStudentsCount,
          pendingStudentsCount,
          assignedStudentsCount,
          unassignedStudentsCount: Math.max(
            0,
            eligibleStudents.size - assignedStudentsCount,
          ),
          participatingSupervisorsCount: participatingSupIds.size,
          totalSupervisorQuota,
        },
        myThesis,
        mySupervisor,
        canManage,
        canDelete: canManage && c.status === 'draft' && cTheses.length === 0,
      });
    }

    return items;
  }

  private async loadCampaignOrThrow(campaignId: number): Promise<CampaignRow> {
    const [campaign] = await this.db
      .select()
      .from(thesisCampaigns)
      .where(eq(thesisCampaigns.id, campaignId))
      .limit(1);

    if (!campaign) {
      throw new NotFoundException('Кампанію кваліфікаційних робіт не знайдено');
    }

    return campaign;
  }

  private async assertAdminCanManageCampaign(
    actorUserId: number,
    campaignId: number,
  ): Promise<CampaignRow> {
    const [actor, campaign] = await Promise.all([
      this.scopeService.getAdminActor(actorUserId),
      this.loadCampaignOrThrow(campaignId),
    ]);

    const scopeSet = await this.resolveAdminScopeSet(actor);
    if (scopeSet !== null && !scopeSet.has(campaign.orgUnitId)) {
      throw new ForbiddenException(
        'Недостатньо прав для керування цією кампанією',
      );
    }

    return campaign;
  }

  private async assertGroupsEligibleForOrgUnit(
    groupIds: number[],
    orgSubtreeIds: Set<number>,
    expectedDegreeLevel: DegreeLevel,
  ): Promise<void> {
    const rows = await this.db
      .select({
        id: groups.id,
        name: groups.name,
        isActive: groups.isActive,
        degreeLevel: educationalPrograms.degreeLevel,
        departmentId: educationalPrograms.orgUnitId,
      })
      .from(groups)
      .innerJoin(
        educationalPrograms,
        eq(groups.educationalProgramId, educationalPrograms.id),
      )
      .where(inArray(groups.id, groupIds));

    if (rows.length !== groupIds.length) {
      throw new BadRequestException(
        'Одну або кілька обраних академічних груп не знайдено',
      );
    }

    for (const g of rows) {
      if (!g.isActive) {
        throw new BadRequestException(
          `Група «${g.name}» архівна (неактивна) — її не можна підключити до кампанії`,
        );
      }
      if (g.degreeLevel !== expectedDegreeLevel) {
        throw new BadRequestException(
          `Освітній рівень групи «${g.name}» не відповідає освітньому рівню кампанії`,
        );
      }
      if (!orgSubtreeIds.has(g.departmentId)) {
        throw new BadRequestException(
          `Група «${g.name}» належить до підрозділу поза межами цієї кампанії`,
        );
      }
    }
  }

  private async resolveAdminScopeSet(
    actor: AdminActor,
  ): Promise<Set<number> | null> {
    if (actor.isSuperAdmin || actor.orgUnitId === null) {
      return null;
    }
    const subtree = await this.scopeService.getSubtreeNodes(actor.orgUnitId);
    return new Set(subtree.map((n) => n.id));
  }

  private async loadAllOrgUnits(): Promise<OrgUnitCompact[]> {
    return this.db
      .select({
        id: orgUnits.id,
        parentId: orgUnits.parentId,
        unitType: orgUnits.unitType,
        name: orgUnits.name,
        shortName: orgUnits.shortName,
        isActive: orgUnits.isActive,
      })
      .from(orgUnits);
  }
}
