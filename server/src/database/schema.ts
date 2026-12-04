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
export const topicApprovalStatus = pgEnum('topic_approval_status', [
    'none',
    'pending',
    'approved',
    'rejected',
]);
export const deadlineScope = pgEnum('deadline_scope', [
    'campaign',
    'group',
    'supervisor_group',
    'thesis',
    'personal',
]);
export const deadlineKind = pgEnum('deadline_kind', [
    'milestone',
    'topic_approval',
    'info',
]);
export const deadlineSubmissionStatus = pgEnum('deadline_submission_status', [
    'pending_confirmation',
    'completed',
    'revision_requested',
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
export const chatRoomType = pgEnum('chat_room_type', [
    'supervision_direct',
    'supervisor_group',
    'admin_direct',
]);
export const chatEmailMode = pgEnum('chat_email_mode', [
    'off',
    'instant_and_digest',
    'digest_only',
]);
export const systemNotificationType = pgEnum('system_notification_type', [
    'supervision_request_received',
    'supervision_request_accepted',
    'supervision_request_rejected',
    'supervision_request_expired',
    'supervision_request_withdrawn',
    'thesis_assigned',
    'thesis_unassigned',
    'thesis_status_updated',
    'campaign_student_override',
    'campaign_supervisor_updated',
    'campaign_status_changed',
    'topic_submitted',
    'topic_approved',
    'topic_rejected',
    'deadline_created',
    'deadline_submitted',
    'deadline_reviewed',
    'deadline_reminder',
    'defense_graded',
    'supervisor_review_reminder',
]);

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
        index('idx_refresh_tokens_expires_at').on(table.expiresAt),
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
        requireEnglishTitle: boolean('require_english_title')
            .default(true)
            .notNull(),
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
        topicApprovalStatus: topicApprovalStatus('topic_approval_status')
            .default('none')
            .notNull(),
        proposedTitleUk: text('proposed_title_uk'),
        proposedTitleEn: text('proposed_title_en'),
        topicStudentComment: text('topic_student_comment'),
        topicReviewComment: text('topic_review_comment'),
        topicSubmittedAt: timestamp('topic_submitted_at', {
            withTimezone: true,
            mode: 'string',
        }),
        topicApprovedAt: timestamp('topic_approved_at', {
            withTimezone: true,
            mode: 'string',
        }),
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
            'chk_theses_proposed_title_uk_not_blank',
            sql`proposed_title_uk IS NULL OR length(btrim(proposed_title_uk)) > 0`,
        ),
        check(
            'chk_theses_proposed_title_en_not_blank',
            sql`proposed_title_en IS NULL OR length(btrim(proposed_title_en)) > 0`,
        ),
        check(
            'chk_theses_topic_student_comment_not_blank',
            sql`topic_student_comment IS NULL OR length(btrim(topic_student_comment)) > 0`,
        ),
        check(
            'chk_theses_topic_review_comment_not_blank',
            sql`topic_review_comment IS NULL OR length(btrim(topic_review_comment)) > 0`,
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

export const chatRooms = pgTable(
    'chat_rooms',
    {
        id: bigint({ mode: 'number' })
            .primaryKey()
            .generatedAlwaysAsIdentity({ name: 'chat_rooms_id_seq' }),
        roomType: chatRoomType('room_type').notNull(),
        title: text(),
        campaignId: bigint('campaign_id', { mode: 'number' }),
        supervisorUserId: bigint('supervisor_user_id', { mode: 'number' }),
        studentUserId: bigint('student_user_id', { mode: 'number' }),
        directUserLowId: bigint('direct_user_low_id', { mode: 'number' }),
        directUserHighId: bigint('direct_user_high_id', { mode: 'number' }),
        createdByUserId: bigint('created_by_user_id', { mode: 'number' }).notNull(),
        lastMessageAt: timestamp('last_message_at', {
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
            name: 'chat_rooms_campaign_id_fkey',
        }).onDelete('restrict'),
        foreignKey({
            columns: [table.supervisorUserId],
            foreignColumns: [supervisors.userId],
            name: 'chat_rooms_supervisor_user_id_fkey',
        }).onDelete('restrict'),
        foreignKey({
            columns: [table.studentUserId],
            foreignColumns: [students.userId],
            name: 'chat_rooms_student_user_id_fkey',
        }).onDelete('restrict'),
        foreignKey({
            columns: [table.directUserLowId],
            foreignColumns: [users.id],
            name: 'chat_rooms_direct_user_low_id_fkey',
        }).onDelete('restrict'),
        foreignKey({
            columns: [table.directUserHighId],
            foreignColumns: [users.id],
            name: 'chat_rooms_direct_user_high_id_fkey',
        }).onDelete('restrict'),
        foreignKey({
            columns: [table.createdByUserId],
            foreignColumns: [users.id],
            name: 'chat_rooms_created_by_user_id_fkey',
        }).onDelete('restrict'),
        uniqueIndex('uq_chat_rooms_supervision_direct')
            .on(table.campaignId, table.supervisorUserId, table.studentUserId)
            .where(sql`room_type = 'supervision_direct'`),
        uniqueIndex('uq_chat_rooms_supervisor_group')
            .on(table.campaignId, table.supervisorUserId)
            .where(sql`room_type = 'supervisor_group'`),
        uniqueIndex('uq_chat_rooms_admin_direct')
            .on(table.directUserLowId, table.directUserHighId)
            .where(sql`room_type = 'admin_direct'`),
        index('idx_chat_rooms_campaign')
            .on(table.campaignId)
            .where(sql`campaign_id IS NOT NULL`),
        index('idx_chat_rooms_last_message').on(table.lastMessageAt, table.id),
        check(
            'chk_chat_rooms_title_not_blank',
            sql`title IS NULL OR length(btrim(title)) > 0`,
        ),
    ],
);

export const chatParticipants = pgTable(
    'chat_participants',
    {
        roomId: bigint('room_id', { mode: 'number' }).notNull(),
        userId: bigint('user_id', { mode: 'number' }).notNull(),
        joinedAt: timestamp('joined_at', { withTimezone: true, mode: 'string' })
            .defaultNow()
            .notNull(),
        lastReadMessageId: bigint('last_read_message_id', { mode: 'number' })
            .default(0)
            .notNull(),
        lastReadAt: timestamp('last_read_at', {
            withTimezone: true,
            mode: 'string',
        }),
        isMuted: boolean('is_muted').default(false).notNull(),
        lastEmailNotifiedMessageId: bigint('last_email_notified_message_id', {
            mode: 'number',
        })
            .default(0)
            .notNull(),
        lastEmailNotifiedAt: timestamp('last_email_notified_at', {
            withTimezone: true,
            mode: 'string',
        }),
    },
    (table) => [
        foreignKey({
            columns: [table.roomId],
            foreignColumns: [chatRooms.id],
            name: 'chat_participants_room_id_fkey',
        }).onDelete('cascade'),
        foreignKey({
            columns: [table.userId],
            foreignColumns: [users.id],
            name: 'chat_participants_user_id_fkey',
        }).onDelete('restrict'),
        primaryKey({
            columns: [table.roomId, table.userId],
            name: 'chat_participants_pkey',
        }),
        index('idx_chat_participants_user').on(table.userId, table.roomId),
        check(
            'chk_chat_participants_last_read_non_negative',
            sql`last_read_message_id >= 0`,
        ),
        check(
            'chk_chat_participants_last_notified_non_negative',
            sql`last_email_notified_message_id >= 0`,
        ),
    ],
);

export const chatMessages = pgTable(
    'chat_messages',
    {
        id: bigint({ mode: 'number' })
            .primaryKey()
            .generatedAlwaysAsIdentity({ name: 'chat_messages_id_seq' }),
        roomId: bigint('room_id', { mode: 'number' }).notNull(),
        senderUserId: bigint('sender_user_id', { mode: 'number' }).notNull(),
        content: text().notNull(),
        clientMessageId: uuid('client_message_id'),
        createdAt: timestamp('created_at', { withTimezone: true, mode: 'string' })
            .defaultNow()
            .notNull(),
        editedAt: timestamp('edited_at', { withTimezone: true, mode: 'string' }),
        deletedAt: timestamp('deleted_at', {
            withTimezone: true,
            mode: 'string',
        }),
    },
    (table) => [
        foreignKey({
            columns: [table.roomId],
            foreignColumns: [chatRooms.id],
            name: 'chat_messages_room_id_fkey',
        }).onDelete('cascade'),
        foreignKey({
            columns: [table.senderUserId],
            foreignColumns: [users.id],
            name: 'chat_messages_sender_user_id_fkey',
        }).onDelete('restrict'),
        index('idx_chat_messages_room_id_desc').on(table.roomId, table.id),
        index('idx_chat_messages_sender').on(table.senderUserId),
        uniqueIndex('uq_chat_messages_client_id')
            .on(table.roomId, table.senderUserId, table.clientMessageId)
            .where(sql`client_message_id IS NOT NULL`),
        check(
            'chk_chat_messages_content_not_blank',
            sql`length(btrim(content)) > 0 AND char_length(content) <= 4000`,
        ),
    ],
);

export const userNotificationPreferences = pgTable(
    'user_notification_preferences',
    {
        userId: bigint('user_id', { mode: 'number' }).primaryKey().notNull(),
        inAppToastsEnabled: boolean('in_app_toasts_enabled')
            .default(true)
            .notNull(),
        soundEnabled: boolean('sound_enabled').default(false).notNull(),
        webPushEnabled: boolean('web_push_enabled').default(true).notNull(),
        emailMode: chatEmailMode('email_mode')
            .default('instant_and_digest')
            .notNull(),
        emailInstantDelayMinutes: smallint('email_instant_delay_minutes')
            .default(2)
            .notNull(),
        emailDigestIntervalHours: smallint('email_digest_interval_hours')
            .default(12)
            .notNull(),
        systemEventsEmailEnabled: boolean('system_events_email_enabled')
            .default(true)
            .notNull(),
        quietHoursEnabled: boolean('quiet_hours_enabled').default(false).notNull(),
        quietHoursStart: smallint('quiet_hours_start').default(22).notNull(),
        quietHoursEnd: smallint('quiet_hours_end').default(8).notNull(),
        lastDigestEmailAt: timestamp('last_digest_email_at', {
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
            name: 'user_notification_preferences_user_id_fkey',
        }).onDelete('cascade'),
        check(
            'chk_user_notif_prefs_instant_delay',
            sql`email_instant_delay_minutes BETWEEN 0 AND 60`,
        ),
        check(
            'chk_user_notif_prefs_digest_interval',
            sql`email_digest_interval_hours IN (3, 6, 12, 24)`,
        ),
        check(
            'chk_user_notif_prefs_quiet_start',
            sql`quiet_hours_start BETWEEN 0 AND 23`,
        ),
        check(
            'chk_user_notif_prefs_quiet_end',
            sql`quiet_hours_end BETWEEN 0 AND 23`,
        ),
    ],
);

export const pushSubscriptions = pgTable(
    'push_subscriptions',
    {
        id: bigint({ mode: 'number' })
            .primaryKey()
            .generatedAlwaysAsIdentity({ name: 'push_subscriptions_id_seq' }),
        userId: bigint('user_id', { mode: 'number' }).notNull(),
        endpoint: text().notNull(),
        p256dh: text().notNull(),
        auth: text().notNull(),
        userAgent: text('user_agent'),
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
            name: 'push_subscriptions_user_id_fkey',
        }).onDelete('cascade'),
        unique('push_subscriptions_endpoint_key').on(table.endpoint),
        index('idx_push_subscriptions_user').on(table.userId),
        check(
            'chk_push_subscriptions_endpoint_not_blank',
            sql`length(btrim(endpoint)) > 0`,
        ),
        check(
            'chk_push_subscriptions_keys_not_blank',
            sql`length(btrim(p256dh)) > 0 AND length(btrim(auth)) > 0`,
        ),
    ],
);

export const systemNotifications = pgTable(
    'system_notifications',
    {
        id: bigint({ mode: 'number' })
            .primaryKey()
            .generatedAlwaysAsIdentity({ name: 'system_notifications_id_seq' }),
        userId: bigint('user_id', { mode: 'number' }).notNull(),
        type: systemNotificationType('type').notNull(),
        title: text().notNull(),
        body: text().notNull(),
        actionUrl: text('action_url'),
        campaignId: bigint('campaign_id', { mode: 'number' }),
        isRead: boolean('is_read').default(false).notNull(),
        readAt: timestamp('read_at', { withTimezone: true, mode: 'string' }),
        createdAt: timestamp('created_at', { withTimezone: true, mode: 'string' })
            .defaultNow()
            .notNull(),
    },
    (table) => [
        foreignKey({
            columns: [table.userId],
            foreignColumns: [users.id],
            name: 'system_notifications_user_id_fkey',
        }).onDelete('cascade'),
        foreignKey({
            columns: [table.campaignId],
            foreignColumns: [thesisCampaigns.id],
            name: 'system_notifications_campaign_id_fkey',
        }).onDelete('set null'),
        index('idx_system_notifications_user_id_desc').on(
            table.userId,
            table.id,
        ),
        index('idx_system_notifications_user_unread')
            .on(table.userId)
            .where(sql`is_read = false`),
        index('idx_system_notifications_campaign')
            .on(table.campaignId)
            .where(sql`campaign_id IS NOT NULL`),
        index('idx_system_notifications_created_at').on(table.createdAt),
        check(
            'chk_system_notifications_title_not_blank',
            sql`length(btrim(title)) > 0 AND char_length(title) <= 200`,
        ),
        check(
            'chk_system_notifications_body_not_blank',
            sql`length(btrim(body)) > 0 AND char_length(body) <= 1000`,
        ),
        check(
            'chk_system_notifications_action_url_not_blank',
            sql`action_url IS NULL OR length(btrim(action_url)) > 0`,
        ),
        check(
            'chk_system_notifications_read_consistency',
            sql`is_read = true OR read_at IS NULL`,
        ),
    ],
);

export const deadlines = pgTable(
    'deadlines',
    {
        id: bigint({ mode: 'number' })
            .primaryKey()
            .generatedAlwaysAsIdentity({ name: 'deadlines_id_seq' }),
        scope: deadlineScope('scope').notNull(),
        kind: deadlineKind('kind').default('milestone').notNull(),
        campaignId: bigint('campaign_id', { mode: 'number' }),
        groupId: bigint('group_id', { mode: 'number' }),
        supervisorUserId: bigint('supervisor_user_id', { mode: 'number' }),
        thesisId: bigint('thesis_id', { mode: 'number' }),
        ownerUserId: bigint('owner_user_id', { mode: 'number' }),
        createdByUserId: bigint('created_by_user_id', { mode: 'number' }).notNull(),
        title: text().notNull(),
        description: text(),
        startAt: timestamp('start_at', { withTimezone: true, mode: 'string' }),
        dueAt: timestamp('due_at', { withTimezone: true, mode: 'string' }).notNull(),
        countsForStats: boolean('counts_for_stats').default(true).notNull(),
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
            name: 'deadlines_campaign_id_fkey',
        }).onDelete('cascade'),
        foreignKey({
            columns: [table.groupId],
            foreignColumns: [groups.id],
            name: 'deadlines_group_id_fkey',
        }).onDelete('restrict'),
        foreignKey({
            columns: [table.supervisorUserId],
            foreignColumns: [supervisors.userId],
            name: 'deadlines_supervisor_user_id_fkey',
        }).onDelete('restrict'),
        foreignKey({
            columns: [table.thesisId],
            foreignColumns: [theses.id],
            name: 'deadlines_thesis_id_fkey',
        }).onDelete('cascade'),
        foreignKey({
            columns: [table.ownerUserId],
            foreignColumns: [users.id],
            name: 'deadlines_owner_user_id_fkey',
        }).onDelete('restrict'),
        foreignKey({
            columns: [table.createdByUserId],
            foreignColumns: [users.id],
            name: 'deadlines_created_by_user_id_fkey',
        }).onDelete('restrict'),
        index('idx_deadlines_campaign_due')
            .on(table.campaignId, table.dueAt)
            .where(sql`campaign_id IS NOT NULL`),
        index('idx_deadlines_group')
            .on(table.groupId)
            .where(sql`group_id IS NOT NULL`),
        index('idx_deadlines_supervisor')
            .on(table.supervisorUserId, table.dueAt)
            .where(sql`supervisor_user_id IS NOT NULL`),
        index('idx_deadlines_thesis')
            .on(table.thesisId)
            .where(sql`thesis_id IS NOT NULL`),
        index('idx_deadlines_owner')
            .on(table.ownerUserId, table.dueAt)
            .where(sql`owner_user_id IS NOT NULL`),
        index('idx_deadlines_due_at').on(table.dueAt),
        uniqueIndex('uq_deadlines_campaign_topic_approval')
            .on(table.campaignId)
            .where(sql`scope = 'campaign' AND kind = 'topic_approval'`),
        uniqueIndex('uq_deadlines_group_topic_approval')
            .on(table.campaignId, table.groupId)
            .where(sql`scope = 'group' AND kind = 'topic_approval'`),
        check(
            'chk_deadlines_title_not_blank',
            sql`length(btrim(title)) > 0 AND char_length(title) <= 200`,
        ),
        check(
            'chk_deadlines_description_not_blank',
            sql`description IS NULL OR (length(btrim(description)) > 0 AND char_length(description) <= 2000)`,
        ),
        check(
            'chk_deadlines_dates_order',
            sql`start_at IS NULL OR due_at >= start_at`,
        ),
        check(
            'chk_deadlines_info_no_stats',
            sql`kind <> 'info' OR counts_for_stats = false`,
        ),
    ],
);

export const deadlineSubmissions = pgTable(
    'deadline_submissions',
    {
        id: bigint({ mode: 'number' })
            .primaryKey()
            .generatedAlwaysAsIdentity({ name: 'deadline_submissions_id_seq' }),
        deadlineId: bigint('deadline_id', { mode: 'number' }).notNull(),
        thesisId: bigint('thesis_id', { mode: 'number' }),
        userId: bigint('user_id', { mode: 'number' }).notNull(),
        status: deadlineSubmissionStatus('status').notNull(),
        studentComment: text('student_comment'),
        reviewerComment: text('reviewer_comment'),
        submittedAt: timestamp('submitted_at', {
            withTimezone: true,
            mode: 'string',
        }),
        completedAt: timestamp('completed_at', {
            withTimezone: true,
            mode: 'string',
        }),
        reviewedByUserId: bigint('reviewed_by_user_id', { mode: 'number' }),
        metDeadline: boolean('met_deadline'),
        createdAt: timestamp('created_at', { withTimezone: true, mode: 'string' })
            .defaultNow()
            .notNull(),
        updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'string' })
            .defaultNow()
            .notNull(),
    },
    (table) => [
        foreignKey({
            columns: [table.deadlineId],
            foreignColumns: [deadlines.id],
            name: 'deadline_submissions_deadline_id_fkey',
        }).onDelete('cascade'),
        foreignKey({
            columns: [table.thesisId],
            foreignColumns: [theses.id],
            name: 'deadline_submissions_thesis_id_fkey',
        }).onDelete('cascade'),
        foreignKey({
            columns: [table.userId],
            foreignColumns: [users.id],
            name: 'deadline_submissions_user_id_fkey',
        }).onDelete('restrict'),
        foreignKey({
            columns: [table.reviewedByUserId],
            foreignColumns: [users.id],
            name: 'deadline_submissions_reviewed_by_user_id_fkey',
        }).onDelete('restrict'),
        unique('deadline_submissions_deadline_id_user_id_key').on(
            table.deadlineId,
            table.userId,
        ),
        index('idx_deadline_submissions_thesis')
            .on(table.thesisId)
            .where(sql`thesis_id IS NOT NULL`),
        index('idx_deadline_submissions_user').on(table.userId),
        index('idx_deadline_submissions_deadline_status').on(
            table.deadlineId,
            table.status,
        ),
        check(
            'chk_deadline_submissions_student_comment_not_blank',
            sql`student_comment IS NULL OR (length(btrim(student_comment)) > 0 AND char_length(student_comment) <= 1000)`,
        ),
        check(
            'chk_deadline_submissions_reviewer_comment_not_blank',
            sql`reviewer_comment IS NULL OR (length(btrim(reviewer_comment)) > 0 AND char_length(reviewer_comment) <= 1000)`,
        ),
        check(
            'chk_deadline_submissions_completed_consistency',
            sql`(status = 'completed' AND completed_at IS NOT NULL AND met_deadline IS NOT NULL) OR (status <> 'completed' AND completed_at IS NULL)`,
        ),
    ],
);

export const deadlineReminderLogs = pgTable(
    'deadline_reminder_logs',
    {
        id: bigint({ mode: 'number' })
            .primaryKey()
            .generatedAlwaysAsIdentity({ name: 'deadline_reminder_logs_id_seq' }),
        deadlineId: bigint('deadline_id', { mode: 'number' }),
        campaignId: bigint('campaign_id', { mode: 'number' }),
        userId: bigint('user_id', { mode: 'number' }).notNull(),
        reminderKey: text('reminder_key').notNull(),
        sentAt: timestamp('sent_at', { withTimezone: true, mode: 'string' })
            .defaultNow()
            .notNull(),
    },
    (table) => [
        foreignKey({
            columns: [table.deadlineId],
            foreignColumns: [deadlines.id],
            name: 'deadline_reminder_logs_deadline_id_fkey',
        }).onDelete('cascade'),
        foreignKey({
            columns: [table.campaignId],
            foreignColumns: [thesisCampaigns.id],
            name: 'deadline_reminder_logs_campaign_id_fkey',
        }).onDelete('cascade'),
        foreignKey({
            columns: [table.userId],
            foreignColumns: [users.id],
            name: 'deadline_reminder_logs_user_id_fkey',
        }).onDelete('cascade'),
        uniqueIndex('uq_deadline_reminder_logs_deadline')
            .on(table.deadlineId, table.userId, table.reminderKey)
            .where(sql`deadline_id IS NOT NULL`),
        uniqueIndex('uq_deadline_reminder_logs_campaign')
            .on(table.campaignId, table.userId, table.reminderKey)
            .where(sql`deadline_id IS NULL AND campaign_id IS NOT NULL`),
        index('idx_deadline_reminder_logs_sent_at').on(table.sentAt),
        check(
            'chk_deadline_reminder_logs_key_not_blank',
            sql`length(btrim(reminder_key)) > 0`,
        ),
        check(
            'chk_deadline_reminder_logs_target',
            sql`deadline_id IS NOT NULL OR campaign_id IS NOT NULL`,
        ),
    ],
);
