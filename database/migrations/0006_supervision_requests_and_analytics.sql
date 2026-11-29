-- 0006_supervision_requests_and_analytics.sql
-- Заявки студентів на керівництво, університетський словник критеріїв оцінювання,
-- анонімні відгуки після захисту (розділені таблиці без зв'язку студент ↔ оцінки),
-- поля аналітики профілю керівника/робіт та збереження двофазової TOPSIS-сесії.

-- ============================================================================
-- 1. Нові перелічувані типи (ENUM)
-- ============================================================================

CREATE TYPE supervision_request_status AS ENUM (
    'pending',
    'accepted',
    'rejected',
    'withdrawn',
    'expired'
);

CREATE TYPE criterion_direction AS ENUM (
    'max',
    'min'
);

-- ============================================================================
-- 2. Розширення профілів керівників (C1, C2) та кваліфікаційних робіт (C3, C4)
-- ============================================================================

ALTER TABLE supervisors
    ADD COLUMN publications_count INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN prior_supervised_count INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN research_interests TEXT,
    ADD CONSTRAINT chk_supervisors_publications_non_negative
        CHECK (publications_count >= 0),
    ADD CONSTRAINT chk_supervisors_prior_supervised_non_negative
        CHECK (prior_supervised_count >= 0),
    ADD CONSTRAINT chk_supervisors_research_interests_not_blank
        CHECK (research_interests IS NULL OR length(btrim(research_interests)) > 0);

ALTER TABLE theses
    ADD COLUMN defense_grade SMALLINT,
    ADD COLUMN deadlines_met_percent SMALLINT,
    ADD CONSTRAINT chk_theses_defense_grade_range
        CHECK (defense_grade IS NULL OR defense_grade BETWEEN 0 AND 100),
    ADD CONSTRAINT chk_theses_defense_grade_requires_defended
        CHECK (status = 'defended' OR defense_grade IS NULL),
    ADD CONSTRAINT chk_theses_deadlines_met_percent_range
        CHECK (deadlines_met_percent IS NULL OR deadlines_met_percent BETWEEN 0 AND 100);

-- ============================================================================
-- 3. Заявки студентів на наукове керівництво (supervision_requests)
-- ============================================================================

CREATE TABLE supervision_requests (
    id                 BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    campaign_id        BIGINT NOT NULL REFERENCES thesis_campaigns(id) ON DELETE RESTRICT,
    student_user_id    BIGINT NOT NULL REFERENCES students(user_id) ON DELETE RESTRICT,
    supervisor_user_id BIGINT NOT NULL REFERENCES supervisors(user_id) ON DELETE RESTRICT,
    status             supervision_request_status NOT NULL DEFAULT 'pending',
    proposed_title_uk  TEXT,
    motivation_message TEXT,
    supervisor_comment TEXT,
    decided_at         TIMESTAMPTZ,
    created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT chk_supervision_requests_proposed_title_not_blank
        CHECK (proposed_title_uk IS NULL OR length(btrim(proposed_title_uk)) > 0),
    CONSTRAINT chk_supervision_requests_motivation_not_blank
        CHECK (motivation_message IS NULL OR length(btrim(motivation_message)) > 0),
    CONSTRAINT chk_supervision_requests_supervisor_comment_not_blank
        CHECK (supervisor_comment IS NULL OR length(btrim(supervisor_comment)) > 0),
    CONSTRAINT chk_supervision_requests_decided_at_consistency
        CHECK (
            (status = 'pending' AND decided_at IS NULL)
            OR (status <> 'pending' AND decided_at IS NOT NULL)
        )
);

CREATE UNIQUE INDEX uq_supervision_requests_pending_pair
    ON supervision_requests (campaign_id, student_user_id, supervisor_user_id)
    WHERE status = 'pending';

CREATE INDEX idx_supervision_requests_campaign_student
    ON supervision_requests (campaign_id, student_user_id);

CREATE INDEX idx_supervision_requests_campaign_supervisor_status
    ON supervision_requests (campaign_id, supervisor_user_id, status);

CREATE INDEX idx_supervision_requests_student
    ON supervision_requests (student_user_id);

CREATE INDEX idx_supervision_requests_supervisor
    ON supervision_requests (supervisor_user_id);

CREATE TRIGGER trg_supervision_requests_touch_updated_at
    BEFORE UPDATE ON supervision_requests
    FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

-- ============================================================================
-- 4. Університетський словник критеріїв опитування студентів (review_criteria)
-- ============================================================================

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

CREATE TRIGGER trg_review_criteria_touch_updated_at
    BEFORE UPDATE ON review_criteria
    FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

CREATE TRIGGER trg_review_criteria_sync_deactivated
    BEFORE INSERT OR UPDATE ON review_criteria
    FOR EACH ROW EXECUTE FUNCTION sync_deactivated_state_with_reason();

-- Базові 7 критеріїв опитування (C5–C11 з таблиці 4.1 математичної моделі)
INSERT INTO review_criteria (code, name, description, direction, sort_order) VALUES
    ('C5', 'Якість комунікації', 'Зрозумілість, коректність та комфортність спілкування з науковим керівником під час роботи.', 'max', 50),
    ('C6', 'Своєчасність зворотного зв''язку', 'Швидкість реагування на повідомлення, перевірку розділів та запитання студента.', 'max', 60),
    ('C7', 'Рівень методичної підтримки', 'Допомога з постановкою задачі, структурою роботи, методологією та оформленням.', 'max', 70),
    ('C8', 'Чіткість вимог і очікувань', 'Прозорість критеріїв оцінювання, проміжних етапів та вимог до результатів роботи.', 'max', 80),
    ('C9', 'Конструктивність зауважень', 'Корисність, конкретність і предметність рекомендацій для покращення роботи.', 'max', 90),
    ('C10', 'Доступність для консультацій', 'Можливість узгодити зручний час і формат консультацій упродовж виконання роботи.', 'max', 100),
    ('C11', 'Підтримка наукової складової', 'Сприяння науковій новизні, публікаціям, тезам конференцій та дослідницькій частині.', 'max', 110)
ON CONFLICT (code) DO NOTHING;

-- ============================================================================
-- 5. Анонімні відгуки студентів після захисту (розділені таблиці)
--    - thesis_review_submissions: фіксує лише факт голосування по thesis_id
--    - supervisor_reviews + supervisor_review_scores: анонімний бюлетень без
--      посилань на student_user_id або thesis_id (і з DATE замість TIMESTAMPTZ)
-- ============================================================================

CREATE TABLE thesis_review_submissions (
    thesis_id      BIGINT PRIMARY KEY REFERENCES theses(id) ON DELETE RESTRICT,
    submitted_date DATE NOT NULL DEFAULT CURRENT_DATE
);

CREATE OR REPLACE FUNCTION check_thesis_review_submission_defended()
RETURNS TRIGGER AS $$
DECLARE
    v_status thesis_status;
BEGIN
    SELECT status INTO v_status
    FROM theses
    WHERE id = NEW.thesis_id;

    IF v_status IS NULL THEN
        RAISE EXCEPTION 'Thesis % does not exist', NEW.thesis_id;
    END IF;

    IF v_status <> 'defended' THEN
        RAISE EXCEPTION 'Cannot submit supervisor review for thesis % with status "%" (expected "defended")',
            NEW.thesis_id, v_status;
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_thesis_review_submissions_defended
    BEFORE INSERT OR UPDATE ON thesis_review_submissions
    FOR EACH ROW EXECUTE FUNCTION check_thesis_review_submission_defended();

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

-- ============================================================================
-- 6. Збереження двофазової TOPSIS-сесії студента в кампанії
-- ============================================================================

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

CREATE TRIGGER trg_campaign_selection_sessions_touch_updated_at
    BEFORE UPDATE ON campaign_selection_sessions
    FOR EACH ROW EXECUTE FUNCTION touch_updated_at();
