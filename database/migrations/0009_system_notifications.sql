-- ============================================================================
-- 0009_system_notifications.sql
-- Центр системних сповіщень про ключові події кампаній, заявок на керівництво
-- та кваліфікаційних робіт (In-App дзвіночок, Web Push, Email).
-- ============================================================================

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
    'campaign_supervisor_updated'
);

ALTER TABLE user_notification_preferences
    ADD COLUMN system_events_email_enabled BOOLEAN NOT NULL DEFAULT TRUE;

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
