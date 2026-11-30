import {
    pgTable,
    foreignKey,
    bigint,
    integer,
    text,
    boolean,
    unique,
    smallint,
    timestamp,
    date,
    jsonb,
    index,
    check,
    uuid,
    inet,
    primaryKey,
    pgEnum,
    uniqueIndex,
} from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';

export const degreeLevel = pgEnum('degree_level', [
    'bachelor',
    'master',
    'phd',
]);
export const orgUnitType = pgEnum('org_unit_type', [
    'university',
    'institute',
    'faculty',
    'department',
]);
export const userRole = pgEnum('user_role', ['student', 'supervisor', 'admin']);
export const invitationEmailStatus = pgEnum('invitation_email_status', [
    'pending',
    'sent',
    'failed',
]);
export const campaignStatus = pgEnum('campaign_status', [
    'draft',
    'supervisor_selection',
    'in_progress',
    'defense',
    'completed',
]);
export const campaignStudentOverrideType = pgEnum(
    'campaign_student_override_type',
    ['include', 'exclude'],
);
export const thesisStatus = pgEnum('thesis_status', [
    'assigned',
    'topic_submitted',
    'topic_approved',
    'in_progress',
    'ready_for_defense',
    'defended',
    'failed',
    'withdrawn',
]);
export const supervisionRequestStatus = pgEnum('supervision_request_status', [
    'queued',
    'pending',
    'accepted',
    'rejected',
    'withdrawn',
    'expired',
]);
export const criterionDirection = pgEnum('criterion_direction', ['max', 'min']);

export const orgUnits = pgTable(
    'org_units',
    {
        id: bigint({ mode: 'number' })
            .primaryKey()
            .generatedAlwaysAsIdentity({ name: 'org_units_id_seq' }),
        parentId: bigint('parent_id', { mode: 'number' }),
        unitType: orgUnitType('unit_type').notNull(),
        name: text().notNull(),
        shortName: text('short_name'),
        isActive: boolean('is_active').default(true).notNull(),
        createdAt: timestamp('created_at', { withTimezone: true, mode: 'string' })
            .defaultNow()
            .notNull(),
        updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'string' })
            .defaultNow()
            .notNull(),
        deactivatedAt: timestamp('deactivated_at', {
            withTimezone: true,
            mode: 'string',
        }),
        deactivationReason: text('deactivation_reason'),
        replacedById: bigint('replaced_by_id', { mode: 'number' }),
    },
    (table) => [
        foreignKey({
            columns: [table.parentId],
            foreignColumns: [table.id],
            name: 'org_units_parent_id_fkey',
        }),
        foreignKey({
            columns: [table.replacedById],
            foreignColumns: [table.id],
            name: 'org_units_replaced_by_id_fkey',
        }).onDelete('restrict'),
        index('idx_org_units_replaced_by')
            .using('btree', table.replacedById.asc().nullsLast().op('int8_ops'))
            .where(sql`replaced_by_id IS NOT NULL`),
        check(
            'chk_org_units_not_self_replaced',
            sql`replaced_by_id IS NULL OR replaced_by_id <> id`,
        ),
        check(
            'chk_org_units_replaced_inactive',
            sql`replaced_by_id IS NULL OR is_active = false`,
        ),
        check(
            'chk_org_units_deactivated_at_consistency',
            sql`is_active = false OR deactivated_at IS NULL`,
        ),
        check(
            'chk_org_units_deactivation_reason_consistency',
            sql`is_active = false OR deactivation_reason IS NULL`,
        ),
    ],
);

export const specialties = pgTable(
    'specialties',
    {
        id: bigint({ mode: 'number' })
            .primaryKey()
            .generatedAlwaysAsIdentity({ name: 'specialties_id_seq' }),
        code: text().notNull(),
        name: text().notNull(),
        isActive: boolean('is_active').default(true).notNull(),
        replacedById: bigint('replaced_by_id', { mode: 'number' }),
        createdAt: timestamp('created_at', { withTimezone: true, mode: 'string' })
            .defaultNow()
            .notNull(),
        updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'string' })
            .defaultNow()
            .notNull(),
        deactivatedAt: timestamp('deactivated_at', {
            withTimezone: true,
            mode: 'string',
        }),
        deactivationReason: text('deactivation_reason'),
    },
    (table) => [
        unique('specialties_code_key').on(table.code),
        foreignKey({
            columns: [table.replacedById],
            foreignColumns: [table.id],
            name: 'specialties_replaced_by_id_fkey',
        }).onDelete('restrict'),
        index('idx_specialties_replaced_by')
            .using('btree', table.replacedById.asc().nullsLast().op('int8_ops'))
            .where(sql`replaced_by_id IS NOT NULL`),
        check(
            'chk_specialties_not_self_replaced',
            sql`replaced_by_id IS NULL OR replaced_by_id <> id`,
        ),
        check(
            'chk_specialties_replaced_inactive',
            sql`replaced_by_id IS NULL OR is_active = false`,
        ),
        check(
            'chk_specialties_deactivated_at_consistency',
            sql`is_active = false OR deactivated_at IS NULL`,
        ),
        check(
            'chk_specialties_deactivation_reason_consistency',
            sql`is_active = false OR deactivation_reason IS NULL`,
        ),
    ],
);

export const educationalPrograms = pgTable(
    'educational_programs',
    {
        id: bigint({ mode: 'number' })
            .primaryKey()
            .generatedAlwaysAsIdentity({ name: 'educational_programs_id_seq' }),
        specialtyId: bigint('specialty_id', { mode: 'number' }).notNull(),
        orgUnitId: bigint('org_unit_id', { mode: 'number' }).notNull(),
        name: text().notNull(),
        degreeLevel: degreeLevel('degree_level').notNull(),
        isActive: boolean('is_active').default(true).notNull(),
        replacedById: bigint('replaced_by_id', { mode: 'number' }),
        createdAt: timestamp('created_at', { withTimezone: true, mode: 'string' })
            .defaultNow()
            .notNull(),
        updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'string' })
            .defaultNow()
            .notNull(),
        deactivatedAt: timestamp('deactivated_at', {
            withTimezone: true,
            mode: 'string',
        }),
        deactivationReason: text('deactivation_reason'),
    },
    (table) => [
        foreignKey({
            columns: [table.orgUnitId],
            foreignColumns: [orgUnits.id],
            name: 'educational_programs_org_unit_id_fkey',
        }),
        foreignKey({
            columns: [table.specialtyId],
            foreignColumns: [specialties.id],
            name: 'educational_programs_specialty_id_fkey',
        }),
        foreignKey({
            columns: [table.replacedById],
            foreignColumns: [table.id],
            name: 'educational_programs_replaced_by_id_fkey',
        }).onDelete('restrict'),
        unique(
            'educational_programs_specialty_id_org_unit_id_name_degree_l_key',
        ).on(table.specialtyId, table.orgUnitId, table.name, table.degreeLevel),
        index('idx_edu_programs_replaced_by')
            .using('btree', table.replacedById.asc().nullsLast().op('int8_ops'))
            .where(sql`replaced_by_id IS NOT NULL`),
        check(
            'chk_edu_programs_not_self_replaced',
            sql`replaced_by_id IS NULL OR replaced_by_id <> id`,
        ),
        check(
            'chk_edu_programs_replaced_inactive',
            sql`replaced_by_id IS NULL OR is_active = false`,
        ),
        check(
            'chk_edu_programs_deactivated_at_consistency',
            sql`is_active = false OR deactivated_at IS NULL`,
        ),
        check(
            'chk_edu_programs_deactivation_reason_consistency',
            sql`is_active = false OR deactivation_reason IS NULL`,
        ),
    ],
);

export const orgUnitHierarchyRules = pgTable(
    'org_unit_hierarchy_rules',
    {
        id: bigint({ mode: 'number' })
            .primaryKey()
            .generatedAlwaysAsIdentity({ name: 'org_unit_hierarchy_rules_id_seq' }),
        childType: orgUnitType('child_type').notNull(),
        parentType: orgUnitType('parent_type'),
    },
    (table) => [
        unique('org_unit_hierarchy_rules_child_type_parent_type_key').on(
            table.childType,
            table.parentType,
        ),
    ],
);

export const groups = pgTable(
    'groups',
    {
        id: bigint({ mode: 'number' })
            .primaryKey()
            .generatedAlwaysAsIdentity({ name: 'groups_id_seq' }),
        educationalProgramId: bigint('educational_program_id', {
            mode: 'number',
        }).notNull(),
        name: text().notNull(),
        enrollmentYear: smallint('enrollment_year'),
        isActive: boolean('is_active').default(true).notNull(),
        createdAt: timestamp('created_at', { withTimezone: true, mode: 'string' })
            .defaultNow()
            .notNull(),
        updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'string' })
            .defaultNow()
            .notNull(),
        deactivatedAt: timestamp('deactivated_at', {
            withTimezone: true,
            mode: 'string',
        }),
    },
    (table) => [
        foreignKey({
            columns: [table.educationalProgramId],
            foreignColumns: [educationalPrograms.id],
            name: 'groups_educational_program_id_fkey',
        }),
        unique('groups_educational_program_id_name_key').on(
            table.educationalProgramId,
            table.name,
        ),
        check(
            'chk_groups_deactivated_at_consistency',
            sql`is_active = false OR deactivated_at IS NULL`,
        ),
    ],
);

export const users = pgTable(
    'users',
    {
        id: bigint({ mode: 'number' })
            .primaryKey()
            .generatedAlwaysAsIdentity({ name: 'users_id_seq' }),
        email: text().notNull(),
        passwordHash: text('password_hash'),
        firstName: text('first_name').notNull(),
        lastName: text('last_name').notNull(),
        patronymic: text(),
        isActive: boolean('is_active').default(true).notNull(),
        createdAt: timestamp('created_at', { withTimezone: true, mode: 'string' })
            .defaultNow()
            .notNull(),
        updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'string' })
            .defaultNow()
            .notNull(),
        role: userRole().notNull(),
    },
    (table) => [
        unique('users_email_key').on(table.email),
        check(
            'chk_users_active_requires_password',
            sql`is_active = false OR password_hash IS NOT NULL`,
        ),
    ],
);

export const students = pgTable(
    'students',
    {
        userId: bigint('user_id', { mode: 'number' }).primaryKey().notNull(),
        studentNumber: text('student_number').notNull(),
        groupId: bigint('group_id', { mode: 'number' }),
    },
    (table) => [
        foreignKey({
            columns: [table.groupId],
            foreignColumns: [groups.id],
            name: 'students_group_id_fkey',
        }),
        foreignKey({
            columns: [table.userId],
            foreignColumns: [users.id],
            name: 'students_user_id_fkey',
        }).onDelete('cascade'),
        unique('students_student_number_key').on(table.studentNumber),
    ],
);

export const supervisors = pgTable(
    'supervisors',
    {
        userId: bigint('user_id', { mode: 'number' }).primaryKey().notNull(),
        academicDegree: text('academic_degree'),
        academicTitle: text('academic_title'),
        orgUnitId: bigint('org_unit_id', { mode: 'number' }),
        position: text(),
        publicationsCount: integer('publications_count').default(0).notNull(),
        priorSupervisedCount: integer('prior_supervised_count')
            .default(0)
            .notNull(),
        researchInterests: text('research_interests'),
    },
    (table) => [
        foreignKey({
            columns: [table.orgUnitId],
            foreignColumns: [orgUnits.id],
            name: 'supervisors_org_unit_id_fkey',
        }),
        foreignKey({
            columns: [table.userId],
            foreignColumns: [users.id],
            name: 'supervisors_user_id_fkey',
        }).onDelete('cascade'),
        check(
            'chk_supervisors_publications_non_negative',
            sql`publications_count >= 0`,
        ),
        check(
            'chk_supervisors_prior_supervised_non_negative',
            sql`prior_supervised_count >= 0`,
        ),
        check(
            'chk_supervisors_research_interests_not_blank',
            sql`research_interests IS NULL OR length(btrim(research_interests)) > 0`,
        ),
    ],
);

export const admins = pgTable(
    'admins',
    {
        userId: bigint('user_id', { mode: 'number' }).primaryKey().notNull(),
        orgUnitId: bigint('org_unit_id', { mode: 'number' }),
        position: text(),
    },
    (table) => [
        foreignKey({
            columns: [table.orgUnitId],
            foreignColumns: [orgUnits.id],
            name: 'admins_org_unit_id_fkey',
        }),
        foreignKey({
            columns: [table.userId],
            foreignColumns: [users.id],
            name: 'admins_user_id_fkey',
        }).onDelete('cascade'),
    ],
);

export const refreshTokens = pgTable(
    'refresh_tokens',
    {
        id: bigint({ mode: 'number' })
            .primaryKey()
            .generatedAlwaysAsIdentity({ name: 'refresh_tokens_id_seq' }),
        userId: bigint('user_id', { mode: 'number' }).notNull(),
        sessionId: uuid('session_id').notNull(),
        tokenHash: text('token_hash').notNull(),
        expiresAt: timestamp('expires_at', {
            withTimezone: true,
            mode: 'string',
        }).notNull(),
        isRevoked: boolean('is_revoked').default(false).notNull(),
        createdAt: timestamp('created_at', { withTimezone: true, mode: 'string' })
            .defaultNow()
            .notNull(),
        userAgent: text('user_agent'),
        ipAddress: inet('ip_address'),
        replacedById: bigint('replaced_by_id', { mode: 'number' }),
    },
    (table) => [
        index('idx_refresh_tokens_active')
            .using(
                'btree',
                table.userId.asc().nullsLast().op('int8_ops'),
                table.expiresAt.asc().nullsLast().op('int8_ops'),
            )
            .where(sql`(is_revoked = false)`),
        index('idx_refresh_tokens_session').using(
            'btree',
            table.sessionId.asc().nullsLast().op('uuid_ops'),
        ),
        foreignKey({
            columns: [table.replacedById],
            foreignColumns: [table.id],
            name: 'refresh_tokens_replaced_by_id_fkey',
        }).onDelete('set null'),
        foreignKey({
            columns: [table.userId],
            foreignColumns: [users.id],
            name: 'refresh_tokens_user_id_fkey',
        }).onDelete('cascade'),
        unique('refresh_tokens_token_hash_key').on(table.tokenHash),
        check('chk_expires_after_created', sql`expires_at > created_at`),
    ],
);

export const orgUnitAllowedChildren = pgTable(
    'org_unit_allowed_children',
    {
        orgUnitId: bigint('org_unit_id', { mode: 'number' }).notNull(),
        childType: orgUnitType('child_type').notNull(),
    },
    (table) => [
        foreignKey({
            columns: [table.orgUnitId],
            foreignColumns: [orgUnits.id],
            name: 'org_unit_allowed_children_org_unit_id_fkey',
        }).onDelete('cascade'),
        primaryKey({
            columns: [table.orgUnitId, table.childType],
            name: 'org_unit_allowed_children_pkey',
        }),
    ],
);

export const userInvitations = pgTable(
    'user_invitations',
    {
        id: bigint({ mode: 'number' })
            .primaryKey()
            .generatedAlwaysAsIdentity({ name: 'user_invitations_id_seq' }),
        userId: bigint('user_id', { mode: 'number' }),
        email: text().notNull(),
        role: userRole().notNull(),
        tokenHash: text('token_hash').notNull(),
        expiresAt: timestamp('expires_at', {
            withTimezone: true,
            mode: 'string',
        }).notNull(),
        invitedByUserId: bigint('invited_by_user_id', { mode: 'number' }),
        acceptedAt: timestamp('accepted_at', {
            withTimezone: true,
            mode: 'string',
        }),
        revokedAt: timestamp('revoked_at', {
            withTimezone: true,
            mode: 'string',
        }),
        emailStatus: invitationEmailStatus('email_status')
            .default('pending')
            .notNull(),
        emailError: text('email_error'),
        emailSentAt: timestamp('email_sent_at', {
            withTimezone: true,
            mode: 'string',
        }),
        createdAt: timestamp('created_at', { withTimezone: true, mode: 'string' })
            .defaultNow()
            .notNull(),
        updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'string' })
            .defaultNow()
            .notNull(),
    },
    (table) => [
        foreignKey({
            columns: [table.userId],
            foreignColumns: [users.id],
            name: 'user_invitations_user_id_fkey',
        }).onDelete('set null'),
        foreignKey({
            columns: [table.invitedByUserId],
            foreignColumns: [users.id],
            name: 'user_invitations_invited_by_user_id_fkey',
        }).onDelete('set null'),
        unique('user_invitations_token_hash_key').on(table.tokenHash),
        uniqueIndex('uq_user_invitations_active_user')
            .on(table.userId)
            .where(
                sql`user_id IS NOT NULL AND accepted_at IS NULL AND revoked_at IS NULL`,
            ),
        index('idx_user_invitations_user')
            .on(table.userId)
            .where(sql`user_id IS NOT NULL`),
        index('idx_user_invitations_role_created').on(
            table.role,
            table.createdAt,
        ),
        check(
            'chk_user_invitations_expires_after_created',
            sql`expires_at > created_at`,
        ),
        check(
            'chk_user_invitations_not_both_accepted_and_revoked',
            sql`NOT (accepted_at IS NOT NULL AND revoked_at IS NOT NULL)`,
        ),
        check(
            'chk_user_invitations_pending_requires_user',
            sql`accepted_at IS NOT NULL OR revoked_at IS NOT NULL OR user_id IS NOT NULL`,
        ),
    ],
);

export const thesisCampaigns = pgTable(
    'thesis_campaigns',
    {
        id: bigint({ mode: 'number' })
            .primaryKey()
            .generatedAlwaysAsIdentity({ name: 'thesis_campaigns_id_seq' }),
        orgUnitId: bigint('org_unit_id', { mode: 'number' }).notNull(),
        name: text().notNull(),
        degreeLevel: degreeLevel('degree_level').notNull(),
        academicYear: text('academic_year').notNull(),
        status: campaignStatus('status').default('draft').notNull(),
        description: text(),
        defaultSupervisorQuota: smallint('default_supervisor_quota'),
        maxActiveRequests: smallint('max_active_requests').default(3).notNull(),
        selectionStartsAt: timestamp('selection_starts_at', {
            withTimezone: true,
            mode: 'string',
        }),
        selectionEndsAt: timestamp('selection_ends_at', {
            withTimezone: true,
            mode: 'string',
        }),
        defenseStartsAt: timestamp('defense_starts_at', {
            withTimezone: true,
            mode: 'string',
        }),
        defenseEndsAt: timestamp('defense_ends_at', {
            withTimezone: true,
            mode: 'string',
        }),
        completedAt: timestamp('completed_at', {
            withTimezone: true,
            mode: 'string',
        }),
        createdByUserId: bigint('created_by_user_id', { mode: 'number' }),
        createdAt: timestamp('created_at', { withTimezone: true, mode: 'string' })
            .defaultNow()
            .notNull(),
        updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'string' })
            .defaultNow()
            .notNull(),
    },
    (table) => [
        foreignKey({
            columns: [table.orgUnitId],
            foreignColumns: [orgUnits.id],
            name: 'thesis_campaigns_org_unit_id_fkey',
        }).onDelete('restrict'),
        foreignKey({
            columns: [table.createdByUserId],
            foreignColumns: [users.id],
            name: 'thesis_campaigns_created_by_user_id_fkey',
        }).onDelete('set null'),
        unique('thesis_campaigns_org_unit_id_name_academic_year_key').on(
            table.orgUnitId,
            table.name,
            table.academicYear,
        ),
        index('idx_thesis_campaigns_org_unit').on(table.orgUnitId),
        index('idx_thesis_campaigns_status_year').on(
            table.status,
            table.academicYear,
        ),
        check(
            'chk_thesis_campaigns_name_not_blank',
            sql`length(btrim(name)) > 0`,
        ),
        check(
            'chk_thesis_campaigns_academic_year_format',
            sql`academic_year ~ '^[0-9]{4}/[0-9]{4}$'`,
        ),
        check(
            'chk_thesis_campaigns_default_quota_non_negative',
            sql`default_supervisor_quota IS NULL OR default_supervisor_quota >= 0`,
        ),
        check(
            'chk_thesis_campaigns_max_active_requests_positive',
            sql`max_active_requests BETWEEN 1 AND 20`,
        ),
        check(
            'chk_thesis_campaigns_selection_dates_order',
            sql`selection_starts_at IS NULL OR selection_ends_at IS NULL OR selection_ends_at > selection_starts_at`,
        ),
        check(
            'chk_thesis_campaigns_defense_dates_order',
            sql`defense_starts_at IS NULL OR defense_ends_at IS NULL OR defense_ends_at > defense_starts_at`,
        ),
        check(
            'chk_thesis_campaigns_completed_at_consistency',
            sql`status = 'completed' OR completed_at IS NULL`,
        ),
    ],
);

export const campaignGroups = pgTable(
    'campaign_groups',
    {
        campaignId: bigint('campaign_id', { mode: 'number' }).notNull(),
        groupId: bigint('group_id', { mode: 'number' }).notNull(),
        addedAt: timestamp('added_at', { withTimezone: true, mode: 'string' })
            .defaultNow()
            .notNull(),
    },
    (table) => [
        foreignKey({
            columns: [table.campaignId],
            foreignColumns: [thesisCampaigns.id],
            name: 'campaign_groups_campaign_id_fkey',
        }).onDelete('cascade'),
        foreignKey({
            columns: [table.groupId],
            foreignColumns: [groups.id],
            name: 'campaign_groups_group_id_fkey',
        }).onDelete('restrict'),
        primaryKey({
            columns: [table.campaignId, table.groupId],
            name: 'campaign_groups_pkey',
        }),
        index('idx_campaign_groups_group').on(table.groupId),
    ],
);

export const campaignStudentOverrides = pgTable(
    'campaign_student_overrides',
    {
        campaignId: bigint('campaign_id', { mode: 'number' }).notNull(),
        studentUserId: bigint('student_user_id', { mode: 'number' }).notNull(),
        overrideType: campaignStudentOverrideType('override_type').notNull(),
        reason: text(),
        createdAt: timestamp('created_at', { withTimezone: true, mode: 'string' })
            .defaultNow()
            .notNull(),
        updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'string' })
            .defaultNow()
            .notNull(),
    },
    (table) => [
        foreignKey({
            columns: [table.campaignId],
            foreignColumns: [thesisCampaigns.id],
            name: 'campaign_student_overrides_campaign_id_fkey',
        }).onDelete('cascade'),
        foreignKey({
            columns: [table.studentUserId],
            foreignColumns: [students.userId],
            name: 'campaign_student_overrides_student_user_id_fkey',
        }).onDelete('restrict'),
        primaryKey({
            columns: [table.campaignId, table.studentUserId],
            name: 'campaign_student_overrides_pkey',
        }),
        index('idx_campaign_student_overrides_student').on(table.studentUserId),
    ],
);

export const campaignSupervisors = pgTable(
    'campaign_supervisors',
    {
        campaignId: bigint('campaign_id', { mode: 'number' }).notNull(),
        supervisorUserId: bigint('supervisor_user_id', {
            mode: 'number',
        }).notNull(),
        isParticipating: boolean('is_participating').default(true).notNull(),
        maxStudents: smallint('max_students'),
        note: text(),
        createdAt: timestamp('created_at', { withTimezone: true, mode: 'string' })
            .defaultNow()
            .notNull(),
        updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'string' })
            .defaultNow()
            .notNull(),
    },
    (table) => [
        foreignKey({
            columns: [table.campaignId],
            foreignColumns: [thesisCampaigns.id],
            name: 'campaign_supervisors_campaign_id_fkey',
        }).onDelete('cascade'),
        foreignKey({
            columns: [table.supervisorUserId],
            foreignColumns: [supervisors.userId],
            name: 'campaign_supervisors_supervisor_user_id_fkey',
        }).onDelete('restrict'),
        primaryKey({
            columns: [table.campaignId, table.supervisorUserId],
            name: 'campaign_supervisors_pkey',
        }),
        index('idx_campaign_supervisors_supervisor').on(table.supervisorUserId),
        check(
            'chk_campaign_supervisors_max_students_non_negative',
            sql`max_students IS NULL OR max_students >= 0`,
        ),
    ],
);

export const theses = pgTable(
    'theses',
    {
        id: bigint({ mode: 'number' })
            .primaryKey()
            .generatedAlwaysAsIdentity({ name: 'theses_id_seq' }),
        campaignId: bigint('campaign_id', { mode: 'number' }).notNull(),
        studentUserId: bigint('student_user_id', { mode: 'number' }).notNull(),
        supervisorUserId: bigint('supervisor_user_id', {
            mode: 'number',
        }).notNull(),
        groupId: bigint('group_id', { mode: 'number' }),
        status: thesisStatus('status').default('assigned').notNull(),
        titleUk: text('title_uk'),
        titleEn: text('title_en'),
        defenseGrade: smallint('defense_grade'),
        deadlinesMetPercent: smallint('deadlines_met_percent'),
        assignedAt: timestamp('assigned_at', {
            withTimezone: true,
            mode: 'string',
        })
            .defaultNow()
            .notNull(),
        defendedAt: timestamp('defended_at', {
            withTimezone: true,
            mode: 'string',
        }),
        createdAt: timestamp('created_at', { withTimezone: true, mode: 'string' })
            .defaultNow()
            .notNull(),
        updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'string' })
            .defaultNow()
            .notNull(),
    },
    (table) => [
        foreignKey({
            columns: [table.campaignId],
            foreignColumns: [thesisCampaigns.id],
            name: 'theses_campaign_id_fkey',
        }).onDelete('restrict'),
        foreignKey({
            columns: [table.studentUserId],
            foreignColumns: [students.userId],
            name: 'theses_student_user_id_fkey',
        }).onDelete('restrict'),
        foreignKey({
            columns: [table.supervisorUserId],
            foreignColumns: [supervisors.userId],
            name: 'theses_supervisor_user_id_fkey',
        }).onDelete('restrict'),
        foreignKey({
            columns: [table.groupId],
            foreignColumns: [groups.id],
            name: 'theses_group_id_fkey',
        }).onDelete('restrict'),
        unique('theses_campaign_id_student_user_id_key').on(
            table.campaignId,
            table.studentUserId,
        ),
        index('idx_theses_campaign_supervisor').on(
            table.campaignId,
            table.supervisorUserId,
        ),
        index('idx_theses_student').on(table.studentUserId),
        index('idx_theses_supervisor').on(table.supervisorUserId),
        check(
            'chk_theses_title_uk_not_blank',
            sql`title_uk IS NULL OR length(btrim(title_uk)) > 0`,
        ),
        check(
            'chk_theses_title_en_not_blank',
            sql`title_en IS NULL OR length(btrim(title_en)) > 0`,
        ),
        check(
            'chk_theses_defended_at_consistency',
            sql`status = 'defended' OR defended_at IS NULL`,
        ),
        check(
            'chk_theses_defense_grade_range',
            sql`defense_grade IS NULL OR defense_grade BETWEEN 0 AND 100`,
        ),
        check(
            'chk_theses_defense_grade_requires_defended',
            sql`status = 'defended' OR defense_grade IS NULL`,
        ),
        check(
            'chk_theses_deadlines_met_percent_range',
            sql`deadlines_met_percent IS NULL OR deadlines_met_percent BETWEEN 0 AND 100`,
        ),
    ],
);

export const supervisionRequests = pgTable(
    'supervision_requests',
    {
        id: bigint({ mode: 'number' })
            .primaryKey()
            .generatedAlwaysAsIdentity({ name: 'supervision_requests_id_seq' }),
        campaignId: bigint('campaign_id', { mode: 'number' }).notNull(),
        studentUserId: bigint('student_user_id', { mode: 'number' }).notNull(),
        supervisorUserId: bigint('supervisor_user_id', {
            mode: 'number',
        }).notNull(),
        status: supervisionRequestStatus('status').default('queued').notNull(),
        priority: smallint('priority').default(1).notNull(),
        proposedTitleUk: text('proposed_title_uk'),
        motivationMessage: text('motivation_message'),
        supervisorComment: text('supervisor_comment'),
        statusReason: text('status_reason'),
        activatedAt: timestamp('activated_at', {
            withTimezone: true,
            mode: 'string',
        }),
        decidedAt: timestamp('decided_at', {
            withTimezone: true,
            mode: 'string',
        }),
        createdAt: timestamp('created_at', { withTimezone: true, mode: 'string' })
            .defaultNow()
            .notNull(),
        updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'string' })
            .defaultNow()
            .notNull(),
    },
    (table) => [
        foreignKey({
            columns: [table.campaignId],
            foreignColumns: [thesisCampaigns.id],
            name: 'supervision_requests_campaign_id_fkey',
        }).onDelete('restrict'),
        foreignKey({
            columns: [table.studentUserId],
            foreignColumns: [students.userId],
            name: 'supervision_requests_student_user_id_fkey',
        }).onDelete('restrict'),
        foreignKey({
            columns: [table.supervisorUserId],
            foreignColumns: [supervisors.userId],
            name: 'supervision_requests_supervisor_user_id_fkey',
        }).onDelete('restrict'),
        uniqueIndex('uq_supervision_requests_one_pending_per_student')
            .on(table.campaignId, table.studentUserId)
            .where(sql`status = 'pending'`),
        uniqueIndex('uq_supervision_requests_active_pair')
            .on(table.campaignId, table.studentUserId, table.supervisorUserId)
            .where(sql`status IN ('queued', 'pending')`),
        index('idx_supervision_requests_student_active_queue')
            .on(table.campaignId, table.studentUserId, table.priority, table.id)
            .where(sql`status IN ('queued', 'pending')`),
        index('idx_supervision_requests_campaign_student').on(
            table.campaignId,
            table.studentUserId,
        ),
        index('idx_supervision_requests_campaign_supervisor_status').on(
            table.campaignId,
            table.supervisorUserId,
            table.status,
        ),
        index('idx_supervision_requests_student').on(table.studentUserId),
        index('idx_supervision_requests_supervisor').on(table.supervisorUserId),
        check('chk_supervision_requests_priority_positive', sql`priority >= 1`),
        check(
            'chk_supervision_requests_proposed_title_not_blank',
            sql`proposed_title_uk IS NULL OR length(btrim(proposed_title_uk)) > 0`,
        ),
        check(
            'chk_supervision_requests_motivation_not_blank',
            sql`motivation_message IS NULL OR length(btrim(motivation_message)) > 0`,
        ),
        check(
            'chk_supervision_requests_supervisor_comment_not_blank',
            sql`supervisor_comment IS NULL OR length(btrim(supervisor_comment)) > 0`,
        ),
        check(
            'chk_supervision_requests_status_reason_not_blank',
            sql`status_reason IS NULL OR length(btrim(status_reason)) > 0`,
        ),
        check(
            'chk_supervision_requests_decided_at_consistency',
            sql`(status IN ('queued', 'pending') AND decided_at IS NULL) OR (status NOT IN ('queued', 'pending') AND decided_at IS NOT NULL)`,
        ),
        check(
            'chk_supervision_requests_activated_at_consistency',
            sql`(status = 'queued' AND activated_at IS NULL) OR (status IN ('pending', 'accepted', 'rejected') AND activated_at IS NOT NULL) OR (status IN ('withdrawn', 'expired'))`,
        ),
    ],
);

export const reviewCriteria = pgTable(
    'review_criteria',
    {
        id: bigint({ mode: 'number' })
            .primaryKey()
            .generatedAlwaysAsIdentity({ name: 'review_criteria_id_seq' }),
        code: text().notNull(),
        name: text().notNull(),
        description: text(),
        direction: criterionDirection('direction').default('max').notNull(),
        sortOrder: smallint('sort_order').default(100).notNull(),
        isActive: boolean('is_active').default(true).notNull(),
        deactivatedAt: timestamp('deactivated_at', {
            withTimezone: true,
            mode: 'string',
        }),
        deactivationReason: text('deactivation_reason'),
        createdAt: timestamp('created_at', { withTimezone: true, mode: 'string' })
            .defaultNow()
            .notNull(),
        updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'string' })
            .defaultNow()
            .notNull(),
    },
    (table) => [
        unique('review_criteria_code_key').on(table.code),
        index('idx_review_criteria_active_order').on(
            table.isActive,
            table.sortOrder,
            table.id,
        ),
        check(
            'chk_review_criteria_code_format',
            sql`code ~ '^[A-Za-z0-9_-]{1,32}$'`,
        ),
        check(
            'chk_review_criteria_name_not_blank',
            sql`length(btrim(name)) > 0`,
        ),
        check(
            'chk_review_criteria_sort_order_non_negative',
            sql`sort_order >= 0`,
        ),
        check(
            'chk_review_criteria_deactivated_at_consistency',
            sql`is_active = false OR deactivated_at IS NULL`,
        ),
        check(
            'chk_review_criteria_deactivation_reason_consistency',
            sql`is_active = false OR deactivation_reason IS NULL`,
        ),
    ],
);

export const thesisReviewSubmissions = pgTable(
    'thesis_review_submissions',
    {
        thesisId: bigint('thesis_id', { mode: 'number' }).primaryKey().notNull(),
        submittedDate: date('submitted_date', { mode: 'string' })
            .defaultNow()
            .notNull(),
    },
    (table) => [
        foreignKey({
            columns: [table.thesisId],
            foreignColumns: [theses.id],
            name: 'thesis_review_submissions_thesis_id_fkey',
        }).onDelete('restrict'),
    ],
);

export const supervisorReviews = pgTable(
    'supervisor_reviews',
    {
        id: bigint({ mode: 'number' })
            .primaryKey()
            .generatedAlwaysAsIdentity({ name: 'supervisor_reviews_id_seq' }),
        supervisorUserId: bigint('supervisor_user_id', {
            mode: 'number',
        }).notNull(),
        submittedDate: date('submitted_date', { mode: 'string' })
            .defaultNow()
            .notNull(),
        comment: text(),
    },
    (table) => [
        foreignKey({
            columns: [table.supervisorUserId],
            foreignColumns: [supervisors.userId],
            name: 'supervisor_reviews_supervisor_user_id_fkey',
        }).onDelete('restrict'),
        index('idx_supervisor_reviews_supervisor').on(table.supervisorUserId),
        check(
            'chk_supervisor_reviews_comment_not_blank',
            sql`comment IS NULL OR length(btrim(comment)) > 0`,
        ),
    ],
);

export const supervisorReviewScores = pgTable(
    'supervisor_review_scores',
    {
        reviewId: bigint('review_id', { mode: 'number' }).notNull(),
        criterionId: bigint('criterion_id', { mode: 'number' }).notNull(),
        score: smallint().notNull(),
    },
    (table) => [
        foreignKey({
            columns: [table.reviewId],
            foreignColumns: [supervisorReviews.id],
            name: 'supervisor_review_scores_review_id_fkey',
        }).onDelete('cascade'),
        foreignKey({
            columns: [table.criterionId],
            foreignColumns: [reviewCriteria.id],
            name: 'supervisor_review_scores_criterion_id_fkey',
        }).onDelete('restrict'),
        primaryKey({
            columns: [table.reviewId, table.criterionId],
            name: 'supervisor_review_scores_pkey',
        }),
        index('idx_supervisor_review_scores_criterion').on(table.criterionId),
        check(
            'chk_supervisor_review_scores_range',
            sql`score BETWEEN 1 AND 5`,
        ),
    ],
);

export const campaignSelectionSessions = pgTable(
    'campaign_selection_sessions',
    {
        campaignId: bigint('campaign_id', { mode: 'number' }).notNull(),
        studentUserId: bigint('student_user_id', { mode: 'number' }).notNull(),
        state: jsonb('state')
            .default(sql`'{}'::jsonb`)
            .notNull(),
        createdAt: timestamp('created_at', { withTimezone: true, mode: 'string' })
            .defaultNow()
            .notNull(),
        updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'string' })
            .defaultNow()
            .notNull(),
    },
    (table) => [
        foreignKey({
            columns: [table.campaignId],
            foreignColumns: [thesisCampaigns.id],
            name: 'campaign_selection_sessions_campaign_id_fkey',
        }).onDelete('cascade'),
        foreignKey({
            columns: [table.studentUserId],
            foreignColumns: [students.userId],
            name: 'campaign_selection_sessions_student_user_id_fkey',
        }).onDelete('restrict'),
        primaryKey({
            columns: [table.campaignId, table.studentUserId],
            name: 'campaign_selection_sessions_pkey',
        }),
        index('idx_campaign_selection_sessions_student').on(table.studentUserId),
    ],
);
