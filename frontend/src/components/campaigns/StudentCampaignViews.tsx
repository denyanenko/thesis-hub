import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import Alert from 'react-bootstrap/Alert';
import Badge from 'react-bootstrap/Badge';
import Button from 'react-bootstrap/Button';
import ButtonGroup from 'react-bootstrap/ButtonGroup';
import Card from 'react-bootstrap/Card';
import Col from 'react-bootstrap/Col';
import Collapse from 'react-bootstrap/Collapse';
import Form from 'react-bootstrap/Form';
import Modal from 'react-bootstrap/Modal';
import Row from 'react-bootstrap/Row';
import Spinner from 'react-bootstrap/Spinner';
import {
    createSupervisionRequest,
    reorderSupervisionRequests,
    withdrawSupervisionRequest,
    type CampaignSupervisionRequestItem,
    type CampaignSupervisorItem,
    type CampaignWorkspaceResponse,
} from '../../api/campaigns';
import { CHATS_LIST_KEY, openThesisChat } from '../../api/chats';
import { ApiError } from '../../api/client';
import AnonymousReviewCard from './AnonymousReviewCard';
import {
    formatDateTimeShort,
    formatFullName,
    getDefenseGradeScale,
    SUPERVISION_REQUEST_STATUS_META,
    THESIS_STATUS_META,
} from './campaignLabels';
import ThesisTopicCard from './ThesisTopicCard';
import TopsisSelectionView from './TopsisSelectionView';

interface StudentCampaignViewsProps {
    workspace: CampaignWorkspaceResponse;
    onWorkspaceUpdated: (next: CampaignWorkspaceResponse) => void;
}

interface SubmitRequestModalProps {
    campaignId: number;
    supervisor: CampaignSupervisorItem;
    nextPriority: number;
    maxActiveRequests: number;
    onHide: () => void;
    onSubmitted: (next: CampaignWorkspaceResponse) => void;
}

function SubmitRequestModal({
    campaignId,
    supervisor,
    nextPriority,
    maxActiveRequests,
    onHide,
    onSubmitted,
}: SubmitRequestModalProps) {
    const [proposedTitleUk, setProposedTitleUk] = useState('');
    const [motivationMessage, setMotivationMessage] = useState('');
    const [submitting, setSubmitting] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const isQueued = nextPriority > 1;

    const handleSubmit = async (e: FormEvent) => {
        e.preventDefault();
        setError(null);
        setSubmitting(true);
        try {
            const next = await createSupervisionRequest(campaignId, {
                supervisorUserId: supervisor.userId,
                proposedTitleUk: proposedTitleUk.trim() || null,
                motivationMessage: motivationMessage.trim() || null,
            });
            onSubmitted(next);
            onHide();
        } catch (err) {
            setError(
                err instanceof ApiError
                    ? err.message
                    : 'Не вдалося надіслати заявку. Спробуйте ще раз.',
            );
        } finally {
            setSubmitting(false);
        }
    };

    return (
        <Modal show onHide={onHide} centered>
            <Form onSubmit={handleSubmit}>
                <Modal.Header closeButton>
                    <Modal.Title>
                        {isQueued
                            ? `Резервна заявка (пріоритет #${nextPriority})`
                            : 'Подання заявки на керівництво'}
                    </Modal.Title>
                </Modal.Header>
                <Modal.Body>
                    {error && (
                        <Alert variant="danger" className="py-2">
                            {error}
                        </Alert>
                    )}

                    <div className="bg-light rounded-3 p-3 mb-3">
                        <div className="fw-bold">{formatFullName(supervisor)}</div>
                        {(supervisor.position ||
                            supervisor.academicDegree ||
                            supervisor.academicTitle) && (
                            <div className="small text-muted">
                                {[
                                    supervisor.position,
                                    supervisor.academicDegree,
                                    supervisor.academicTitle,
                                ]
                                    .filter(Boolean)
                                    .join(' · ')}
                            </div>
                        )}
                        {supervisor.department && (
                            <div className="small text-muted mt-1">
                                <i className="bi bi-building me-1" />
                                {supervisor.department.shortName
                                    ? `${supervisor.department.shortName} — `
                                    : ''}
                                {supervisor.department.name}
                            </div>
                        )}
                        {supervisor.note && (
                            <div className="small mt-2 pt-2 border-top text-body-secondary">
                                <i className="bi bi-bookmark-star me-1 text-primary" />
                                {supervisor.note}
                            </div>
                        )}
                    </div>

                    <Alert variant={isQueued ? 'info' : 'primary'} className="py-2 small">
                        {isQueued ? (
                            <>
                                <i className="bi bi-clock-history me-2" />
                                Заявку буде додано до вашої резервної черги під пріоритетом{' '}
                                <strong>#{nextPriority}</strong>. Цей керівник не бачитиме її,
                                доки попередні заявки не будуть відхилені, відкликані або доки в
                                попереднього керівника не закінчаться вільні місця.
                            </>
                        ) : (
                            <>
                                <i className="bi bi-send me-2" />
                                Заявка матиме пріоритет <strong>#1</strong> і буде одразу
                                надіслана керівнику на розгляд.
                                {maxActiveRequests > 1 &&
                                    ' За потреби ви зможете додати резервних керівників у чергу.'}
                            </>
                        )}
                    </Alert>

                    <Form.Group className="mb-3">
                        <Form.Label htmlFor="request-proposed-title">
                            Орієнтовна тема роботи{' '}
                            <span className="text-muted fw-normal">(необов’язково)</span>
                        </Form.Label>
                        <Form.Control
                            id="request-proposed-title"
                            type="text"
                            value={proposedTitleUk}
                            onChange={(e) => setProposedTitleUk(e.target.value)}
                            maxLength={500}
                            placeholder="Напр.: Веб-система аналітики навчального процесу…"
                            disabled={submitting}
                        />
                        <Form.Text className="text-muted">
                            Можна залишити порожнім і узгодити точне формулювання з керівником
                            після закріплення.
                        </Form.Text>
                    </Form.Group>

                    <Form.Group>
                        <Form.Label htmlFor="request-motivation">
                            Мотивація / коментар{' '}
                            <span className="text-muted fw-normal">(необов’язково)</span>
                        </Form.Label>
                        <Form.Control
                            id="request-motivation"
                            as="textarea"
                            rows={4}
                            value={motivationMessage}
                            onChange={(e) => setMotivationMessage(e.target.value)}
                            maxLength={2000}
                            placeholder="Коротко опишіть ваші інтереси, технологічний стек або ідею роботи…"
                            disabled={submitting}
                        />
                    </Form.Group>
                </Modal.Body>
                <Modal.Footer>
                    <Button variant="outline-secondary" onClick={onHide} disabled={submitting}>
                        Скасувати
                    </Button>
                    <Button type="submit" variant="primary" disabled={submitting}>
                        {submitting ? (
                            <>
                                <Spinner size="sm" className="me-2" />
                                {isQueued ? 'Додавання…' : 'Надсилання…'}
                            </>
                        ) : isQueued ? (
                            <>
                                <i className="bi bi-clock-history me-2" />
                                Додати в чергу (#{nextPriority})
                            </>
                        ) : (
                            <>
                                <i className="bi bi-send me-2" />
                                Надіслати заявку
                            </>
                        )}
                    </Button>
                </Modal.Footer>
            </Form>
        </Modal>
    );
}

export default function StudentCampaignViews({
    workspace,
    onWorkspaceUpdated,
}: StudentCampaignViewsProps) {
    const navigate = useNavigate();
    const location = useLocation();
    const queryClient = useQueryClient();
    const { uiMode, campaign, supervisors, myThesis, myRequests } = workspace;
    const [selectedSupervisor, setSelectedSupervisor] = useState<CampaignSupervisorItem | null>(
        null,
    );
    const [withdrawingId, setWithdrawingId] = useState<number | null>(null);
    const [reordering, setReordering] = useState(false);
    const [showRequestHistory, setShowRequestHistory] = useState(false);
    const [actionError, setActionError] = useState<string | null>(null);
    const [actionSuccess, setActionSuccess] = useState<string | null>(null);
    const [openingThesisChat, setOpeningThesisChat] = useState(false);
    const [thesisChatError, setThesisChatError] = useState<string | null>(null);

    useEffect(() => {
        if (location.hash === '#supervisor-survey' && myThesis?.status === 'defended') {
            const target = document.getElementById('supervisor-survey');
            if (target) {
                target.scrollIntoView({ behavior: 'smooth', block: 'start' });
            }
        }
    }, [location.hash, myThesis?.status, myThesis?.defenseGrade]);

    const activeQueue = useMemo(
        () =>
            myRequests
                .filter((req) => req.status === 'pending' || req.status === 'queued')
                .sort((a, b) => a.priority - b.priority),
        [myRequests],
    );

    const queuedRequests = useMemo(
        () => activeQueue.filter((req) => req.status === 'queued'),
        [activeQueue],
    );

    const historyRequests = useMemo(
        () =>
            myRequests.filter(
                (req) => req.status !== 'pending' && req.status !== 'queued',
            ),
        [myRequests],
    );

    const activeRequestBySupervisorId = useMemo(() => {
        const map = new Map<number, { status: 'pending' | 'queued'; priority: number }>();
        for (const req of activeQueue) {
            if (req.status === 'pending' || req.status === 'queued') {
                map.set(req.supervisor.userId, {
                    status: req.status,
                    priority: req.priority,
                });
            }
        }
        return map;
    }, [activeQueue]);

    const supervisorById = useMemo(
        () => new Map(supervisors.map((s) => [s.userId, s])),
        [supervisors],
    );

    const nextPriority = activeQueue.length + 1;
    const limitReached = activeQueue.length >= campaign.maxActiveRequests;

    const handleWithdraw = async (req: CampaignSupervisionRequestItem) => {
        setActionError(null);
        setActionSuccess(null);
        setWithdrawingId(req.id);
        try {
            const hadQueued = queuedRequests.length > 0;
            const next = await withdrawSupervisionRequest(campaign.id, req.id);
            onWorkspaceUpdated(next);
            if (req.status === 'queued') {
                setActionSuccess('Резервну заявку прибрано з черги.');
            } else if (hadQueued && next.myRequests.some((r) => r.status === 'pending')) {
                setActionSuccess(
                    'Заявку відкликано. Наступну заявку з вашої черги автоматично надіслано керівнику на розгляд.',
                );
            } else {
                setActionSuccess('Заявку успішно відкликано.');
            }
        } catch (err) {
            setActionError(
                err instanceof ApiError
                    ? err.message
                    : 'Не вдалося відкликати заявку. Спробуйте ще раз.',
            );
        } finally {
            setWithdrawingId(null);
        }
    };

    const handleReorderQueued = async (fromIndex: number, toIndex: number) => {
        if (
            toIndex < 0 ||
            toIndex >= queuedRequests.length ||
            fromIndex === toIndex ||
            reordering
        ) {
            return;
        }
        const orderedIds = queuedRequests.map((r) => r.id);
        const [moved] = orderedIds.splice(fromIndex, 1);
        orderedIds.splice(toIndex, 0, moved);

        setActionError(null);
        setActionSuccess(null);
        setReordering(true);
        try {
            const next = await reorderSupervisionRequests(campaign.id, orderedIds);
            onWorkspaceUpdated(next);
            setActionSuccess('Порядок пріоритетів у черзі оновлено.');
        } catch (err) {
            setActionError(
                err instanceof ApiError
                    ? err.message
                    : 'Не вдалося змінити порядок заявок у черзі. Спробуйте ще раз.',
            );
        } finally {
            setReordering(false);
        }
    };

    const openRequestModal = (sup: CampaignSupervisorItem) => {
        setActionError(null);
        setActionSuccess(null);
        setSelectedSupervisor(sup);
    };

    const handleOpenThesisChat = async () => {
        if (!myThesis) return;
        setThesisChatError(null);
        setOpeningThesisChat(true);
        try {
            const room = await openThesisChat(myThesis.id);
            void queryClient.invalidateQueries({ queryKey: CHATS_LIST_KEY });
            void navigate(`/chats/${room.id}`);
        } catch (err) {
            setThesisChatError(
                err instanceof ApiError
                    ? err.message
                    : 'Не вдалося відкрити чат із науковим керівником.',
            );
        } finally {
            setOpeningThesisChat(false);
        }
    };

    if (uiMode === 'student_preparation') {
        return (
            <Card className="border-0 shadow-sm">
                <Card.Body className="p-4 text-center">
                    <i className="bi bi-hourglass-split fs-1 text-secondary mb-3 d-block" />
                    <h4 className="fw-bold mb-2">Кампанія готується до запуску</h4>
                    <p className="text-muted mb-0">
                        Адміністратор налаштовує списки керівників та графік. Щойно відкриється
                        етап вибору керівника, тут з’явиться перелік наукових керівників із
                        можливістю налаштування ранжування та подання заявок.
                    </p>
                </Card.Body>
            </Card>
        );
    }

    if (uiMode === 'student_unassigned_locked') {
        return (
            <div className="d-flex flex-column gap-4">
                <Alert variant="warning" className="shadow-sm border-0 p-4 mb-0">
                    <div className="d-flex align-items-start gap-3">
                        <i className="bi bi-exclamation-triangle-fill fs-3 text-warning" />
                        <div>
                            <h5 className="fw-bold mb-1">
                                Етап вибору керівника вже завершено
                            </h5>
                            <p className="mb-0">
                                За вами ще не закріплено наукового керівника в цій кампанії.
                                Зверніться до відповідального адміністратора вашої кафедри або
                                очікуйте ручного розподілу — щойно керівника буде призначено, тут
                                автоматично відкриється робочий простір вашої кваліфікаційної
                                роботи.
                            </p>
                        </div>
                    </div>
                </Alert>

                {myRequests.length > 0 && (
                    <Card className="border-0 shadow-sm">
                        <Card.Header className="bg-white py-3">
                            <button
                                type="button"
                                className="btn btn-link p-0 text-decoration-none d-flex align-items-center justify-content-between w-100 text-body"
                                onClick={() => setShowRequestHistory((prev) => !prev)}
                                aria-expanded={showRequestHistory}
                                aria-controls="locked-request-history-collapse"
                            >
                                <span className="fw-bold fs-6">
                                    <i className="bi bi-clock-history me-2 text-muted" />
                                    Історія моїх заявок ({myRequests.length})
                                </span>
                                <span className="small text-muted">
                                    {showRequestHistory ? 'Згорнути' : 'Показати'}
                                    <i
                                        className={`bi ${showRequestHistory ? 'bi-chevron-up' : 'bi-chevron-down'} ms-1`}
                                    />
                                </span>
                            </button>
                        </Card.Header>
                        <Collapse in={showRequestHistory}>
                            <div id="locked-request-history-collapse">
                                <Card.Body className="d-flex flex-column gap-3">
                                    {myRequests.map((req) => {
                                        const meta = SUPERVISION_REQUEST_STATUS_META[req.status];
                                        return (
                                            <div key={req.id} className="border rounded-3 p-3">
                                                <div className="d-flex flex-wrap justify-content-between align-items-start gap-2 mb-1">
                                                    <div className="fw-semibold">
                                                        <Link
                                                            to={`/users/${req.supervisor.userId}`}
                                                            className="entity-link"
                                                        >
                                                            {formatFullName(req.supervisor)}
                                                        </Link>
                                                    </div>
                                                    <Badge bg={meta.badgeBg} text={meta.badgeText}>
                                                        <i className={`bi ${meta.icon} me-1`} />
                                                        {meta.label}
                                                    </Badge>
                                                </div>
                                                {req.proposedTitleUk && (
                                                    <div className="small mb-1">
                                                        <span className="text-muted">Тема: </span>
                                                        {req.proposedTitleUk}
                                                    </div>
                                                )}
                                                {req.statusReason && (
                                                    <div className="small text-muted mt-1">
                                                        <i className="bi bi-info-circle me-1" />
                                                        {req.statusReason}
                                                    </div>
                                                )}
                                                {req.supervisorComment && (
                                                    <div className="small text-body-secondary bg-light rounded-2 p-2 mt-2">
                                                        <strong>Коментар керівника:</strong>{' '}
                                                        {req.supervisorComment}
                                                    </div>
                                                )}
                                            </div>
                                        );
                                    })}
                                </Card.Body>
                            </div>
                        </Collapse>
                    </Card>
                )}
            </div>
        );
    }

    if (uiMode === 'student_selection') {
        return (
            <div className="d-flex flex-column gap-4">
                {campaign.description && (
                    <Alert variant="light" className="border shadow-sm mb-0">
                        <div className="fw-semibold small text-uppercase text-muted mb-1">
                            Інформація від підрозділу
                        </div>
                        <div style={{ whiteSpace: 'pre-line' }}>{campaign.description}</div>
                    </Alert>
                )}

                {actionError && (
                    <Alert
                        variant="danger"
                        dismissible
                        onClose={() => setActionError(null)}
                        className="mb-0"
                    >
                        {actionError}
                    </Alert>
                )}

                {actionSuccess && (
                    <Alert
                        variant="success"
                        dismissible
                        onClose={() => setActionSuccess(null)}
                        className="mb-0"
                    >
                        <i className="bi bi-check-circle-fill me-2" />
                        {actionSuccess}
                    </Alert>
                )}

                <Card className="border-primary-subtle bg-primary-subtle border shadow-sm">
                    <Card.Body className="d-flex flex-column flex-md-row align-items-md-center justify-content-between gap-3">
                        <div>
                            <div className="fw-bold text-primary-emphasis mb-1">
                                <i className="bi bi-mortarboard me-2" />
                                Етап вибору наукового керівника відкрито
                            </div>
                            <div className="small text-body-secondary">
                                Список керівників уже впорядковано за збалансованим профілем
                                оцінювання. За потреби налаштуйте власні пріоритети ранжування,
                                порівняйте обраних кандидатів та{' '}
                                {campaign.maxActiveRequests > 1 ? (
                                    <>
                                        сформуйте чергу заявок за пріоритетом (до{' '}
                                        <strong>{campaign.maxActiveRequests}</strong>): на розгляд
                                        керівнику надсилається лише заявка <strong>#1</strong>, а
                                        наступні активуються автоматично у разі відмови,
                                        відкликання або заповнення квоти.
                                    </>
                                ) : (
                                    <>подайте заявку обраному науковому керівнику.</>
                                )}
                            </div>
                        </div>
                        {campaign.selectionEndsAt && (
                            <div className="text-md-end flex-shrink-0">
                                <div className="small text-muted">Дедлайн вибору</div>
                                <div className="fw-bold">
                                    {formatDateTimeShort(campaign.selectionEndsAt)}
                                </div>
                            </div>
                        )}
                    </Card.Body>
                </Card>

                <Card className="border-0 shadow-sm">
                    <Card.Header className="bg-white py-3 d-flex flex-wrap align-items-center justify-content-between gap-2">
                        <div className="d-flex align-items-center gap-2">
                            <h5 className="mb-0 fw-bold fs-6">
                                {campaign.maxActiveRequests > 1
                                    ? 'Моя черга заявок на керівництво'
                                    : 'Мої заявки на керівництво'}
                            </h5>
                            <Badge
                                bg={limitReached ? 'warning' : 'primary-subtle'}
                                text={limitReached ? 'dark' : 'primary'}
                            >
                                У черзі: {activeQueue.length} / {campaign.maxActiveRequests}
                            </Badge>
                        </div>
                        {limitReached && (
                            <span className="small text-muted">
                                Досягнуто ліміт черги заявок. Щоб додати іншого керівника,
                                приберіть або відкличте одну з поточних.
                            </span>
                        )}
                    </Card.Header>
                    <Card.Body>
                        {activeQueue.length === 0 && historyRequests.length === 0 ? (
                            <div className="text-muted small text-center py-2">
                                Ви ще не подавали заявок у цій кампанії. Оберіть наукового
                                керівника нижче та натисніть «Подати заявку».
                            </div>
                        ) : (
                            <div className="d-flex flex-column gap-3">
                                {activeQueue.length > 0 ? (
                                    <div className="d-flex flex-column gap-3">
                                        {activeQueue.map((req) => {
                                            const isPending = req.status === 'pending';
                                            const queuedIdx = queuedRequests.findIndex(
                                                (q) => q.id === req.id,
                                            );
                                            const supInfo = supervisorById.get(
                                                req.supervisor.userId,
                                            );
                                            const queuedSupervisorFull =
                                                !isPending &&
                                                supInfo !== undefined &&
                                                supInfo.remainingSlots !== null &&
                                                supInfo.remainingSlots <= 0;

                                            return (
                                                <div
                                                    key={req.id}
                                                    className={`border rounded-3 p-3 d-flex flex-column gap-2 ${
                                                        isPending
                                                            ? 'border-primary-subtle bg-primary-subtle bg-opacity-10'
                                                            : ''
                                                    }`}
                                                >
                                                    <div className="d-flex flex-wrap align-items-start justify-content-between gap-2">
                                                        <div className="d-flex align-items-start gap-2">
                                                            <Badge
                                                                bg={
                                                                    isPending
                                                                        ? 'primary'
                                                                        : 'secondary'
                                                                }
                                                                className="mt-1 px-2 py-1"
                                                                title={`Пріоритет #${req.priority}`}
                                                            >
                                                                #{req.priority}
                                                            </Badge>
                                                            <div>
                                                                <div className="fw-bold">
                                                                    <Link
                                                                        to={`/users/${req.supervisor.userId}`}
                                                                        className="entity-link"
                                                                    >
                                                                        {formatFullName(
                                                                            req.supervisor,
                                                                        )}
                                                                    </Link>
                                                                </div>
                                                                <div className="small text-muted">
                                                                    {[
                                                                        req.supervisor
                                                                            .departmentShortName ||
                                                                            req.supervisor
                                                                                .departmentName,
                                                                        req.supervisor.position,
                                                                        req.supervisor
                                                                            .academicDegree,
                                                                    ]
                                                                        .filter(Boolean)
                                                                        .join(' · ')}
                                                                </div>
                                                            </div>
                                                        </div>
                                                        <div className="d-flex flex-wrap align-items-center gap-2">
                                                            {isPending ? (
                                                                <Badge bg="primary">
                                                                    <i className="bi bi-hourglass-split me-1" />
                                                                    На розгляді у керівника
                                                                </Badge>
                                                            ) : (
                                                                <Badge bg="info" text="dark">
                                                                    <i className="bi bi-clock-history me-1" />
                                                                    У черзі · резерв
                                                                </Badge>
                                                            )}

                                                            {!isPending &&
                                                                queuedRequests.length > 1 && (
                                                                    <ButtonGroup size="sm">
                                                                        <Button
                                                                            variant="outline-secondary"
                                                                            disabled={
                                                                                reordering ||
                                                                                withdrawingId !==
                                                                                    null ||
                                                                                queuedIdx <= 0
                                                                            }
                                                                            onClick={() =>
                                                                                handleReorderQueued(
                                                                                    queuedIdx,
                                                                                    queuedIdx - 1,
                                                                                )
                                                                            }
                                                                            title="Підвищити пріоритет у черзі"
                                                                            aria-label="Підвищити пріоритет"
                                                                        >
                                                                            <i className="bi bi-arrow-up" />
                                                                        </Button>
                                                                        <Button
                                                                            variant="outline-secondary"
                                                                            disabled={
                                                                                reordering ||
                                                                                withdrawingId !==
                                                                                    null ||
                                                                                queuedIdx < 0 ||
                                                                                queuedIdx >=
                                                                                    queuedRequests.length -
                                                                                        1
                                                                            }
                                                                            onClick={() =>
                                                                                handleReorderQueued(
                                                                                    queuedIdx,
                                                                                    queuedIdx + 1,
                                                                                )
                                                                            }
                                                                            title="Знизити пріоритет у черзі"
                                                                            aria-label="Знизити пріоритет"
                                                                        >
                                                                            <i className="bi bi-arrow-down" />
                                                                        </Button>
                                                                    </ButtonGroup>
                                                                )}

                                                            <Button
                                                                size="sm"
                                                                variant="outline-secondary"
                                                                disabled={
                                                                    reordering ||
                                                                    withdrawingId === req.id
                                                                }
                                                                title={
                                                                    isPending &&
                                                                    queuedRequests.length > 0
                                                                        ? 'Після відкликання наступна заявка з черги (#2) автоматично піде на розгляд'
                                                                        : undefined
                                                                }
                                                                onClick={() => handleWithdraw(req)}
                                                            >
                                                                {withdrawingId === req.id ? (
                                                                    <Spinner size="sm" />
                                                                ) : isPending ? (
                                                                    <>
                                                                        <i className="bi bi-arrow-return-left me-1" />
                                                                        Відкликати
                                                                    </>
                                                                ) : (
                                                                    <>
                                                                        <i className="bi bi-x-lg me-1" />
                                                                        Прибрати
                                                                    </>
                                                                )}
                                                            </Button>
                                                        </div>
                                                    </div>

                                                    {queuedSupervisorFull && (
                                                        <div className="small text-warning-emphasis bg-warning-subtle rounded-2 px-2 py-1">
                                                            <i className="bi bi-exclamation-triangle me-1" />
                                                            У цього керівника наразі немає вільних
                                                            місць. Якщо місця не з’являться до
                                                            переходу черги, заявку буде автоматично
                                                            пропущено.
                                                        </div>
                                                    )}

                                                    {req.proposedTitleUk && (
                                                        <div className="small">
                                                            <span className="text-muted">
                                                                Орієнтовна тема:{' '}
                                                            </span>
                                                            <span className="fw-medium">
                                                                {req.proposedTitleUk}
                                                            </span>
                                                        </div>
                                                    )}

                                                    {req.motivationMessage && (
                                                        <div
                                                            className="small text-body-secondary"
                                                            style={{ whiteSpace: 'pre-line' }}
                                                        >
                                                            {req.motivationMessage}
                                                        </div>
                                                    )}

                                                    <div className="small text-muted d-flex flex-wrap gap-3">
                                                        {isPending ? (
                                                            <span>
                                                                Передано на розгляд:{' '}
                                                                {formatDateTimeShort(
                                                                    req.activatedAt ??
                                                                        req.createdAt,
                                                                )}
                                                            </span>
                                                        ) : (
                                                            <span>
                                                                Додано в чергу:{' '}
                                                                {formatDateTimeShort(req.createdAt)}{' '}
                                                                · Керівник побачить заявку після
                                                                переходу черги
                                                            </span>
                                                        )}
                                                    </div>
                                                </div>
                                            );
                                        })}
                                    </div>
                                ) : (
                                    <div className="text-muted small text-center py-1">
                                        У вас немає активних заявок у черзі. Оберіть наукового
                                        керівника нижче та натисніть «Подати заявку».
                                    </div>
                                )}

                                {historyRequests.length > 0 && (
                                    <div className="pt-3 border-top">
                                        <button
                                            type="button"
                                            className="btn btn-link p-0 text-decoration-none d-flex align-items-center justify-content-between w-100 text-muted"
                                            onClick={() => setShowRequestHistory((prev) => !prev)}
                                            aria-expanded={showRequestHistory}
                                            aria-controls="student-request-history-collapse"
                                        >
                                            <span className="small fw-semibold text-uppercase">
                                                <i className="bi bi-clock-history me-1" />
                                                Історія заявок ({historyRequests.length})
                                            </span>
                                            <span className="small">
                                                {showRequestHistory ? 'Згорнути' : 'Показати'}
                                                <i
                                                    className={`bi ${showRequestHistory ? 'bi-chevron-up' : 'bi-chevron-down'} ms-1`}
                                                />
                                            </span>
                                        </button>

                                        <Collapse in={showRequestHistory}>
                                            <div id="student-request-history-collapse">
                                                <div className="d-flex flex-column gap-3 pt-3">
                                                    {historyRequests.map((req) => {
                                                        const meta =
                                                            SUPERVISION_REQUEST_STATUS_META[
                                                                req.status
                                                            ];
                                                        return (
                                                            <div
                                                                key={req.id}
                                                                className="border rounded-3 p-3 d-flex flex-column gap-2 bg-light bg-opacity-50"
                                                            >
                                                                <div className="d-flex flex-wrap align-items-start justify-content-between gap-2">
                                                                    <div>
                                                                        <div className="fw-bold">
                                                                            <Link
                                                                                to={`/users/${req.supervisor.userId}`}
                                                                                className="entity-link"
                                                                            >
                                                                                {formatFullName(
                                                                                    req.supervisor,
                                                                                )}
                                                                            </Link>
                                                                        </div>
                                                                        <div className="small text-muted">
                                                                            {[
                                                                                req.supervisor
                                                                                    .departmentShortName ||
                                                                                    req.supervisor
                                                                                        .departmentName,
                                                                                req.supervisor
                                                                                    .position,
                                                                                req.supervisor
                                                                                    .academicDegree,
                                                                            ]
                                                                                .filter(Boolean)
                                                                                .join(' · ')}
                                                                        </div>
                                                                    </div>
                                                                    <Badge
                                                                        bg={meta.badgeBg}
                                                                        text={meta.badgeText}
                                                                    >
                                                                        <i
                                                                            className={`bi ${meta.icon} me-1`}
                                                                        />
                                                                        {meta.label}
                                                                    </Badge>
                                                                </div>

                                                                {req.statusReason && (
                                                                    <div className="small text-muted">
                                                                        <i className="bi bi-info-circle me-1" />
                                                                        {req.statusReason}
                                                                    </div>
                                                                )}

                                                                {req.proposedTitleUk && (
                                                                    <div className="small">
                                                                        <span className="text-muted">
                                                                            Орієнтовна тема:{' '}
                                                                        </span>
                                                                        <span className="fw-medium">
                                                                            {req.proposedTitleUk}
                                                                        </span>
                                                                    </div>
                                                                )}

                                                                {req.supervisorComment && (
                                                                    <div
                                                                        className="small bg-white rounded-2 p-2 border-start border-3 border-secondary"
                                                                        style={{
                                                                            whiteSpace: 'pre-line',
                                                                        }}
                                                                    >
                                                                        <div className="fw-semibold text-muted mb-1">
                                                                            Коментар керівника:
                                                                        </div>
                                                                        {req.supervisorComment}
                                                                    </div>
                                                                )}

                                                                <div className="small text-muted d-flex flex-wrap gap-3">
                                                                    <span>
                                                                        Подано:{' '}
                                                                        {formatDateTimeShort(
                                                                            req.createdAt,
                                                                        )}
                                                                    </span>
                                                                    {req.decidedAt && (
                                                                        <span>
                                                                            Завершено:{' '}
                                                                            {formatDateTimeShort(
                                                                                req.decidedAt,
                                                                            )}
                                                                        </span>
                                                                    )}
                                                                </div>
                                                            </div>
                                                        );
                                                    })}
                                                </div>
                                            </div>
                                        </Collapse>
                                    </div>
                                )}
                            </div>
                        )}
                    </Card.Body>
                </Card>

                <TopsisSelectionView
                    campaignId={campaign.id}
                    supervisors={supervisors}
                    maxActiveRequests={campaign.maxActiveRequests}
                    activeRequestBySupervisorId={activeRequestBySupervisorId}
                    nextPriority={nextPriority}
                    limitReached={limitReached}
                    onRequestSupervisor={openRequestModal}
                />

                {selectedSupervisor && (
                    <SubmitRequestModal
                        campaignId={campaign.id}
                        supervisor={selectedSupervisor}
                        nextPriority={nextPriority}
                        maxActiveRequests={campaign.maxActiveRequests}
                        onHide={() => setSelectedSupervisor(null)}
                        onSubmitted={(next) => {
                            const createdPriority = nextPriority;
                            onWorkspaceUpdated(next);
                            setActionSuccess(
                                createdPriority === 1
                                    ? `Заявку науковому керівнику ${formatFullName(selectedSupervisor)} успішно надіслано на розгляд (#1).`
                                    : `Резервну заявку науковому керівнику ${formatFullName(selectedSupervisor)} додано до черги (пріоритет #${createdPriority}).`,
                            );
                        }}
                    />
                )}
            </div>
        );
    }

    // Режими, коли студент уже має закріплену роботу (work_in_progress / defense / completed)
    if (!myThesis) {
        return null;
    }

    const thesisStatusMeta = THESIS_STATUS_META[myThesis.status];
    const hasDefenseGrade =
        myThesis.defenseGrade !== null && myThesis.defenseGrade !== undefined;
    const defenseGradeScale = hasDefenseGrade
        ? getDefenseGradeScale(myThesis.defenseGrade!)
        : null;
    const surveyPending =
        myThesis.status === 'defended' &&
        hasDefenseGrade &&
        !myThesis.hasSubmittedReview;

    return (
        <div className="d-flex flex-column gap-4">
            {thesisChatError && (
                <Alert
                    variant="danger"
                    dismissible
                    onClose={() => setThesisChatError(null)}
                    className="mb-0"
                >
                    {thesisChatError}
                </Alert>
            )}

            {surveyPending && defenseGradeScale && (
                <Alert
                    variant="warning"
                    className="border-0 shadow-sm mb-0 d-flex flex-column flex-md-row align-items-md-center justify-content-between gap-3"
                >
                    <div className="d-flex align-items-start gap-2">
                        <i className="bi bi-star-fill fs-4 text-warning-emphasis flex-shrink-0" />
                        <div>
                            <div className="fw-bold">
                                Вітаємо із захистом! Оцінку ({myThesis.defenseGrade} / 100 ·{' '}
                                {defenseGradeScale.ects}) виставлено
                            </div>
                            <div className="small">
                                Тепер відкрито анонімне опитування про співпрацю з вашим
                                науковим керівником — ваші оцінки допоможуть майбутнім
                                студентам під час вибору.
                            </div>
                        </div>
                    </div>
                    <Button
                        size="sm"
                        variant="warning"
                        className="fw-semibold flex-shrink-0"
                        onClick={() =>
                            document
                                .getElementById('supervisor-survey')
                                ?.scrollIntoView({ behavior: 'smooth', block: 'start' })
                        }
                    >
                        <i className="bi bi-pencil-square me-1" />
                        Пройти опитування
                    </Button>
                </Alert>
            )}

            <Row className="g-4">
                <Col lg={8}>
                    <Card className="border-0 shadow-sm h-100">
                        <Card.Body className="p-4">
                            <div className="d-flex flex-wrap align-items-center justify-content-between gap-2 mb-3">
                                <span className="text-uppercase small fw-semibold text-muted">
                                    Моя кваліфікаційна робота
                                </span>
                                <div className="d-flex flex-wrap align-items-center gap-2">
                                    <Badge bg={thesisStatusMeta.badgeBg}>
                                        {thesisStatusMeta.label}
                                    </Badge>
                                    {hasDefenseGrade && defenseGradeScale && (
                                        <Badge bg={defenseGradeScale.badgeBg}>
                                            <i className="bi bi-award-fill me-1" />
                                            {myThesis.defenseGrade} / 100 ·{' '}
                                            {defenseGradeScale.ects} ({defenseGradeScale.national})
                                        </Badge>
                                    )}
                                </div>
                            </div>

                            <h4 className="fw-bold mb-2">
                                {myThesis.titleUk || 'Тему кваліфікаційної роботи ще не затверджено'}
                            </h4>
                            {myThesis.titleEn && (
                                <p className="text-muted fst-italic mb-3">{myThesis.titleEn}</p>
                            )}

                            <div className="small text-muted d-flex flex-wrap gap-3 mb-4">
                                <span>
                                    <i className="bi bi-calendar-check me-1" />
                                    Керівника закріплено:{' '}
                                    <strong>{formatDateTimeShort(myThesis.assignedAt)}</strong>
                                </span>
                                {myThesis.deadlinesMetPercent !== null &&
                                    myThesis.deadlinesMetPercent !== undefined && (
                                        <span>
                                            <i className="bi bi-speedometer2 me-1 text-primary" />
                                            Дотримання дедлайнів:{' '}
                                            <strong>
                                                {Math.round(myThesis.deadlinesMetPercent)}%
                                            </strong>
                                        </span>
                                    )}
                                {myThesis.defendedAt && (
                                    <span>
                                        <i className="bi bi-award me-1 text-success" />
                                        Дата захисту:{' '}
                                        <strong>{formatDateTimeShort(myThesis.defendedAt)}</strong>
                                    </span>
                                )}
                                {hasDefenseGrade && defenseGradeScale && (
                                    <span>
                                        <i className="bi bi-patch-check me-1 text-primary" />
                                        Оцінка захисту:{' '}
                                        <strong>
                                            {myThesis.defenseGrade} / 100 ({defenseGradeScale.ects},{' '}
                                            {defenseGradeScale.national})
                                        </strong>
                                    </span>
                                )}
                            </div>

                            {uiMode === 'student_work_in_progress' && (
                                <Alert variant="info" className="mb-0 border-0">
                                    <div className="fw-semibold mb-1">
                                        <i className="bi bi-journal-code me-2" />
                                        Робочий простір виконання
                                    </div>
                                    <div className="small">
                                        Узгодьте та подайте тему роботи нижче, відстежуйте
                                        контрольні дедлайни кампанії та керівника у графіку чи
                                        в окремому{' '}
                                        <Link
                                            to={`/calendar?campaignId=${campaign.id}`}
                                            className="alert-link"
                                        >
                                            Календарі
                                        </Link>
                                        , а робочі деталі обговорюйте в особистому чаті з
                                        науковим керівником.
                                    </div>
                                </Alert>
                            )}

                            {uiMode === 'student_defense' && (
                                <Alert
                                    variant={hasDefenseGrade ? 'success' : 'warning'}
                                    className="mb-0 border-0"
                                >
                                    <div className="fw-semibold mb-1">
                                        <i className="bi bi-award me-2" />
                                        {hasDefenseGrade
                                            ? 'Захист завершено та оцінено'
                                            : 'Підготовка до захисту'}
                                    </div>
                                    <div className="small">
                                        {hasDefenseGrade ? (
                                            <>
                                                Вашу кваліфікаційну роботу оцінено на{' '}
                                                <strong>
                                                    {myThesis.defenseGrade} / 100
                                                </strong>
                                                .{' '}
                                                {myThesis.hasSubmittedReview
                                                    ? 'Дякуємо за проходження анонімного опитування про керівника!'
                                                    : 'Не забудьте заповнити анонімне опитування про співпрацю з керівником нижче.'}
                                            </>
                                        ) : (
                                            <>
                                                Кампанія перейшла до етапу подання та захисту
                                                {campaign.defenseStartsAt ||
                                                campaign.defenseEndsAt
                                                    ? ` (${formatDateTimeShort(campaign.defenseStartsAt)} — ${formatDateTimeShort(campaign.defenseEndsAt)})`
                                                    : ''}
                                                . Перевірте коректність затвердженої теми та
                                                виконайте усі фінальні контрольні етапи перед
                                                захистом.
                                            </>
                                        )}
                                    </div>
                                </Alert>
                            )}

                            {uiMode === 'student_completed' && (
                                <Alert variant="success" className="mb-0 border-0">
                                    <div className="fw-semibold mb-1">
                                        <i className="bi bi-check-circle-fill me-2" />
                                        Підсумки кваліфікаційної роботи
                                    </div>
                                    <div className="small">
                                        Роботу зафіксовано в архіві кампанії. Після виставлення
                                        підсумкової оцінки захисту відкривається анонімне
                                        опитування про співпрацю з науковим керівником — воно
                                        допоможе наступним потокам студентів під час вибору.
                                    </div>
                                </Alert>
                            )}
                        </Card.Body>
                    </Card>
                </Col>

                <Col lg={4}>
                    <Card className="border-0 shadow-sm h-100">
                        <Card.Body className="p-4 d-flex flex-column">
                            <div className="text-uppercase small fw-semibold text-muted mb-3">
                                Науковий керівник
                            </div>
                            <h5 className="fw-bold mb-1">
                                <Link
                                    to={`/users/${myThesis.supervisor.userId}`}
                                    className="entity-link"
                                >
                                    {formatFullName(myThesis.supervisor)}
                                </Link>
                            </h5>
                            {(myThesis.supervisor.position ||
                                myThesis.supervisor.academicDegree ||
                                myThesis.supervisor.academicTitle) && (
                                <div className="small text-muted mb-3">
                                    {[
                                        myThesis.supervisor.position,
                                        myThesis.supervisor.academicDegree,
                                        myThesis.supervisor.academicTitle,
                                    ]
                                        .filter(Boolean)
                                        .join(' · ')}
                                </div>
                            )}

                            <div className="d-flex flex-column gap-2 small">
                                {myThesis.supervisor.departmentName && (
                                    <div>
                                        <i className="bi bi-building me-2 text-muted" />
                                        {myThesis.supervisor.departmentShortName
                                            ? `${myThesis.supervisor.departmentShortName} — `
                                            : ''}
                                        {myThesis.supervisor.departmentName}
                                    </div>
                                )}
                                <div>
                                    <i className="bi bi-envelope me-2 text-muted" />
                                    <a href={`mailto:${myThesis.supervisor.email}`}>
                                        {myThesis.supervisor.email}
                                    </a>
                                </div>
                            </div>

                            <div className="mt-auto pt-3">
                                <Button
                                    variant="primary"
                                    size="sm"
                                    className="w-100"
                                    disabled={openingThesisChat}
                                    onClick={() => void handleOpenThesisChat()}
                                >
                                    {openingThesisChat ? (
                                        <>
                                            <Spinner size="sm" className="me-2" />
                                            Відкриття чату…
                                        </>
                                    ) : (
                                        <>
                                            <i className="bi bi-chat-dots me-2" />
                                            Чат з керівником
                                        </>
                                    )}
                                </Button>
                            </div>
                        </Card.Body>
                    </Card>
                </Col>
            </Row>

            {surveyPending && (
                <AnonymousReviewCard
                    campaignId={campaign.id}
                    myThesis={myThesis}
                    onWorkspaceUpdated={onWorkspaceUpdated}
                />
            )}

            <ThesisTopicCard
                campaign={campaign}
                myThesis={myThesis}
                onWorkspaceUpdated={onWorkspaceUpdated}
            />

            {!surveyPending && myThesis.status === 'defended' && (
                <AnonymousReviewCard
                    campaignId={campaign.id}
                    myThesis={myThesis}
                    onWorkspaceUpdated={onWorkspaceUpdated}
                />
            )}
        </div>
    );
}
