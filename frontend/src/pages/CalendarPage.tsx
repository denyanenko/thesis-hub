import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
    keepPreviousData,
    useQuery,
    useQueryClient,
} from '@tanstack/react-query';
import Alert from 'react-bootstrap/Alert';
import Badge from 'react-bootstrap/Badge';
import Button from 'react-bootstrap/Button';
import ButtonGroup from 'react-bootstrap/ButtonGroup';
import Card from 'react-bootstrap/Card';
import Col from 'react-bootstrap/Col';
import Container from 'react-bootstrap/Container';
import Form from 'react-bootstrap/Form';
import Modal from 'react-bootstrap/Modal';
import ProgressBar from 'react-bootstrap/ProgressBar';
import Row from 'react-bootstrap/Row';
import Spinner from 'react-bootstrap/Spinner';
import { campaignWorkspaceKey } from '../api/campaigns';
import { ApiError } from '../api/client';
import {
    CALENDAR_KEY,
    calendarQueryKey,
    campaignDeadlinesKey,
    deleteDeadline,
    fetchCalendar,
    togglePersonalDeadline,
    type CalendarEventItem,
    type CalendarEventSource,
} from '../api/deadlines';
import DeadlineFormModal from '../components/deadlines/DeadlineFormModal';
import DeadlineSubmissionsModal from '../components/deadlines/DeadlineSubmissionsModal';
import SubmitDeadlineModal from '../components/deadlines/SubmitDeadlineModal';
import {
    DEADLINE_KIND_META,
    formatDateTimeUk,
    formatDeadlineRange,
    getEventDayRole,
    getSourceBadgeStyle,
    isEventActiveOnDate,
    SOURCE_META,
    toDayKey,
    VIEWER_STATUS_META,
    type EventDayRole,
} from '../components/deadlines/deadlineMeta';

type ViewMode = 'month' | 'list';

interface DayEventEntry {
    event: CalendarEventItem;
    role: Exclude<EventDayRole, 'middle'>;
}

interface DayEventsBucket {
    keyEvents: DayEventEntry[];
    middleEvents: CalendarEventItem[];
    totalCount: number;
}

const KEY_EVENT_ROLE_WEIGHT: Record<Exclude<EventDayRole, 'middle'>, number> = {
    end: 0,
    single: 1,
    start: 2,
};

const WEEKDAYS_UK = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Нд'];

const ALL_SOURCES: CalendarEventSource[] = [
    'system',
    'campaign',
    'group',
    'supervisor_group',
    'thesis',
    'personal',
];

function startOfDay(date: Date): Date {
    return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

function buildMonthGrid(year: number, month: number): Date[] {
    const firstOfMonth = new Date(year, month, 1);
    // Понеділок = 0 ... Неділя = 6
    const startWeekday = (firstOfMonth.getDay() + 6) % 7;
    const gridStart = new Date(year, month, 1 - startWeekday);

    const lastOfMonth = new Date(year, month + 1, 0);
    const totalNeeded = startWeekday + lastOfMonth.getDate();
    const cellCount = totalNeeded <= 35 ? 35 : 42;

    const days: Date[] = [];
    for (let i = 0; i < cellCount; i += 1) {
        days.push(
            new Date(
                gridStart.getFullYear(),
                gridStart.getMonth(),
                gridStart.getDate() + i,
            ),
        );
    }
    return days;
}

function formatMonthTitleUk(year: number, month: number): string {
    const raw = new Date(year, month, 1).toLocaleDateString('uk-UA', {
        month: 'long',
        year: 'numeric',
    });
    return raw.charAt(0).toUpperCase() + raw.slice(1);
}

function formatDayHeadingUk(date: Date): string {
    const raw = date.toLocaleDateString('uk-UA', {
        weekday: 'long',
        day: 'numeric',
        month: 'long',
        year: 'numeric',
    });
    return raw.charAt(0).toUpperCase() + raw.slice(1);
}

function isEventCompleted(ev: CalendarEventItem): boolean {
    return (
        ev.viewerStatus === 'completed_on_time' ||
        ev.viewerStatus === 'completed_late'
    );
}

export default function CalendarPage() {
    const queryClient = useQueryClient();
    const [searchParams, setSearchParams] = useSearchParams();

    const campaignIdParam = searchParams.get('campaignId');
    const selectedCampaignId = useMemo(() => {
        if (!campaignIdParam) return undefined;
        const parsed = Number(campaignIdParam);
        return Number.isInteger(parsed) && parsed > 0 ? parsed : undefined;
    }, [campaignIdParam]);

    const [today] = useState(() => startOfDay(new Date()));
    const todayKey = useMemo(() => toDayKey(today), [today]);

    const [viewMode, setViewMode] = useState<ViewMode>('month');
    const [currentMonth, setCurrentMonth] = useState(() => ({
        year: today.getFullYear(),
        month: today.getMonth(),
    }));
    const [selectedDate, setSelectedDate] = useState<Date>(today);
    const [sourceFilter, setSourceFilter] = useState<CalendarEventSource | 'all'>(
        'all',
    );
    const [hideCompleted, setHideCompleted] = useState(false);

    // Модальні стани
    const [createModalDate, setCreateModalDate] = useState<Date | null | false>(
        false,
    );
    const [editingEvent, setEditingEvent] = useState<CalendarEventItem | null>(
        null,
    );
    const [submittingEvent, setSubmittingEvent] =
        useState<CalendarEventItem | null>(null);
    const [reviewDeadlineId, setReviewDeadlineId] = useState<number | null>(
        null,
    );
    const [deletingEvent, setDeletingEvent] =
        useState<CalendarEventItem | null>(null);
    const [deleting, setDeleting] = useState(false);
    const [togglingId, setTogglingId] = useState<number | null>(null);
    const [actionError, setActionError] = useState<string | null>(null);

    const { data, isLoading, isFetching, error } = useQuery({
        queryKey: calendarQueryKey({ campaignId: selectedCampaignId }),
        queryFn: () => fetchCalendar({ campaignId: selectedCampaignId }),
        placeholderData: keepPreviousData,
    });

    const invalidateAfterChange = (affectedCampaignId?: number | null) => {
        void queryClient.invalidateQueries({ queryKey: CALENDAR_KEY });
        const cid = affectedCampaignId ?? selectedCampaignId;
        if (cid) {
            void queryClient.invalidateQueries({
                queryKey: campaignDeadlinesKey(cid),
            });
            void queryClient.invalidateQueries({
                queryKey: campaignWorkspaceKey(cid),
            });
        }
    };

    const handleCampaignFilterChange = (value: string) => {
        const next = new URLSearchParams(searchParams);
        if (!value) {
            next.delete('campaignId');
        } else {
            next.set('campaignId', value);
        }
        setSearchParams(next, { replace: true });
    };

    const filteredEvents = useMemo(() => {
        const all = data?.events ?? [];
        return all.filter((ev) => {
            if (sourceFilter !== 'all' && ev.source !== sourceFilter) {
                return false;
            }
            if (hideCompleted && isEventCompleted(ev)) {
                return false;
            }
            return true;
        });
    }, [data, sourceFilter, hideCompleted]);

    const monthDays = useMemo(
        () => buildMonthGrid(currentMonth.year, currentMonth.month),
        [currentMonth.year, currentMonth.month],
    );

    const eventsByDayKey = useMemo(() => {
        const map = new Map<string, DayEventsBucket>();
        for (const day of monthDays) {
            const key = toDayKey(day);
            const keyEvents: DayEventEntry[] = [];
            const middleEvents: CalendarEventItem[] = [];

            for (const ev of filteredEvents) {
                if (!isEventActiveOnDate(ev, day)) continue;
                const role = getEventDayRole(ev, key);
                if (role === 'middle') {
                    middleEvents.push(ev);
                } else {
                    keyEvents.push({ event: ev, role });
                }
            }

            if (keyEvents.length > 0 || middleEvents.length > 0) {
                keyEvents.sort(
                    (a, b) =>
                        KEY_EVENT_ROLE_WEIGHT[a.role] -
                        KEY_EVENT_ROLE_WEIGHT[b.role],
                );
                map.set(key, {
                    keyEvents,
                    middleEvents,
                    totalCount: keyEvents.length + middleEvents.length,
                });
            }
        }
        return map;
    }, [monthDays, filteredEvents]);

    const selectedDayKey = toDayKey(selectedDate);
    const { selectedDayKeyEvents, selectedDayMiddleEvents } = useMemo(() => {
        const keyList: DayEventEntry[] = [];
        const middleList: CalendarEventItem[] = [];

        for (const ev of filteredEvents) {
            if (!isEventActiveOnDate(ev, selectedDate)) continue;
            const role = getEventDayRole(ev, selectedDayKey);
            if (role === 'middle') {
                middleList.push(ev);
            } else {
                keyList.push({ event: ev, role });
            }
        }

        keyList.sort(
            (a, b) =>
                KEY_EVENT_ROLE_WEIGHT[a.role] - KEY_EVENT_ROLE_WEIGHT[b.role],
        );

        return {
            selectedDayKeyEvents: keyList,
            selectedDayMiddleEvents: middleList,
        };
    }, [filteredEvents, selectedDate, selectedDayKey]);

    const upcomingPreviewEvents = useMemo(() => {
        const thresholdMs = today.getTime();
        return filteredEvents
            .filter(
                (ev) =>
                    !isEventCompleted(ev) &&
                    new Date(ev.dueAt).getTime() >= thresholdMs,
            )
            .slice(0, 5);
    }, [filteredEvents, today]);

    const listGroups = useMemo(() => {
        const overdue: CalendarEventItem[] = [];
        const active: CalendarEventItem[] = [];
        const completed: CalendarEventItem[] = [];

        for (const ev of filteredEvents) {
            if (isEventCompleted(ev)) {
                completed.push(ev);
            } else if (
                ev.viewerStatus === 'overdue' ||
                ev.viewerStatus === 'revision_requested'
            ) {
                overdue.push(ev);
            } else {
                active.push(ev);
            }
        }
        return { overdue, active, completed };
    }, [filteredEvents]);

    const goToPrevMonth = () => {
        setCurrentMonth((prev) => {
            if (prev.month === 0) return { year: prev.year - 1, month: 11 };
            return { year: prev.year, month: prev.month - 1 };
        });
    };

    const goToNextMonth = () => {
        setCurrentMonth((prev) => {
            if (prev.month === 11) return { year: prev.year + 1, month: 0 };
            return { year: prev.year, month: prev.month + 1 };
        });
    };

    const goToToday = () => {
        setCurrentMonth({ year: today.getFullYear(), month: today.getMonth() });
        setSelectedDate(today);
    };

    const jumpToEvent = (ev: CalendarEventItem) => {
        const d = startOfDay(new Date(ev.dueAt));
        if (Number.isNaN(d.getTime())) return;
        setCurrentMonth({ year: d.getFullYear(), month: d.getMonth() });
        setSelectedDate(d);
    };

    const handleTogglePersonal = async (ev: CalendarEventItem) => {
        if (!ev.deadlineId) return;
        setActionError(null);
        setTogglingId(ev.deadlineId);
        try {
            await togglePersonalDeadline(ev.deadlineId);
            invalidateAfterChange(ev.campaignId);
        } catch (err) {
            setActionError(
                err instanceof ApiError
                    ? err.message
                    : 'Не вдалося оновити статус особистого дедлайну.',
            );
        } finally {
            setTogglingId(null);
        }
    };

    const handleConfirmDelete = async () => {
        if (!deletingEvent?.deadlineId) return;
        setActionError(null);
        setDeleting(true);
        try {
            const cid = deletingEvent.campaignId;
            await deleteDeadline(deletingEvent.deadlineId);
            setDeletingEvent(null);
            invalidateAfterChange(cid);
        } catch (err) {
            setActionError(
                err instanceof ApiError
                    ? err.message
                    : 'Не вдалося видалити дедлайн.',
            );
        } finally {
            setDeleting(false);
        }
    };

    const renderEventCard = (ev: CalendarEventItem, compact = false) => {
        const sourceMeta = SOURCE_META[ev.source];
        const sourceBadge = getSourceBadgeStyle(ev.source);
        const statusMeta = VIEWER_STATUS_META[ev.viewerStatus];
        const isDone = isEventCompleted(ev);
        const progressPct =
            ev.progress && ev.progress.totalTargets > 0
                ? Math.round(
                      (ev.progress.completedCount / ev.progress.totalTargets) *
                          100,
                  )
                : 0;

        return (
            <div
                key={ev.key}
                className={`deadline-list-card ${sourceMeta.cssModifier} border rounded ${
                    compact ? 'p-2' : 'p-3'
                } bg-white`}
            >
                <div className="d-flex flex-wrap align-items-center gap-1 mb-1">
                    <span className="fw-semibold text-primary small">
                        <i className="bi bi-calendar-event me-1" />
                        {formatDeadlineRange(ev.startAt, ev.dueAt)}
                    </span>
                    <Badge
                        bg={sourceBadge.bg}
                        text={sourceBadge.text}
                        className={`fw-normal ${sourceBadge.className ?? ''}`}
                    >
                        <i className={`bi ${sourceMeta.icon} me-1`} />
                        {sourceMeta.shortLabel}
                    </Badge>
                    {ev.kind !== 'milestone' && (
                        <Badge
                            bg="light"
                            text="dark"
                            className="border fw-normal"
                        >
                            {DEADLINE_KIND_META[ev.kind].label}
                        </Badge>
                    )}
                    {!ev.progress && (
                        <Badge
                            bg={statusMeta.badgeBg}
                            text={statusMeta.badgeText}
                            className="border fw-normal"
                        >
                            <i className={`bi ${statusMeta.icon} me-1`} />
                            {statusMeta.label}
                        </Badge>
                    )}
                </div>

                <div
                    className={`fw-semibold text-break ${
                        isDone ? 'text-decoration-line-through text-muted' : ''
                    }`}
                >
                    {ev.title}
                </div>

                {(ev.campaignName ||
                    ev.groupName ||
                    ev.studentName ||
                    ev.supervisorName) && (
                    <div className="text-muted small mt-1 d-flex flex-wrap gap-2">
                        {ev.campaignId && ev.campaignName && (
                            <Link
                                to={`/campaigns/${ev.campaignId}`}
                                className="text-decoration-none"
                            >
                                <i className="bi bi-mortarboard me-1" />
                                {ev.campaignName}
                            </Link>
                        )}
                        {ev.groupName && (
                            <span>
                                <i className="bi bi-collection me-1" />
                                {ev.groupName}
                            </span>
                        )}
                        {ev.studentName && (
                            <span>
                                <i className="bi bi-person me-1" />
                                {ev.studentName}
                            </span>
                        )}
                        {ev.supervisorName && (
                            <span>
                                <i className="bi bi-person-workspace me-1" />
                                {ev.supervisorName}
                            </span>
                        )}
                    </div>
                )}

                {ev.description && (
                    <div className="text-muted small mt-2 deadline-description">
                        {ev.description}
                    </div>
                )}

                {ev.mySubmission && (
                    <div className="mt-2 p-2 rounded bg-light border small">
                        {ev.mySubmission.studentComment && (
                            <div>
                                <span className="text-muted">Коментар: </span>
                                {ev.mySubmission.studentComment}
                            </div>
                        )}
                        {ev.mySubmission.reviewerComment && (
                            <div className="mt-1 text-danger-emphasis">
                                <span className="fw-semibold">
                                    Перевірка
                                    {ev.mySubmission.reviewedByName
                                        ? ` (${ev.mySubmission.reviewedByName})`
                                        : ''}
                                    :{' '}
                                </span>
                                {ev.mySubmission.reviewerComment}
                            </div>
                        )}
                        {ev.mySubmission.completedAt && (
                            <div className="text-muted mt-1">
                                Підтверджено:{' '}
                                {formatDateTimeUk(ev.mySubmission.completedAt)}
                            </div>
                        )}
                    </div>
                )}

                {ev.progress && (
                    <div className="mt-2">
                        <div className="d-flex flex-wrap align-items-center justify-content-between gap-1 small mb-1">
                            <span className="text-muted">
                                Виконано:{' '}
                                <strong>
                                    {ev.progress.completedCount} /{' '}
                                    {ev.progress.totalTargets}
                                </strong>{' '}
                                ({progressPct}%)
                            </span>
                            <div className="d-flex flex-wrap gap-1">
                                {ev.progress.pendingConfirmationCount > 0 && (
                                    <Badge bg="warning" text="dark">
                                        На підтвердженні:{' '}
                                        {ev.progress.pendingConfirmationCount}
                                    </Badge>
                                )}
                                {ev.progress.overdueCount > 0 && (
                                    <Badge bg="danger">
                                        Прострочено: {ev.progress.overdueCount}
                                    </Badge>
                                )}
                            </div>
                        </div>
                        <ProgressBar
                            now={progressPct}
                            variant={progressPct === 100 ? 'success' : 'primary'}
                            style={{ height: '6px' }}
                        />
                    </div>
                )}

                <div className="d-flex flex-wrap align-items-center gap-1 mt-2 pt-2 border-top">
                    {ev.canTogglePersonal && ev.deadlineId && (
                        <Button
                            size="sm"
                            variant={
                                isDone ? 'outline-secondary' : 'outline-success'
                            }
                            disabled={togglingId === ev.deadlineId}
                            onClick={() => void handleTogglePersonal(ev)}
                        >
                            {togglingId === ev.deadlineId ? (
                                <Spinner size="sm" />
                            ) : (
                                <i
                                    className={`bi ${
                                        isDone
                                            ? 'bi-arrow-counterclockwise'
                                            : 'bi-check2'
                                    } me-1`}
                                />
                            )}
                            {isDone ? 'Зняти позначку' : 'Виконано'}
                        </Button>
                    )}

                    {ev.canSubmit && (
                        <Button
                            size="sm"
                            variant={
                                ev.viewerStatus === 'revision_requested'
                                    ? 'danger'
                                    : 'primary'
                            }
                            onClick={() => setSubmittingEvent(ev)}
                        >
                            <i className="bi bi-check2-circle me-1" />
                            {ev.viewerStatus === 'revision_requested'
                                ? 'Подати повторно'
                                : ev.viewerStatus === 'pending_confirmation'
                                  ? 'Оновити'
                                  : 'Позначити виконаним'}
                        </Button>
                    )}

                    {ev.canReviewSubmissions && ev.deadlineId && (
                        <Button
                            size="sm"
                            variant={
                                (ev.progress?.pendingConfirmationCount ?? 0) > 0
                                    ? 'warning'
                                    : 'outline-primary'
                            }
                            onClick={() => setReviewDeadlineId(ev.deadlineId)}
                        >
                            <i className="bi bi-list-check me-1" />
                            Перевірити
                            {(ev.progress?.pendingConfirmationCount ?? 0) > 0 && (
                                <Badge bg="dark" pill className="ms-1">
                                    {ev.progress?.pendingConfirmationCount}
                                </Badge>
                            )}
                        </Button>
                    )}

                    {ev.actionUrl && !ev.canSubmit && !ev.canReviewSubmissions && (
                        <Link
                            to={ev.actionUrl}
                            className="btn btn-outline-primary btn-sm"
                        >
                            <i className="bi bi-box-arrow-up-right me-1" />
                            Перейти
                        </Link>
                    )}

                    {ev.canEdit && (
                        <Button
                            size="sm"
                            variant="outline-secondary"
                            title="Редагувати"
                            aria-label="Редагувати дедлайн"
                            onClick={() => setEditingEvent(ev)}
                        >
                            <i className="bi bi-pencil" />
                        </Button>
                    )}

                    {ev.canDelete && (
                        <Button
                            size="sm"
                            variant="outline-danger"
                            title="Видалити"
                            aria-label="Видалити дедлайн"
                            onClick={() => setDeletingEvent(ev)}
                        >
                            <i className="bi bi-trash" />
                        </Button>
                    )}

                    {ev.countsForStats && (
                        <span
                            className="ms-auto text-muted small"
                            title="Враховується у статистиці дотримання дедлайнів"
                        >
                            <i className="bi bi-graph-up-arrow me-1" />
                            У статистику
                        </span>
                    )}
                </div>
            </div>
        );
    };

    return (
        <Container className="py-4">
            {/* Заголовок сторінки */}
            <div className="d-flex flex-column flex-md-row align-items-md-center justify-content-between gap-3 mb-4">
                <div>
                    <h1 className="h3 fw-bold mb-1 d-flex align-items-center gap-2">
                        <i className="bi bi-calendar3 text-primary" />
                        <span>Календар дедлайнів</span>
                    </h1>
                    <p className="text-muted mb-0 small">
                        Усі контрольні дати кампаній, дедлайни від керівника та ваші
                        особисті нагадування в єдиному графіку.
                    </p>
                </div>

                <Button
                    variant="primary"
                    onClick={() => setCreateModalDate(selectedDate)}
                    disabled={isLoading || !data}
                >
                    <i className="bi bi-plus-lg me-2" />
                    Додати дедлайн
                </Button>
            </div>

            {actionError && (
                <Alert
                    variant="danger"
                    dismissible
                    onClose={() => setActionError(null)}
                >
                    {actionError}
                </Alert>
            )}

            {/* KPI-плитки */}
            {data && (
                <Row className="g-2 mb-3">
                    <Col xs={6} md={3}>
                        <Card className="border-0 shadow-sm h-100">
                            <Card.Body className="py-2 px-2 px-sm-3 d-flex align-items-center gap-2 gap-sm-3">
                                <div className="rounded-circle bg-danger-subtle text-danger p-2 d-flex align-items-center justify-content-center flex-shrink-0">
                                    <i className="bi bi-exclamation-triangle-fill fs-5" />
                                </div>
                                <div className="min-w-0">
                                    <div className="fs-5 fw-bold lh-1">
                                        {data.summary.overdue}
                                    </div>
                                    <div className="text-muted small text-break">
                                        Прострочено
                                    </div>
                                </div>
                            </Card.Body>
                        </Card>
                    </Col>
                    <Col xs={6} md={3}>
                        <Card className="border-0 shadow-sm h-100">
                            <Card.Body className="py-2 px-2 px-sm-3 d-flex align-items-center gap-2 gap-sm-3">
                                <div className="rounded-circle bg-warning-subtle text-warning-emphasis p-2 d-flex align-items-center justify-content-center flex-shrink-0">
                                    <i className="bi bi-hourglass-split fs-5" />
                                </div>
                                <div className="min-w-0">
                                    <div className="fs-5 fw-bold lh-1">
                                        {data.summary.pendingConfirmation}
                                    </div>
                                    <div className="text-muted small text-break">
                                        На підтвердженні
                                    </div>
                                </div>
                            </Card.Body>
                        </Card>
                    </Col>
                    <Col xs={6} md={3}>
                        <Card className="border-0 shadow-sm h-100">
                            <Card.Body className="py-2 px-2 px-sm-3 d-flex align-items-center gap-2 gap-sm-3">
                                <div className="rounded-circle bg-primary-subtle text-primary p-2 d-flex align-items-center justify-content-center flex-shrink-0">
                                    <i className="bi bi-clock-history fs-5" />
                                </div>
                                <div className="min-w-0">
                                    <div className="fs-5 fw-bold lh-1">
                                        {data.summary.upcomingSoon}
                                    </div>
                                    <div className="text-muted small text-break">
                                        Найближчі 7 днів
                                    </div>
                                </div>
                            </Card.Body>
                        </Card>
                    </Col>
                    <Col xs={6} md={3}>
                        <Card className="border-0 shadow-sm h-100">
                            <Card.Body className="py-2 px-2 px-sm-3 d-flex align-items-center gap-2 gap-sm-3">
                                <div className="rounded-circle bg-success-subtle text-success p-2 d-flex align-items-center justify-content-center flex-shrink-0">
                                    <i className="bi bi-check-circle-fill fs-5" />
                                </div>
                                <div className="min-w-0">
                                    <div className="fs-5 fw-bold lh-1">
                                        {data.summary.completed}
                                    </div>
                                    <div className="text-muted small text-break">
                                        Виконано
                                    </div>
                                </div>
                            </Card.Body>
                        </Card>
                    </Col>
                </Row>
            )}

            {/* Панель фільтрів і перемикання вигляду */}
            <Card className="border-0 shadow-sm mb-3">
                <Card.Body className="py-2 px-3">
                    <div className="d-flex flex-column flex-lg-row align-items-lg-center justify-content-between gap-2">
                        <div className="d-flex flex-wrap align-items-center gap-2">
                            <Form.Select
                                size="sm"
                                aria-label="Фільтр за кампанією"
                                style={{ maxWidth: '280px' }}
                                value={selectedCampaignId ? String(selectedCampaignId) : ''}
                                onChange={(e) =>
                                    handleCampaignFilterChange(e.target.value)
                                }
                            >
                                <option value="">Усі кампанії та особисті</option>
                                {(data?.campaigns ?? []).map((c) => (
                                    <option key={c.id} value={String(c.id)}>
                                        {c.name}
                                    </option>
                                ))}
                            </Form.Select>

                            <Form.Select
                                size="sm"
                                aria-label="Фільтр за джерелом"
                                style={{ maxWidth: '230px' }}
                                value={sourceFilter}
                                onChange={(e) =>
                                    setSourceFilter(
                                        e.target.value as CalendarEventSource | 'all',
                                    )
                                }
                            >
                                <option value="all">Усі джерела</option>
                                {ALL_SOURCES.map((src) => (
                                    <option key={src} value={src}>
                                        {SOURCE_META[src].label}
                                    </option>
                                ))}
                            </Form.Select>

                            <Form.Check
                                type="switch"
                                id="calendar-hide-completed"
                                label="Сховати виконані"
                                className="small mb-0 ms-1"
                                checked={hideCompleted}
                                onChange={(e) => setHideCompleted(e.target.checked)}
                            />

                            {isFetching && !isLoading && (
                                <Spinner
                                    animation="border"
                                    size="sm"
                                    variant="primary"
                                    aria-label="Оновлення даних календаря"
                                />
                            )}
                        </div>

                        <ButtonGroup size="sm" className="align-self-start align-self-lg-auto">
                            <Button
                                variant={
                                    viewMode === 'month' ? 'primary' : 'outline-secondary'
                                }
                                onClick={() => setViewMode('month')}
                            >
                                <i className="bi bi-calendar3 me-1" />
                                Місяць
                            </Button>
                            <Button
                                variant={
                                    viewMode === 'list' ? 'primary' : 'outline-secondary'
                                }
                                onClick={() => setViewMode('list')}
                            >
                                <i className="bi bi-list-ul me-1" />
                                Список ({filteredEvents.length})
                            </Button>
                        </ButtonGroup>
                    </div>
                </Card.Body>
            </Card>

            {isLoading ? (
                <div className="text-center py-5">
                    <Spinner animation="border" variant="primary" />
                    <div className="text-muted mt-2">Завантаження календаря…</div>
                </div>
            ) : error || !data ? (
                <Alert variant="danger">
                    {error instanceof ApiError
                        ? error.message
                        : 'Не вдалося завантажити календар дедлайнів.'}
                </Alert>
            ) : viewMode === 'month' ? (
                <Row className="g-3 align-items-start">
                    {/* Місячна сітка */}
                    <Col lg={8}>
                        <Card className="border-0 shadow-sm">
                            <Card.Header className="bg-white border-bottom py-2 px-3 d-flex flex-wrap align-items-center justify-content-between gap-2">
                                <div className="d-flex align-items-center gap-2">
                                    <Button
                                        size="sm"
                                        variant="outline-secondary"
                                        onClick={goToPrevMonth}
                                        aria-label="Попередній місяць"
                                    >
                                        <i className="bi bi-chevron-left" />
                                    </Button>
                                    <Button
                                        size="sm"
                                        variant="outline-secondary"
                                        onClick={goToToday}
                                    >
                                        Сьогодні
                                    </Button>
                                    <Button
                                        size="sm"
                                        variant="outline-secondary"
                                        onClick={goToNextMonth}
                                        aria-label="Наступний місяць"
                                    >
                                        <i className="bi bi-chevron-right" />
                                    </Button>
                                </div>

                                <h2 className="h5 fw-bold mb-0">
                                    {formatMonthTitleUk(
                                        currentMonth.year,
                                        currentMonth.month,
                                    )}
                                </h2>
                            </Card.Header>

                            <Card.Body className="p-2 p-sm-3">
                                <div className="calendar-weekdays-grid mb-1">
                                    {WEEKDAYS_UK.map((wd, idx) => (
                                        <div
                                            key={wd}
                                            className={`calendar-weekday-label ${
                                                idx >= 5 ? 'text-danger-emphasis' : 'text-muted'
                                            }`}
                                        >
                                            {wd}
                                        </div>
                                    ))}
                                </div>

                                <div className="calendar-days-grid">
                                    {monthDays.map((day) => {
                                        const key = toDayKey(day);
                                        const isCurrentMonth =
                                            day.getMonth() === currentMonth.month;
                                        const isToday = key === todayKey;
                                        const isSelected = key === selectedDayKey;
                                        const bucket = eventsByDayKey.get(key);
                                        const keyEvents = bucket?.keyEvents ?? [];
                                        const middleEvents =
                                            bucket?.middleEvents ?? [];
                                        const totalCount =
                                            bucket?.totalCount ?? 0;

                                        const visibleKeyEvents =
                                            keyEvents.slice(0, 3);
                                        const hiddenKeyCount =
                                            keyEvents.length -
                                            visibleKeyEvents.length;
                                        const visibleMiddleBars =
                                            middleEvents.slice(0, 4);
                                        const hiddenMiddleCount =
                                            middleEvents.length -
                                            visibleMiddleBars.length;

                                        const mobileMarkers = [
                                            ...keyEvents.map((item) => ({
                                                key: item.event.key,
                                                source: item.event.source,
                                                isMiddle: false,
                                            })),
                                            ...middleEvents.map((ev) => ({
                                                key: ev.key,
                                                source: ev.source,
                                                isMiddle: true,
                                            })),
                                        ].slice(0, 4);

                                        return (
                                            <button
                                                key={key}
                                                type="button"
                                                className={`calendar-day-cell ${
                                                    isCurrentMonth ? '' : 'is-outside'
                                                } ${isToday ? 'is-today' : ''} ${
                                                    isSelected ? 'is-selected' : ''
                                                }`}
                                                onClick={() => setSelectedDate(day)}
                                            >
                                                <div className="d-flex align-items-center justify-content-between mb-1">
                                                    <span
                                                        className={`calendar-day-number ${
                                                            isToday
                                                                ? 'bg-primary text-white'
                                                                : ''
                                                        }`}
                                                    >
                                                        {day.getDate()}
                                                    </span>
                                                    {totalCount > 0 && (
                                                        <span className="calendar-day-count d-sm-none">
                                                            {totalCount}
                                                        </span>
                                                    )}
                                                </div>

                                                <div className="calendar-day-events d-none d-sm-flex flex-column gap-1">
                                                    {/* Лаконічні кольорові смужки для середніх днів періодів */}
                                                    {visibleMiddleBars.length > 0 && (
                                                        <div className="calendar-period-bars">
                                                            {visibleMiddleBars.map(
                                                                (ev) => {
                                                                    const sourceMod =
                                                                        SOURCE_META[
                                                                            ev.source
                                                                        ].cssModifier;
                                                                    const isDone =
                                                                        isEventCompleted(
                                                                            ev,
                                                                        );
                                                                    const isOverdue =
                                                                        ev.viewerStatus ===
                                                                        'overdue';

                                                                    return (
                                                                        <span
                                                                            key={ev.key}
                                                                            className={`calendar-period-bar ${sourceMod} ${
                                                                                isDone
                                                                                    ? 'is-done'
                                                                                    : ''
                                                                            } ${
                                                                                isOverdue
                                                                                    ? 'is-overdue'
                                                                                    : ''
                                                                            }`}
                                                                            title={`Триває: ${ev.title} (${formatDeadlineRange(
                                                                                ev.startAt,
                                                                                ev.dueAt,
                                                                            )})`}
                                                                        />
                                                                    );
                                                                },
                                                            )}
                                                            {hiddenMiddleCount > 0 && (
                                                                <span className="calendar-period-more">
                                                                    +{hiddenMiddleCount}{' '}
                                                                    трив.
                                                                </span>
                                                            )}
                                                        </div>
                                                    )}

                                                    {/* Повні картки лише для точкових подій, початку та кінцевої дати періоду */}
                                                    {visibleKeyEvents.map(
                                                        ({ event: ev, role }) => {
                                                            const sourceMod =
                                                                SOURCE_META[ev.source]
                                                                    .cssModifier;
                                                            const isDone =
                                                                isEventCompleted(ev);
                                                            const isOverdue =
                                                                ev.viewerStatus ===
                                                                'overdue';
                                                            const rolePrefix =
                                                                role === 'start'
                                                                    ? 'Початок: '
                                                                    : role === 'end'
                                                                      ? 'Кінцева дата: '
                                                                      : '';
                                                            const roleClass =
                                                                role === 'start'
                                                                    ? 'is-period-start'
                                                                    : role === 'end'
                                                                      ? 'is-period-end'
                                                                      : '';

                                                            return (
                                                                <div
                                                                    key={ev.key}
                                                                    className={`calendar-event-pill ${sourceMod} ${roleClass} ${
                                                                        isDone
                                                                            ? 'is-done'
                                                                            : ''
                                                                    } ${
                                                                        isOverdue
                                                                            ? 'is-overdue'
                                                                            : ''
                                                                    }`}
                                                                    title={`${rolePrefix}${ev.title} (${formatDeadlineRange(
                                                                        ev.startAt,
                                                                        ev.dueAt,
                                                                    )})`}
                                                                >
                                                                    {role === 'start' && (
                                                                        <i
                                                                            className="bi bi-play-fill me-1 flex-shrink-0"
                                                                            aria-hidden="true"
                                                                        />
                                                                    )}
                                                                    {role === 'end' && (
                                                                        <i
                                                                            className="bi bi-flag-fill me-1 flex-shrink-0"
                                                                            aria-hidden="true"
                                                                        />
                                                                    )}
                                                                    <span className="text-truncate">
                                                                        {ev.title}
                                                                    </span>
                                                                </div>
                                                            );
                                                        },
                                                    )}
                                                    {hiddenKeyCount > 0 && (
                                                        <div className="calendar-more-label">
                                                            +{hiddenKeyCount} ще
                                                        </div>
                                                    )}
                                                </div>

                                                {/* Компактні індикатори на дуже вузьких екранах */}
                                                {mobileMarkers.length > 0 && (
                                                    <div className="calendar-day-dots d-flex d-sm-none align-items-center flex-wrap gap-1 mt-1">
                                                        {mobileMarkers.map((marker) => (
                                                            <span
                                                                key={marker.key}
                                                                className={`calendar-event-dot ${
                                                                    SOURCE_META[
                                                                        marker.source
                                                                    ].cssModifier
                                                                } ${
                                                                    marker.isMiddle
                                                                        ? 'is-period-middle'
                                                                        : ''
                                                                }`}
                                                            />
                                                        ))}
                                                    </div>
                                                )}
                                            </button>
                                        );
                                    })}
                                </div>

                                {/* Легенда кольорів і періодів */}
                                <div className="d-flex flex-column gap-2 mt-3 pt-2 border-top small text-muted">
                                    <div className="d-flex flex-wrap align-items-center gap-3">
                                        {ALL_SOURCES.map((src) => (
                                            <span
                                                key={src}
                                                className="d-inline-flex align-items-center gap-1"
                                            >
                                                <span
                                                    className={`calendar-legend-dot ${SOURCE_META[src].cssModifier}`}
                                                />
                                                <span>{SOURCE_META[src].shortLabel}</span>
                                            </span>
                                        ))}
                                    </div>
                                    <div className="d-flex flex-wrap align-items-center gap-3">
                                        <span className="d-inline-flex align-items-center gap-1">
                                            <i
                                                className="bi bi-play-fill"
                                                aria-hidden="true"
                                            />
                                            <span>Початок періоду</span>
                                        </span>
                                        <span className="d-inline-flex align-items-center gap-1">
                                            <span className="calendar-legend-bar" />
                                            <span>Триває період</span>
                                        </span>
                                        <span className="d-inline-flex align-items-center gap-1">
                                            <i
                                                className="bi bi-flag-fill"
                                                aria-hidden="true"
                                            />
                                            <span>Кінцева дата</span>
                                        </span>
                                    </div>
                                </div>
                            </Card.Body>
                        </Card>
                    </Col>

                    {/* Бічна панель обраного дня */}
                    <Col lg={4}>
                        <Card className="border-0 shadow-sm calendar-side-panel">
                            <Card.Header className="bg-white border-bottom py-2 px-3 d-flex align-items-center justify-content-between gap-2">
                                <div className="fw-semibold small">
                                    {formatDayHeadingUk(selectedDate)}
                                </div>
                                <Button
                                    size="sm"
                                    variant="outline-primary"
                                    onClick={() => setCreateModalDate(selectedDate)}
                                    title="Додати дедлайн на цей день"
                                >
                                    <i className="bi bi-plus-lg" />
                                </Button>
                            </Card.Header>
                            <Card.Body className="p-3">
                                {selectedDayKeyEvents.length > 0 ||
                                selectedDayMiddleEvents.length > 0 ? (
                                    <div className="d-flex flex-column gap-2">
                                        {selectedDayKeyEvents.map(({ event: ev }) =>
                                            renderEventCard(ev, true),
                                        )}

                                        {selectedDayMiddleEvents.length > 0 && (
                                            <>
                                                <div
                                                    className={`calendar-day-section-label ${
                                                        selectedDayKeyEvents.length > 0
                                                            ? 'mt-2 pt-2 border-top'
                                                            : ''
                                                    }`}
                                                >
                                                    {selectedDayKeyEvents.length > 0
                                                        ? `Тривають у цей день (${selectedDayMiddleEvents.length})`
                                                        : `Активні періоди на цю дату (${selectedDayMiddleEvents.length})`}
                                                </div>
                                                {selectedDayMiddleEvents.map((ev) =>
                                                    renderEventCard(ev, true),
                                                )}
                                            </>
                                        )}
                                    </div>
                                ) : (
                                    <div className="text-center text-muted py-3">
                                        <i className="bi bi-calendar2-check fs-3 d-block mb-2 text-secondary" />
                                        <div className="small mb-2">
                                            На обрану дату подій немає.
                                        </div>
                                        <Button
                                            size="sm"
                                            variant="outline-primary"
                                            onClick={() =>
                                                setCreateModalDate(selectedDate)
                                            }
                                        >
                                            <i className="bi bi-plus-lg me-1" />
                                            Створити дедлайн на цей день
                                        </Button>
                                    </div>
                                )}

                                {upcomingPreviewEvents.length > 0 && (
                                    <div className="mt-3 pt-3 border-top">
                                        <div className="fw-semibold small text-muted text-uppercase mb-2">
                                            Найближчі дедлайни
                                        </div>
                                        <div className="d-flex flex-column gap-1">
                                            {upcomingPreviewEvents.map((ev) => (
                                                <button
                                                    key={ev.key}
                                                    type="button"
                                                    className="btn btn-light btn-sm text-start d-flex flex-column align-items-stretch gap-1 border w-100"
                                                    onClick={() => jumpToEvent(ev)}
                                                >
                                                    <span className="d-flex align-items-start gap-2 min-w-0">
                                                        <span
                                                            className={`calendar-legend-dot flex-shrink-0 mt-1 ${
                                                                SOURCE_META[ev.source]
                                                                    .cssModifier
                                                            }`}
                                                        />
                                                        <span className="fw-medium text-break">
                                                            {ev.title}
                                                        </span>
                                                    </span>
                                                    <span className="text-muted small ps-3 text-break">
                                                        {formatDeadlineRange(
                                                            ev.startAt,
                                                            ev.dueAt,
                                                        )}
                                                    </span>
                                                </button>
                                            ))}
                                        </div>
                                    </div>
                                )}
                            </Card.Body>
                        </Card>
                    </Col>
                </Row>
            ) : (
                /* Режим списку */
                <div className="d-flex flex-column gap-4">
                    {filteredEvents.length === 0 ? (
                        <Card className="border-0 shadow-sm">
                            <Card.Body className="text-center text-muted py-5">
                                <i className="bi bi-calendar-x fs-2 d-block mb-2 text-secondary" />
                                <div>За обраними фільтрами подій не знайдено.</div>
                            </Card.Body>
                        </Card>
                    ) : (
                        <>
                            {listGroups.overdue.length > 0 && (
                                <div>
                                    <h2 className="h6 fw-bold text-danger mb-2 d-flex align-items-center gap-2">
                                        <i className="bi bi-exclamation-triangle-fill" />
                                        <span>
                                            Потребують термінової уваги (
                                            {listGroups.overdue.length})
                                        </span>
                                    </h2>
                                    <div className="d-flex flex-column gap-2">
                                        {listGroups.overdue.map((ev) =>
                                            renderEventCard(ev),
                                        )}
                                    </div>
                                </div>
                            )}

                            {listGroups.active.length > 0 && (
                                <div>
                                    <h2 className="h6 fw-bold text-primary mb-2 d-flex align-items-center gap-2">
                                        <i className="bi bi-calendar-event" />
                                        <span>
                                            Заплановані та активні (
                                            {listGroups.active.length})
                                        </span>
                                    </h2>
                                    <div className="d-flex flex-column gap-2">
                                        {listGroups.active.map((ev) =>
                                            renderEventCard(ev),
                                        )}
                                    </div>
                                </div>
                            )}

                            {listGroups.completed.length > 0 && (
                                <div>
                                    <h2 className="h6 fw-bold text-success mb-2 d-flex align-items-center gap-2">
                                        <i className="bi bi-check-circle-fill" />
                                        <span>
                                            Виконані ({listGroups.completed.length})
                                        </span>
                                    </h2>
                                    <div className="d-flex flex-column gap-2">
                                        {listGroups.completed.map((ev) =>
                                            renderEventCard(ev),
                                        )}
                                    </div>
                                </div>
                            )}
                        </>
                    )}
                </div>
            )}

            {/* Модальне вікно створення дедлайну */}
            {createModalDate !== false && data && (
                <DeadlineFormModal
                    campaigns={data.campaigns}
                    fixedCampaignId={selectedCampaignId}
                    defaultDueDate={createModalDate}
                    onHide={() => setCreateModalDate(false)}
                    onSaved={() => invalidateAfterChange()}
                />
            )}

            {/* Модальне вікно редагування */}
            {editingEvent && data && (
                <DeadlineFormModal
                    campaigns={data.campaigns}
                    editingEvent={editingEvent}
                    onHide={() => setEditingEvent(null)}
                    onSaved={() =>
                        invalidateAfterChange(editingEvent.campaignId)
                    }
                />
            )}

            {/* Модальне вікно подання виконання студентом */}
            {submittingEvent && (
                <SubmitDeadlineModal
                    event={submittingEvent}
                    onHide={() => setSubmittingEvent(null)}
                    onSubmitted={() =>
                        invalidateAfterChange(submittingEvent.campaignId)
                    }
                />
            )}

            {/* Модальне вікно перевірки виконань */}
            {reviewDeadlineId !== null && (
                <DeadlineSubmissionsModal
                    deadlineId={reviewDeadlineId}
                    onHide={() => setReviewDeadlineId(null)}
                    onChanged={() => invalidateAfterChange()}
                />
            )}

            {/* Підтвердження видалення */}
            <Modal
                show={Boolean(deletingEvent)}
                onHide={() => !deleting && setDeletingEvent(null)}
                centered
            >
                <Modal.Header closeButton={!deleting}>
                    <Modal.Title className="fs-5">Видалити дедлайн?</Modal.Title>
                </Modal.Header>
                <Modal.Body>
                    <p className="mb-1">
                        Ви дійсно бажаєте видалити дедлайн{' '}
                        <strong>«{deletingEvent?.title}»</strong>?
                    </p>
                    <div className="text-muted small">
                        Усі пов’язані позначки виконання будуть видалені, а статистика
                        дотримання дедлайнів автоматично перерахується.
                    </div>
                </Modal.Body>
                <Modal.Footer>
                    <Button
                        variant="outline-secondary"
                        disabled={deleting}
                        onClick={() => setDeletingEvent(null)}
                    >
                        Скасувати
                    </Button>
                    <Button
                        variant="danger"
                        disabled={deleting}
                        onClick={() => void handleConfirmDelete()}
                    >
                        {deleting && (
                            <Spinner
                                animation="border"
                                size="sm"
                                className="me-2"
                                aria-hidden="true"
                            />
                        )}
                        Видалити
                    </Button>
                </Modal.Footer>
            </Modal>
        </Container>
    );
}
