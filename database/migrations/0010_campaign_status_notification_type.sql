-- 0010_campaign_status_notification_type.sql
-- Додавання типу системного сповіщення про зміну етапу кампанії (тихий режим: лише дзвіночок у системі)

ALTER TYPE public.system_notification_type ADD VALUE IF NOT EXISTS 'campaign_status_changed';
