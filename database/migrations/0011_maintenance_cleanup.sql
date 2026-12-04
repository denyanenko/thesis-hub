-- ============================================================================
-- Міграція 0011: Індекси та процедура автоочищення операційних таблиць
-- 1) Індекси для швидкого видалення прострочених refresh_tokens і старих system_notifications
-- 2) Збережена процедура delete_old_system_notifications(read_ttl_days, unread_ttl_days)
-- ============================================================================

CREATE INDEX IF NOT EXISTS idx_refresh_tokens_expires_at
    ON refresh_tokens (expires_at);

CREATE INDEX IF NOT EXISTS idx_system_notifications_created_at
    ON system_notifications (created_at);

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
