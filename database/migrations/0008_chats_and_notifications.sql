-- ============================================================================
-- 0008_chats_and_notifications.sql
-- Модуль чатів реального часу (заявки, супровід робіт, групові чати
-- керівників по кампаніях, адміністративні чати), гнучкі налаштування
-- сповіщень користувачів (In-app, Web Push, розумний Email-дайджест)
-- та підписки Web Push (VAPID).
-- ============================================================================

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

CREATE TRIGGER trg_chat_rooms_touch_updated_at
    BEFORE UPDATE ON chat_rooms
    FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

CREATE TRIGGER trg_user_notification_preferences_touch_updated_at
    BEFORE UPDATE ON user_notification_preferences
    FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

CREATE TRIGGER trg_push_subscriptions_touch_updated_at
    BEFORE UPDATE ON push_subscriptions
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
