import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { and, desc, eq, inArray, or, sql } from 'drizzle-orm';
import { ChatsService } from '../chats/chats.service.js';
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
  supervisionRequests,
  supervisors,
  theses,
  thesisCampaigns,
  thesisReviewSubmissions,
  users,
} from '../database/schema.js';
import { DeadlinesService } from '../deadlines/deadlines.service.js';
import type { DegreeLevel } from '../educational-programs/educational-programs.types.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { OrgScopeService } from '../org-units/org-scope.service.js';
import type { AdminActor } from '../org-units/org-units.types.js';
import type { UserRole } from '../users/users.types.js';
import {
  acquireCampaignQueueLock,
  expirePendingForUnavailableSupervisors,
  expireStudentActiveRequests,
  REASON_STUDENT_ASSIGNED,
  REASON_STUDENT_EXCLUDED,
  type QueueCascadeResult,
} from './campaign-requests-queue.helper.js';
import {
  buildCampaignWorkspace,
  hydrateCampaignListItems,
  type CampaignRow,
} from './campaigns-workspace.helper.js';
import {
  buildChildrenMap,
  CAMPAIGN_STATUS_ORDER,
  collectSubtreeIds,
  compareUk,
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
  CampaignsListResponse,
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

const APPROVED_TOPIC_STAGE_STATUSES = new Set([
  'topic_approved',
  'in_progress',
  'ready_for_defense',
  'defended',
]);

@Injectable()
export class CampaignsService {
  constructor(
    @Inject(DRIZZLE) private readonly db: DrizzleDB,
    private readonly scopeService: OrgScopeService,
    @Optional() private readonly chatsService?: ChatsService,
    @Optional() private readonly notificationsService?: NotificationsService,
    @Optional() private readonly deadlinesService?: DeadlinesService,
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

    const hydratedAll = await hydrateCampaignListItems(this.db, {
      rows: candidateRows,
      viewerUserId,
      viewerRole,
      actor,
      adminScopeSet,
      unitsById,
      childrenMap,
      studentGroupId,
      supervisorDeptId,
    });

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
              requireEnglishTitle: dto.requireEnglishTitle ?? true,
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

    const hydrated = await hydrateCampaignListItems(this.db, {
      rows: createdRows,
      viewerUserId: actorUserId,
      viewerRole: 'admin',
      actor,
      adminScopeSet,
      unitsById,
      childrenMap,
      studentGroupId: null,
      supervisorDeptId: null,
    });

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

    let adminScopeSet: Set<number> | null = null;
    if (viewerRole === 'admin') {
      const actor = await this.scopeService.getAdminActor(viewerUserId);
      adminScopeSet = await this.resolveAdminScopeSet(actor);
      if (adminScopeSet !== null && !adminScopeSet.has(campaign.orgUnitId)) {
        throw new ForbiddenException(
          'Недостатньо прав для перегляду цієї кампанії',
        );
      }
    }

    return buildCampaignWorkspace(this.db, {
      campaign,
      viewerUserId,
      viewerRole,
      adminScopeSet,
      unitsById,
      childrenMap,
    });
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
    if (dto.requireEnglishTitle !== undefined) {
      patch.requireEnglishTitle = dto.requireEnglishTitle;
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

    const selectionEndsChanged =
      dto.selectionEndsAt !== undefined &&
      dto.selectionEndsAt !== campaign.selectionEndsAt;

    let cascadeResult: QueueCascadeResult | null = null;

    if (Object.keys(patch).length > 0) {
      const shouldCascadeQuotas =
        dto.defaultSupervisorQuota !== undefined &&
        campaign.status === 'supervisor_selection';
      try {
        if (shouldCascadeQuotas) {
          const nowIso = new Date().toISOString();
          await this.db.transaction(async (tx) => {
            await acquireCampaignQueueLock(tx, campaign.id);
            await tx
              .update(thesisCampaigns)
              .set(patch)
              .where(eq(thesisCampaigns.id, campaign.id));
            cascadeResult = await expirePendingForUnavailableSupervisors(
              tx,
              campaign.id,
              null,
              nowIso,
            );
          });
        } else {
          await this.db
            .update(thesisCampaigns)
            .set(patch)
            .where(eq(thesisCampaigns.id, campaign.id));
        }
      } catch (err) {
        mapCampaignPgError(err);
      }
    }

    if (selectionEndsChanged && this.deadlinesService) {
      await this.deadlinesService.recalculateCampaignThesesStats(campaign.id);
    }

    await this.dispatchQueueCascadeNotifications(campaign.id, cascadeResult);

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

    await this.chatsService?.onCampaignStatusChanged(campaign.id);

    const workspace = await this.getWorkspace(campaign.id, actorUserId, 'admin');

    if (this.notificationsService && dto.status !== 'draft') {
      const recipientIds = new Set<number>();
      for (const student of workspace.participants) {
        if (student.accountStatus !== 'deactivated') {
          recipientIds.add(student.userId);
        }
      }
      for (const supervisor of workspace.supervisors) {
        if (
          supervisor.accountStatus !== 'deactivated' &&
          (supervisor.isParticipating || supervisor.assignedCount > 0)
        ) {
          recipientIds.add(supervisor.userId);
        }
      }
      recipientIds.delete(actorUserId);

      await this.notificationsService.notifyCampaignStatusChanged({
        campaignId: campaign.id,
        campaignName: workspace.campaign.name,
        prevStatus: campaign.status,
        nextStatus: dto.status,
        recipientUserIds: Array.from(recipientIds),
      });
    }

    return workspace;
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

    const [[thesisCountRow], [requestCountRow]] = await Promise.all([
      this.db
        .select({ total: sql<number>`count(*)::int` })
        .from(theses)
        .where(eq(theses.campaignId, campaign.id)),
      this.db
        .select({ total: sql<number>`count(*)::int` })
        .from(supervisionRequests)
        .where(eq(supervisionRequests.campaignId, campaign.id)),
    ]);

    if (Number(thesisCountRow?.total ?? 0) > 0) {
      throw new ConflictException(
        'Неможливо видалити кампанію, у якій вже є закріплені кваліфікаційні роботи',
      );
    }

    if (Number(requestCountRow?.total ?? 0) > 0) {
      throw new ConflictException(
        'Неможливо видалити кампанію, у якій вже подано заявки на керівництво',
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
      if (dto.overrideType === 'exclude') {
        const nowIso = new Date().toISOString();
        await this.db.transaction(async (tx) => {
          await acquireCampaignQueueLock(tx, campaign.id);
          await tx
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

          await expireStudentActiveRequests(
            tx,
            campaign.id,
            studentUserId,
            nowIso,
            REASON_STUDENT_EXCLUDED,
          );
        });
      } else {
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
      }
    } catch (err) {
      mapCampaignPgError(err);
    }

    await this.notificationsService?.notifyCampaignStudentOverride({
      campaignId: campaign.id,
      studentUserId,
      overrideType: dto.overrideType,
      reason: dto.reason ?? null,
    });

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

    let cascadeResult: QueueCascadeResult | null = null;

    try {
      if (campaign.status === 'supervisor_selection') {
        const nowIso = new Date().toISOString();
        await this.db.transaction(async (tx) => {
          await acquireCampaignQueueLock(tx, campaign.id);
          await tx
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
          cascadeResult = await expirePendingForUnavailableSupervisors(
            tx,
            campaign.id,
            [supervisorUserId],
            nowIso,
          );
        });
      } else {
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
      }
    } catch (err) {
      mapCampaignPgError(err);
    }

    await this.dispatchQueueCascadeNotifications(campaign.id, cascadeResult);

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

    let cascadeResult: QueueCascadeResult | null = null;

    try {
      if (campaign.status === 'supervisor_selection') {
        const nowIso = new Date().toISOString();
        await this.db.transaction(async (tx) => {
          await acquireCampaignQueueLock(tx, campaign.id);
          await tx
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
          cascadeResult = await expirePendingForUnavailableSupervisors(
            tx,
            campaign.id,
            [supervisorUserId],
            nowIso,
          );
        });
      } else {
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
      }
    } catch (err) {
      mapCampaignPgError(err);
    }

    if (this.notificationsService) {
      let notifyKind:
        | 'invited'
        | 'disabled'
        | 'enabled'
        | 'quota_changed'
        | null = null;

      if (existingOverride?.isParticipating === false && nextIsParticipating) {
        notifyKind = 'enabled';
      } else if (
        !nextIsParticipating &&
        existingOverride?.isParticipating !== false
      ) {
        notifyKind = 'disabled';
      } else if (
        existingOverride &&
        existingOverride.maxStudents !== nextMaxStudents
      ) {
        notifyKind = 'quota_changed';
      } else if (!existingOverride && nextMaxStudents !== null) {
        notifyKind = 'quota_changed';
      } else if (!existingOverride) {
        notifyKind = 'invited';
      }

      if (notifyKind !== null) {
        await this.notificationsService.notifyCampaignSupervisorUpdated({
          campaignId: campaign.id,
          supervisorUserId,
          kind: notifyKind,
          maxStudents: nextMaxStudents,
        });
      }
    }

    await this.dispatchQueueCascadeNotifications(campaign.id, cascadeResult);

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

    let cascadeResult: QueueCascadeResult | null = null;

    if (campaign.status === 'supervisor_selection') {
      const nowIso = new Date().toISOString();
      await this.db.transaction(async (tx) => {
        await acquireCampaignQueueLock(tx, campaign.id);
        await tx
          .delete(campaignSupervisors)
          .where(
            and(
              eq(campaignSupervisors.campaignId, campaign.id),
              eq(campaignSupervisors.supervisorUserId, supervisorUserId),
            ),
          );
        cascadeResult = await expirePendingForUnavailableSupervisors(
          tx,
          campaign.id,
          [supervisorUserId],
          nowIso,
        );
      });
    } else {
      await this.db
        .delete(campaignSupervisors)
        .where(
          and(
            eq(campaignSupervisors.campaignId, campaign.id),
            eq(campaignSupervisors.supervisorUserId, supervisorUserId),
          ),
        );
    }

    await this.notificationsService?.notifyCampaignSupervisorUpdated({
      campaignId: campaign.id,
      supervisorUserId,
      kind: 'reset',
    });

    await this.dispatchQueueCascadeNotifications(campaign.id, cascadeResult);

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

    const nowIso = new Date().toISOString();
    let cascadeResult: QueueCascadeResult | null = null;
    let createdThesisId: number | null = null;

    try {
      await this.db.transaction(async (tx) => {
        await acquireCampaignQueueLock(tx, campaign.id);

        const [inserted] = await tx
          .insert(theses)
          .values({
            campaignId: campaign.id,
            studentUserId: participant.userId,
            supervisorUserId: supervisor.userId,
            groupId: participant.groupId,
            status: 'assigned',
            titleUk: dto.titleUk ?? null,
            titleEn: dto.titleEn ?? null,
          })
          .returning({ id: theses.id });
        createdThesisId = inserted?.id ?? null;

        await expireStudentActiveRequests(
          tx,
          campaign.id,
          participant.userId,
          nowIso,
          REASON_STUDENT_ASSIGNED,
        );

        if (campaign.status === 'supervisor_selection') {
          cascadeResult = await expirePendingForUnavailableSupervisors(
            tx,
            campaign.id,
            [supervisor.userId],
            nowIso,
          );
        }
      });
    } catch (err) {
      mapCampaignPgError(err);
    }

    if (createdThesisId !== null && this.deadlinesService) {
      await this.deadlinesService.recalculateThesisDeadlinesStats([
        createdThesisId,
      ]);
    }

    await this.chatsService?.onThesisAssigned(
      campaign.id,
      supervisor.userId,
      participant.userId,
      actorUserId,
    );

    await this.notificationsService?.notifyThesisAssigned({
      campaignId: campaign.id,
      studentUserId: participant.userId,
      supervisorUserId: supervisor.userId,
      titleUk: dto.titleUk ?? null,
      isReassignment: false,
    });

    await this.dispatchQueueCascadeNotifications(campaign.id, cascadeResult);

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

    const nextStatus = dto.status ?? existing.status;
    if (nextStatus !== 'defended') {
      if (
        (dto.defenseGrade !== undefined && dto.defenseGrade !== null) ||
        (dto.defendedAt !== undefined && dto.defendedAt !== null)
      ) {
        throw new BadRequestException(
          'Оцінку та дату захисту можна вказувати лише для роботи зі статусом «Захищено»',
        );
      }
      if (existing.defenseGrade !== null) {
        patch.defenseGrade = null;
      }
      if (existing.defendedAt !== null) {
        patch.defendedAt = null;
      }
    } else {
      if (dto.defenseGrade !== undefined) {
        patch.defenseGrade = dto.defenseGrade;
      }
      if (dto.defendedAt !== undefined) {
        patch.defendedAt = dto.defendedAt;
      }
    }

    const nextTitleUk =
      dto.titleUk !== undefined ? dto.titleUk : existing.titleUk;
    const shouldMarkTopicApproved =
      existing.topicApprovalStatus !== 'approved' &&
      Boolean(nextTitleUk) &&
      ((dto.titleUk !== undefined && dto.titleUk !== null) ||
        (dto.status !== undefined &&
          APPROVED_TOPIC_STAGE_STATUSES.has(dto.status)));

    let topicApprovedAtIso: string | null = null;
    if (shouldMarkTopicApproved) {
      topicApprovedAtIso = new Date().toISOString();
      patch.topicApprovalStatus = 'approved';
      patch.topicApprovedAt = topicApprovedAtIso;
      patch.proposedTitleUk = null;
      patch.proposedTitleEn = null;
    }

    if (Object.keys(patch).length > 0) {
      const supervisorChanged = patch.supervisorUserId !== undefined;
      const statusChanged =
        patch.status !== undefined && patch.status !== existing.status;
      const titleChanged =
        (patch.titleUk !== undefined && patch.titleUk !== existing.titleUk) ||
        (patch.titleEn !== undefined && patch.titleEn !== existing.titleEn);
      const reActivatedFromWithdrawn =
        existing.status === 'withdrawn' &&
        patch.status !== undefined &&
        patch.status !== 'withdrawn';
      const shouldCascadeQuota =
        campaign.status === 'supervisor_selection' &&
        (supervisorChanged || reActivatedFromWithdrawn);

      let cascadeResult: QueueCascadeResult | null = null;

      try {
        if (shouldCascadeQuota) {
          const targetSupervisorId =
            patch.supervisorUserId ?? existing.supervisorUserId;
          const nowIso = new Date().toISOString();
          await this.db.transaction(async (tx) => {
            await acquireCampaignQueueLock(tx, campaign.id);
            await tx
              .update(theses)
              .set(patch)
              .where(eq(theses.id, existing.id));
            cascadeResult = await expirePendingForUnavailableSupervisors(
              tx,
              campaign.id,
              [targetSupervisorId],
              nowIso,
            );
          });
        } else {
          await this.db
            .update(theses)
            .set(patch)
            .where(eq(theses.id, existing.id));
        }
      } catch (err) {
        mapCampaignPgError(err);
      }

      if (
        shouldMarkTopicApproved &&
        topicApprovedAtIso !== null &&
        this.deadlinesService
      ) {
        await this.deadlinesService.syncTopicApprovalDeadlinesForThesis({
          thesisId: existing.id,
          campaignId: campaign.id,
          studentUserId: existing.studentUserId,
          groupId: existing.groupId,
          supervisorUserId: patch.supervisorUserId ?? existing.supervisorUserId,
          submittedAt: existing.topicSubmittedAt ?? topicApprovedAtIso,
          approvedAt: topicApprovedAtIso,
          reviewerUserId: actorUserId,
        });
      }

      if (patch.supervisorUserId !== undefined || patch.status !== undefined) {
        await this.chatsService?.onThesisUpdated({
          campaignId: campaign.id,
          studentUserId: existing.studentUserId,
          prevSupervisorUserId: existing.supervisorUserId,
          nextSupervisorUserId:
            patch.supervisorUserId ?? existing.supervisorUserId,
          nextStatus: patch.status ?? existing.status,
          actorUserId,
        });
      }

      if (this.notificationsService) {
        if (supervisorChanged && patch.supervisorUserId !== undefined) {
          await this.notificationsService.notifyThesisAssigned({
            campaignId: campaign.id,
            studentUserId: existing.studentUserId,
            supervisorUserId: patch.supervisorUserId,
            titleUk: patch.titleUk ?? existing.titleUk,
            isReassignment: true,
            previousSupervisorUserId: existing.supervisorUserId,
          });
        }

        const effectiveGrade =
          patch.defenseGrade !== undefined
            ? patch.defenseGrade
            : existing.defenseGrade;
        const gradeAssignedOrUpdated =
          nextStatus === 'defended' &&
          effectiveGrade !== null &&
          (effectiveGrade !== existing.defenseGrade ||
            (statusChanged && existing.status !== 'defended'));

        if (gradeAssignedOrUpdated && effectiveGrade !== null) {
          const [submittedRow] = await this.db
            .select({ thesisId: thesisReviewSubmissions.thesisId })
            .from(thesisReviewSubmissions)
            .where(eq(thesisReviewSubmissions.thesisId, existing.id))
            .limit(1);

          await this.notificationsService.notifyDefenseGraded({
            campaignId: campaign.id,
            studentUserId: existing.studentUserId,
            supervisorUserId:
              patch.supervisorUserId ?? existing.supervisorUserId,
            defenseGrade: effectiveGrade,
            isUpdate: existing.defenseGrade !== null,
            hasSubmittedReview: Boolean(submittedRow),
          });

          if (titleChanged) {
            await this.notificationsService.notifyThesisStatusUpdated({
              campaignId: campaign.id,
              studentUserId: existing.studentUserId,
              prevStatus: nextStatus,
              nextStatus,
              titleChanged: true,
              nextTitleUk: patch.titleUk ?? existing.titleUk,
            });
          }
        } else if (statusChanged || titleChanged) {
          await this.notificationsService.notifyThesisStatusUpdated({
            campaignId: campaign.id,
            studentUserId: existing.studentUserId,
            prevStatus: existing.status,
            nextStatus,
            titleChanged,
            nextTitleUk: patch.titleUk ?? existing.titleUk,
          });
        }
      }

      await this.dispatchQueueCascadeNotifications(campaign.id, cascadeResult);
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

    await this.chatsService?.onThesisRemoved(
      campaign.id,
      existing.supervisorUserId,
      existing.studentUserId,
    );

    await this.notificationsService?.notifyThesisUnassigned({
      campaignId: campaign.id,
      studentUserId: existing.studentUserId,
      supervisorUserId: existing.supervisorUserId,
    });

    return this.getWorkspace(campaign.id, actorUserId, 'admin');
  }

  private async dispatchQueueCascadeNotifications(
    campaignId: number,
    cascade: QueueCascadeResult | null,
  ): Promise<void> {
    if (!this.notificationsService || !cascade) return;
    if (cascade.expiredPending.length === 0 && cascade.promoted.length === 0) {
      return;
    }

    await this.notificationsService.notifyQueueCascade({
      campaignId,
      expired: cascade.expiredPending,
      promoted: cascade.promoted,
    });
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

  async assertAdminCanManageCampaign(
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
