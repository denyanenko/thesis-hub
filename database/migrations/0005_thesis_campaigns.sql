-- 0005: Кампанії кваліфікаційних робіт, динамічний пул груп/керівників та базовий реєстр робіт (theses)

CREATE TYPE campaign_status AS ENUM (
    'draft',
    'supervisor_selection',
    'in_progress',
    'defense',
    'completed'
);

CREATE TYPE campaign_student_override_type AS ENUM (
    'include',
    'exclude'
);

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
    id                 BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    campaign_id        BIGINT NOT NULL REFERENCES thesis_campaigns(id) ON DELETE RESTRICT,
    student_user_id    BIGINT NOT NULL REFERENCES students(user_id) ON DELETE RESTRICT,
    supervisor_user_id BIGINT NOT NULL REFERENCES supervisors(user_id) ON DELETE RESTRICT,
    group_id           BIGINT REFERENCES groups(id) ON DELETE RESTRICT,
    status             thesis_status NOT NULL DEFAULT 'assigned',
    title_uk           TEXT,
    title_en           TEXT,
    assigned_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
    defended_at        TIMESTAMPTZ,
    created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (campaign_id, student_user_id),
    CONSTRAINT chk_theses_title_uk_not_blank
        CHECK (title_uk IS NULL OR length(btrim(title_uk)) > 0),
    CONSTRAINT chk_theses_title_en_not_blank
        CHECK (title_en IS NULL OR length(btrim(title_en)) > 0),
    CONSTRAINT chk_theses_defended_at_consistency
        CHECK (status = 'defended' OR defended_at IS NULL)
);

CREATE INDEX idx_theses_campaign_supervisor
    ON theses (campaign_id, supervisor_user_id);

CREATE INDEX idx_theses_student
    ON theses (student_user_id);

CREATE INDEX idx_theses_supervisor
    ON theses (supervisor_user_id);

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
