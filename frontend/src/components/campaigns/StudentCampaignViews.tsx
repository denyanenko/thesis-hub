import { useMemo, useState, type FormEvent } from 'react';
import Alert from 'react-bootstrap/Alert';
import Badge from 'react-bootstrap/Badge';
import Button from 'react-bootstrap/Button';
import Card from 'react-bootstrap/Card';
import Col from 'react-bootstrap/Col';
import Form from 'react-bootstrap/Form';
import Modal from 'react-bootstrap/Modal';
import Nav from 'react-bootstrap/Nav';
import Row from 'react-bootstrap/Row';
import Spinner from 'react-bootstrap/Spinner';
import {
    createSupervisionRequest,
    withdrawSupervisionRequest,
    type CampaignSupervisorItem,
    type CampaignWorkspaceResponse,
} from '../../api/campaigns';
import { ApiError } from '../../api/client';
import { useProgressiveList } from '../../hooks/useProgressiveList';
import SearchInput from '../SearchInput';
import AnonymousReviewCard from './AnonymousReviewCard';
import {
    formatDateTimeShort,
    formatFullName,
    SUPERVISION_REQUEST_STATUS_META,
    THESIS_STATUS_META,
} from './campaignLabels';
import TopsisSelectionView from './TopsisSelectionView';

interface StudentCampaignViewsProps {
    workspace: CampaignWorkspaceResponse;
    onWorkspaceUpdated: (next: CampaignWorkspaceResponse) => void;
}

interface SubmitRequestModalProps {
    campaignId: number;
    supervisor: CampaignSupervisorItem;
    onHide: () => void;
    onSubmitted: (next: CampaignWorkspaceResponse) => void;
}

function SubmitRequestModal({
    campaignId,
    supervisor,
    onHide,
    onSubmitted,
}: SubmitRequestModalProps) {
    const [proposedTitleUk, setProposedTitleUk] = useState('');
    const [motivationMessage, setMotivationMessage] = useState('');
    const [submitting, setSubmitting] = useState(false);
    const [error, setError] = useState<string | null>(null);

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
                    <Modal.Title>Подання заявки на керівництво</Modal.Title>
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
                                Надсилання…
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
    const { uiMode, campaign, supervisors, myThesis, myRequests } = workspace;
    const [selectionTab, setSelectionTab] = useState<'catalog' | 'topsis'>('catalog');
    const [searchQuery, setSearchQuery] = useState('');
    const [onlyAvailable, setOnlyAvailable] = useState(false);
    const [selectedSupervisor, setSelectedSupervisor] = useState<CampaignSupervisorItem | null>(
        null,
    );
    const [withdrawingId, setWithdrawingId] = useState<number | null>(null);
    const [actionError, setActionError] = useState<string | null>(null);
    const [actionSuccess, setActionSuccess] = useState<string | null>(null);

    const pendingRequests = useMemo(
        () => myRequests.filter((req) => req.status === 'pending'),
        [myRequests],
    );

    const pendingSupervisorIds = useMemo(
        () => new Set(pendingRequests.map((req) => req.supervisor.userId)),
        [pendingRequests],
    );

    const limitReached = pendingRequests.length >= campaign.maxActiveRequests;

    const filteredSupervisors = useMemo(() => {
        const needle = searchQuery.trim().toLocaleLowerCase('uk');
        return supervisors.filter((s) => {
            if (onlyAvailable && s.remainingSlots !== null && s.remainingSlots <= 0) {
                return false;
            }
            if (!needle) return true;
            const hay = [
                s.lastName,
                s.firstName,
                s.patronymic,
                s.academicDegree,
                s.academicTitle,
                s.position,
                s.researchInterests,
                s.department?.name,
                s.department?.shortName,
                s.note,
            ]
                .filter(Boolean)
                .join(' ')
                .toLocaleLowerCase('uk');
            return hay.includes(needle);
        });
    }, [supervisors, searchQuery, onlyAvailable]);

    const {
        visibleItems: visibleSupervisors,
        hasMore: hasMoreSupervisors,
        remainingCount: remainingSupervisorsCount,
        nextBatchSize: nextSupervisorsBatch,
        loadMore: loadMoreSupervisors,
        sentinelRef: supervisorsSentinelRef,
    } = useProgressiveList(filteredSupervisors, {
        initialCount: 24,
        step: 24,
    });

    const handleWithdraw = async (requestId: number) => {
        setActionError(null);
        setActionSuccess(null);
        setWithdrawingId(requestId);
        try {
            const next = await withdrawSupervisionRequest(campaign.id, requestId);
            onWorkspaceUpdated(next);
            setActionSuccess('Заявку успішно відкликано.');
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

    const openRequestModal = (sup: CampaignSupervisorItem) => {
        setActionError(null);
        setActionSuccess(null);
        setSelectedSupervisor(sup);
    };

    if (uiMode === 'student_preparation') {
        return (
            <Card className="border-0 shadow-sm">
                <Card.Body className="p-4 text-center">
                    <i className="bi bi-hourglass-split fs-1 text-secondary mb-3 d-block" />
                    <h4 className="fw-bold mb-2">Кампанія готується до запуску</h4>
                    <p className="text-muted mb-0">
                        Адміністратор налаштовує списки керівників та графік. Щойно відкриється
                        етап вибору керівника, тут з’явиться каталог викладачів та інструмент
                        підбору.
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
                            <h5 className="mb-0 fw-bold fs-6">
                                Історія моїх заявок ({myRequests.length})
                            </h5>
                        </Card.Header>
                        <Card.Body className="d-flex flex-column gap-3">
                            {myRequests.map((req) => {
                                const meta = SUPERVISION_REQUEST_STATUS_META[req.status];
                                return (
                                    <div key={req.id} className="border rounded-3 p-3">
                                        <div className="d-flex flex-wrap justify-content-between align-items-start gap-2 mb-1">
                                            <div className="fw-semibold">
                                                {formatFullName(req.supervisor)}
                                            </div>
                                            <Badge bg={meta.badgeBg}>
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
                                <i className="bi bi-sliders me-2" />
                                Етап вибору наукового керівника відкрито
                            </div>
                            <div className="small text-body-secondary">
                                Перегляньте каталог керівників або скористайтеся двофазовим
                                інтелектуальним підбором (TOPSIS), щоб порівняти кандидатів за
                                вашими пріоритетами та подати заявку (до{' '}
                                <strong>{campaign.maxActiveRequests}</strong> активних одночасно).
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
                            <h5 className="mb-0 fw-bold fs-6">Мої заявки на керівництво</h5>
                            <Badge
                                bg={limitReached ? 'warning' : 'primary-subtle'}
                                text={limitReached ? 'dark' : 'primary'}
                            >
                                Активних: {pendingRequests.length} / {campaign.maxActiveRequests}
                            </Badge>
                        </div>
                        {limitReached && (
                            <span className="small text-muted">
                                Досягнуто ліміт активних заявок. Щоб подати нову, відкличте одну з
                                поточних.
                            </span>
                        )}
                    </Card.Header>
                    <Card.Body>
                        {myRequests.length === 0 ? (
                            <div className="text-muted small text-center py-2">
                                Ви ще не подавали заявок у цій кампанії. Оберіть наукового
                                керівника нижче та натисніть «Подати заявку».
                            </div>
                        ) : (
                            <div className="d-flex flex-column gap-3">
                                {myRequests.map((req) => {
                                    const meta = SUPERVISION_REQUEST_STATUS_META[req.status];
                                    const isPending = req.status === 'pending';
                                    return (
                                        <div
                                            key={req.id}
                                            className="border rounded-3 p-3 d-flex flex-column gap-2"
                                        >
                                            <div className="d-flex flex-wrap align-items-start justify-content-between gap-2">
                                                <div>
                                                    <div className="fw-bold">
                                                        {formatFullName(req.supervisor)}
                                                    </div>
                                                    <div className="small text-muted">
                                                        {[
                                                            req.supervisor.departmentShortName ||
                                                                req.supervisor.departmentName,
                                                            req.supervisor.position,
                                                            req.supervisor.academicDegree,
                                                        ]
                                                            .filter(Boolean)
                                                            .join(' · ')}
                                                    </div>
                                                </div>
                                                <div className="d-flex align-items-center gap-2">
                                                    <Badge bg={meta.badgeBg}>
                                                        <i className={`bi ${meta.icon} me-1`} />
                                                        {meta.label}
                                                    </Badge>
                                                    {isPending && (
                                                        <Button
                                                            size="sm"
                                                            variant="outline-secondary"
                                                            disabled={withdrawingId === req.id}
                                                            onClick={() => handleWithdraw(req.id)}
                                                        >
                                                            {withdrawingId === req.id ? (
                                                                <Spinner size="sm" />
                                                            ) : (
                                                                <>
                                                                    <i className="bi bi-arrow-return-left me-1" />
                                                                    Відкликати
                                                                </>
                                                            )}
                                                        </Button>
                                                    )}
                                                </div>
                                            </div>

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

                                            {req.supervisorComment && (
                                                <div
                                                    className="small bg-light rounded-2 p-2 border-start border-3 border-secondary"
                                                    style={{ whiteSpace: 'pre-line' }}
                                                >
                                                    <div className="fw-semibold text-muted mb-1">
                                                        Коментар керівника:
                                                    </div>
                                                    {req.supervisorComment}
                                                </div>
                                            )}

                                            <div className="small text-muted d-flex flex-wrap gap-3">
                                                <span>
                                                    Подано: {formatDateTimeShort(req.createdAt)}
                                                </span>
                                                {req.decidedAt && (
                                                    <span>
                                                        Рішення:{' '}
                                                        {formatDateTimeShort(req.decidedAt)}
                                                    </span>
                                                )}
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        )}
                    </Card.Body>
                </Card>

                <Nav
                    variant="tabs"
                    activeKey={selectionTab}
                    onSelect={(k) => {
                        if (k === 'catalog' || k === 'topsis') setSelectionTab(k);
                    }}
                >
                    <Nav.Item>
                        <Nav.Link eventKey="catalog">
                            <i className="bi bi-grid me-2" />
                            Каталог керівників ({supervisors.length})
                        </Nav.Link>
                    </Nav.Item>
                    <Nav.Item>
                        <Nav.Link eventKey="topsis">
                            <i className="bi bi-stars me-2" />
                            Інтелектуальний підбір (TOPSIS)
                        </Nav.Link>
                    </Nav.Item>
                </Nav>

                {selectionTab === 'topsis' ? (
                    <TopsisSelectionView
                        campaignId={campaign.id}
                        supervisors={supervisors}
                        maxActiveRequests={campaign.maxActiveRequests}
                        pendingSupervisorIds={pendingSupervisorIds}
                        limitReached={limitReached}
                        onRequestSupervisor={openRequestModal}
                    />
                ) : (
                    <>
                        <div className="d-flex flex-column flex-md-row align-items-md-center justify-content-between gap-2">
                            <h5 className="fw-bold mb-0">
                                Доступні наукові керівники ({filteredSupervisors.length})
                            </h5>
                            <div className="d-flex flex-column flex-sm-row align-items-sm-center gap-2">
                                <div style={{ minWidth: '240px' }}>
                                    <SearchInput
                                        size="sm"
                                        value={searchQuery}
                                        onCommit={setSearchQuery}
                                        placeholder="ПІБ, кафедра, напрям…"
                                    />
                                </div>
                                <Form.Check
                                    type="switch"
                                    id="only-available-sup"
                                    label="Лише з вільними місцями"
                                    checked={onlyAvailable}
                                    onChange={(e) => setOnlyAvailable(e.target.checked)}
                                    className="small mb-0 text-nowrap"
                                />
                            </div>
                        </div>

                        {filteredSupervisors.length === 0 ? (
                            <Card className="border-0 shadow-sm">
                                <Card.Body className="text-center py-5 text-muted">
                                    <i className="bi bi-people fs-1 d-block mb-2" />
                                    За заданими критеріями наукових керівників не знайдено.
                                </Card.Body>
                            </Card>
                        ) : (
                            <>
                                <Row className="g-3">
                                    {visibleSupervisors.map((sup) => {
                                        const isFull =
                                            sup.remainingSlots !== null && sup.remainingSlots <= 0;
                                        const alreadyRequested = pendingSupervisorIds.has(
                                            sup.userId,
                                        );
                                        const disableApply = isFull || limitReached;
                                        const disabledTitle = isFull
                                            ? 'У цього керівника наразі немає вільних місць'
                                            : limitReached
                                              ? `Досягнуто ліміт активних заявок (${campaign.maxActiveRequests})`
                                              : undefined;

                                        return (
                                            <Col key={sup.userId} md={6} lg={4}>
                                                <Card className="h-100 border-0 shadow-sm">
                                                    <Card.Body className="d-flex flex-column justify-content-between">
                                                        <div>
                                                            <div className="d-flex align-items-start justify-content-between gap-2 mb-2">
                                                                <h6 className="fw-bold mb-0">
                                                                    {formatFullName(sup)}
                                                                </h6>
                                                                {sup.effectiveQuota === null ? (
                                                                    <Badge
                                                                        bg="success-subtle"
                                                                        text="success"
                                                                    >
                                                                        Без ліміту
                                                                    </Badge>
                                                                ) : isFull ? (
                                                                    <Badge bg="secondary">
                                                                        Місць немає
                                                                    </Badge>
                                                                ) : (
                                                                    <Badge
                                                                        bg="primary-subtle"
                                                                        text="primary"
                                                                    >
                                                                        Вільно {sup.remainingSlots}{' '}
                                                                        з {sup.effectiveQuota}
                                                                    </Badge>
                                                                )}
                                                            </div>

                                                            {(sup.academicDegree ||
                                                                sup.academicTitle ||
                                                                sup.position) && (
                                                                <div className="small text-muted mb-2">
                                                                    {[
                                                                        sup.position,
                                                                        sup.academicDegree,
                                                                        sup.academicTitle,
                                                                    ]
                                                                        .filter(Boolean)
                                                                        .join(' · ')}
                                                                </div>
                                                            )}

                                                            {sup.department && (
                                                                <div className="small mb-2">
                                                                    <i className="bi bi-building me-1 text-muted" />
                                                                    {sup.department.shortName
                                                                        ? `${sup.department.shortName} — `
                                                                        : ''}
                                                                    {sup.department.name}
                                                                    {sup.isExternal && (
                                                                        <Badge
                                                                            bg="info-subtle"
                                                                            text="info"
                                                                            className="ms-1 fw-normal"
                                                                        >
                                                                            Зовнішній
                                                                        </Badge>
                                                                    )}
                                                                </div>
                                                            )}

                                                            {sup.researchInterests && (
                                                                <div className="small text-body-secondary mb-2">
                                                                    <i className="bi bi-lightbulb me-1 text-warning" />
                                                                    {sup.researchInterests}
                                                                </div>
                                                            )}

                                                            {sup.note && (
                                                                <div className="small text-muted bg-light rounded-2 p-2 mb-2">
                                                                    <i className="bi bi-bookmark-star me-1 text-primary" />
                                                                    {sup.note}
                                                                </div>
                                                            )}
                                                        </div>

                                                        <div className="pt-2 mt-2 border-top d-flex flex-wrap align-items-center justify-content-between gap-2">
                                                            <span className="small text-muted text-truncate">
                                                                <i className="bi bi-envelope me-1" />
                                                                {sup.email}
                                                            </span>

                                                            {alreadyRequested ? (
                                                                <Badge
                                                                    bg="primary-subtle"
                                                                    text="primary"
                                                                >
                                                                    <i className="bi bi-hourglass-split me-1" />
                                                                    Заявку надіслано
                                                                </Badge>
                                                            ) : (
                                                                <Button
                                                                    size="sm"
                                                                    variant={
                                                                        disableApply
                                                                            ? 'outline-secondary'
                                                                            : 'primary'
                                                                    }
                                                                    disabled={disableApply}
                                                                    title={disabledTitle}
                                                                    onClick={() =>
                                                                        openRequestModal(sup)
                                                                    }
                                                                >
                                                                    <i className="bi bi-send me-1" />
                                                                    Подати заявку
                                                                </Button>
                                                            )}
                                                        </div>
                                                    </Card.Body>
                                                </Card>
                                            </Col>
                                        );
                                    })}
                                </Row>
                                {hasMoreSupervisors && (
                                    <div className="text-center">
                                        <div ref={supervisorsSentinelRef} />
                                        <Button
                                            size="sm"
                                            variant="outline-secondary"
                                            onClick={loadMoreSupervisors}
                                        >
                                            Показати ще {nextSupervisorsBatch} (залишилось{' '}
                                            {remainingSupervisorsCount})
                                        </Button>
                                    </div>
                                )}
                            </>
                        )}
                    </>
                )}

                {selectedSupervisor && (
                    <SubmitRequestModal
                        campaignId={campaign.id}
                        supervisor={selectedSupervisor}
                        onHide={() => setSelectedSupervisor(null)}
                        onSubmitted={(next) => {
                            onWorkspaceUpdated(next);
                            setActionSuccess(
                                `Заявку науковому керівнику ${formatFullName(selectedSupervisor)} успішно надіслано.`,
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

    return (
        <div className="d-flex flex-column gap-4">
            <Row className="g-4">
                <Col lg={8}>
                    <Card className="border-0 shadow-sm h-100">
                        <Card.Body className="p-4">
                            <div className="d-flex flex-wrap align-items-center justify-content-between gap-2 mb-3">
                                <span className="text-uppercase small fw-semibold text-muted">
                                    Моя кваліфікаційна робота
                                </span>
                                <Badge bg={thesisStatusMeta.badgeBg}>
                                    {thesisStatusMeta.label}
                                </Badge>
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
                                {myThesis.defendedAt && (
                                    <span>
                                        <i className="bi bi-award me-1 text-success" />
                                        Дата захисту:{' '}
                                        <strong>{formatDateTimeShort(myThesis.defendedAt)}</strong>
                                    </span>
                                )}
                                {myThesis.defenseGrade !== null &&
                                    myThesis.defenseGrade !== undefined && (
                                        <span>
                                            <i className="bi bi-patch-check me-1 text-primary" />
                                            Оцінка захисту:{' '}
                                            <strong>{myThesis.defenseGrade} / 100</strong>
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
                                        Ваш науковий керівник уже закріплений. У наступних
                                        ітераціях тут з’являться узгодження теми, календарний план
                                        контрольних точок, завантаження чернеток і коментарі
                                        керівника.
                                    </div>
                                </Alert>
                            )}

                            {uiMode === 'student_defense' && (
                                <Alert variant="warning" className="mb-0 border-0">
                                    <div className="fw-semibold mb-1">
                                        <i className="bi bi-award me-2" />
                                        Підготовка до захисту
                                    </div>
                                    <div className="small">
                                        Кампанія перейшла до етапу подання та захисту
                                        {campaign.defenseStartsAt || campaign.defenseEndsAt
                                            ? ` (${formatDateTimeShort(campaign.defenseStartsAt)} — ${formatDateTimeShort(campaign.defenseEndsAt)})`
                                            : ''}
                                        . На етапі захисту тут відображатимуться фінальне подання
                                        документів, допуск та відгук керівника.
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
                                        Роботу зафіксовано в архіві кампанії. Якщо роботу успішно
                                        захищено, нижче ви можете залишити анонімний відгук про
                                        співпрацю з науковим керівником — він допоможе наступним
                                        потокам студентів під час підбору керівника (TOPSIS).
                                    </div>
                                </Alert>
                            )}
                        </Card.Body>
                    </Card>
                </Col>

                <Col lg={4}>
                    <Card className="border-0 shadow-sm h-100">
                        <Card.Body className="p-4">
                            <div className="text-uppercase small fw-semibold text-muted mb-3">
                                Науковий керівник
                            </div>
                            <h5 className="fw-bold mb-1">
                                {formatFullName(myThesis.supervisor)}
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
                        </Card.Body>
                    </Card>
                </Col>
            </Row>

            {myThesis.status === 'defended' && (
                <AnonymousReviewCard
                    campaignId={campaign.id}
                    myThesis={myThesis}
                    onWorkspaceUpdated={onWorkspaceUpdated}
                />
            )}
        </div>
    );
}
