-- Міграція 0012: Погодження та затвердження тем кваліфікаційних робіт,
-- система дедлайнів (кампанійних, групових, керівницьких, індивідуальних та особистих),
-- відстеження виконання контрольних точок та логування нагадувань.

-- 1. Нові перелічувані типи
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

-- 2. Нові типи системних сповіщень
ALTER TYPE system_notification_type ADD VALUE IF NOT EXISTS 'topic_submitted';
ALTER TYPE system_notification_type ADD VALUE IF NOT EXISTS 'topic_approved';
ALTER TYPE system_notification_type ADD VALUE IF NOT EXISTS 'topic_rejected';
ALTER TYPE system_notification_type ADD VALUE IF NOT EXISTS 'deadline_created';
ALTER TYPE system_notification_type ADD VALUE IF NOT EXISTS 'deadline_submitted';
ALTER TYPE system_notification_type ADD VALUE IF NOT EXISTS 'deadline_reviewed';
ALTER TYPE system_notification_type ADD VALUE IF NOT EXISTS 'deadline_reminder';

-- 3. Налаштування обов'язковості англійського перекладу теми в кампанії
ALTER TABLE thesis_campaigns
    ADD COLUMN require_english_title BOOLEAN NOT NULL DEFAULT TRUE;

-- 4. Поля погодження та затвердження теми на таблиці theses
ALTER TABLE theses
    ADD COLUMN topic_approval_status topic_approval_status NOT NULL DEFAULT 'none',
    ADD COLUMN proposed_title_uk TEXT,
    ADD COLUMN proposed_title_en TEXT,
    ADD COLUMN topic_student_comment TEXT,
    ADD COLUMN topic_review_comment TEXT,
    ADD COLUMN topic_submitted_at TIMESTAMPTZ,
    ADD COLUMN topic_approved_at TIMESTAMPTZ,
    ADD CONSTRAINT chk_theses_proposed_title_uk_not_blank
        CHECK (proposed_title_uk IS NULL OR length(btrim(proposed_title_uk)) > 0),
    ADD CONSTRAINT chk_theses_proposed_title_en_not_blank
        CHECK (proposed_title_en IS NULL OR length(btrim(proposed_title_en)) > 0),
    ADD CONSTRAINT chk_theses_topic_student_comment_not_blank
        CHECK (topic_student_comment IS NULL OR length(btrim(topic_student_comment)) > 0),
    ADD CONSTRAINT chk_theses_topic_review_comment_not_blank
        CHECK (topic_review_comment IS NULL OR length(btrim(topic_review_comment)) > 0);

-- Узгодження існуючих записів робіт зі статусом погодження теми
UPDATE theses
SET topic_approval_status = 'approved',
    topic_approved_at = COALESCE(defended_at, updated_at, assigned_at)
WHERE status IN ('topic_approved', 'in_progress', 'ready_for_defense', 'defended')
   OR (title_uk IS NOT NULL AND status <> 'topic_submitted');

UPDATE theses
SET topic_approval_status = 'pending',
    proposed_title_uk = COALESCE(proposed_title_uk, title_uk),
    proposed_title_en = COALESCE(proposed_title_en, title_en),
    topic_submitted_at = COALESCE(topic_submitted_at, updated_at)
WHERE status = 'topic_submitted';

-- 5. Таблиця дедлайнів та контрольних точок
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

CREATE TRIGGER trg_deadlines_touch_updated_at
    BEFORE UPDATE ON deadlines
    FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

-- 6. Таблиця позначок виконання дедлайнів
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

CREATE TRIGGER trg_deadline_submissions_touch_updated_at
    BEFORE UPDATE ON deadline_submissions
    FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

-- 7. Журнал відправлених нагадувань (захист від дублів при періодичному опитуванні)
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
