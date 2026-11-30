-- 0007_supervision_request_priority_queue.sql
-- Послідовна пріоритетна черга заявок студентів на наукове керівництво:
-- - новий статус 'queued' (у резервній черзі, ще не видимий керівнику);
-- - колонки priority, activated_at та status_reason;
-- - інваріант БД: не більше однієї активної 'pending'-заявки на студента в межах кампанії;
-- - заборона дублювання керівника серед активних ('queued' / 'pending') заявок студента.

-- ============================================================================
-- 1. Розширення ENUM supervision_request_status (безпечно в межах транзакції)
-- ============================================================================

CREATE TYPE supervision_request_status_new AS ENUM (
    'queued',
    'pending',
    'accepted',
    'rejected',
    'withdrawn',
    'expired'
);

ALTER TABLE supervision_requests
    DROP CONSTRAINT chk_supervision_requests_decided_at_consistency;

DROP INDEX IF EXISTS uq_supervision_requests_pending_pair;

ALTER TABLE supervision_requests
    ALTER COLUMN status DROP DEFAULT,
    ALTER COLUMN status TYPE supervision_request_status_new
        USING status::text::supervision_request_status_new,
    ALTER COLUMN status SET DEFAULT 'queued';

DROP TYPE supervision_request_status;
ALTER TYPE supervision_request_status_new RENAME TO supervision_request_status;

-- ============================================================================
-- 2. Нові колонки: пріоритет, час передачі на розгляд і причина автоскасування
-- ============================================================================

ALTER TABLE supervision_requests
    ADD COLUMN priority      SMALLINT NOT NULL DEFAULT 1,
    ADD COLUMN activated_at  TIMESTAMPTZ,
    ADD COLUMN status_reason TEXT;

-- Для наявних записів, які вже існували до черги, вважаємо моментом передачі created_at
UPDATE supervision_requests
SET activated_at = created_at
WHERE activated_at IS NULL;

-- Якщо в існуючій БД у студента було кілька одночасних pending-заявок у кампанії,
-- найперша залишається pending (priority = 1), решта переходять у queued (priority = 2, 3, ...)
WITH ranked_pending AS (
    SELECT
        id,
        ROW_NUMBER() OVER (
            PARTITION BY campaign_id, student_user_id
            ORDER BY created_at ASC, id ASC
        ) AS rn
    FROM supervision_requests
    WHERE status = 'pending'
)
UPDATE supervision_requests sr
SET
    priority = rp.rn::SMALLINT,
    status = CASE
        WHEN rp.rn = 1 THEN 'pending'::supervision_request_status
        ELSE 'queued'::supervision_request_status
    END,
    activated_at = CASE
        WHEN rp.rn = 1 THEN COALESCE(sr.activated_at, sr.created_at)
        ELSE NULL
    END
FROM ranked_pending rp
WHERE sr.id = rp.id;

-- ============================================================================
-- 3. Обмеження цілісності та часткові індекси черги
-- ============================================================================

ALTER TABLE supervision_requests
    ADD CONSTRAINT chk_supervision_requests_priority_positive
        CHECK (priority >= 1),
    ADD CONSTRAINT chk_supervision_requests_status_reason_not_blank
        CHECK (status_reason IS NULL OR length(btrim(status_reason)) > 0),
    ADD CONSTRAINT chk_supervision_requests_decided_at_consistency
        CHECK (
            (status IN ('queued', 'pending') AND decided_at IS NULL)
            OR (status NOT IN ('queued', 'pending') AND decided_at IS NOT NULL)
        ),
    ADD CONSTRAINT chk_supervision_requests_activated_at_consistency
        CHECK (
            (status = 'queued' AND activated_at IS NULL)
            OR (status IN ('pending', 'accepted', 'rejected') AND activated_at IS NOT NULL)
            OR (status IN ('withdrawn', 'expired'))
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
