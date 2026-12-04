-- Міграція 0013: Захисти кваліфікаційних робіт, виставлення підсумкових оцінок
-- та запуск анонімного опитування про наукових керівників після отримання оцінки.

-- 1. Нові типи системних сповіщень
ALTER TYPE system_notification_type ADD VALUE IF NOT EXISTS 'defense_graded';
ALTER TYPE system_notification_type ADD VALUE IF NOT EXISTS 'supervisor_review_reminder';

-- 2. Посилення інваріанту анонімного опитування про керівника:
--    подати анонімний відгук можна лише після захисту роботи ТА виставлення оцінки захисту.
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
