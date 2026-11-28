-- Система запрошень користувачів адміністраторами (модель pre-provisioning):
-- користувач створюється одразу в users + students / supervisors / admins
-- з is_active = FALSE та password_hash = NULL, а таблиця user_invitations
-- зберігає лише метадані запрошення, одноразовий token_hash та статус доставки листа.

-- 1. Дозволяємо створювати неактивованих користувачів без пароля
--    із жорсткою гарантією БД: активний користувач завжди має password_hash
ALTER TABLE users
    ALTER COLUMN password_hash DROP NOT NULL,
    ADD CONSTRAINT chk_users_active_requires_password
        CHECK (is_active = FALSE OR password_hash IS NOT NULL);

-- 2. Тонка нормалізована таблиця запрошень (без дублювання полів ролей)
CREATE TYPE invitation_email_status AS ENUM ('pending', 'sent', 'failed');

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
