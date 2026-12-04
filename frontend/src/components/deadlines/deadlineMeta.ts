import type {
    CalendarEventItem,
    CalendarEventSource,
    CalendarEventViewerStatus,
    DeadlineKind,
    DeadlineScope,
    DeadlineSubmissionStatus,
} from '../../api/deadlines';

export const SOURCE_META: Record<
    CalendarEventSource,
    {
        label: string;
        shortLabel: string;
        badgeBg: string;
        badgeText?: string;
        icon: string;
        cssModifier: string;
    }
> = {
    system: {
        label: 'Ключова дата кампанії',
        shortLabel: 'Кампанія (графік)',
        badgeBg: 'dark',
        icon: 'bi-flag-fill',
        cssModifier: 'is-system',
    },
    campaign: {
        label: 'Дедлайн кампанії',
        shortLabel: 'Кампанія',
        badgeBg: 'primary',
        icon: 'bi-megaphone-fill',
        cssModifier: 'is-campaign',
    },
    group: {
        label: 'Дедлайн групи',
        shortLabel: 'Група',
        badgeBg: 'info',
        badgeText: 'dark',
        icon: 'bi-collection-fill',
        cssModifier: 'is-group',
    },
    supervisor_group: {
        label: 'Від керівника (усім підопічним)',
        shortLabel: 'Від керівника',
        badgeBg: 'purple',
        icon: 'bi-person-workspace',
        cssModifier: 'is-supervisor',
    },
    thesis: {
        label: 'Індивідуальний дедлайн',
        shortLabel: 'Індивідуальний',
        badgeBg: 'warning',
        badgeText: 'dark',
        icon: 'bi-person-check-fill',
        cssModifier: 'is-thesis',
    },
    personal: {
        label: 'Особистий дедлайн',
        shortLabel: 'Особистий',
        badgeBg: 'secondary',
        icon: 'bi-bookmark-heart-fill',
        cssModifier: 'is-personal',
    },
};

export const SCOPE_LABELS: Record<DeadlineScope, string> = {
    campaign: 'Уся кампанія (від адміністратора)',
    group: 'Конкретна академічна група',
    supervisor_group: 'Усі мої підопічні в кампанії',
    thesis: 'Індивідуально для одного студента',
    personal: 'Особистий дедлайн (лише для мене)',
};

export const DEADLINE_KIND_META: Record<
    DeadlineKind,
    { label: string; description: string; icon: string }
> = {
    milestone: {
        label: 'Контрольний етап',
        description: 'Потребує виконання (підтвердження керівником/адміном або власна позначка).',
        icon: 'bi-check2-square',
    },
    topic_approval: {
        label: 'Затвердження теми',
        description: 'Автоматично закривається після затвердження теми кваліфікаційної роботи.',
        icon: 'bi-file-earmark-check',
    },
    info: {
        label: 'Інформаційна подія / нагадування',
        description: 'Відображається в календарі, але не потребує здачі й не впливає на статистику.',
        icon: 'bi-info-circle',
    },
};

export const VIEWER_STATUS_META: Record<
    CalendarEventViewerStatus,
    { label: string; badgeBg: string; badgeText?: string; icon: string }
> = {
    upcoming: {
        label: 'Заплановано',
        badgeBg: 'light',
        badgeText: 'dark',
        icon: 'bi-calendar-event',
    },
    in_progress: {
        label: 'Триває зараз',
        badgeBg: 'primary',
        icon: 'bi-play-circle-fill',
    },
    pending_confirmation: {
        label: 'Очікує підтвердження',
        badgeBg: 'warning',
        badgeText: 'dark',
        icon: 'bi-hourglass-split',
    },
    revision_requested: {
        label: 'Повернуто на доопрацювання',
        badgeBg: 'danger',
        icon: 'bi-arrow-return-left',
    },
    completed_on_time: {
        label: 'Виконано вчасно',
        badgeBg: 'success',
        icon: 'bi-check-circle-fill',
    },
    completed_late: {
        label: 'Виконано із запізненням',
        badgeBg: 'secondary',
        icon: 'bi-check-circle',
    },
    overdue: {
        label: 'Прострочено',
        badgeBg: 'danger',
        icon: 'bi-exclamation-triangle-fill',
    },
    info: {
        label: 'Інформація',
        badgeBg: 'info',
        badgeText: 'dark',
        icon: 'bi-info-circle-fill',
    },
};

export const SUBMISSION_STATUS_META: Record<
    DeadlineSubmissionStatus | 'not_submitted',
    { label: string; badgeBg: string; badgeText?: string }
> = {
    not_submitted: {
        label: 'Не подано',
        badgeBg: 'light',
        badgeText: 'dark',
    },
    pending_confirmation: {
        label: 'На підтвердженні',
        badgeBg: 'warning',
        badgeText: 'dark',
    },
    completed: {
        label: 'Виконано',
        badgeBg: 'success',
    },
    revision_requested: {
        label: 'На доопрацюванні',
        badgeBg: 'danger',
    },
};

export function toDayKey(date: Date): string {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
}

export function formatDateShortUk(iso: string | null): string {
    if (!iso) return '—';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '—';
    return d.toLocaleDateString('uk-UA', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
    });
}

export function formatDateTimeUk(iso: string | null): string {
    if (!iso) return '—';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '—';
    return d.toLocaleString('uk-UA', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
    });
}

export function formatDeadlineRange(
    startAt: string | null,
    dueAt: string,
): string {
    const dueLabel = formatDateShortUk(dueAt);
    const dueDate = new Date(dueAt);
    const showTime =
        !Number.isNaN(dueDate.getTime()) &&
        !(
            (dueDate.getHours() === 23 && dueDate.getMinutes() >= 58) ||
            (dueDate.getHours() === 0 && dueDate.getMinutes() === 0)
        );
    const timeSuffix = showTime
        ? ` (${String(dueDate.getHours()).padStart(2, '0')}:${String(dueDate.getMinutes()).padStart(2, '0')})`
        : '';

    if (startAt) {
        const startLabel = formatDateShortUk(startAt);
        if (startLabel !== dueLabel) {
            return `${startLabel} — ${dueLabel}${timeSuffix}`;
        }
        return `${dueLabel}${timeSuffix}`;
    }
    return `до ${dueLabel}${timeSuffix}`;
}

export function toDateInputLocal(iso: string | null): string {
    if (!iso) return '';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    return toDayKey(d);
}

export function toTimeInputLocal(iso: string | null): string {
    if (!iso) return '23:59';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '23:59';
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export function buildLocalIso(
    dateStr: string,
    timeStr: string,
    fallbackEndOfDay: boolean,
): string | null {
    const trimmed = dateStr.trim();
    if (!trimmed) return null;
    const parts = trimmed.split('-').map(Number);
    if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) {
        return null;
    }
    const [y, m, d] = parts;
    let hours = fallbackEndOfDay ? 23 : 0;
    let minutes = fallbackEndOfDay ? 59 : 0;
    const seconds = fallbackEndOfDay ? 59 : 0;

    if (timeStr && /^\d{2}:\d{2}$/.test(timeStr.trim())) {
        const [hh, mm] = timeStr.trim().split(':').map(Number);
        hours = hh;
        minutes = mm;
    }

    const localDate = new Date(y, m - 1, d, hours, minutes, seconds);
    if (Number.isNaN(localDate.getTime())) return null;
    return localDate.toISOString();
}

export function isEventActiveOnDate(
    event: CalendarEventItem,
    day: Date,
): boolean {
    const dayStart = new Date(
        day.getFullYear(),
        day.getMonth(),
        day.getDate(),
        0,
        0,
        0,
        0,
    ).getTime();
    const dayEnd = new Date(
        day.getFullYear(),
        day.getMonth(),
        day.getDate(),
        23,
        59,
        59,
        999,
    ).getTime();

    const dueMs = new Date(event.dueAt).getTime();
    if (Number.isNaN(dueMs)) return false;
    const startMs = event.startAt ? new Date(event.startAt).getTime() : dueMs;
    const effectiveStart = Number.isNaN(startMs) ? dueMs : Math.min(startMs, dueMs);

    return effectiveStart <= dayEnd && dueMs >= dayStart;
}

export type EventDayRole = 'single' | 'start' | 'middle' | 'end';

export function getEventDayRole(
    event: CalendarEventItem,
    dayKey: string,
): EventDayRole {
    const dueDate = new Date(event.dueAt);
    if (Number.isNaN(dueDate.getTime()) || !event.startAt) {
        return 'single';
    }
    const startDate = new Date(event.startAt);
    if (Number.isNaN(startDate.getTime())) {
        return 'single';
    }
    const dueKey = toDayKey(dueDate);
    const startKey = toDayKey(startDate);
    const effectiveStartKey = startKey <= dueKey ? startKey : dueKey;
    if (effectiveStartKey === dueKey) {
        return 'single';
    }
    if (dayKey === effectiveStartKey) return 'start';
    if (dayKey === dueKey) return 'end';
    return 'middle';
}

export function getSourceBadgeStyle(source: CalendarEventSource): {
    bg: string;
    text?: string;
    className?: string;
} {
    if (source === 'supervisor_group') {
        return { bg: 'primary', className: 'deadline-badge-supervisor' };
    }
    const meta = SOURCE_META[source];
    return { bg: meta.badgeBg, text: meta.badgeText };
}
