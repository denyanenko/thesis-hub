CREATE TYPE user_role AS ENUM ('student', 'supervisor', 'admin');
CREATE TYPE degree_level AS ENUM ('bachelor', 'master', 'phd');
CREATE TYPE org_unit_type AS ENUM ('university', 'institute', 'faculty', 'department');
CREATE TYPE invitation_email_status AS ENUM ('pending', 'sent', 'failed');
CREATE TYPE campaign_status AS ENUM (
    'draft',
    'supervisor_selection',
    'in_progress',
    'defense',
    'completed'
);
CREATE TYPE campaign_student_override_type AS ENUM ('include', 'exclude');
CREATE TYPE thesis_status AS ENUM (
    'assigned',
    'topic_submitted',
    'topic_approved',
    'in_progress',
    'ready_for_defense',
    'defended',
    'failed',
    'withdrawn'
);
CREATE TYPE topic_approval_status AS ENUM (
    'none',
    'pending',
    'approved',
    'rejected'
);
CREATE TYPE deadline_scope AS ENUM (
    'campaign',
    'group',
    'supervisor_group',
    'thesis',
    'personal'
);
CREATE TYPE deadline_kind AS ENUM (
    'milestone',
    'topic_approval',
    'info'
);
CREATE TYPE deadline_submission_status AS ENUM (
    'pending_confirmation',
    'completed',
    'revision_requested'
);
CREATE TYPE supervision_request_status AS ENUM (
    'queued',
    'pending',
    'accepted',
    'rejected',
    'withdrawn',
    'expired'
);
CREATE TYPE criterion_direction AS ENUM ('max', 'min');
CREATE TYPE chat_room_type AS ENUM (
    'supervision_direct',
    'supervisor_group',
    'admin_direct'
);
CREATE TYPE chat_email_mode AS ENUM (
    'off',
    'instant_and_digest',
    'digest_only'
);
CREATE TYPE system_notification_type AS ENUM (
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
    'supervisor_review_reminder'
);

CREATE TABLE org_units (
    id                  BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    parent_id           BIGINT REFERENCES org_units(id),
    unit_type           org_unit_type NOT NULL,
    name                TEXT NOT NULL,
    short_name          TEXT,
    is_active           BOOLEAN NOT NULL DEFAULT TRUE,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    deactivated_at      TIMESTAMPTZ,
    deactivation_reason TEXT,
    replaced_by_id      BIGINT REFERENCES org_units(id) ON DELETE RESTRICT,
    CONSTRAINT chk_org_units_not_self_replaced
        CHECK (replaced_by_id IS NULL OR replaced_by_id <> id),
    CONSTRAINT chk_org_units_replaced_inactive
        CHECK (replaced_by_id IS NULL OR is_active = FALSE),
    CONSTRAINT chk_org_units_deactivated_at_consistency
        CHECK (is_active = FALSE OR deactivated_at IS NULL),
    CONSTRAINT chk_org_units_deactivation_reason_consistency
        CHECK (is_active = FALSE OR deactivation_reason IS NULL)
);

CREATE INDEX idx_org_units_replaced_by
    ON org_units(replaced_by_id)
    WHERE replaced_by_id IS NOT NULL;

CREATE TABLE org_unit_hierarchy_rules (
    id           BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    child_type   org_unit_type NOT NULL,
    parent_type  org_unit_type,
    UNIQUE (child_type, parent_type)
);

CREATE TABLE org_unit_allowed_children (
    org_unit_id   BIGINT NOT NULL REFERENCES org_units(id) ON DELETE CASCADE,
    child_type    org_unit_type NOT NULL,
    PRIMARY KEY (org_unit_id, child_type)
);

CREATE TABLE specialties (
    id                  BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    code                TEXT NOT NULL UNIQUE,   -- '126' або 'F6'
    name                TEXT NOT NULL,          -- 'Інформаційні системи і технології'
    is_active           BOOLEAN NOT NULL DEFAULT TRUE,
    replaced_by_id      BIGINT REFERENCES specialties(id) ON DELETE RESTRICT,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    deactivated_at      TIMESTAMPTZ,
    deactivation_reason TEXT,
    CONSTRAINT chk_specialties_not_self_replaced
        CHECK (replaced_by_id IS NULL OR replaced_by_id <> id),
    CONSTRAINT chk_specialties_replaced_inactive
        CHECK (replaced_by_id IS NULL OR is_active = FALSE),
    CONSTRAINT chk_specialties_deactivated_at_consistency
        CHECK (is_active = FALSE OR deactivated_at IS NULL),
    CONSTRAINT chk_specialties_deactivation_reason_consistency
        CHECK (is_active = FALSE OR deactivation_reason IS NULL)
);

CREATE INDEX idx_specialties_replaced_by
    ON specialties(replaced_by_id)
    WHERE replaced_by_id IS NOT NULL;

CREATE TABLE educational_programs (
    id                  BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    specialty_id        BIGINT NOT NULL REFERENCES specialties(id),
    org_unit_id         BIGINT NOT NULL REFERENCES org_units(id),
    name                TEXT NOT NULL,
    degree_level        degree_level NOT NULL,
    is_active           BOOLEAN NOT NULL DEFAULT TRUE,
    replaced_by_id      BIGINT REFERENCES educational_programs(id) ON DELETE RESTRICT,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    deactivated_at      TIMESTAMPTZ,
    deactivation_reason TEXT,
    UNIQUE (specialty_id, org_unit_id, name, degree_level),
    CONSTRAINT chk_edu_programs_not_self_replaced
        CHECK (replaced_by_id IS NULL OR replaced_by_id <> id),
    CONSTRAINT chk_edu_programs_replaced_inactive
        CHECK (replaced_by_id IS NULL OR is_active = FALSE),
    CONSTRAINT chk_edu_programs_deactivated_at_consistency
        CHECK (is_active = FALSE OR deactivated_at IS NULL),
    CONSTRAINT chk_edu_programs_deactivation_reason_consistency
        CHECK (is_active = FALSE OR deactivation_reason IS NULL)
);

CREATE INDEX idx_edu_programs_replaced_by
    ON educational_programs(replaced_by_id)
    WHERE replaced_by_id IS NOT NULL;

CREATE TABLE groups (
    id                      BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    educational_program_id  BIGINT NOT NULL REFERENCES educational_programs(id),
    name                    TEXT NOT NULL,
    enrollment_year         SMALLINT,
    is_active               BOOLEAN NOT NULL DEFAULT TRUE,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT now(),
    deactivated_at          TIMESTAMPTZ,
    UNIQUE (educational_program_id, name),
    CONSTRAINT chk_groups_deactivated_at_consistency
        CHECK (is_active = FALSE OR deactivated_at IS NULL)
);

CREATE TABLE users
(
    id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    email         TEXT        NOT NULL UNIQUE,
    password_hash TEXT,
    role          user_role   NOT NULL,
    first_name    TEXT        NOT NULL,
    last_name     TEXT        NOT NULL,
    patronymic    TEXT,
    is_active     BOOLEAN     NOT NULL DEFAULT TRUE,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT chk_users_active_requires_password
        CHECK (is_active = FALSE OR password_hash IS NOT NULL)
);

CREATE TABLE students (
    user_id         BIGINT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    student_number  TEXT NOT NULL UNIQUE,
    group_id        BIGINT REFERENCES groups(id)
);

CREATE TABLE supervisors (
    user_id                BIGINT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    academic_degree        TEXT,
    academic_title         TEXT,
    org_unit_id            BIGINT REFERENCES org_units(id),
    position               TEXT,
    publications_count     INTEGER NOT NULL DEFAULT 0,
    prior_supervised_count INTEGER NOT NULL DEFAULT 0,
    research_interests     TEXT,
    CONSTRAINT chk_supervisors_publications_non_negative
        CHECK (publications_count >= 0),
    CONSTRAINT chk_supervisors_prior_supervised_non_negative
        CHECK (prior_supervised_count >= 0),
    CONSTRAINT chk_supervisors_research_interests_not_blank
        CHECK (research_interests IS NULL OR length(btrim(research_interests)) > 0)
);

CREATE TABLE admins (
    user_id         BIGINT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    org_unit_id     BIGINT REFERENCES org_units(id),
    position        TEXT
);
CREATE TABLE refresh_tokens (
    id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id       BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    session_id    UUID NOT NULL, -- Ідентифікатор ланцюжка ротації (усі токени однієї сесії мають однаковий)
    token_hash    TEXT NOT NULL UNIQUE,
    expires_at    TIMESTAMPTZ NOT NULL,
    is_revoked    BOOLEAN NOT NULL DEFAULT FALSE,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),

    user_agent    TEXT,
    ip_address    INET,
    replaced_by_id BIGINT REFERENCES refresh_tokens(id) ON DELETE SET NULL,
    CONSTRAINT chk_expires_after_created CHECK (expires_at > created_at)
);

CREATE INDEX idx_refresh_tokens_session ON refresh_tokens(session_id);
CREATE INDEX idx_refresh_tokens_active
ON refresh_tokens(user_id, expires_at)
WHERE is_revoked = FALSE;
CREATE INDEX idx_refresh_tokens_expires_at
ON refresh_tokens(expires_at);

CREATE TABLE user_invitations (
    id                 BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id            BIGINT REFERENCES users(id) ON DELETE SET NULL,
    email              TEXT NOT NULL,
    role               user_role NOT NULL,
    token_hash         TEXT NOT NULL UNIQUE,
    expires_at         TIMESTAMPTZ NOT NULL,
    invited_by_user_id BIGINT REFERENCES users(id) ON DELETE SET NULL,
    accepted_at        TIMESTAMPTZ,
    revoked_at         TIMESTAMPTZ,
    email_status       invitation_email_status NOT NULL DEFAULT 'pending',
    email_error        TEXT,
    email_sent_at      TIMESTAMPTZ,
    created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT chk_user_invitations_expires_after_created
        CHECK (expires_at > created_at),
    CONSTRAINT chk_user_invitations_not_both_accepted_and_revoked
        CHECK (NOT (accepted_at IS NOT NULL AND revoked_at IS NOT NULL)),
    CONSTRAINT chk_user_invitations_pending_requires_user
        CHECK (accepted_at IS NOT NULL OR revoked_at IS NOT NULL OR user_id IS NOT NULL)
);

CREATE UNIQUE INDEX uq_user_invitations_active_user
    ON user_invitations (user_id)
    WHERE user_id IS NOT NULL AND accepted_at IS NULL AND revoked_at IS NULL;

CREATE INDEX idx_user_invitations_user
    ON user_invitations (user_id)
    WHERE user_id IS NOT NULL;

CREATE INDEX idx_user_invitations_role_created
    ON user_invitations (role, created_at DESC);

CREATE TABLE thesis_campaigns (
    id                        BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    org_unit_id               BIGINT NOT NULL REFERENCES org_units(id) ON DELETE RESTRICT,
    name                      TEXT NOT NULL,
    degree_level              degree_level NOT NULL,
    academic_year             TEXT NOT NULL,
    status                    campaign_status NOT NULL DEFAULT 'draft',
    description               TEXT,
    default_supervisor_quota  SMALLINT,
    max_active_requests       SMALLINT NOT NULL DEFAULT 3,
    require_english_title     BOOLEAN NOT NULL DEFAULT TRUE,
    selection_starts_at       TIMESTAMPTZ,
    selection_ends_at         TIMESTAMPTZ,
    defense_starts_at         TIMESTAMPTZ,
    defense_ends_at           TIMESTAMPTZ,
    completed_at              TIMESTAMPTZ,
    created_by_user_id        BIGINT REFERENCES users(id) ON DELETE SET NULL,
    created_at                TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at                TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (org_unit_id, name, academic_year),
    CONSTRAINT chk_thesis_campaigns_name_not_blank
        CHECK (length(btrim(name)) > 0),
    CONSTRAINT chk_thesis_campaigns_academic_year_format
        CHECK (academic_year ~ '^[0-9]{4}/[0-9]{4}$'),
    CONSTRAINT chk_thesis_campaigns_default_quota_non_negative
        CHECK (default_supervisor_quota IS NULL OR default_supervisor_quota >= 0),
    CONSTRAINT chk_thesis_campaigns_max_active_requests_positive
        CHECK (max_active_requests BETWEEN 1 AND 20),
    CONSTRAINT chk_thesis_campaigns_selection_dates_order
        CHECK (
            selection_starts_at IS NULL
            OR selection_ends_at IS NULL
            OR selection_ends_at > selection_starts_at
        ),
    CONSTRAINT chk_thesis_campaigns_defense_dates_order
        CHECK (
            defense_starts_at IS NULL
            OR defense_ends_at IS NULL
            OR defense_ends_at > defense_starts_at
        ),
    CONSTRAINT chk_thesis_campaigns_completed_at_consistency
        CHECK (status = 'completed' OR completed_at IS NULL)
);

CREATE INDEX idx_thesis_campaigns_org_unit
    ON thesis_campaigns (org_unit_id);

CREATE INDEX idx_thesis_campaigns_status_year
    ON thesis_campaigns (status, academic_year DESC);

CREATE TABLE campaign_groups (
    campaign_id BIGINT NOT NULL REFERENCES thesis_campaigns(id) ON DELETE CASCADE,
    group_id    BIGINT NOT NULL REFERENCES groups(id) ON DELETE RESTRICT,
    added_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (campaign_id, group_id)
);

CREATE INDEX idx_campaign_groups_group
    ON campaign_groups (group_id);

CREATE TABLE campaign_student_overrides (
    campaign_id     BIGINT NOT NULL REFERENCES thesis_campaigns(id) ON DELETE CASCADE,
    student_user_id BIGINT NOT NULL REFERENCES students(user_id) ON DELETE RESTRICT,
    override_type   campaign_student_override_type NOT NULL,
    reason          TEXT,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (campaign_id, student_user_id)
);

CREATE INDEX idx_campaign_student_overrides_student
    ON campaign_student_overrides (student_user_id);

CREATE TABLE campaign_supervisors (
    campaign_id        BIGINT NOT NULL REFERENCES thesis_campaigns(id) ON DELETE CASCADE,
    supervisor_user_id BIGINT NOT NULL REFERENCES supervisors(user_id) ON DELETE RESTRICT,
    is_participating   BOOLEAN NOT NULL DEFAULT TRUE,
    max_students       SMALLINT,
    note               TEXT,
    created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (campaign_id, supervisor_user_id),
    CONSTRAINT chk_campaign_supervisors_max_students_non_negative
        CHECK (max_students IS NULL OR max_students >= 0)
);

CREATE INDEX idx_campaign_supervisors_supervisor
    ON campaign_supervisors (supervisor_user_id);

CREATE TABLE theses (
    id                    BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    campaign_id           BIGINT NOT NULL REFERENCES thesis_campaigns(id) ON DELETE RESTRICT,
    student_user_id       BIGINT NOT NULL REFERENCES students(user_id) ON DELETE RESTRICT,
    supervisor_user_id    BIGINT NOT NULL REFERENCES supervisors(user_id) ON DELETE RESTRICT,
    group_id              BIGINT REFERENCES groups(id) ON DELETE RESTRICT,
    status                thesis_status NOT NULL DEFAULT 'assigned',
    title_uk              TEXT,
    title_en              TEXT,
    topic_approval_status topic_approval_status NOT NULL DEFAULT 'none',
    proposed_title_uk     TEXT,
    proposed_title_en     TEXT,
    topic_student_comment TEXT,
    topic_review_comment  TEXT,
    topic_submitted_at    TIMESTAMPTZ,
    topic_approved_at     TIMESTAMPTZ,
    defense_grade         SMALLINT,
    deadlines_met_percent SMALLINT,
    assigned_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
    defended_at           TIMESTAMPTZ,
    created_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (campaign_id, student_user_id),
    CONSTRAINT chk_theses_title_uk_not_blank
        CHECK (title_uk IS NULL OR length(btrim(title_uk)) > 0),
    CONSTRAINT chk_theses_title_en_not_blank
        CHECK (title_en IS NULL OR length(btrim(title_en)) > 0),
    CONSTRAINT chk_theses_proposed_title_uk_not_blank
        CHECK (proposed_title_uk IS NULL OR length(btrim(proposed_title_uk)) > 0),
    CONSTRAINT chk_theses_proposed_title_en_not_blank
        CHECK (proposed_title_en IS NULL OR length(btrim(proposed_title_en)) > 0),
    CONSTRAINT chk_theses_topic_student_comment_not_blank
        CHECK (topic_student_comment IS NULL OR length(btrim(topic_student_comment)) > 0),
    CONSTRAINT chk_theses_topic_review_comment_not_blank
        CHECK (topic_review_comment IS NULL OR length(btrim(topic_review_comment)) > 0),
    CONSTRAINT chk_theses_defended_at_consistency
        CHECK (status = 'defended' OR defended_at IS NULL),
    CONSTRAINT chk_theses_defense_grade_range
        CHECK (defense_grade IS NULL OR defense_grade BETWEEN 0 AND 100),
    CONSTRAINT chk_theses_defense_grade_requires_defended
        CHECK (status = 'defended' OR defense_grade IS NULL),
    CONSTRAINT chk_theses_deadlines_met_percent_range
        CHECK (deadlines_met_percent IS NULL OR deadlines_met_percent BETWEEN 0 AND 100)
);

CREATE INDEX idx_theses_campaign_supervisor
    ON theses (campaign_id, supervisor_user_id);

CREATE INDEX idx_theses_student
    ON theses (student_user_id);

CREATE INDEX idx_theses_supervisor
    ON theses (supervisor_user_id);

CREATE TABLE supervision_requests (
    id                 BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    campaign_id        BIGINT NOT NULL REFERENCES thesis_campaigns(id) ON DELETE RESTRICT,
    student_user_id    BIGINT NOT NULL REFERENCES students(user_id) ON DELETE RESTRICT,
    supervisor_user_id BIGINT NOT NULL REFERENCES supervisors(user_id) ON DELETE RESTRICT,
    status             supervision_request_status NOT NULL DEFAULT 'queued',
    priority           SMALLINT NOT NULL DEFAULT 1,
    proposed_title_uk  TEXT,
    motivation_message TEXT,
    supervisor_comment TEXT,
    status_reason      TEXT,
    activated_at       TIMESTAMPTZ,
    decided_at         TIMESTAMPTZ,
    created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT chk_supervision_requests_priority_positive
        CHECK (priority >= 1),
    CONSTRAINT chk_supervision_requests_proposed_title_not_blank
        CHECK (proposed_title_uk IS NULL OR length(btrim(proposed_title_uk)) > 0),
    CONSTRAINT chk_supervision_requests_motivation_not_blank
        CHECK (motivation_message IS NULL OR length(btrim(motivation_message)) > 0),
    CONSTRAINT chk_supervision_requests_supervisor_comment_not_blank
        CHECK (supervisor_comment IS NULL OR length(btrim(supervisor_comment)) > 0),
    CONSTRAINT chk_supervision_requests_status_reason_not_blank
        CHECK (status_reason IS NULL OR length(btrim(status_reason)) > 0),
    CONSTRAINT chk_supervision_requests_decided_at_consistency
        CHECK (
            (status IN ('queued', 'pending') AND decided_at IS NULL)
            OR (status NOT IN ('queued', 'pending') AND decided_at IS NOT NULL)
        ),
    CONSTRAINT chk_supervision_requests_activated_at_consistency
        CHECK (
            (status = 'queued' AND activated_at IS NULL)
            OR (status IN ('pending', 'accepted', 'rejected') AND activated_at IS NOT NULL)
            OR (status IN ('withdrawn', 'expired'))
        )
);

CREATE UNIQUE INDEX uq_supervision_requests_one_pending_per_student
    ON supervision_requests (campaign_id, student_user_id)
    WHERE status = 'pending';

CREATE UNIQUE INDEX uq_supervision_requests_active_pair
    ON supervision_requests (campaign_id, student_user_id, supervisor_user_id)
    WHERE status IN ('queued', 'pending');

CREATE INDEX idx_supervision_requests_student_active_queue
    ON supervision_requests (campaign_id, student_user_id, priority, id)
    WHERE status IN ('queued', 'pending');

CREATE INDEX idx_supervision_requests_campaign_student
    ON supervision_requests (campaign_id, student_user_id);

CREATE INDEX idx_supervision_requests_campaign_supervisor_status
    ON supervision_requests (campaign_id, supervisor_user_id, status);

CREATE INDEX idx_supervision_requests_student
    ON supervision_requests (student_user_id);

CREATE INDEX idx_supervision_requests_supervisor
    ON supervision_requests (supervisor_user_id);

CREATE TABLE review_criteria (
    id                  BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    code                TEXT NOT NULL UNIQUE,
    name                TEXT NOT NULL,
    description         TEXT,
    direction           criterion_direction NOT NULL DEFAULT 'max',
    sort_order          SMALLINT NOT NULL DEFAULT 100,
    is_active           BOOLEAN NOT NULL DEFAULT TRUE,
    deactivated_at      TIMESTAMPTZ,
    deactivation_reason TEXT,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT chk_review_criteria_code_format
        CHECK (code ~ '^[A-Za-z0-9_-]{1,32}$'),
    CONSTRAINT chk_review_criteria_name_not_blank
        CHECK (length(btrim(name)) > 0),
    CONSTRAINT chk_review_criteria_sort_order_non_negative
        CHECK (sort_order >= 0),
    CONSTRAINT chk_review_criteria_deactivated_at_consistency
        CHECK (is_active = FALSE OR deactivated_at IS NULL),
    CONSTRAINT chk_review_criteria_deactivation_reason_consistency
        CHECK (is_active = FALSE OR deactivation_reason IS NULL)
);

CREATE INDEX idx_review_criteria_active_order
    ON review_criteria (is_active, sort_order, id);

CREATE TABLE thesis_review_submissions (
    thesis_id      BIGINT PRIMARY KEY REFERENCES theses(id) ON DELETE RESTRICT,
    submitted_date DATE NOT NULL DEFAULT CURRENT_DATE
);

CREATE TABLE supervisor_reviews (
    id                 BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    supervisor_user_id BIGINT NOT NULL REFERENCES supervisors(user_id) ON DELETE RESTRICT,
    submitted_date     DATE NOT NULL DEFAULT CURRENT_DATE,
    comment            TEXT,
    CONSTRAINT chk_supervisor_reviews_comment_not_blank
        CHECK (comment IS NULL OR length(btrim(comment)) > 0)
);

CREATE INDEX idx_supervisor_reviews_supervisor
    ON supervisor_reviews (supervisor_user_id);

CREATE TABLE supervisor_review_scores (
    review_id    BIGINT NOT NULL REFERENCES supervisor_reviews(id) ON DELETE CASCADE,
    criterion_id BIGINT NOT NULL REFERENCES review_criteria(id) ON DELETE RESTRICT,
    score        SMALLINT NOT NULL,
    PRIMARY KEY (review_id, criterion_id),
    CONSTRAINT chk_supervisor_review_scores_range
        CHECK (score BETWEEN 1 AND 5)
);

CREATE INDEX idx_supervisor_review_scores_criterion
    ON supervisor_review_scores (criterion_id);

CREATE TABLE campaign_selection_sessions (
    campaign_id     BIGINT NOT NULL REFERENCES thesis_campaigns(id) ON DELETE CASCADE,
    student_user_id BIGINT NOT NULL REFERENCES students(user_id) ON DELETE RESTRICT,
    state           JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (campaign_id, student_user_id)
);

CREATE INDEX idx_campaign_selection_sessions_student
    ON campaign_selection_sessions (student_user_id);

CREATE TABLE chat_rooms (
    id                  BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    room_type           chat_room_type NOT NULL,
    title               TEXT,
    campaign_id         BIGINT REFERENCES thesis_campaigns(id) ON DELETE RESTRICT,
    supervisor_user_id  BIGINT REFERENCES supervisors(user_id) ON DELETE RESTRICT,
    student_user_id     BIGINT REFERENCES students(user_id) ON DELETE RESTRICT,
    direct_user_low_id  BIGINT REFERENCES users(id) ON DELETE RESTRICT,
    direct_user_high_id BIGINT REFERENCES users(id) ON DELETE RESTRICT,
    created_by_user_id  BIGINT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    last_message_at     TIMESTAMPTZ,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT chk_chat_rooms_title_not_blank
        CHECK (title IS NULL OR length(btrim(title)) > 0),
    CONSTRAINT chk_chat_rooms_shape
        CHECK (
            (
                room_type = 'supervision_direct'
                AND campaign_id IS NOT NULL
                AND supervisor_user_id IS NOT NULL
                AND student_user_id IS NOT NULL
                AND direct_user_low_id IS NULL
                AND direct_user_high_id IS NULL
            )
            OR (
                room_type = 'supervisor_group'
                AND campaign_id IS NOT NULL
                AND supervisor_user_id IS NOT NULL
                AND student_user_id IS NULL
                AND direct_user_low_id IS NULL
                AND direct_user_high_id IS NULL
                AND title IS NOT NULL
            )
            OR (
                room_type = 'admin_direct'
                AND campaign_id IS NULL
                AND supervisor_user_id IS NULL
                AND student_user_id IS NULL
                AND direct_user_low_id IS NOT NULL
                AND direct_user_high_id IS NOT NULL
                AND direct_user_low_id < direct_user_high_id
            )
        )
);

CREATE UNIQUE INDEX uq_chat_rooms_supervision_direct
    ON chat_rooms (campaign_id, supervisor_user_id, student_user_id)
    WHERE room_type = 'supervision_direct';

CREATE UNIQUE INDEX uq_chat_rooms_supervisor_group
    ON chat_rooms (campaign_id, supervisor_user_id)
    WHERE room_type = 'supervisor_group';

CREATE UNIQUE INDEX uq_chat_rooms_admin_direct
    ON chat_rooms (direct_user_low_id, direct_user_high_id)
    WHERE room_type = 'admin_direct';

CREATE INDEX idx_chat_rooms_campaign
    ON chat_rooms (campaign_id)
    WHERE campaign_id IS NOT NULL;

CREATE INDEX idx_chat_rooms_last_message
    ON chat_rooms (last_message_at DESC NULLS LAST, id DESC);

CREATE TABLE chat_participants (
    room_id                        BIGINT NOT NULL REFERENCES chat_rooms(id) ON DELETE CASCADE,
    user_id                        BIGINT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    joined_at                      TIMESTAMPTZ NOT NULL DEFAULT now(),
    last_read_message_id           BIGINT NOT NULL DEFAULT 0,
    last_read_at                   TIMESTAMPTZ,
    is_muted                       BOOLEAN NOT NULL DEFAULT FALSE,
    last_email_notified_message_id BIGINT NOT NULL DEFAULT 0,
    last_email_notified_at         TIMESTAMPTZ,
    PRIMARY KEY (room_id, user_id),
    CONSTRAINT chk_chat_participants_last_read_non_negative
        CHECK (last_read_message_id >= 0),
    CONSTRAINT chk_chat_participants_last_notified_non_negative
        CHECK (last_email_notified_message_id >= 0)
);

CREATE INDEX idx_chat_participants_user
    ON chat_participants (user_id, room_id);

CREATE TABLE chat_messages (
    id                BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    room_id           BIGINT NOT NULL REFERENCES chat_rooms(id) ON DELETE CASCADE,
    sender_user_id    BIGINT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    content           TEXT NOT NULL,
    client_message_id UUID,
    created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
    edited_at         TIMESTAMPTZ,
    deleted_at        TIMESTAMPTZ,
    CONSTRAINT chk_chat_messages_content_not_blank
        CHECK (length(btrim(content)) > 0 AND char_length(content) <= 4000)
);

CREATE INDEX idx_chat_messages_room_id_desc
    ON chat_messages (room_id, id DESC);

CREATE INDEX idx_chat_messages_sender
    ON chat_messages (sender_user_id);

CREATE UNIQUE INDEX uq_chat_messages_client_id
    ON chat_messages (room_id, sender_user_id, client_message_id)
    WHERE client_message_id IS NOT NULL;

CREATE TABLE user_notification_preferences (
    user_id                     BIGINT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    in_app_toasts_enabled       BOOLEAN NOT NULL DEFAULT TRUE,
    sound_enabled               BOOLEAN NOT NULL DEFAULT FALSE,
    web_push_enabled            BOOLEAN NOT NULL DEFAULT TRUE,
    email_mode                  chat_email_mode NOT NULL DEFAULT 'instant_and_digest',
    email_instant_delay_minutes SMALLINT NOT NULL DEFAULT 2,
    email_digest_interval_hours SMALLINT NOT NULL DEFAULT 12,
    system_events_email_enabled BOOLEAN NOT NULL DEFAULT TRUE,
    quiet_hours_enabled         BOOLEAN NOT NULL DEFAULT FALSE,
    quiet_hours_start           SMALLINT NOT NULL DEFAULT 22,
    quiet_hours_end             SMALLINT NOT NULL DEFAULT 8,
    last_digest_email_at        TIMESTAMPTZ,
    created_at                  TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at                  TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT chk_user_notif_prefs_instant_delay
        CHECK (email_instant_delay_minutes BETWEEN 0 AND 60),
    CONSTRAINT chk_user_notif_prefs_digest_interval
        CHECK (email_digest_interval_hours IN (3, 6, 12, 24)),
    CONSTRAINT chk_user_notif_prefs_quiet_start
        CHECK (quiet_hours_start BETWEEN 0 AND 23),
    CONSTRAINT chk_user_notif_prefs_quiet_end
        CHECK (quiet_hours_end BETWEEN 0 AND 23)
);

CREATE TABLE push_subscriptions (
    id         BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id    BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    endpoint   TEXT NOT NULL UNIQUE,
    p256dh     TEXT NOT NULL,
    auth       TEXT NOT NULL,
    user_agent TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT chk_push_subscriptions_endpoint_not_blank
        CHECK (length(btrim(endpoint)) > 0),
    CONSTRAINT chk_push_subscriptions_keys_not_blank
        CHECK (length(btrim(p256dh)) > 0 AND length(btrim(auth)) > 0)
);

CREATE INDEX idx_push_subscriptions_user
    ON push_subscriptions (user_id);

CREATE TABLE system_notifications (
    id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id     BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    type        system_notification_type NOT NULL,
    title       TEXT NOT NULL,
    body        TEXT NOT NULL,
    action_url  TEXT,
    campaign_id BIGINT REFERENCES thesis_campaigns(id) ON DELETE SET NULL,
    is_read     BOOLEAN NOT NULL DEFAULT FALSE,
    read_at     TIMESTAMPTZ,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT chk_system_notifications_title_not_blank
        CHECK (length(btrim(title)) > 0 AND char_length(title) <= 200),
    CONSTRAINT chk_system_notifications_body_not_blank
        CHECK (length(btrim(body)) > 0 AND char_length(body) <= 1000),
    CONSTRAINT chk_system_notifications_action_url_not_blank
        CHECK (action_url IS NULL OR length(btrim(action_url)) > 0),
    CONSTRAINT chk_system_notifications_read_consistency
        CHECK (is_read = TRUE OR read_at IS NULL)
);

CREATE INDEX idx_system_notifications_user_id_desc
    ON system_notifications (user_id, id DESC);

CREATE INDEX idx_system_notifications_user_unread
    ON system_notifications (user_id)
    WHERE is_read = FALSE;

CREATE INDEX idx_system_notifications_campaign
    ON system_notifications (campaign_id)
    WHERE campaign_id IS NOT NULL;

CREATE INDEX idx_system_notifications_created_at
    ON system_notifications (created_at);

CREATE TABLE deadlines (
    id                 BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    scope              deadline_scope NOT NULL,
    kind               deadline_kind NOT NULL DEFAULT 'milestone',
    campaign_id        BIGINT REFERENCES thesis_campaigns(id) ON DELETE CASCADE,
    group_id           BIGINT REFERENCES groups(id) ON DELETE RESTRICT,
    supervisor_user_id BIGINT REFERENCES supervisors(user_id) ON DELETE RESTRICT,
    thesis_id          BIGINT REFERENCES theses(id) ON DELETE CASCADE,
    owner_user_id      BIGINT REFERENCES users(id) ON DELETE RESTRICT,
    created_by_user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    title              TEXT NOT NULL,
    description        TEXT,
    start_at           TIMESTAMPTZ,
    due_at             TIMESTAMPTZ NOT NULL,
    counts_for_stats   BOOLEAN NOT NULL DEFAULT TRUE,
    created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT chk_deadlines_title_not_blank
        CHECK (length(btrim(title)) > 0 AND char_length(title) <= 200),
    CONSTRAINT chk_deadlines_description_not_blank
        CHECK (description IS NULL OR (length(btrim(description)) > 0 AND char_length(description) <= 2000)),
    CONSTRAINT chk_deadlines_dates_order
        CHECK (start_at IS NULL OR due_at >= start_at),
    CONSTRAINT chk_deadlines_info_no_stats
        CHECK (kind <> 'info' OR counts_for_stats = FALSE),
    CONSTRAINT chk_deadlines_shape
        CHECK (
            (
                scope = 'campaign'
                AND campaign_id IS NOT NULL
                AND group_id IS NULL
                AND supervisor_user_id IS NULL
                AND thesis_id IS NULL
                AND owner_user_id IS NULL
            )
            OR (
                scope = 'group'
                AND campaign_id IS NOT NULL
                AND group_id IS NOT NULL
                AND supervisor_user_id IS NULL
                AND thesis_id IS NULL
                AND owner_user_id IS NULL
            )
            OR (
                scope = 'supervisor_group'
                AND campaign_id IS NOT NULL
                AND supervisor_user_id IS NOT NULL
                AND group_id IS NULL
                AND thesis_id IS NULL
                AND owner_user_id IS NULL
            )
            OR (
                scope = 'thesis'
                AND campaign_id IS NOT NULL
                AND thesis_id IS NOT NULL
                AND group_id IS NULL
                AND supervisor_user_id IS NULL
                AND owner_user_id IS NULL
            )
            OR (
                scope = 'personal'
                AND owner_user_id IS NOT NULL
                AND group_id IS NULL
                AND supervisor_user_id IS NULL
                AND thesis_id IS NULL
                AND counts_for_stats = FALSE
                AND kind = 'milestone'
            )
        )
);

CREATE INDEX idx_deadlines_campaign_due
    ON deadlines (campaign_id, due_at)
    WHERE campaign_id IS NOT NULL;

CREATE INDEX idx_deadlines_group
    ON deadlines (group_id)
    WHERE group_id IS NOT NULL;

CREATE INDEX idx_deadlines_supervisor
    ON deadlines (supervisor_user_id, due_at)
    WHERE supervisor_user_id IS NOT NULL;

CREATE INDEX idx_deadlines_thesis
    ON deadlines (thesis_id)
    WHERE thesis_id IS NOT NULL;

CREATE INDEX idx_deadlines_owner
    ON deadlines (owner_user_id, due_at)
    WHERE owner_user_id IS NOT NULL;

CREATE INDEX idx_deadlines_due_at
    ON deadlines (due_at);

CREATE UNIQUE INDEX uq_deadlines_campaign_topic_approval
    ON deadlines (campaign_id)
    WHERE scope = 'campaign' AND kind = 'topic_approval';

CREATE UNIQUE INDEX uq_deadlines_group_topic_approval
    ON deadlines (campaign_id, group_id)
    WHERE scope = 'group' AND kind = 'topic_approval';

CREATE TABLE deadline_submissions (
    id                  BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    deadline_id         BIGINT NOT NULL REFERENCES deadlines(id) ON DELETE CASCADE,
    thesis_id           BIGINT REFERENCES theses(id) ON DELETE CASCADE,
    user_id             BIGINT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    status              deadline_submission_status NOT NULL,
    student_comment     TEXT,
    reviewer_comment    TEXT,
    submitted_at        TIMESTAMPTZ,
    completed_at        TIMESTAMPTZ,
    reviewed_by_user_id BIGINT REFERENCES users(id) ON DELETE RESTRICT,
    met_deadline        BOOLEAN,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (deadline_id, user_id),
    CONSTRAINT chk_deadline_submissions_student_comment_not_blank
        CHECK (student_comment IS NULL OR (length(btrim(student_comment)) > 0 AND char_length(student_comment) <= 1000)),
    CONSTRAINT chk_deadline_submissions_reviewer_comment_not_blank
        CHECK (reviewer_comment IS NULL OR (length(btrim(reviewer_comment)) > 0 AND char_length(reviewer_comment) <= 1000)),
    CONSTRAINT chk_deadline_submissions_completed_consistency
        CHECK (
            (status = 'completed' AND completed_at IS NOT NULL AND met_deadline IS NOT NULL)
            OR (status <> 'completed' AND completed_at IS NULL)
        )
);

CREATE INDEX idx_deadline_submissions_thesis
    ON deadline_submissions (thesis_id)
    WHERE thesis_id IS NOT NULL;

CREATE INDEX idx_deadline_submissions_user
    ON deadline_submissions (user_id);

CREATE INDEX idx_deadline_submissions_deadline_status
    ON deadline_submissions (deadline_id, status);

CREATE TABLE deadline_reminder_logs (
    id           BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    deadline_id  BIGINT REFERENCES deadlines(id) ON DELETE CASCADE,
    campaign_id  BIGINT REFERENCES thesis_campaigns(id) ON DELETE CASCADE,
    user_id      BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    reminder_key TEXT NOT NULL,
    sent_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT chk_deadline_reminder_logs_key_not_blank
        CHECK (length(btrim(reminder_key)) > 0),
    CONSTRAINT chk_deadline_reminder_logs_target
        CHECK (deadline_id IS NOT NULL OR campaign_id IS NOT NULL)
);

CREATE UNIQUE INDEX uq_deadline_reminder_logs_deadline
    ON deadline_reminder_logs (deadline_id, user_id, reminder_key)
    WHERE deadline_id IS NOT NULL;

CREATE UNIQUE INDEX uq_deadline_reminder_logs_campaign
    ON deadline_reminder_logs (campaign_id, user_id, reminder_key)
    WHERE deadline_id IS NULL AND campaign_id IS NOT NULL;

CREATE INDEX idx_deadline_reminder_logs_sent_at
    ON deadline_reminder_logs (sent_at);

INSERT INTO org_unit_hierarchy_rules (child_type, parent_type) VALUES
    ('university', NULL),
    ('institute', NULL),
    ('institute',  'university'),
    ('faculty',    'university'),
    ('faculty',    'institute'),
    ('department', 'institute'),
    ('department', 'faculty');

INSERT INTO review_criteria (code, name, description, direction, sort_order) VALUES
    ('C5', 'Якість комунікації', 'Зрозумілість, коректність та комфортність спілкування з науковим керівником під час роботи.', 'max', 50),
    ('C6', 'Своєчасність зворотного зв''язку', 'Швидкість реагування на повідомлення, перевірку розділів та запитання студента.', 'max', 60),
    ('C7', 'Рівень методичної підтримки', 'Допомога з постановкою задачі, структурою роботи, методологією та оформленням.', 'max', 70),
    ('C8', 'Чіткість вимог і очікувань', 'Прозорість критеріїв оцінювання, проміжних етапів та вимог до результатів роботи.', 'max', 80),
    ('C9', 'Конструктивність зауважень', 'Корисність, конкретність і предметність рекомендацій для покращення роботи.', 'max', 90),
    ('C10', 'Доступність для консультацій', 'Можливість узгодити зручний час і формат консультацій упродовж виконання роботи.', 'max', 100),
    ('C11', 'Підтримка наукової складової', 'Сприяння науковій новизні, публікаціям, тезам конференцій та дослідницькій частині.', 'max', 110)
ON CONFLICT (code) DO NOTHING;

CREATE OR REPLACE FUNCTION check_org_unit_hierarchy()
RETURNS TRIGGER AS $$
DECLARE
    v_parent_type org_unit_type;
    v_parent_is_active BOOLEAN;
BEGIN
    -- Заборона деактивувати одиницю, поки в неї є активні діти.
    IF TG_OP = 'UPDATE' AND OLD.is_active AND NOT NEW.is_active THEN
        IF EXISTS (
            SELECT 1 FROM org_units
            WHERE parent_id = NEW.id AND is_active = TRUE
        ) THEN
            RAISE EXCEPTION
                'Cannot deactivate unit % ("%"): it still has active child unit(s)',
                NEW.id, NEW.name;
        END IF;
    END IF;

    -- Неактивні org_units не зобов'язані відповідати правилам ієрархії.
    IF NOT NEW.is_active THEN
        RETURN NEW;
    END IF;

    IF NEW.parent_id IS NULL THEN
        v_parent_type := NULL;
    ELSE
        SELECT unit_type, is_active INTO v_parent_type, v_parent_is_active
        FROM org_units WHERE id = NEW.parent_id;

        -- Активний підрозділ не може підпорядковуватись неактивному.
        IF NOT v_parent_is_active THEN
            RAISE EXCEPTION 'Active unit % cannot have an inactive parent %', NEW.id, NEW.parent_id;
        END IF;
    END IF;

    -- Рівень 1: чи структурно можливо взагалі (включно з "коренем" — parent NULL)
    IF NOT EXISTS (
        SELECT 1 FROM org_unit_hierarchy_rules
        WHERE child_type = NEW.unit_type
          AND parent_type IS NOT DISTINCT FROM v_parent_type
    ) THEN
        RAISE EXCEPTION 'Structurally invalid: % cannot have parent of type %', NEW.unit_type, v_parent_type;
    END IF;

    -- Рівень 2: чи дозволено саме для цього екземпляра (застосовується лише якщо є батько)
    IF NEW.parent_id IS NOT NULL THEN
        IF EXISTS (SELECT 1 FROM org_unit_allowed_children WHERE org_unit_id = NEW.parent_id)
           AND NOT EXISTS (
               SELECT 1 FROM org_unit_allowed_children
               WHERE org_unit_id = NEW.parent_id AND child_type = NEW.unit_type
           )
        THEN
            RAISE EXCEPTION 'Unit % does not allow children of type %', NEW.parent_id, NEW.unit_type;
        END IF;
    END IF;

    -- Рівень 3: чи лишаються сумісні існуючі АКТИВНІ діти цього підрозділу
    -- з його (можливо щойно зміненим) unit_type. Захищає саме від сценарію
    -- "змінили unit_type батька так, що активні діти стали структурно
    -- невалідними" — без цієї перевірки проблема виявилась би лише пізніше,
    -- випадково, при наступному оновленні самої дитини.
    IF EXISTS (
        SELECT 1
        FROM org_units child
        WHERE child.parent_id = NEW.id
          AND child.is_active = TRUE
          AND NOT EXISTS (
              SELECT 1 FROM org_unit_hierarchy_rules r
              WHERE r.child_type = child.unit_type
                AND r.parent_type = NEW.unit_type
          )
    ) THEN
        RAISE EXCEPTION
            'Cannot change unit % to type %: it has active child unit(s) incompatible with this type',
            NEW.id, NEW.unit_type;
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_check_org_hierarchy
    BEFORE INSERT OR UPDATE ON org_units
    FOR EACH ROW EXECUTE FUNCTION check_org_unit_hierarchy();

CREATE OR REPLACE FUNCTION check_allowed_children_rule()
RETURNS TRIGGER AS $$
DECLARE
    v_unit_type org_unit_type;
BEGIN
    SELECT unit_type INTO v_unit_type
    FROM org_units
    WHERE id = NEW.org_unit_id;

    IF v_unit_type IS NULL THEN
        RAISE EXCEPTION 'Org unit % does not exist', NEW.org_unit_id;
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM org_unit_hierarchy_rules
        WHERE parent_type = v_unit_type
          AND child_type = NEW.child_type
    ) THEN
        RAISE EXCEPTION
            'Cannot allow child type % for unit type % — not permitted by hierarchy rules',
            NEW.child_type, v_unit_type;
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_check_allowed_children_rule
    BEFORE INSERT OR UPDATE ON org_unit_allowed_children
    FOR EACH ROW EXECUTE FUNCTION check_allowed_children_rule();

CREATE OR REPLACE FUNCTION check_org_unit_is_department()
RETURNS TRIGGER AS $$
DECLARE
    v_type org_unit_type;
BEGIN
    SELECT unit_type INTO v_type FROM org_units WHERE id = NEW.org_unit_id;

    IF v_type IS NULL THEN
        RAISE EXCEPTION 'Org unit % does not exist', NEW.org_unit_id;
    END IF;

    IF v_type <> 'department' THEN
        RAISE EXCEPTION 'org_unit_id % must reference a department (got type %)', NEW.org_unit_id, v_type;
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_edu_program_org_unit_department
    BEFORE INSERT OR UPDATE ON educational_programs
    FOR EACH ROW EXECUTE FUNCTION check_org_unit_is_department();

CREATE TRIGGER trg_supervisor_org_unit_department
    BEFORE INSERT OR UPDATE ON supervisors
    FOR EACH ROW EXECUTE FUNCTION check_org_unit_is_department();

CREATE OR REPLACE FUNCTION check_hierarchy_rules_consistency()
RETURNS TRIGGER AS $$
DECLARE
    v_details TEXT;
BEGIN
    SELECT string_agg(
        format('id=%s name="%s" type=%s parent_type=%s', ou.id, ou.name, ou.unit_type, parent.unit_type),
        E'\n'
    )
    INTO v_details
    FROM org_units ou
    LEFT JOIN org_units parent ON parent.id = ou.parent_id
    WHERE ou.is_active
      AND NOT EXISTS (
        SELECT 1 FROM org_unit_hierarchy_rules r
        WHERE r.child_type = ou.unit_type
          AND r.parent_type IS NOT DISTINCT FROM parent.unit_type
    );

    IF v_details IS NOT NULL THEN
        RAISE EXCEPTION
            E'Cannot apply changes to org_unit_hierarchy_rules: following ACTIVE org_unit(s) would become invalid:\n%',
            v_details;
    END IF;

    RETURN NULL;
END;
$$ LANGUAGE plpgsql;

CREATE CONSTRAINT TRIGGER trg_check_hierarchy_rules_consistency
    AFTER INSERT OR UPDATE OR DELETE ON org_unit_hierarchy_rules
    DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW EXECUTE FUNCTION check_hierarchy_rules_consistency();

CREATE OR REPLACE FUNCTION check_allowed_children_consistency()
RETURNS TRIGGER AS $$
DECLARE
    v_details TEXT;
BEGIN
    SELECT string_agg(
        format('id=%s name="%s" type=%s parent_id=%s',
               child.id, child.name, child.unit_type, child.parent_id),
        E'\n'
    )
    INTO v_details
    FROM org_units child
    WHERE child.parent_id IS NOT NULL
      AND child.is_active
      AND EXISTS (
          SELECT 1 FROM org_unit_allowed_children ac
          WHERE ac.org_unit_id = child.parent_id
      )
      AND NOT EXISTS (
          SELECT 1 FROM org_unit_allowed_children ac
          WHERE ac.org_unit_id = child.parent_id
            AND ac.child_type = child.unit_type
      );

    IF v_details IS NOT NULL THEN
        RAISE EXCEPTION
            E'Cannot apply changes to org_unit_allowed_children: following org_unit(s) would become invalid:\n%',
            v_details;
    END IF;

    RETURN NULL;
END;
$$ LANGUAGE plpgsql;

CREATE CONSTRAINT TRIGGER trg_check_allowed_children_consistency
    AFTER INSERT OR UPDATE OR DELETE ON org_unit_allowed_children
    DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW EXECUTE FUNCTION check_allowed_children_consistency();

CREATE OR REPLACE PROCEDURE delete_expired_refresh_tokens()
LANGUAGE plpgsql
AS $$
BEGIN
    DELETE FROM refresh_tokens
    WHERE expires_at < now();
END;
$$;

CREATE OR REPLACE PROCEDURE delete_old_system_notifications(
    p_read_ttl_days   INTEGER DEFAULT 90,
    p_unread_ttl_days INTEGER DEFAULT 180
)
LANGUAGE plpgsql
AS $$
DECLARE
    v_min_ttl_days INTEGER;
BEGIN
    IF p_read_ttl_days IS NULL OR p_read_ttl_days < 1
       OR p_unread_ttl_days IS NULL OR p_unread_ttl_days < 1 THEN
        RAISE EXCEPTION 'Retention TTL days must be positive integers (got read=%, unread=%)',
            p_read_ttl_days, p_unread_ttl_days;
    END IF;

    v_min_ttl_days := LEAST(p_read_ttl_days, p_unread_ttl_days);

    DELETE FROM system_notifications
    WHERE created_at < now() - make_interval(days => v_min_ttl_days)
      AND (
          (is_read = TRUE AND COALESCE(read_at, created_at) < now() - make_interval(days => p_read_ttl_days))
          OR
          (is_read = FALSE AND created_at < now() - make_interval(days => p_unread_ttl_days))
      );
END;
$$;

CREATE OR REPLACE FUNCTION check_user_role_match()
RETURNS TRIGGER AS $$
DECLARE
    v_actual_role user_role;
    v_expected_role user_role := TG_ARGV[0]::user_role;
BEGIN
    SELECT role INTO v_actual_role FROM users WHERE id = NEW.user_id;

    IF v_actual_role <> v_expected_role THEN
        RAISE EXCEPTION 'User % has role "%", cannot create profile in "%" table (expected role "%")',
            NEW.user_id, v_actual_role, TG_TABLE_NAME, v_expected_role;
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_students_role_check
    BEFORE INSERT OR UPDATE ON students
    FOR EACH ROW EXECUTE FUNCTION check_user_role_match('student');

CREATE TRIGGER trg_supervisors_role_check
    BEFORE INSERT OR UPDATE ON supervisors
    FOR EACH ROW EXECUTE FUNCTION check_user_role_match('supervisor');

CREATE TRIGGER trg_admins_role_check
    BEFORE INSERT OR UPDATE ON admins
    FOR EACH ROW EXECUTE FUNCTION check_user_role_match('admin');

CREATE OR REPLACE FUNCTION touch_updated_at()
RETURNS TRIGGER AS $$
BEGIN
    NEW.created_at := OLD.created_at;
    NEW.updated_at := now();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_users_touch_updated_at
    BEFORE UPDATE ON users
    FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

CREATE TRIGGER trg_org_units_touch_updated_at
    BEFORE UPDATE ON org_units
    FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

CREATE TRIGGER trg_specialties_touch_updated_at
    BEFORE UPDATE ON specialties
    FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

CREATE TRIGGER trg_edu_programs_touch_updated_at
    BEFORE UPDATE ON educational_programs
    FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

CREATE TRIGGER trg_groups_touch_updated_at
    BEFORE UPDATE ON groups
    FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

CREATE OR REPLACE FUNCTION sync_deactivated_state_with_reason()
RETURNS TRIGGER AS $$
BEGIN
    IF NEW.is_active THEN
        NEW.deactivated_at := NULL;
        NEW.deactivation_reason := NULL;
    ELSE
        IF NEW.deactivated_at IS NULL THEN
            IF TG_OP = 'UPDATE' AND NOT OLD.is_active AND OLD.deactivated_at IS NOT NULL THEN
                NEW.deactivated_at := OLD.deactivated_at;
            ELSE
                NEW.deactivated_at := now();
            END IF;
        END IF;
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION sync_deactivated_at()
RETURNS TRIGGER AS $$
BEGIN
    IF NEW.is_active THEN
        NEW.deactivated_at := NULL;
    ELSE
        IF NEW.deactivated_at IS NULL THEN
            IF TG_OP = 'UPDATE' AND NOT OLD.is_active AND OLD.deactivated_at IS NOT NULL THEN
                NEW.deactivated_at := OLD.deactivated_at;
            ELSE
                NEW.deactivated_at := now();
            END IF;
        END IF;
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_org_units_sync_deactivated
    BEFORE INSERT OR UPDATE ON org_units
    FOR EACH ROW EXECUTE FUNCTION sync_deactivated_state_with_reason();

CREATE TRIGGER trg_specialties_sync_deactivated
    BEFORE INSERT OR UPDATE ON specialties
    FOR EACH ROW EXECUTE FUNCTION sync_deactivated_state_with_reason();

CREATE TRIGGER trg_edu_programs_sync_deactivated
    BEFORE INSERT OR UPDATE ON educational_programs
    FOR EACH ROW EXECUTE FUNCTION sync_deactivated_state_with_reason();

CREATE TRIGGER trg_groups_sync_deactivated
    BEFORE INSERT OR UPDATE ON groups
    FOR EACH ROW EXECUTE FUNCTION sync_deactivated_at();

CREATE OR REPLACE FUNCTION check_org_unit_replacement()
RETURNS TRIGGER AS $$
DECLARE
    v_target_active BOOLEAN;
    v_has_cycle BOOLEAN;
BEGIN
    IF NEW.replaced_by_id IS NULL THEN
        RETURN NEW;
    END IF;

    IF TG_OP = 'INSERT' OR NEW.replaced_by_id IS DISTINCT FROM OLD.replaced_by_id THEN
        SELECT is_active INTO v_target_active
        FROM org_units
        WHERE id = NEW.replaced_by_id;

        IF v_target_active IS NULL THEN
            RAISE EXCEPTION 'Replacement org unit % does not exist', NEW.replaced_by_id;
        END IF;

        IF NOT v_target_active THEN
            RAISE EXCEPTION 'Org unit % cannot be replaced by inactive org unit %', NEW.id, NEW.replaced_by_id;
        END IF;

        WITH RECURSIVE chain AS (
            SELECT id, replaced_by_id, 1 AS depth
            FROM org_units
            WHERE id = NEW.replaced_by_id
            UNION ALL
            SELECT ou.id, ou.replaced_by_id, c.depth + 1
            FROM org_units ou
            INNER JOIN chain c ON ou.id = c.replaced_by_id
            WHERE c.depth < 64
        )
        SELECT EXISTS (SELECT 1 FROM chain WHERE id = NEW.id) INTO v_has_cycle;

        IF v_has_cycle THEN
            RAISE EXCEPTION 'Cycle detected in org_units.replaced_by_id for org unit %', NEW.id;
        END IF;
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_check_org_unit_replacement
    BEFORE INSERT OR UPDATE ON org_units
    FOR EACH ROW EXECUTE FUNCTION check_org_unit_replacement();

CREATE OR REPLACE FUNCTION check_specialty_replacement()
RETURNS TRIGGER AS $$
DECLARE
    v_target_active BOOLEAN;
    v_has_cycle BOOLEAN;
BEGIN
    IF NEW.replaced_by_id IS NULL THEN
        RETURN NEW;
    END IF;

    IF TG_OP = 'INSERT' OR NEW.replaced_by_id IS DISTINCT FROM OLD.replaced_by_id THEN
        SELECT is_active INTO v_target_active
        FROM specialties
        WHERE id = NEW.replaced_by_id;

        IF v_target_active IS NULL THEN
            RAISE EXCEPTION 'Replacement specialty % does not exist', NEW.replaced_by_id;
        END IF;

        IF NOT v_target_active THEN
            RAISE EXCEPTION 'Specialty % cannot be replaced by inactive specialty %', NEW.id, NEW.replaced_by_id;
        END IF;

        WITH RECURSIVE chain AS (
            SELECT id, replaced_by_id, 1 AS depth
            FROM specialties
            WHERE id = NEW.replaced_by_id
            UNION ALL
            SELECT s.id, s.replaced_by_id, c.depth + 1
            FROM specialties s
            INNER JOIN chain c ON s.id = c.replaced_by_id
            WHERE c.depth < 64
        )
        SELECT EXISTS (SELECT 1 FROM chain WHERE id = NEW.id) INTO v_has_cycle;

        IF v_has_cycle THEN
            RAISE EXCEPTION 'Cycle detected in specialties.replaced_by_id for specialty %', NEW.id;
        END IF;
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_check_specialty_replacement
    BEFORE INSERT OR UPDATE ON specialties
    FOR EACH ROW EXECUTE FUNCTION check_specialty_replacement();

CREATE OR REPLACE FUNCTION check_edu_program_replacement()
RETURNS TRIGGER AS $$
DECLARE
    v_target_active BOOLEAN;
    v_has_cycle BOOLEAN;
BEGIN
    IF NEW.replaced_by_id IS NULL THEN
        RETURN NEW;
    END IF;

    IF TG_OP = 'INSERT' OR NEW.replaced_by_id IS DISTINCT FROM OLD.replaced_by_id THEN
        SELECT is_active INTO v_target_active
        FROM educational_programs
        WHERE id = NEW.replaced_by_id;

        IF v_target_active IS NULL THEN
            RAISE EXCEPTION 'Replacement educational program % does not exist', NEW.replaced_by_id;
        END IF;

        IF NOT v_target_active THEN
            RAISE EXCEPTION 'Educational program % cannot be replaced by inactive educational program %', NEW.id, NEW.replaced_by_id;
        END IF;

        WITH RECURSIVE chain AS (
            SELECT id, replaced_by_id, 1 AS depth
            FROM educational_programs
            WHERE id = NEW.replaced_by_id
            UNION ALL
            SELECT ep.id, ep.replaced_by_id, c.depth + 1
            FROM educational_programs ep
            INNER JOIN chain c ON ep.id = c.replaced_by_id
            WHERE c.depth < 64
        )
        SELECT EXISTS (SELECT 1 FROM chain WHERE id = NEW.id) INTO v_has_cycle;

        IF v_has_cycle THEN
            RAISE EXCEPTION 'Cycle detected in educational_programs.replaced_by_id for program %', NEW.id;
        END IF;
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_check_edu_program_replacement
    BEFORE INSERT OR UPDATE ON educational_programs
    FOR EACH ROW EXECUTE FUNCTION check_edu_program_replacement();

CREATE OR REPLACE FUNCTION check_edu_program_active_specialty()
RETURNS TRIGGER AS $$
DECLARE
    v_specialty_active BOOLEAN;
BEGIN
    IF TG_OP = 'INSERT'
       OR (NEW.is_active AND NOT OLD.is_active)
       OR (NEW.is_active AND NEW.specialty_id IS DISTINCT FROM OLD.specialty_id)
    THEN
        SELECT is_active INTO v_specialty_active
        FROM specialties
        WHERE id = NEW.specialty_id;

        IF v_specialty_active IS NULL THEN
            RAISE EXCEPTION 'Specialty % does not exist', NEW.specialty_id;
        END IF;

        IF NOT v_specialty_active THEN
            RAISE EXCEPTION 'Cannot link educational program to inactive specialty %', NEW.specialty_id;
        END IF;
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_edu_program_active_specialty
    BEFORE INSERT OR UPDATE ON educational_programs
    FOR EACH ROW EXECUTE FUNCTION check_edu_program_active_specialty();

CREATE TRIGGER trg_user_invitations_touch_updated_at
    BEFORE UPDATE ON user_invitations
    FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

CREATE OR REPLACE FUNCTION check_user_invitation_target()
RETURNS TRIGGER AS $$
DECLARE
    v_role          user_role;
    v_is_active     BOOLEAN;
    v_password_hash TEXT;
BEGIN
    IF NEW.user_id IS NULL THEN
        RETURN NEW;
    END IF;

    IF TG_OP = 'INSERT'
       OR NEW.user_id IS DISTINCT FROM OLD.user_id
       OR NEW.role IS DISTINCT FROM OLD.role
    THEN
        SELECT role, is_active, password_hash
        INTO v_role, v_is_active, v_password_hash
        FROM users
        WHERE id = NEW.user_id;

        IF v_role IS NULL THEN
            RAISE EXCEPTION 'Target user % does not exist', NEW.user_id;
        END IF;

        IF v_role <> NEW.role THEN
            RAISE EXCEPTION 'Invitation role "%" does not match user % role "%"',
                NEW.role, NEW.user_id, v_role;
        END IF;

        IF NEW.accepted_at IS NULL AND NEW.revoked_at IS NULL THEN
            IF v_is_active OR v_password_hash IS NOT NULL THEN
                RAISE EXCEPTION 'Cannot create active invitation for already activated user %',
                    NEW.user_id;
            END IF;
        END IF;
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_user_invitations_validate_target
    BEFORE INSERT OR UPDATE ON user_invitations
    FOR EACH ROW EXECUTE FUNCTION check_user_invitation_target();

CREATE TRIGGER trg_thesis_campaigns_touch_updated_at
    BEFORE UPDATE ON thesis_campaigns
    FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

CREATE TRIGGER trg_campaign_student_overrides_touch_updated_at
    BEFORE UPDATE ON campaign_student_overrides
    FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

CREATE TRIGGER trg_campaign_supervisors_touch_updated_at
    BEFORE UPDATE ON campaign_supervisors
    FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

CREATE TRIGGER trg_theses_touch_updated_at
    BEFORE UPDATE ON theses
    FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

CREATE OR REPLACE FUNCTION sync_campaign_completed_at()
RETURNS TRIGGER AS $$
BEGIN
    IF NEW.status = 'completed' THEN
        IF NEW.completed_at IS NULL THEN
            IF TG_OP = 'UPDATE' AND OLD.status = 'completed' AND OLD.completed_at IS NOT NULL THEN
                NEW.completed_at := OLD.completed_at;
            ELSE
                NEW.completed_at := now();
            END IF;
        END IF;
    ELSE
        NEW.completed_at := NULL;
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_thesis_campaigns_sync_completed_at
    BEFORE INSERT OR UPDATE ON thesis_campaigns
    FOR EACH ROW EXECUTE FUNCTION sync_campaign_completed_at();

CREATE OR REPLACE FUNCTION check_campaign_active_org_unit()
RETURNS TRIGGER AS $$
DECLARE
    v_is_active BOOLEAN;
BEGIN
    IF TG_OP = 'INSERT' OR NEW.org_unit_id IS DISTINCT FROM OLD.org_unit_id THEN
        SELECT is_active INTO v_is_active
        FROM org_units
        WHERE id = NEW.org_unit_id;

        IF v_is_active IS NULL THEN
            RAISE EXCEPTION 'Org unit % does not exist', NEW.org_unit_id;
        END IF;

        IF NOT v_is_active THEN
            RAISE EXCEPTION 'Cannot link campaign to inactive org unit %', NEW.org_unit_id;
        END IF;
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_thesis_campaigns_active_org_unit
    BEFORE INSERT OR UPDATE ON thesis_campaigns
    FOR EACH ROW EXECUTE FUNCTION check_campaign_active_org_unit();

CREATE OR REPLACE FUNCTION check_campaign_group_eligibility()
RETURNS TRIGGER AS $$
DECLARE
    v_campaign_org_unit_id BIGINT;
    v_campaign_degree      degree_level;
    v_group_dept_id        BIGINT;
    v_group_degree         degree_level;
    v_in_subtree           BOOLEAN;
BEGIN
    SELECT org_unit_id, degree_level
    INTO v_campaign_org_unit_id, v_campaign_degree
    FROM thesis_campaigns
    WHERE id = NEW.campaign_id;

    IF v_campaign_org_unit_id IS NULL THEN
        RAISE EXCEPTION 'Campaign % does not exist', NEW.campaign_id;
    END IF;

    SELECT ep.org_unit_id, ep.degree_level
    INTO v_group_dept_id, v_group_degree
    FROM groups g
    INNER JOIN educational_programs ep ON ep.id = g.educational_program_id
    WHERE g.id = NEW.group_id;

    IF v_group_dept_id IS NULL THEN
        RAISE EXCEPTION 'Group % does not exist', NEW.group_id;
    END IF;

    IF v_group_degree <> v_campaign_degree THEN
        RAISE EXCEPTION
            'Group % degree level "%" does not match campaign % degree level "%"',
            NEW.group_id, v_group_degree, NEW.campaign_id, v_campaign_degree;
    END IF;

    WITH RECURSIVE ancestors AS (
        SELECT id, parent_id, 0 AS depth
        FROM org_units
        WHERE id = v_group_dept_id
        UNION ALL
        SELECT ou.id, ou.parent_id, a.depth + 1
        FROM org_units ou
        INNER JOIN ancestors a ON ou.id = a.parent_id
        WHERE a.depth < 64
    )
    SELECT EXISTS (
        SELECT 1 FROM ancestors WHERE id = v_campaign_org_unit_id
    ) INTO v_in_subtree;

    IF NOT v_in_subtree THEN
        RAISE EXCEPTION
            'Group % (department %) does not belong to campaign % org unit % subtree',
            NEW.group_id, v_group_dept_id, NEW.campaign_id, v_campaign_org_unit_id;
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_campaign_groups_validate
    BEFORE INSERT OR UPDATE ON campaign_groups
    FOR EACH ROW EXECUTE FUNCTION check_campaign_group_eligibility();

CREATE OR REPLACE FUNCTION sync_thesis_defended_at()
RETURNS TRIGGER AS $$
BEGIN
    IF NEW.status = 'defended' THEN
        IF NEW.defended_at IS NULL THEN
            IF TG_OP = 'UPDATE' AND OLD.status = 'defended' AND OLD.defended_at IS NOT NULL THEN
                NEW.defended_at := OLD.defended_at;
            ELSE
                NEW.defended_at := now();
            END IF;
        END IF;
    ELSE
        NEW.defended_at := NULL;
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_theses_sync_defended_at
    BEFORE INSERT OR UPDATE ON theses
    FOR EACH ROW EXECUTE FUNCTION sync_thesis_defended_at();

CREATE TRIGGER trg_supervision_requests_touch_updated_at
    BEFORE UPDATE ON supervision_requests
    FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

CREATE TRIGGER trg_review_criteria_touch_updated_at
    BEFORE UPDATE ON review_criteria
    FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

CREATE TRIGGER trg_review_criteria_sync_deactivated
    BEFORE INSERT OR UPDATE ON review_criteria
    FOR EACH ROW EXECUTE FUNCTION sync_deactivated_state_with_reason();

CREATE OR REPLACE FUNCTION check_thesis_review_submission_defended()
RETURNS TRIGGER AS $$
DECLARE
    v_status        thesis_status;
    v_defense_grade SMALLINT;
BEGIN
    SELECT status, defense_grade
    INTO v_status, v_defense_grade
    FROM theses
    WHERE id = NEW.thesis_id;

    IF v_status IS NULL THEN
        RAISE EXCEPTION 'Thesis % does not exist', NEW.thesis_id;
    END IF;

    IF v_status <> 'defended' THEN
        RAISE EXCEPTION 'Cannot submit supervisor review for thesis % with status "%" (expected "defended")',
            NEW.thesis_id, v_status;
    END IF;

    IF v_defense_grade IS NULL THEN
        RAISE EXCEPTION 'Cannot submit supervisor review for thesis % without defense grade',
            NEW.thesis_id;
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_thesis_review_submissions_defended
    BEFORE INSERT OR UPDATE ON thesis_review_submissions
    FOR EACH ROW EXECUTE FUNCTION check_thesis_review_submission_defended();

CREATE TRIGGER trg_campaign_selection_sessions_touch_updated_at
    BEFORE UPDATE ON campaign_selection_sessions
    FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

CREATE TRIGGER trg_chat_rooms_touch_updated_at
    BEFORE UPDATE ON chat_rooms
    FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

CREATE TRIGGER trg_user_notification_preferences_touch_updated_at
    BEFORE UPDATE ON user_notification_preferences
    FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

CREATE TRIGGER trg_push_subscriptions_touch_updated_at
    BEFORE UPDATE ON push_subscriptions
    FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

CREATE TRIGGER trg_deadlines_touch_updated_at
    BEFORE UPDATE ON deadlines
    FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

CREATE TRIGGER trg_deadline_submissions_touch_updated_at
    BEFORE UPDATE ON deadline_submissions
    FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

CREATE OR REPLACE FUNCTION sync_chat_room_last_message_at()
RETURNS TRIGGER AS $$
BEGIN
    UPDATE chat_rooms
    SET last_message_at = GREATEST(COALESCE(last_message_at, NEW.created_at), NEW.created_at)
    WHERE id = NEW.room_id;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_chat_messages_sync_room_last_message_at
    AFTER INSERT ON chat_messages
    FOR EACH ROW EXECUTE FUNCTION sync_chat_room_last_message_at();
