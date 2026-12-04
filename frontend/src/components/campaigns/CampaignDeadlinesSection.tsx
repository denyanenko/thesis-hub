import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import Alert from 'react-bootstrap/Alert';
import Badge from 'react-bootstrap/Badge';
import Button from 'react-bootstrap/Button';
import ButtonGroup from 'react-bootstrap/ButtonGroup';
import Card from 'react-bootstrap/Card';
import Modal from 'react-bootstrap/Modal';
import ProgressBar from 'react-bootstrap/ProgressBar';
import Spinner from 'react-bootstrap/Spinner';
import {
    CALENDAR_KEY,
    campaignDeadlinesKey,
    deleteDeadline,
    fetchCampaignDeadlines,
    togglePersonalDeadline,
    type CalendarEventItem,
} from '../../api/deadlines';
import { ApiError } from '../../api/client';
import DeadlineFormModal from '../deadlines/DeadlineFormModal';
import DeadlineSubmissionsModal from '../deadlines/DeadlineSubmissionsModal';
import SubmitDeadlineModal from '../deadlines/SubmitDeadlineModal';
import {
    DEADLINE_KIND_META,
    formatDateTimeUk,
    formatDeadlineRange,
    getSourceBadgeStyle,
    SOURCE_META,
    VIEWER_STATUS_META,
} from '../deadlines/deadlineMeta';

interface CampaignDeadlinesSectionProps {
    campaignId: number;
    onWorkspaceMutated: () => void;
}

type SectionFilter = 'all' | 'active' | 'done';

export default function CampaignDeadlinesSection({
    campaignId,
    onWorkspaceMutated,
}: CampaignDeadlinesSectionProps) {
    const queryClient = useQueryClient();
    const { data, isLoading, error } = useQuery({
        queryKey: campaignDeadlinesKey(campaignId),
        queryFn: () => fetchCampaignDeadlines(campaignId),
    });

    const [filter, setFilter] = useState<SectionFilter>('all');
    const [showCreateModal, setShowCreateModal] = useState(false);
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

    const refreshAll = () => {
        void queryClient.invalidateQueries({
            queryKey: campaignDeadlinesKey(campaignId),
        });
        void queryClient.invalidateQueries({ queryKey: CALENDAR_KEY });
        onWorkspaceMutated();
    };

    const filteredEvents = useMemo(() => {
        const events = data?.events ?? [];
        return events.filter((ev) => {
            if (filter === 'all') return true;
            const isDone =
                ev.viewerStatus === 'completed_on_time' ||
                ev.viewerStatus === 'completed_late';
            if (filter === 'done') return isDone;
            return !isDone && ev.viewerStatus !== 'info';
        });
    }, [data, filter]);

    const handleTogglePersonal = async (ev: CalendarEventItem) => {
        if (!ev.deadlineId) return;
        setActionError(null);
        setTogglingId(ev.deadlineId);
        try {
            await togglePersonalDeadline(ev.deadlineId);
            refreshAll();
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
            await deleteDeadline(deletingEvent.deadlineId);
            setDeletingEvent(null);
            refreshAll();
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

    return (
        <Card className="shadow-sm border-0 mt-4">
            <Card.Header className="bg-white border-bottom py-3">
                <div className="d-flex flex-column flex-md-row align-items-md-center justify-content-between gap-2">
                    <div>
                        <h2 className="h5 fw-bold mb-1 d-flex align-items-center gap-2">
                            <i className="bi bi-calendar2-week text-primary" />
                            <span>Графік і дедлайни кампанії</span>
                        </h2>
                        <div className="text-muted small">
                            Контрольні етапи від кафедри, керівника та особисті нагадування.
                        </div>
                    </div>

                    <div className="d-flex flex-wrap align-items-center gap-2">
                        <Link
                            to={`/calendar?campaignId=${campaignId}`}
                            className="btn btn-outline-primary btn-sm"
                        >
                            <i className="bi bi-calendar3 me-1" />
                            Відкрити у календарі
                        </Link>
                        <Button
                            size="sm"
                            variant="primary"
                            onClick={() => setShowCreateModal(true)}
                            disabled={isLoading || !data}
                        >
                            <i className="bi bi-plus-lg me-1" />
                            Додати дедлайн
                        </Button>
                    </div>
                </div>
            </Card.Header>

            <Card.Body>
                {actionError && (
                    <Alert
                        variant="danger"
                        dismissible
                        onClose={() => setActionError(null)}
                        className="py-2 small"
                    >
                        {actionError}
                    </Alert>
                )}

                {isLoading ? (
                    <div className="text-center py-4">
                        <Spinner animation="border" size="sm" variant="primary" />
                        <span className="ms-2 text-muted small">
                            Завантаження дедлайнів…
                        </span>
                    </div>
                ) : error || !data ? (
                    <Alert variant="danger" className="mb-0 small">
                        {error instanceof ApiError
                            ? error.message
                            : 'Не вдалося завантажити дедлайни кампанії.'}
                    </Alert>
                ) : (
                    <>
                        {/* Зведена статистика та фільтри */}
                        <div className="d-flex flex-column flex-md-row align-items-md-center justify-content-between gap-2 mb-3">
                            <div className="d-flex flex-wrap gap-2">
                                <Badge
                                    bg={data.summary.overdue > 0 ? 'danger' : 'light'}
                                    text={data.summary.overdue > 0 ? undefined : 'dark'}
                                    className="border fw-normal px-2 py-2"
                                >
                                    <i className="bi bi-exclamation-triangle me-1" />
                                    Прострочено: <strong>{data.summary.overdue}</strong>
                                </Badge>
                                <Badge
                                    bg={
                                        data.summary.pendingConfirmation > 0
                                            ? 'warning'
                                            : 'light'
                                    }
                                    text="dark"
                                    className="border fw-normal px-2 py-2"
                                >
                                    <i className="bi bi-hourglass-split me-1" />
                                    На підтвердженні:{' '}
                                    <strong>{data.summary.pendingConfirmation}</strong>
                                </Badge>
                                <Badge
                                    bg="light"
                                    text="dark"
                                    className="border fw-normal px-2 py-2"
                                >
                                    <i className="bi bi-clock me-1 text-primary" />
                                    Найближчі 7 днів:{' '}
                                    <strong>{data.summary.upcomingSoon}</strong>
                                </Badge>
                                <Badge
                                    bg="light"
                                    text="dark"
                                    className="border fw-normal px-2 py-2"
                                >
                                    <i className="bi bi-check-circle me-1 text-success" />
                                    Виконано: <strong>{data.summary.completed}</strong>
                                </Badge>
                            </div>

                            <ButtonGroup size="sm">
                                <Button
                                    variant={
                                        filter === 'all' ? 'primary' : 'outline-secondary'
                                    }
                                    onClick={() => setFilter('all')}
                                >
                                    Усі ({data.events.length})
                                </Button>
                                <Button
                                    variant={
                                        filter === 'active'
                                            ? 'primary'
                                            : 'outline-secondary'
                                    }
                                    onClick={() => setFilter('active')}
                                >
                                    Актуальні
                                </Button>
                                <Button
                                    variant={
                                        filter === 'done' ? 'primary' : 'outline-secondary'
                                    }
                                    onClick={() => setFilter('done')}
                                >
                                    Виконані
                                </Button>
                            </ButtonGroup>
                        </div>

                        {filteredEvents.length === 0 ? (
                            <div className="text-center text-muted py-4 border rounded bg-light-subtle">
                                <i className="bi bi-calendar-check fs-3 d-block mb-2 text-secondary" />
                                <div className="small">
                                    {data.events.length === 0
                                        ? 'У цій кампанії ще не задано жодного дедлайну.'
                                        : 'Немає подій за обраним фільтром.'}
                                </div>
                            </div>
                        ) : (
                            <div className="d-flex flex-column gap-2">
                                {filteredEvents.map((ev) => {
                                    const sourceMeta = SOURCE_META[ev.source];
                                    const sourceBadge = getSourceBadgeStyle(ev.source);
                                    const statusMeta = VIEWER_STATUS_META[ev.viewerStatus];
                                    const isPersonalDone =
                                        ev.viewerStatus === 'completed_on_time' ||
                                        ev.viewerStatus === 'completed_late';
                                    const progressPct =
                                        ev.progress && ev.progress.totalTargets > 0
                                            ? Math.round(
                                                  (ev.progress.completedCount /
                                                      ev.progress.totalTargets) *
                                                      100,
                                              )
                                            : 0;

                                    return (
                                        <div
                                            key={ev.key}
                                            className={`deadline-list-card ${sourceMeta.cssModifier} border rounded p-3 bg-white`}
                                        >
                                            <div className="d-flex flex-column flex-lg-row align-items-lg-start justify-content-between gap-2">
                                                <div className="flex-grow-1 min-w-0">
                                                    <div className="d-flex flex-wrap align-items-center gap-2 mb-1">
                                                        <span className="fw-semibold text-primary small">
                                                            <i className="bi bi-calendar-event me-1" />
                                                            {formatDeadlineRange(
                                                                ev.startAt,
                                                                ev.dueAt,
                                                            )}
                                                        </span>
                                                        <Badge
                                                            bg={sourceBadge.bg}
                                                            text={sourceBadge.text}
                                                            className={`fw-normal ${sourceBadge.className ?? ''}`}
                                                        >
                                                            <i
                                                                className={`bi ${sourceMeta.icon} me-1`}
                                                            />
                                                            {sourceMeta.shortLabel}
                                                        </Badge>
                                                        {ev.kind !== 'milestone' && (
                                                            <Badge
                                                                bg="light"
                                                                text="dark"
                                                                className="border fw-normal"
                                                            >
                                                                <i
                                                                    className={`bi ${DEADLINE_KIND_META[ev.kind].icon} me-1`}
                                                                />
                                                                {DEADLINE_KIND_META[ev.kind].label}
                                                            </Badge>
                                                        )}
                                                        {!ev.progress && (
                                                            <Badge
                                                                bg={statusMeta.badgeBg}
                                                                text={statusMeta.badgeText}
                                                                className="fw-normal border"
                                                            >
                                                                <i
                                                                    className={`bi ${statusMeta.icon} me-1`}
                                                                />
                                                                {statusMeta.label}
                                                            </Badge>
                                                        )}
                                                        {ev.countsForStats && (
                                                            <span
                                                                className="text-muted small"
                                                                title="Враховується у статистиці дотримання дедлайнів"
                                                            >
                                                                <i className="bi bi-graph-up-arrow me-1" />
                                                                У статистику
                                                            </span>
                                                        )}
                                                    </div>

                                                    <div className="fw-semibold text-break">
                                                        {ev.title}
                                                    </div>

                                                    {(ev.groupName ||
                                                        ev.studentName ||
                                                        ev.supervisorName) && (
                                                        <div className="text-muted small mt-1 d-flex flex-wrap gap-3">
                                                            {ev.groupName && (
                                                                <span>
                                                                    <i className="bi bi-collection me-1" />
                                                                    Група: {ev.groupName}
                                                                </span>
                                                            )}
                                                            {ev.studentName && (
                                                                <span>
                                                                    <i className="bi bi-person me-1" />
                                                                    Студент: {ev.studentName}
                                                                </span>
                                                            )}
                                                            {ev.supervisorName && (
                                                                <span>
                                                                    <i className="bi bi-person-workspace me-1" />
                                                                    Керівник: {ev.supervisorName}
                                                                </span>
                                                            )}
                                                        </div>
                                                    )}

                                                    {ev.description && (
                                                        <div className="text-muted small mt-2 deadline-description">
                                                            {ev.description}
                                                        </div>
                                                    )}

                                                    {/* Коментарі подання студента */}
                                                    {ev.mySubmission && (
                                                        <div className="mt-2 p-2 rounded bg-light border small">
                                                            {ev.mySubmission.studentComment && (
                                                                <div>
                                                                    <span className="text-muted">
                                                                        Ваш коментар:{' '}
                                                                    </span>
                                                                    {ev.mySubmission.studentComment}
                                                                </div>
                                                            )}
                                                            {ev.mySubmission.reviewerComment && (
                                                                <div className="mt-1 text-danger-emphasis">
                                                                    <span className="fw-semibold">
                                                                        Коментар перевірки
                                                                        {ev.mySubmission
                                                                            .reviewedByName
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
                                                                    {formatDateTimeUk(
                                                                        ev.mySubmission.completedAt,
                                                                    )}
                                                                </div>
                                                            )}
                                                        </div>
                                                    )}

                                                    {/* Прогрес для керівника / адміна */}
                                                    {ev.progress && (
                                                        <div className="mt-2">
                                                            <div className="d-flex flex-wrap align-items-center justify-content-between gap-2 small mb-1">
                                                                <span className="text-muted">
                                                                    Виконано:{' '}
                                                                    <strong>
                                                                        {ev.progress.completedCount} /{' '}
                                                                        {ev.progress.totalTargets}
                                                                    </strong>{' '}
                                                                    ({progressPct}%)
                                                                </span>
                                                                <div className="d-flex flex-wrap gap-2">
                                                                    {ev.progress
                                                                        .pendingConfirmationCount >
                                                                        0 && (
                                                                        <Badge
                                                                            bg="warning"
                                                                            text="dark"
                                                                        >
                                                                            Очікує підтвердження:{' '}
                                                                            {
                                                                                ev.progress
                                                                                    .pendingConfirmationCount
                                                                            }
                                                                        </Badge>
                                                                    )}
                                                                    {ev.progress.overdueCount >
                                                                        0 && (
                                                                        <Badge bg="danger">
                                                                            Прострочено:{' '}
                                                                            {
                                                                                ev.progress
                                                                                    .overdueCount
                                                                            }
                                                                        </Badge>
                                                                    )}
                                                                </div>
                                                            </div>
                                                            <ProgressBar
                                                                now={progressPct}
                                                                variant={
                                                                    progressPct === 100
                                                                        ? 'success'
                                                                        : 'primary'
                                                                }
                                                                style={{ height: '6px' }}
                                                            />
                                                        </div>
                                                    )}
                                                </div>

                                                {/* Дії */}
                                                <div className="d-flex flex-wrap align-items-center gap-1 flex-shrink-0">
                                                    {ev.canTogglePersonal && ev.deadlineId && (
                                                        <Button
                                                            size="sm"
                                                            variant={
                                                                isPersonalDone
                                                                    ? 'outline-secondary'
                                                                    : 'outline-success'
                                                            }
                                                            disabled={togglingId === ev.deadlineId}
                                                            onClick={() =>
                                                                void handleTogglePersonal(ev)
                                                            }
                                                        >
                                                            {togglingId === ev.deadlineId ? (
                                                                <Spinner size="sm" />
                                                            ) : (
                                                                <i
                                                                    className={`bi ${
                                                                        isPersonalDone
                                                                            ? 'bi-arrow-counterclockwise'
                                                                            : 'bi-check2'
                                                                    } me-1`}
                                                                />
                                                            )}
                                                            {isPersonalDone
                                                                ? 'Зняти позначку'
                                                                : 'Виконано'}
                                                        </Button>
                                                    )}

                                                    {ev.canSubmit && (
                                                        <Button
                                                            size="sm"
                                                            variant={
                                                                ev.viewerStatus ===
                                                                'revision_requested'
                                                                    ? 'danger'
                                                                    : 'primary'
                                                            }
                                                            onClick={() => setSubmittingEvent(ev)}
                                                        >
                                                            <i className="bi bi-check2-circle me-1" />
                                                            {ev.viewerStatus ===
                                                            'revision_requested'
                                                                ? 'Подати повторно'
                                                                : ev.viewerStatus ===
                                                                    'pending_confirmation'
                                                                  ? 'Оновити коментар'
                                                                  : 'Позначити виконаним'}
                                                        </Button>
                                                    )}

                                                    {ev.canReviewSubmissions && ev.deadlineId && (
                                                        <Button
                                                            size="sm"
                                                            variant={
                                                                (ev.progress
                                                                    ?.pendingConfirmationCount ??
                                                                    0) > 0
                                                                    ? 'warning'
                                                                    : 'outline-primary'
                                                            }
                                                            onClick={() =>
                                                                setReviewDeadlineId(ev.deadlineId)
                                                            }
                                                        >
                                                            <i className="bi bi-list-check me-1" />
                                                            Перевірити
                                                            {(ev.progress
                                                                ?.pendingConfirmationCount ?? 0) >
                                                                0 && (
                                                                <Badge
                                                                    bg="dark"
                                                                    pill
                                                                    className="ms-1"
                                                                >
                                                                    {
                                                                        ev.progress
                                                                            ?.pendingConfirmationCount
                                                                    }
                                                                </Badge>
                                                            )}
                                                        </Button>
                                                    )}

                                                    {ev.canEdit && (
                                                        <Button
                                                            size="sm"
                                                            variant="outline-secondary"
                                                            title="Редагувати дедлайн"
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
                                                            title="Видалити дедлайн"
                                                            aria-label="Видалити дедлайн"
                                                            onClick={() => setDeletingEvent(ev)}
                                                        >
                                                            <i className="bi bi-trash" />
                                                        </Button>
                                                    )}
                                                </div>
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        )}
                    </>
                )}
            </Card.Body>

            {/* Створення дедлайну */}
            {showCreateModal && data && (
                <DeadlineFormModal
                    campaigns={data.campaigns}
                    fixedCampaignId={campaignId}
                    onHide={() => setShowCreateModal(false)}
                    onSaved={refreshAll}
                />
            )}

            {/* Редагування дедлайну */}
            {editingEvent && data && (
                <DeadlineFormModal
                    campaigns={data.campaigns}
                    fixedCampaignId={campaignId}
                    editingEvent={editingEvent}
                    onHide={() => setEditingEvent(null)}
                    onSaved={refreshAll}
                />
            )}

            {/* Подання виконання студентом */}
            {submittingEvent && (
                <SubmitDeadlineModal
                    event={submittingEvent}
                    onHide={() => setSubmittingEvent(null)}
                    onSubmitted={refreshAll}
                />
            )}

            {/* Перевірка виконань керівником / адміном */}
            {reviewDeadlineId !== null && (
                <DeadlineSubmissionsModal
                    deadlineId={reviewDeadlineId}
                    onHide={() => setReviewDeadlineId(null)}
                    onChanged={refreshAll}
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
        </Card>
    );
}
