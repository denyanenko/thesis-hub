import type {
    CampaignStatus,
    SupervisionRequestStatus,
    ThesisStatus,
    TopicApprovalStatus,
} from '../../api/campaigns';
import type { DegreeLevel } from '../../api/educationalPrograms';

export const CAMPAIGN_STATUS_STEPS: CampaignStatus[] = [
    'draft',
    'supervisor_selection',
    'in_progress',
    'defense',
    'completed',
];

export const CAMPAIGN_STATUS_META: Record<
    CampaignStatus,
    { label: string; shortLabel: string; badgeBg: string; icon: string; description: string }
> = {
    draft: {
        label: 'Підготовка (чернетка)',
        shortLabel: 'Підготовка',
        badgeBg: 'secondary',
        icon: 'bi-sliders',
        description: 'Налаштування груп, керівників, квот та графіку кампанії.',
    },
    supervisor_selection: {
        label: 'Вибір керівника',
        shortLabel: 'Вибір керівника',
        badgeBg: 'primary',
        icon: 'bi-person-check',
        description: 'Студенти переглядають пул викладачів, квоти та обирають керівника.',
    },
    in_progress: {
        label: 'Виконання робіт',
        shortLabel: 'Виконання',
        badgeBg: 'info',
        icon: 'bi-journal-code',
        description: 'Робота над кваліфікаційною роботою, затвердження теми та етапи.',
    },
    defense: {
        label: 'Подання та захист',
        shortLabel: 'Захист',
        badgeBg: 'warning',
        icon: 'bi-award',
        description: 'Фінальне подання матеріалів, допуск та захист перед комісією.',
    },
    completed: {
        label: 'Завершено',
        shortLabel: 'Завершено',
        badgeBg: 'success',
        icon: 'bi-check-circle-fill',
        description: 'Кампанію завершено, результати зафіксовані в архіві.',
    },
};

export const THESIS_STATUS_META: Record<
    ThesisStatus,
    { label: string; badgeBg: string }
> = {
    assigned: { label: 'Керівника призначено', badgeBg: 'primary' },
    topic_submitted: { label: 'Тему подано', badgeBg: 'info' },
    topic_approved: { label: 'Тему затверджено', badgeBg: 'info' },
    in_progress: { label: 'У виконанні', badgeBg: 'primary' },
    ready_for_defense: { label: 'Допущено до захисту', badgeBg: 'warning' },
    defended: { label: 'Захищено', badgeBg: 'success' },
    failed: { label: 'Не захищено', badgeBg: 'danger' },
    withdrawn: { label: 'Знято з участі', badgeBg: 'secondary' },
};

export const TOPIC_APPROVAL_STATUS_META: Record<
    TopicApprovalStatus,
    { label: string; badgeBg: string; badgeText?: string; icon: string }
> = {
    none: {
        label: 'Тему не подано',
        badgeBg: 'secondary',
        icon: 'bi-dash-circle',
    },
    pending: {
        label: 'Очікує затвердження',
        badgeBg: 'warning',
        badgeText: 'dark',
        icon: 'bi-hourglass-split',
    },
    approved: {
        label: 'Тему затверджено',
        badgeBg: 'success',
        icon: 'bi-patch-check-fill',
    },
    rejected: {
        label: 'Потрібне доопрацювання',
        badgeBg: 'danger',
        icon: 'bi-exclamation-triangle-fill',
    },
};

export const SUPERVISION_REQUEST_STATUS_META: Record<
    SupervisionRequestStatus,
    { label: string; badgeBg: string; badgeText?: string; icon: string }
> = {
    pending: {
        label: 'На розгляді',
        badgeBg: 'primary',
        icon: 'bi-hourglass-split',
    },
    queued: {
        label: 'У черзі',
        badgeBg: 'info',
        badgeText: 'dark',
        icon: 'bi-clock-history',
    },
    accepted: {
        label: 'Прийнято',
        badgeBg: 'success',
        icon: 'bi-check-circle-fill',
    },
    rejected: {
        label: 'Відхилено',
        badgeBg: 'danger',
        icon: 'bi-x-circle-fill',
    },
    withdrawn: {
        label: 'Відкликано',
        badgeBg: 'secondary',
        icon: 'bi-arrow-return-left',
    },
    expired: {
        label: 'Скасовано автоматично',
        badgeBg: 'secondary',
        icon: 'bi-dash-circle',
    },
};

export const DEGREE_LEVEL_LABELS: Record<DegreeLevel, string> = {
    bachelor: 'Бакалавр',
    master: 'Магістр',
    phd: 'Доктор філософії (PhD)',
};

export const DEGREE_LEVEL_PLURAL_LABELS: Record<DegreeLevel, string> = {
    bachelor: 'Бакалаври',
    master: 'Магістри',
    phd: 'Аспіранти (PhD)',
};

export interface DefenseGradeScale {
    ects: 'A' | 'B' | 'C' | 'D' | 'E' | 'FX';
    national: string;
    badgeBg: 'success' | 'primary' | 'info' | 'warning' | 'danger';
}

/**
 * Перетворює 100-бальну оцінку захисту у шкалу ЄКТС та національну оцінку КПІ.
 */
export function getDefenseGradeScale(grade: number): DefenseGradeScale {
    if (grade >= 95) {
        return { ects: 'A', national: 'Відмінно', badgeBg: 'success' };
    }
    if (grade >= 85) {
        return { ects: 'B', national: 'Дуже добре', badgeBg: 'success' };
    }
    if (grade >= 75) {
        return { ects: 'C', national: 'Добре', badgeBg: 'primary' };
    }
    if (grade >= 65) {
        return { ects: 'D', national: 'Задовільно', badgeBg: 'info' };
    }
    if (grade >= 60) {
        return { ects: 'E', national: 'Достатньо', badgeBg: 'warning' };
    }
    return { ects: 'FX', national: 'Незадовільно', badgeBg: 'danger' };
}

/**
 * Формує пропоновану назву кампанії на основі підрозділу, рівня освіти та навчального року.
 * Наприклад: «ІСТ — Бакалаври 2025/2026» або «Бакалаври 2025/2026» (для базової назви по кафедрах).
 */
export function buildSuggestedCampaignName(params: {
    orgUnitLabel?: string | null;
    degreeLevel: DegreeLevel;
    academicYear: string;
    includeOrgUnit?: boolean;
}): string {
    const degreePart = DEGREE_LEVEL_PLURAL_LABELS[params.degreeLevel];
    const yearPart = params.academicYear.trim();

    const core = [degreePart, yearPart].filter(Boolean).join(' ');
    const unit =
        params.includeOrgUnit !== false ? (params.orgUnitLabel?.trim() ?? '') : '';

    return unit ? `${unit} — ${core}` : core;
}

export function formatFullName(person: {
    lastName: string;
    firstName: string;
    patronymic?: string | null;
}): string {
    return [person.lastName, person.firstName, person.patronymic]
        .filter((part) => Boolean(part && part.trim()))
        .join(' ');
}

export function formatDateTimeShort(iso: string | null): string {
    if (!iso) return '—';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '—';
    return d.toLocaleDateString('uk-UA', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
    });
}

export function getDefaultAcademicYear(): string {
    const now = new Date();
    const year = now.getFullYear();
    const month = now.getMonth() + 1;
    // Якщо вересень або пізніше — поточний навчальний рік year/(year+1), інакше (year-1)/year
    return month >= 9 ? `${year}/${year + 1}` : `${year - 1}/${year}`;
}

export function toDateInputValue(iso: string | null): string {
    if (!iso) return '';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}`;
}

export function fromDateInputValue(
    val: string,
    boundary: 'start' | 'end',
): string | null {
    const trimmed = val.trim();
    if (!trimmed) return null;
    const suffix = boundary === 'start' ? 'T00:00:00.000Z' : 'T23:59:59.000Z';
    return `${trimmed}${suffix}`;
}
