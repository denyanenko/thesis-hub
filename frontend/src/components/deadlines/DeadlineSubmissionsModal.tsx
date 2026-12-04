import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import Alert from 'react-bootstrap/Alert';
import Badge from 'react-bootstrap/Badge';
import Button from 'react-bootstrap/Button';
import ButtonGroup from 'react-bootstrap/ButtonGroup';
import Form from 'react-bootstrap/Form';
import Modal from 'react-bootstrap/Modal';
import Spinner from 'react-bootstrap/Spinner';
import Table from 'react-bootstrap/Table';
import {
    CALENDAR_KEY,
    deadlineSubmissionsKey,
    fetchDeadlineSubmissions,
    reviewDeadlineSubmission,
    type DeadlineSubmissionDetailItem,
} from '../../api/deadlines';
import { ApiError } from '../../api/client';
import {
    formatDateTimeUk,
    formatDeadlineRange,
    SUBMISSION_STATUS_META,
} from './deadlineMeta';

interface DeadlineSubmissionsModalProps {
    deadlineId: number;
    onHide: () => void;
    onChanged: () => void;
}

type FilterKey = 'all' | 'pending' | 'completed' | 'incomplete';

export default function DeadlineSubmissionsModal({
    deadlineId,
    onHide,
    onChanged,
}: DeadlineSubmissionsModalProps) {
    const queryClient = useQueryClient();
    const { data, isLoading, error } = useQuery({
        queryKey: deadlineSubmissionsKey(deadlineId),
        queryFn: () => fetchDeadlineSubmissions(deadlineId),
    });

    const [filter, setFilter] = useState<FilterKey>('all');
    const [search, setSearch] = useState('');
    const [busyUserId, setBusyUserId] = useState<number | null>(null);
    const [actionError, setActionError] = useState<string | null>(null);
    const [revisionTarget, setRevisionTarget] =
        useState<DeadlineSubmissionDetailItem | null>(null);
    const [revisionComment, setRevisionComment] = useState('');

    const filteredItems = useMemo(() => {
        const items = data?.items ?? [];
        const needle = search.trim().toLocaleLowerCase('uk');
        return items.filter((item) => {
            if (filter === 'pending' && item.status !== 'pending_confirmation') {
                return false;
            }
            if (filter === 'completed' && item.status !== 'completed') {
                return false;
            }
            if (filter === 'incomplete' && item.status === 'completed') {
                return false;
            }
            if (!needle) return true;
            const hay = `${item.studentName} ${item.groupName ?? ''} ${item.supervisorName ?? ''}`.toLocaleLowerCase(
                'uk',
            );
            return hay.includes(needle);
        });
    }, [data, filter, search]);

    const counts = useMemo(() => {
        const items = data?.items ?? [];
        let pending = 0;
        let completed = 0;
        for (const item of items) {
            if (item.status === 'pending_confirmation') pending += 1;
            if (item.status === 'completed') completed += 1;
        }
        return {
            total: items.length,
            pending,
            completed,
            incomplete: items.length - completed,
        };
    }, [data]);

    const runReview = async (
        studentUserId: number,
        action: 'approve' | 'request_revision' | 'mark_completed' | 'reset',
        comment?: string | null,
    ) => {
        setActionError(null);
        setBusyUserId(studentUserId);
        try {
            await reviewDeadlineSubmission(deadlineId, {
                studentUserId,
                action,
                comment: comment ?? null,
            });
            await queryClient.invalidateQueries({
                queryKey: deadlineSubmissionsKey(deadlineId),
            });
            void queryClient.invalidateQueries({ queryKey: CALENDAR_KEY });
            onChanged();
            return true;
        } catch (err) {
            setActionError(
                err instanceof ApiError
                    ? err.message
                    : 'Не вдалося оновити статус виконання.',
            );
            return false;
        } finally {
            setBusyUserId(null);
        }
    };

    const handleConfirmRevision = async () => {
        if (!revisionTarget) return;
        const trimmed = revisionComment.trim();
        if (trimmed.length < 3) {
            setActionError(
                'Вкажіть коментар із зауваженнями (щонайменше 3 символи).',
            );
            return;
        }
        const ok = await runReview(
            revisionTarget.studentUserId,
            'request_revision',
            trimmed,
        );
        if (ok) {
            setRevisionTarget(null);
            setRevisionComment('');
        }
    };

    return (
        <Modal show onHide={onHide} size="xl" centered scrollable>
            <Modal.Header closeButton>
                <Modal.Title className="fs-5">
                    <i className="bi bi-list-check me-2 text-primary" />
                    Виконання дедлайну студентами
                </Modal.Title>
            </Modal.Header>

            <Modal.Body>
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
                    <div className="text-center py-5">
                        <Spinner animation="border" size="sm" className="me-2" />
                        Завантаження списку студентів…
                    </div>
                ) : error || !data ? (
                    <Alert variant="danger" className="mb-0">
                        {error instanceof ApiError
                            ? error.message
                            : 'Не вдалося завантажити дані виконання дедлайну.'}
                    </Alert>
                ) : (
                    <>
                        <div className="bg-light border rounded-3 p-3 mb-3">
                            <div className="fw-bold mb-1">{data.deadline.title}</div>
                            <div className="small text-muted d-flex flex-wrap gap-3">
                                <span>
                                    <i className="bi bi-clock me-1" />
                                    {formatDeadlineRange(
                                        data.deadline.startAt,
                                        data.deadline.dueAt,
                                    )}
                                </span>
                                {data.deadline.campaignName && (
                                    <span>
                                        <i className="bi bi-mortarboard me-1" />
                                        {data.deadline.campaignName}
                                    </span>
                                )}
                                <span>
                                    Виконано:{' '}
                                    <strong>
                                        {counts.completed} / {counts.total}
                                    </strong>
                                </span>
                            </div>
                        </div>

                        {revisionTarget && (
                            <Alert variant="warning" className="mb-3">
                                <div className="fw-semibold small mb-2">
                                    Повернення на доопрацювання:{' '}
                                    {revisionTarget.studentName}
                                </div>
                                <Form.Control
                                    as="textarea"
                                    rows={2}
                                    size="sm"
                                    value={revisionComment}
                                    onChange={(e) => setRevisionComment(e.target.value)}
                                    placeholder="Вкажіть, що саме потрібно доопрацювати…"
                                    className="mb-2"
                                />
                                <div className="d-flex gap-2 justify-content-end">
                                    <Button
                                        size="sm"
                                        variant="outline-secondary"
                                        onClick={() => {
                                            setRevisionTarget(null);
                                            setRevisionComment('');
                                        }}
                                    >
                                        Скасувати
                                    </Button>
                                    <Button
                                        size="sm"
                                        variant="danger"
                                        disabled={busyUserId !== null}
                                        onClick={() => void handleConfirmRevision()}
                                    >
                                        Повернути на доопрацювання
                                    </Button>
                                </div>
                            </Alert>
                        )}

                        <div className="d-flex flex-column flex-md-row align-items-md-center justify-content-between gap-2 mb-3">
                            <ButtonGroup size="sm">
                                <Button
                                    variant={
                                        filter === 'all' ? 'primary' : 'outline-secondary'
                                    }
                                    onClick={() => setFilter('all')}
                                >
                                    Усі ({counts.total})
                                </Button>
                                <Button
                                    variant={
                                        filter === 'pending'
                                            ? 'warning'
                                            : 'outline-secondary'
                                    }
                                    onClick={() => setFilter('pending')}
                                >
                                    На підтвердженні ({counts.pending})
                                </Button>
                                <Button
                                    variant={
                                        filter === 'completed'
                                            ? 'success'
                                            : 'outline-secondary'
                                    }
                                    onClick={() => setFilter('completed')}
                                >
                                    Виконано ({counts.completed})
                                </Button>
                                <Button
                                    variant={
                                        filter === 'incomplete'
                                            ? 'danger'
                                            : 'outline-secondary'
                                    }
                                    onClick={() => setFilter('incomplete')}
                                >
                                    Не завершено ({counts.incomplete})
                                </Button>
                            </ButtonGroup>

                            <Form.Control
                                size="sm"
                                type="search"
                                placeholder="Пошук студента, групи або керівника…"
                                value={search}
                                onChange={(e) => setSearch(e.target.value)}
                                style={{ maxWidth: '280px' }}
                            />
                        </div>

                        {filteredItems.length === 0 ? (
                            <Alert variant="light" className="border text-muted text-center mb-0">
                                Студентів за обраним фільтром не знайдено.
                            </Alert>
                        ) : (
                            <div className="table-responsive">
                                <Table hover className="align-middle mb-0 small">
                                    <thead className="table-light">
                                        <tr>
                                            <th>Студент / Група</th>
                                            <th>Статус</th>
                                            <th>Коментарі та дати</th>
                                            <th className="text-end">Дії</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {filteredItems.map((item) => {
                                            const meta = SUBMISSION_STATUS_META[item.status];
                                            const isBusy = busyUserId === item.studentUserId;
                                            return (
                                                <tr key={item.studentUserId}>
                                                    <td>
                                                        <div className="fw-semibold">
                                                            {item.studentName}
                                                        </div>
                                                        <div className="text-muted">
                                                            {item.groupName ?? 'Без групи'}
                                                            {item.supervisorName
                                                                ? ` · Кер.: ${item.supervisorName}`
                                                                : ''}
                                                        </div>
                                                    </td>
                                                    <td>
                                                        <div className="d-flex flex-wrap gap-1">
                                                            <Badge
                                                                bg={meta.badgeBg}
                                                                text={meta.badgeText}
                                                                className={
                                                                    meta.badgeBg === 'light'
                                                                        ? 'border'
                                                                        : undefined
                                                                }
                                                            >
                                                                {meta.label}
                                                            </Badge>
                                                            {item.status === 'completed' &&
                                                                item.metDeadline === true && (
                                                                    <Badge bg="success-subtle" text="success">
                                                                        Вчасно
                                                                    </Badge>
                                                                )}
                                                            {item.status === 'completed' &&
                                                                item.metDeadline === false && (
                                                                    <Badge bg="secondary-subtle" text="secondary">
                                                                        Із запізненням
                                                                    </Badge>
                                                                )}
                                                            {item.isOverdue && (
                                                                <Badge bg="danger">
                                                                    Прострочено
                                                                </Badge>
                                                            )}
                                                        </div>
                                                    </td>
                                                    <td style={{ maxWidth: '320px' }}>
                                                        {item.studentComment && (
                                                            <div className="mb-1">
                                                                <span className="text-muted">
                                                                    Студент:{' '}
                                                                </span>
                                                                {item.studentComment}
                                                            </div>
                                                        )}
                                                        {item.reviewerComment && (
                                                            <div className="text-muted mb-1">
                                                                <span>Коментар: </span>
                                                                {item.reviewerComment}
                                                            </div>
                                                        )}
                                                        <div className="text-muted">
                                                            {item.submittedAt && (
                                                                <span className="me-2">
                                                                    Подано:{' '}
                                                                    {formatDateTimeUk(
                                                                        item.submittedAt,
                                                                    )}
                                                                </span>
                                                            )}
                                                            {item.completedAt && (
                                                                <span>
                                                                    Зараховано:{' '}
                                                                    {formatDateTimeUk(
                                                                        item.completedAt,
                                                                    )}
                                                                </span>
                                                            )}
                                                        </div>
                                                    </td>
                                                    <td className="text-end">
                                                        <div className="d-inline-flex flex-wrap justify-content-end gap-1">
                                                            {item.status ===
                                                                'pending_confirmation' && (
                                                                <>
                                                                    <Button
                                                                        size="sm"
                                                                        variant="success"
                                                                        disabled={busyUserId !== null}
                                                                        onClick={() =>
                                                                            void runReview(
                                                                                item.studentUserId,
                                                                                'approve',
                                                                            )
                                                                        }
                                                                    >
                                                                        {isBusy ? (
                                                                            <Spinner size="sm" />
                                                                        ) : (
                                                                            <>
                                                                                <i className="bi bi-check-lg me-1" />
                                                                                Підтвердити
                                                                            </>
                                                                        )}
                                                                    </Button>
                                                                    <Button
                                                                        size="sm"
                                                                        variant="outline-danger"
                                                                        disabled={busyUserId !== null}
                                                                        onClick={() => {
                                                                            setRevisionTarget(item);
                                                                            setRevisionComment('');
                                                                        }}
                                                                    >
                                                                        На доопрацювання
                                                                    </Button>
                                                                </>
                                                            )}

                                                            {(item.status === 'not_submitted' ||
                                                                item.status ===
                                                                    'revision_requested') && (
                                                                <Button
                                                                    size="sm"
                                                                    variant="outline-success"
                                                                    disabled={busyUserId !== null}
                                                                    onClick={() =>
                                                                        void runReview(
                                                                            item.studentUserId,
                                                                            'mark_completed',
                                                                        )
                                                                    }
                                                                >
                                                                    {isBusy ? (
                                                                        <Spinner size="sm" />
                                                                    ) : (
                                                                        <>
                                                                            <i className="bi bi-check2-circle me-1" />
                                                                            Зарахувати
                                                                        </>
                                                                    )}
                                                                </Button>
                                                            )}

                                                            {item.status === 'completed' && (
                                                                <Button
                                                                    size="sm"
                                                                    variant="outline-secondary"
                                                                    disabled={busyUserId !== null}
                                                                    title="Скинути статус виконання"
                                                                    onClick={() =>
                                                                        void runReview(
                                                                            item.studentUserId,
                                                                            'reset',
                                                                        )
                                                                    }
                                                                >
                                                                    {isBusy ? (
                                                                        <Spinner size="sm" />
                                                                    ) : (
                                                                        'Скинути'
                                                                    )}
                                                                </Button>
                                                            )}
                                                        </div>
                                                    </td>
                                                </tr>
                                            );
                                        })}
                                    </tbody>
                                </Table>
                            </div>
                        )}
                    </>
                )}
            </Modal.Body>

            <Modal.Footer>
                <Button variant="outline-secondary" onClick={onHide}>
                    Закрити
                </Button>
            </Modal.Footer>
        </Modal>
    );
}
