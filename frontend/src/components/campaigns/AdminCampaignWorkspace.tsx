import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import Alert from 'react-bootstrap/Alert';
import Badge from 'react-bootstrap/Badge';
import Button from 'react-bootstrap/Button';
import Card from 'react-bootstrap/Card';
import Col from 'react-bootstrap/Col';
import Dropdown from 'react-bootstrap/Dropdown';
import Form from 'react-bootstrap/Form';
import Modal from 'react-bootstrap/Modal';
import Nav from 'react-bootstrap/Nav';
import ProgressBar from 'react-bootstrap/ProgressBar';
import Row from 'react-bootstrap/Row';
import Spinner from 'react-bootstrap/Spinner';
import Table from 'react-bootstrap/Table';
import {
    deleteCampaign,
    detachCampaignGroup,
    removeCampaignStudentOverride,
    removeCampaignSupervisor,
    removeCampaignThesis,
    updateCampaignStatus,
    upsertCampaignSupervisor,
    type CampaignGroupItem,
    type CampaignParticipantItem,
    type CampaignStatus,
    type CampaignSupervisorItem,
    type CampaignWorkspaceResponse,
} from '../../api/campaigns';
import { ApiError } from '../../api/client';
import { useIsDesktop } from '../../hooks/useMediaQuery';
import { useProgressiveList } from '../../hooks/useProgressiveList';
import SearchInput from '../SearchInput';
import {
    AddStudentOverrideModal,
    AssignOrEditThesisModal,
    AttachGroupsModal,
    ConfigureSupervisorModal,
    EditCampaignModal,
    ExcludeStudentModal,
    InviteExternalSupervisorModal,
} from './AdminCampaignModals';
import {
    CAMPAIGN_STATUS_META,
    CAMPAIGN_STATUS_STEPS,
    formatFullName,
    THESIS_STATUS_META,
} from './campaignLabels';

interface AdminCampaignWorkspaceProps {
    workspace: CampaignWorkspaceResponse;
    onWorkspaceUpdated: (next: CampaignWorkspaceResponse) => void;
    onDeleted: () => void;
}

type AdminTab = 'participants' | 'supervisors' | 'groups';
type ParticipantFilter = 'all' | 'assigned' | 'unassigned' | 'pending';
type SupervisorFilter = 'all' | 'participating' | 'external';

function getErrorMessage(err: unknown, fallback: string): string {
    if (err instanceof ApiError) return err.message;
    if (err instanceof Error && err.message) return err.message;
    return fallback;
}

export default function AdminCampaignWorkspace({
    workspace,
    onWorkspaceUpdated,
    onDeleted,
}: AdminCampaignWorkspaceProps) {
    const isDesktop = useIsDesktop();
    const { campaign, groups, supervisors, participants, excludedStudents, warnings } =
        workspace;

    const [activeTab, setActiveTab] = useState<AdminTab>('participants');
    const [actionError, setActionError] = useState<string | null>(null);
    const [busyKey, setBusyKey] = useState<string | null>(null);

    // Пошук і фільтри
    const [participantQuery, setParticipantQuery] = useState('');
    const [participantFilter, setParticipantFilter] =
        useState<ParticipantFilter>('all');
    const [supervisorQuery, setSupervisorQuery] = useState('');
    const [supervisorFilter, setSupervisorFilter] =
        useState<SupervisorFilter>('all');

    // Модальні вікна
    const [showEditModal, setShowEditModal] = useState(false);
    const [showAttachGroupsModal, setShowAttachGroupsModal] = useState(false);
    const [showAddStudentModal, setShowAddStudentModal] = useState(false);
    const [showInviteSupervisorModal, setShowInviteSupervisorModal] =
        useState(false);
    const [pendingStatusTarget, setPendingStatusTarget] =
        useState<CampaignStatus | null>(null);
    const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
    const [excludeTarget, setExcludeTarget] =
        useState<CampaignParticipantItem | null>(null);
    const [thesisTarget, setThesisTarget] =
        useState<CampaignParticipantItem | null>(null);
    const [supervisorTarget, setSupervisorTarget] =
        useState<CampaignSupervisorItem | null>(null);
    const [detachGroupTarget, setDetachGroupTarget] =
        useState<CampaignGroupItem | null>(null);
    const [removeThesisTarget, setRemoveThesisTarget] =
        useState<CampaignParticipantItem | null>(null);

    const currentStatusIndex = CAMPAIGN_STATUS_STEPS.indexOf(campaign.status);
    const prevStatus =
        currentStatusIndex > 0
            ? CAMPAIGN_STATUS_STEPS[currentStatusIndex - 1]
            : null;
    const nextStatus =
        currentStatusIndex >= 0 &&
        currentStatusIndex < CAMPAIGN_STATUS_STEPS.length - 1
            ? CAMPAIGN_STATUS_STEPS[currentStatusIndex + 1]
            : null;

    const attachedGroupIds = useMemo(
        () => new Set(groups.map((g) => g.groupId)),
        [groups],
    );

    const filteredParticipants = useMemo(() => {
        const needle = participantQuery.trim().toLocaleLowerCase('uk');
        return participants.filter((p) => {
            if (participantFilter === 'assigned' && !p.thesis) return false;
            if (participantFilter === 'unassigned' && p.thesis) return false;
            if (
                participantFilter === 'pending' &&
                p.accountStatus !== 'pending_activation'
            ) {
                return false;
            }
            if (!needle) return true;
            const supName = p.thesis ? formatFullName(p.thesis.supervisor) : '';
            const hay = `${formatFullName(p)} ${p.email} ${p.studentNumber} ${p.groupName ?? ''} ${supName} ${p.thesis?.titleUk ?? ''}`.toLocaleLowerCase(
                'uk',
            );
            return hay.includes(needle);
        });
    }, [participants, participantFilter, participantQuery]);

    const filteredSupervisors = useMemo(() => {
        const needle = supervisorQuery.trim().toLocaleLowerCase('uk');
        return supervisors.filter((s) => {
            if (supervisorFilter === 'participating' && !s.isParticipating) {
                return false;
            }
            if (supervisorFilter === 'external' && !s.isExternal) return false;
            if (!needle) return true;
            const hay = `${formatFullName(s)} ${s.email} ${s.academicDegree ?? ''} ${s.academicTitle ?? ''} ${s.department?.name ?? ''} ${s.department?.shortName ?? ''} ${s.note ?? ''}`.toLocaleLowerCase(
                'uk',
            );
            return hay.includes(needle);
        });
    }, [supervisors, supervisorFilter, supervisorQuery]);

    const {
        visibleItems: visibleParticipants,
        hasMore: hasMoreParticipants,
        remainingCount: remainingParticipantsCount,
        nextBatchSize: nextParticipantsBatchSize,
        loadMore: loadMoreParticipants,
        sentinelRef: participantsSentinelRef,
    } = useProgressiveList(filteredParticipants);

    const {
        visibleItems: visibleSupervisors,
        hasMore: hasMoreSupervisors,
        remainingCount: remainingSupervisorsCount,
        nextBatchSize: nextSupervisorsBatchSize,
        loadMore: loadMoreSupervisors,
        sentinelRef: supervisorsSentinelRef,
    } = useProgressiveList(filteredSupervisors);

    const runAction = async (
        key: string,
        fn: () => Promise<CampaignWorkspaceResponse>,
        fallbackError: string,
    ) => {
        setActionError(null);
        setBusyKey(key);
        try {
            const next = await fn();
            onWorkspaceUpdated(next);
            return true;
        } catch (err) {
            setActionError(getErrorMessage(err, fallbackError));
            return false;
        } finally {
            setBusyKey(null);
        }
    };

    const handleConfirmStatusChange = async () => {
        if (!pendingStatusTarget) return;
        const ok = await runAction(
            'status',
            () => updateCampaignStatus(campaign.id, pendingStatusTarget),
            'Не вдалося змінити етап кампанії.',
        );
        if (ok) setPendingStatusTarget(null);
    };

    const handleConfirmDeleteCampaign = async () => {
        setActionError(null);
        setBusyKey('delete-campaign');
        try {
            await deleteCampaign(campaign.id);
            setShowDeleteConfirm(false);
            onDeleted();
        } catch (err) {
            setActionError(getErrorMessage(err, 'Не вдалося видалити кампанію.'));
            setShowDeleteConfirm(false);
        } finally {
            setBusyKey(null);
        }
    };

    const handleToggleSupervisorParticipating = async (
        sup: CampaignSupervisorItem,
    ) => {
        await runAction(
            `sup-toggle-${sup.userId}`,
            () =>
                upsertCampaignSupervisor(campaign.id, sup.userId, {
                    isParticipating: !sup.isParticipating,
                    maxStudents: sup.overrideMaxStudents,
                    note: sup.note,
                }),
            'Не вдалося оновити участь керівника.',
        );
    };

    const handleResetSupervisorOverride = async (sup: CampaignSupervisorItem) => {
        await runAction(
            `sup-reset-${sup.userId}`,
            () => removeCampaignSupervisor(campaign.id, sup.userId),
            'Не вдалося скинути індивідуальні налаштування керівника.',
        );
    };

    const handleRemoveStudentOverride = async (studentUserId: number) => {
        await runAction(
            `student-override-del-${studentUserId}`,
            () => removeCampaignStudentOverride(campaign.id, studentUserId),
            'Не вдалося прибрати індивідуальне правило студента.',
        );
    };

    const handleConfirmDetachGroup = async () => {
        if (!detachGroupTarget) return;
        const ok = await runAction(
            `detach-group-${detachGroupTarget.groupId}`,
            () => detachCampaignGroup(campaign.id, detachGroupTarget.groupId),
            'Не вдалося відключити групу.',
        );
        if (ok) setDetachGroupTarget(null);
    };

    const handleConfirmRemoveThesis = async () => {
        if (!removeThesisTarget?.thesis) return;
        const thesisId = removeThesisTarget.thesis.id;
        const ok = await runAction(
            `remove-thesis-${thesisId}`,
            () => removeCampaignThesis(campaign.id, thesisId),
            'Не вдалося зняти призначення керівника.',
        );
        if (ok) setRemoveThesisTarget(null);
    };

    const { stats } = campaign;
    const assignedPct =
        stats.eligibleStudentsCount > 0
            ? Math.round(
                  (stats.assignedStudentsCount / stats.eligibleStudentsCount) *
                      100,
              )
            : 0;

    return (
        <div>
            {/* Панель керування етапом та параметрами кампанії */}
            {campaign.canManage && (
                <Card className="border-0 shadow-sm mb-4">
                    <Card.Body className="d-flex flex-column flex-lg-row align-items-lg-center justify-content-between gap-3">
                        <div>
                            <div className="small text-muted mb-1">
                                Керування життєвим циклом кампанії
                            </div>
                            <div className="d-flex flex-wrap align-items-center gap-2">
                                {prevStatus && (
                                    <Button
                                        size="sm"
                                        variant="outline-secondary"
                                        disabled={busyKey !== null}
                                        onClick={() =>
                                            setPendingStatusTarget(prevStatus)
                                        }
                                    >
                                        <i className="bi bi-arrow-left me-1" />
                                        Назад: {CAMPAIGN_STATUS_META[prevStatus].shortLabel}
                                    </Button>
                                )}
                                {nextStatus && (
                                    <Button
                                        size="sm"
                                        variant="primary"
                                        disabled={busyKey !== null}
                                        onClick={() =>
                                            setPendingStatusTarget(nextStatus)
                                        }
                                    >
                                        Перейти до: {CAMPAIGN_STATUS_META[nextStatus].shortLabel}
                                        <i className="bi bi-arrow-right ms-1" />
                                    </Button>
                                )}
                                <Dropdown>
                                    <Dropdown.Toggle
                                        size="sm"
                                        variant="outline-primary"
                                        disabled={busyKey !== null}
                                    >
                                        Змінити етап
                                    </Dropdown.Toggle>
                                    <Dropdown.Menu>
                                        {CAMPAIGN_STATUS_STEPS.map((st) => (
                                            <Dropdown.Item
                                                key={st}
                                                active={st === campaign.status}
                                                disabled={st === campaign.status}
                                                onClick={() =>
                                                    setPendingStatusTarget(st)
                                                }
                                            >
                                                <i
                                                    className={`bi ${CAMPAIGN_STATUS_META[st].icon} me-2`}
                                                />
                                                {CAMPAIGN_STATUS_META[st].label}
                                            </Dropdown.Item>
                                        ))}
                                    </Dropdown.Menu>
                                </Dropdown>
                            </div>
                        </div>

                        <div className="d-flex flex-wrap gap-2">
                            <Button
                                size="sm"
                                variant="outline-secondary"
                                onClick={() => setShowEditModal(true)}
                                disabled={busyKey !== null}
                            >
                                <i className="bi bi-pencil-square me-1" />
                                Параметри та графік
                            </Button>
                            {campaign.canDelete && (
                                <Button
                                    size="sm"
                                    variant="outline-danger"
                                    onClick={() => setShowDeleteConfirm(true)}
                                    disabled={busyKey !== null}
                                >
                                    <i className="bi bi-trash me-1" />
                                    Видалити чернетку
                                </Button>
                            )}
                        </div>
                    </Card.Body>
                </Card>
            )}

            {actionError && (
                <Alert
                    variant="danger"
                    dismissible
                    onClose={() => setActionError(null)}
                    className="mb-4"
                >
                    {actionError}
                </Alert>
            )}

            {warnings.length > 0 && (
                <Alert variant="warning" className="mb-4">
                    <div className="fw-semibold mb-1">
                        <i className="bi bi-exclamation-triangle-fill me-2" />
                        Зверніть увагу перед переходом до наступних етапів
                    </div>
                    <ul className="mb-0 ps-3 small">
                        {warnings.map((w, idx) => (
                            <li key={idx}>{w}</li>
                        ))}
                    </ul>
                </Alert>
            )}

            {/* KPI-картки */}
            <Row className="g-3 mb-4">
                <Col sm={6} xl={3}>
                    <Card className="border-0 shadow-sm h-100">
                        <Card.Body>
                            <div className="text-muted small">Академічні групи</div>
                            <div className="fs-3 fw-bold">{stats.groupsCount}</div>
                            <div className="small text-muted">
                                Динамічний доступ для всіх студентів груп
                            </div>
                        </Card.Body>
                    </Card>
                </Col>
                <Col sm={6} xl={3}>
                    <Card className="border-0 shadow-sm h-100">
                        <Card.Body>
                            <div className="text-muted small">Допущені студенти</div>
                            <div className="fs-3 fw-bold">
                                {stats.eligibleStudentsCount}
                            </div>
                            <div className="small text-muted">
                                Активних: <strong>{stats.activeStudentsCount}</strong>
                                {stats.pendingStudentsCount > 0 && (
                                    <>
                                        {' '}
                                        · Очікують активації:{' '}
                                        <span className="text-warning-emphasis fw-semibold">
                                            {stats.pendingStudentsCount}
                                        </span>
                                    </>
                                )}
                            </div>
                        </Card.Body>
                    </Card>
                </Col>
                <Col sm={6} xl={3}>
                    <Card className="border-0 shadow-sm h-100">
                        <Card.Body>
                            <div className="text-muted small">Розподіл керівників</div>
                            <div className="fs-3 fw-bold">
                                {stats.assignedStudentsCount}{' '}
                                <span className="fs-6 fw-normal text-muted">
                                    / {stats.eligibleStudentsCount}
                                </span>
                            </div>
                            <ProgressBar
                                now={assignedPct}
                                variant={assignedPct === 100 ? 'success' : 'primary'}
                                style={{ height: '6px' }}
                                className="my-1"
                            />
                            <div className="small text-muted">
                                Без керівника: {stats.unassignedStudentsCount}
                            </div>
                        </Card.Body>
                    </Card>
                </Col>
                <Col sm={6} xl={3}>
                    <Card className="border-0 shadow-sm h-100">
                        <Card.Body>
                            <div className="text-muted small">Керівники та квоти</div>
                            <div className="fs-3 fw-bold">
                                {stats.participatingSupervisorsCount}
                            </div>
                            <div className="small text-muted">
                                Сумарна квота:{' '}
                                <strong>
                                    {stats.totalSupervisorQuota !== null
                                        ? `${stats.totalSupervisorQuota} місць`
                                        : 'Без обмеження'}
                                </strong>
                            </div>
                        </Card.Body>
                    </Card>
                </Col>
            </Row>

            {/* Вкладки керування */}
            <Card className="border-0 shadow-sm">
                <Card.Header className="bg-white border-bottom pt-3 pb-0">
                    <Nav
                        variant="tabs"
                        activeKey={activeTab}
                        onSelect={(k) => {
                            if (k) setActiveTab(k as AdminTab);
                        }}
                    >
                        <Nav.Item>
                            <Nav.Link eventKey="participants">
                                <i className="bi bi-people me-1" />
                                Учасники та роботи{' '}
                                <Badge bg="secondary" pill className="ms-1">
                                    {participants.length}
                                </Badge>
                            </Nav.Link>
                        </Nav.Item>
                        <Nav.Item>
                            <Nav.Link eventKey="supervisors">
                                <i className="bi bi-person-badge me-1" />
                                Керівники та квоти{' '}
                                <Badge bg="secondary" pill className="ms-1">
                                    {supervisors.length}
                                </Badge>
                            </Nav.Link>
                        </Nav.Item>
                        <Nav.Item>
                            <Nav.Link eventKey="groups">
                                <i className="bi bi-collection me-1" />
                                Академічні групи{' '}
                                <Badge bg="secondary" pill className="ms-1">
                                    {groups.length}
                                </Badge>
                            </Nav.Link>
                        </Nav.Item>
                    </Nav>
                </Card.Header>

                <Card.Body>
                    {/* ==================== ВКЛАДКА 1: УЧАСНИКИ ==================== */}
                    {activeTab === 'participants' && (
                        <div>
                            <div className="d-flex flex-column flex-md-row align-items-md-center justify-content-between gap-2 mb-3">
                                <div className="d-flex flex-column flex-sm-row gap-2 flex-grow-1">
                                    <div style={{ maxWidth: '380px', width: '100%' }}>
                                        <SearchInput
                                            value={participantQuery}
                                            onCommit={setParticipantQuery}
                                            placeholder="Пошук студента, групи, керівника або теми…"
                                            ariaLabel="Пошук учасників"
                                            size="sm"
                                        />
                                    </div>
                                    <Form.Select
                                        size="sm"
                                        value={participantFilter}
                                        onChange={(e) =>
                                            setParticipantFilter(
                                                e.target.value as ParticipantFilter,
                                            )
                                        }
                                        style={{ maxWidth: '230px' }}
                                        aria-label="Фільтр учасників"
                                    >
                                        <option value="all">
                                            Усі допущені ({participants.length})
                                        </option>
                                        <option value="unassigned">
                                            Без керівника ({stats.unassignedStudentsCount})
                                        </option>
                                        <option value="assigned">
                                            З керівником ({stats.assignedStudentsCount})
                                        </option>
                                        <option value="pending">
                                            Очікують активації ({stats.pendingStudentsCount})
                                        </option>
                                    </Form.Select>
                                </div>

                                {campaign.canManage && (
                                    <Button
                                        size="sm"
                                        variant="outline-primary"
                                        onClick={() => setShowAddStudentModal(true)}
                                    >
                                        <i className="bi bi-person-plus me-1" />
                                        Додати студента вручну
                                    </Button>
                                )}
                            </div>

                            {filteredParticipants.length === 0 ? (
                                <Alert variant="light" className="border text-muted mb-0">
                                    {participants.length === 0
                                        ? 'У кампанії ще немає допущених студентів. Підключіть академічні групи у вкладці «Академічні групи» або додайте студента індивідуально.'
                                        : 'За заданими умовами пошуку учасників не знайдено.'}
                                </Alert>
                            ) : isDesktop ? (
                                <div className="table-responsive">
                                    <Table hover className="align-middle mb-0">
                                        <thead className="table-light">
                                            <tr>
                                                <th>Студент</th>
                                                <th>Група / Допуск</th>
                                                <th>Науковий керівник та тема</th>
                                                <th>Статус роботи</th>
                                                {campaign.canManage && (
                                                    <th className="text-end">Дії</th>
                                                )}
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {visibleParticipants.map((p) => (
                                                <tr key={p.userId}>
                                                    <td>
                                                        <div className="fw-semibold">
                                                            <Link
                                                                to={`/users/${p.userId}`}
                                                                className="entity-link"
                                                            >
                                                                {formatFullName(p)}
                                                            </Link>
                                                        </div>
                                                        <div className="small text-muted">
                                                            {p.email} · № {p.studentNumber}
                                                        </div>
                                                        {p.accountStatus ===
                                                            'pending_activation' && (
                                                            <Badge
                                                                bg="warning"
                                                                text="dark"
                                                                className="mt-1"
                                                            >
                                                                Очікує активації
                                                            </Badge>
                                                        )}
                                                        {p.accountStatus ===
                                                            'deactivated' && (
                                                            <Badge
                                                                bg="secondary"
                                                                className="mt-1"
                                                            >
                                                                Акаунт деактивовано
                                                            </Badge>
                                                        )}
                                                    </td>
                                                    <td>
                                                        <div>
                                                            {p.groupName ? (
                                                                <Badge
                                                                    bg="light"
                                                                    text="dark"
                                                                    className="border"
                                                                >
                                                                    {p.groupName}
                                                                </Badge>
                                                            ) : (
                                                                <span className="text-muted">
                                                                    —
                                                                </span>
                                                            )}
                                                        </div>
                                                        <div className="small text-muted mt-1">
                                                            {p.eligibilitySource ===
                                                            'include_override'
                                                                ? 'Індивідуальний допуск'
                                                                : p.eligibilitySource ===
                                                                    'thesis_only'
                                                                  ? 'За існуючою роботою'
                                                                  : 'Через групу'}
                                                        </div>
                                                        {p.overrideReason && (
                                                            <div className="small text-muted fst-italic">
                                                                {p.overrideReason}
                                                            </div>
                                                        )}
                                                    </td>
                                                    <td>
                                                        {p.thesis ? (
                                                            <div>
                                                                <div className="fw-semibold">
                                                                    <Link
                                                                        to={`/users/${p.thesis.supervisor.userId}`}
                                                                        className="entity-link"
                                                                    >
                                                                        {formatFullName(
                                                                            p.thesis.supervisor,
                                                                        )}
                                                                    </Link>
                                                                </div>
                                                                <div className="small text-muted">
                                                                    {p.thesis.titleUk ??
                                                                        'Тему ще не вказано'}
                                                                </div>
                                                            </div>
                                                        ) : (
                                                            <span className="text-muted small">
                                                                Не призначено
                                                            </span>
                                                        )}
                                                    </td>
                                                    <td>
                                                        {p.thesis ? (
                                                            <Badge
                                                                bg={
                                                                    THESIS_STATUS_META[
                                                                        p.thesis.status
                                                                    ].badgeBg
                                                                }
                                                            >
                                                                {
                                                                    THESIS_STATUS_META[
                                                                        p.thesis.status
                                                                    ].label
                                                                }
                                                            </Badge>
                                                        ) : (
                                                            <Badge
                                                                bg="light"
                                                                text="dark"
                                                                className="border"
                                                            >
                                                                Без роботи
                                                            </Badge>
                                                        )}
                                                    </td>
                                                    {campaign.canManage && (
                                                        <td className="text-end">
                                                            <div className="d-inline-flex flex-wrap justify-content-end gap-1">
                                                                <Button
                                                                    size="sm"
                                                                    variant={
                                                                        p.thesis
                                                                            ? 'outline-primary'
                                                                            : 'primary'
                                                                    }
                                                                    onClick={() =>
                                                                        setThesisTarget(p)
                                                                    }
                                                                    disabled={
                                                                        busyKey !== null
                                                                    }
                                                                >
                                                                    {p.thesis
                                                                        ? 'Робота'
                                                                        : 'Призначити'}
                                                                </Button>
                                                                {p.thesis &&
                                                                    p.thesis.status ===
                                                                        'assigned' && (
                                                                        <Button
                                                                            size="sm"
                                                                            variant="outline-danger"
                                                                            title="Зняти призначення керівника"
                                                                            onClick={() =>
                                                                                setRemoveThesisTarget(
                                                                                    p,
                                                                                )
                                                                            }
                                                                            disabled={
                                                                                busyKey !==
                                                                                null
                                                                            }
                                                                        >
                                                                            <i className="bi bi-x-circle" />
                                                                        </Button>
                                                                    )}
                                                                {p.overrideType ===
                                                                'include' ? (
                                                                    <Button
                                                                        size="sm"
                                                                        variant="outline-secondary"
                                                                        title="Прибрати індивідуальний допуск"
                                                                        onClick={() =>
                                                                            void handleRemoveStudentOverride(
                                                                                p.userId,
                                                                            )
                                                                        }
                                                                        disabled={
                                                                            busyKey !== null
                                                                        }
                                                                    >
                                                                        <i className="bi bi-arrow-counterclockwise" />
                                                                    </Button>
                                                                ) : (
                                                                    !p.thesis && (
                                                                        <Button
                                                                            size="sm"
                                                                            variant="outline-secondary"
                                                                            title="Виключити з кампанії"
                                                                            onClick={() =>
                                                                                setExcludeTarget(
                                                                                    p,
                                                                                )
                                                                            }
                                                                            disabled={
                                                                                busyKey !==
                                                                                null
                                                                            }
                                                                        >
                                                                            <i className="bi bi-person-dash" />
                                                                        </Button>
                                                                    )
                                                                )}
                                                            </div>
                                                        </td>
                                                    )}
                                                </tr>
                                            ))}
                                        </tbody>
                                    </Table>
                                </div>
                            ) : (
                                <div className="d-flex flex-column gap-2">
                                    {visibleParticipants.map((p) => (
                                        <Card key={p.userId} className="border">
                                            <Card.Body className="p-3">
                                                <div className="d-flex justify-content-between align-items-start gap-2 mb-1">
                                                    <div>
                                                        <div className="fw-semibold">
                                                            <Link
                                                                to={`/users/${p.userId}`}
                                                                className="entity-link"
                                                            >
                                                                {formatFullName(p)}
                                                            </Link>
                                                        </div>
                                                        <div className="small text-muted">
                                                            {p.groupName ?? 'Без групи'} · №{' '}
                                                            {p.studentNumber}
                                                        </div>
                                                    </div>
                                                    {p.thesis ? (
                                                        <Badge
                                                            bg={
                                                                THESIS_STATUS_META[
                                                                    p.thesis.status
                                                                ].badgeBg
                                                            }
                                                        >
                                                            {
                                                                THESIS_STATUS_META[
                                                                    p.thesis.status
                                                                ].label
                                                            }
                                                        </Badge>
                                                    ) : (
                                                        <Badge
                                                            bg="light"
                                                            text="dark"
                                                            className="border"
                                                        >
                                                            Без керівника
                                                        </Badge>
                                                    )}
                                                </div>

                                                {p.accountStatus ===
                                                    'pending_activation' && (
                                                    <div className="mb-2">
                                                        <Badge bg="warning" text="dark">
                                                            Очікує активації
                                                        </Badge>
                                                    </div>
                                                )}

                                                {p.thesis && (
                                                    <div className="small mb-2">
                                                        <span className="text-muted">
                                                            Керівник:{' '}
                                                        </span>
                                                        <strong>
                                                            <Link
                                                                to={`/users/${p.thesis.supervisor.userId}`}
                                                                className="entity-link"
                                                            >
                                                                {formatFullName(
                                                                    p.thesis.supervisor,
                                                                )}
                                                            </Link>
                                                        </strong>
                                                        {p.thesis.titleUk && (
                                                            <div className="text-muted">
                                                                {p.thesis.titleUk}
                                                            </div>
                                                        )}
                                                    </div>
                                                )}

                                                {campaign.canManage && (
                                                    <div className="d-flex flex-wrap gap-2 mt-2">
                                                        <Button
                                                            size="sm"
                                                            variant={
                                                                p.thesis
                                                                    ? 'outline-primary'
                                                                    : 'primary'
                                                            }
                                                            onClick={() =>
                                                                setThesisTarget(p)
                                                            }
                                                        >
                                                            {p.thesis
                                                                ? 'Редагувати роботу'
                                                                : 'Призначити керівника'}
                                                        </Button>
                                                        {p.thesis &&
                                                            p.thesis.status ===
                                                                'assigned' && (
                                                                <Button
                                                                    size="sm"
                                                                    variant="outline-danger"
                                                                    onClick={() =>
                                                                        setRemoveThesisTarget(
                                                                            p,
                                                                        )
                                                                    }
                                                                >
                                                                    Зняти призначення
                                                                </Button>
                                                            )}
                                                        {p.overrideType === 'include' ? (
                                                            <Button
                                                                size="sm"
                                                                variant="outline-secondary"
                                                                onClick={() =>
                                                                    void handleRemoveStudentOverride(
                                                                        p.userId,
                                                                    )
                                                                }
                                                            >
                                                                Прибрати допуск
                                                            </Button>
                                                        ) : (
                                                            !p.thesis && (
                                                                <Button
                                                                    size="sm"
                                                                    variant="outline-secondary"
                                                                    onClick={() =>
                                                                        setExcludeTarget(p)
                                                                    }
                                                                >
                                                                    Виключити
                                                                </Button>
                                                            )
                                                        )}
                                                    </div>
                                                )}
                                            </Card.Body>
                                        </Card>
                                    ))}
                                </div>
                            )}

                            {hasMoreParticipants && (
                                <div
                                    ref={participantsSentinelRef}
                                    className="text-center pt-3"
                                >
                                    <Button
                                        size="sm"
                                        variant="outline-secondary"
                                        onClick={loadMoreParticipants}
                                    >
                                        Показати ще {nextParticipantsBatchSize}{' '}
                                        (залишилось {remainingParticipantsCount})
                                    </Button>
                                </div>
                            )}

                            {/* Виключені студенти */}
                            {excludedStudents.length > 0 && (
                                <div className="mt-4 pt-3 border-top">
                                    <h6 className="text-muted mb-2">
                                        Виключені студенти ({excludedStudents.length})
                                    </h6>
                                    <div className="d-flex flex-column gap-2">
                                        {excludedStudents.map((ex) => (
                                            <div
                                                key={ex.userId}
                                                className="border rounded-2 p-2 px-3 bg-light d-flex flex-wrap align-items-center justify-content-between gap-2"
                                            >
                                                <div className="small">
                                                    <strong>
                                                        <Link
                                                            to={`/users/${ex.userId}`}
                                                            className="entity-link"
                                                        >
                                                            {formatFullName(ex)}
                                                        </Link>
                                                    </strong>{' '}
                                                    ({ex.groupName ?? 'без групи'})
                                                    {ex.overrideReason && (
                                                        <span className="text-muted ms-2">
                                                            — {ex.overrideReason}
                                                        </span>
                                                    )}
                                                </div>
                                                {campaign.canManage && (
                                                    <Button
                                                        size="sm"
                                                        variant="outline-primary"
                                                        disabled={busyKey !== null}
                                                        onClick={() =>
                                                            void handleRemoveStudentOverride(
                                                                ex.userId,
                                                            )
                                                        }
                                                    >
                                                        Повернути до кампанії
                                                    </Button>
                                                )}
                                            </div>
                                        ))}
                                    </div>
                                </div>
                            )}
                        </div>
                    )}

                    {/* ==================== ВКЛАДКА 2: КЕРІВНИКИ ==================== */}
                    {activeTab === 'supervisors' && (
                        <div>
                            <div className="d-flex flex-column flex-md-row align-items-md-center justify-content-between gap-2 mb-3">
                                <div className="d-flex flex-column flex-sm-row gap-2 flex-grow-1">
                                    <div style={{ maxWidth: '380px', width: '100%' }}>
                                        <SearchInput
                                            value={supervisorQuery}
                                            onCommit={setSupervisorQuery}
                                            placeholder="Пошук за ПІБ, кафедрою, ступенем або приміткою…"
                                            ariaLabel="Пошук керівників"
                                            size="sm"
                                        />
                                    </div>
                                    <Form.Select
                                        size="sm"
                                        value={supervisorFilter}
                                        onChange={(e) =>
                                            setSupervisorFilter(
                                                e.target.value as SupervisorFilter,
                                            )
                                        }
                                        style={{ maxWidth: '220px' }}
                                        aria-label="Фільтр керівників"
                                    >
                                        <option value="all">
                                            Усі в пулі ({supervisors.length})
                                        </option>
                                        <option value="participating">
                                            Беруть участь (
                                            {stats.participatingSupervisorsCount})
                                        </option>
                                        <option value="external">
                                            Лише зовнішні (
                                            {supervisors.filter((s) => s.isExternal).length})
                                        </option>
                                    </Form.Select>
                                </div>

                                {campaign.canManage && (
                                    <Button
                                        size="sm"
                                        variant="outline-primary"
                                        onClick={() =>
                                            setShowInviteSupervisorModal(true)
                                        }
                                    >
                                        <i className="bi bi-person-plus me-1" />
                                        Запросити зовнішнього керівника
                                    </Button>
                                )}
                            </div>

                            {filteredSupervisors.length === 0 ? (
                                <Alert variant="light" className="border text-muted mb-0">
                                    Наукових керівників за вашим запитом не знайдено.
                                </Alert>
                            ) : isDesktop ? (
                                <div className="table-responsive">
                                    <Table hover className="align-middle mb-0">
                                        <thead className="table-light">
                                            <tr>
                                                <th>Науковий керівник</th>
                                                <th>Кафедра</th>
                                                <th>Участь</th>
                                                <th>Навантаження / Квота</th>
                                                {campaign.canManage && (
                                                    <th className="text-end">Дії</th>
                                                )}
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {visibleSupervisors.map((sup) => (
                                                <tr
                                                    key={sup.userId}
                                                    className={
                                                        sup.isParticipating
                                                            ? undefined
                                                            : 'text-muted'
                                                    }
                                                >
                                                    <td>
                                                        <div className="fw-semibold">
                                                            <Link
                                                                to={`/users/${sup.userId}`}
                                                                className="entity-link"
                                                            >
                                                                {formatFullName(sup)}
                                                            </Link>
                                                            {sup.isExternal && (
                                                                <Badge
                                                                    bg="info"
                                                                    className="ms-2"
                                                                >
                                                                    Зовнішній
                                                                </Badge>
                                                            )}
                                                            {sup.accountStatus !==
                                                                'active' && (
                                                                <Badge
                                                                    bg="warning"
                                                                    text="dark"
                                                                    className="ms-2"
                                                                >
                                                                    {sup.accountStatus ===
                                                                    'pending_activation'
                                                                        ? 'Очікує активації'
                                                                        : 'Деактивовано'}
                                                                </Badge>
                                                            )}
                                                        </div>
                                                        <div className="small text-muted">
                                                            {[
                                                                sup.academicDegree,
                                                                sup.academicTitle,
                                                                sup.position,
                                                            ]
                                                                .filter(Boolean)
                                                                .join(', ') || sup.email}
                                                        </div>
                                                        {sup.note && (
                                                            <div className="small text-muted fst-italic mt-1">
                                                                {sup.note}
                                                            </div>
                                                        )}
                                                    </td>
                                                    <td>
                                                        {sup.department?.shortName ??
                                                            sup.department?.name ??
                                                            '—'}
                                                    </td>
                                                    <td>
                                                        {campaign.canManage ? (
                                                            <Form.Check
                                                                type="switch"
                                                                id={`sup-switch-${sup.userId}`}
                                                                checked={
                                                                    sup.isParticipating
                                                                }
                                                                disabled={busyKey !== null}
                                                                onChange={() =>
                                                                    void handleToggleSupervisorParticipating(
                                                                        sup,
                                                                    )
                                                                }
                                                                label={
                                                                    sup.isParticipating
                                                                        ? 'Участь'
                                                                        : 'Виключено'
                                                                }
                                                            />
                                                        ) : sup.isParticipating ? (
                                                            <Badge bg="success">
                                                                Бере участь
                                                            </Badge>
                                                        ) : (
                                                            <Badge bg="secondary">
                                                                Не бере участі
                                                            </Badge>
                                                        )}
                                                    </td>
                                                    <td>
                                                        <div className="fw-semibold">
                                                            {sup.assignedCount}
                                                            {sup.effectiveQuota !== null
                                                                ? ` / ${sup.effectiveQuota}`
                                                                : ' (без ліміту)'}
                                                        </div>
                                                        {sup.overrideMaxStudents !==
                                                            null && (
                                                            <div className="small text-primary">
                                                                Індивідуальна квота
                                                            </div>
                                                        )}
                                                    </td>
                                                    {campaign.canManage && (
                                                        <td className="text-end">
                                                            <div className="d-inline-flex gap-1">
                                                                <Button
                                                                    size="sm"
                                                                    variant="outline-primary"
                                                                    onClick={() =>
                                                                        setSupervisorTarget(
                                                                            sup,
                                                                        )
                                                                    }
                                                                    disabled={
                                                                        busyKey !== null
                                                                    }
                                                                >
                                                                    Налаштувати
                                                                </Button>
                                                                {sup.hasOverride && (
                                                                    <Button
                                                                        size="sm"
                                                                        variant="outline-secondary"
                                                                        title={
                                                                            sup.isExternal
                                                                                ? 'Прибрати зовнішнього керівника'
                                                                                : 'Скинути до типових налаштувань кампанії'
                                                                        }
                                                                        onClick={() =>
                                                                            void handleResetSupervisorOverride(
                                                                                sup,
                                                                            )
                                                                        }
                                                                        disabled={
                                                                            busyKey !== null
                                                                        }
                                                                    >
                                                                        <i className="bi bi-arrow-counterclockwise" />
                                                                    </Button>
                                                                )}
                                                            </div>
                                                        </td>
                                                    )}
                                                </tr>
                                            ))}
                                        </tbody>
                                    </Table>
                                </div>
                            ) : (
                                <div className="d-flex flex-column gap-2">
                                    {visibleSupervisors.map((sup) => (
                                        <Card key={sup.userId} className="border">
                                            <Card.Body className="p-3">
                                                <div className="d-flex justify-content-between align-items-start gap-2 mb-1">
                                                    <div>
                                                        <div className="fw-semibold">
                                                            <Link
                                                                to={`/users/${sup.userId}`}
                                                                className="entity-link"
                                                            >
                                                                {formatFullName(sup)}
                                                            </Link>
                                                        </div>
                                                        <div className="small text-muted">
                                                            {sup.department?.shortName ??
                                                                sup.department?.name ??
                                                                '—'}
                                                        </div>
                                                    </div>
                                                    <Badge
                                                        bg={
                                                            sup.isParticipating
                                                                ? 'success'
                                                                : 'secondary'
                                                        }
                                                    >
                                                        {sup.isParticipating
                                                            ? 'Бере участь'
                                                            : 'Виключено'}
                                                    </Badge>
                                                </div>
                                                <div className="small text-muted mb-2">
                                                    Навантаження:{' '}
                                                    <strong>
                                                        {sup.assignedCount}
                                                        {sup.effectiveQuota !== null
                                                            ? ` / ${sup.effectiveQuota}`
                                                            : ' (без ліміту)'}
                                                    </strong>
                                                    {sup.isExternal && ' · Зовнішній'}
                                                </div>
                                                {sup.note && (
                                                    <div className="small text-muted fst-italic mb-2">
                                                        {sup.note}
                                                    </div>
                                                )}
                                                {campaign.canManage && (
                                                    <div className="d-flex flex-wrap gap-2">
                                                        <Button
                                                            size="sm"
                                                            variant="outline-primary"
                                                            onClick={() =>
                                                                setSupervisorTarget(sup)
                                                            }
                                                        >
                                                            Налаштувати
                                                        </Button>
                                                        {sup.hasOverride && (
                                                            <Button
                                                                size="sm"
                                                                variant="outline-secondary"
                                                                onClick={() =>
                                                                    void handleResetSupervisorOverride(
                                                                        sup,
                                                                    )
                                                                }
                                                            >
                                                                {sup.isExternal
                                                                    ? 'Прибрати'
                                                                    : 'Скинути'}
                                                            </Button>
                                                        )}
                                                    </div>
                                                )}
                                            </Card.Body>
                                        </Card>
                                    ))}
                                </div>
                            )}

                            {hasMoreSupervisors && (
                                <div
                                    ref={supervisorsSentinelRef}
                                    className="text-center pt-3"
                                >
                                    <Button
                                        size="sm"
                                        variant="outline-secondary"
                                        onClick={loadMoreSupervisors}
                                    >
                                        Показати ще {nextSupervisorsBatchSize}{' '}
                                        (залишилось {remainingSupervisorsCount})
                                    </Button>
                                </div>
                            )}
                        </div>
                    )}

                    {/* ==================== ВКЛАДКА 3: ГРУПИ ==================== */}
                    {activeTab === 'groups' && (
                        <div>
                            <div className="d-flex flex-wrap align-items-center justify-content-between gap-2 mb-3">
                                <p className="text-muted small mb-0">
                                    Кожен студент підключеної групи автоматично отримує доступ
                                    до кампанії — зокрема ті, хто ще не активував запрошення.
                                </p>
                                {campaign.canManage && (
                                    <Button
                                        size="sm"
                                        variant="primary"
                                        onClick={() =>
                                            setShowAttachGroupsModal(true)
                                        }
                                    >
                                        <i className="bi bi-plus-lg me-1" />
                                        Підключити групи
                                    </Button>
                                )}
                            </div>

                            {groups.length === 0 ? (
                                <Alert variant="light" className="border text-muted mb-0">
                                    До цієї кампанії ще не підключено жодної академічної групи.
                                </Alert>
                            ) : isDesktop ? (
                                <div className="table-responsive">
                                    <Table hover className="align-middle mb-0">
                                        <thead className="table-light">
                                            <tr>
                                                <th>Група</th>
                                                <th>Освітня програма</th>
                                                <th>Кафедра</th>
                                                <th>Студенти (акт. / очікують)</th>
                                                <th>Призначено робіт</th>
                                                {campaign.canManage && (
                                                    <th className="text-end">Дії</th>
                                                )}
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {groups.map((g) => (
                                                <tr key={g.groupId}>
                                                    <td>
                                                        <span className="fw-semibold">
                                                            {g.name}
                                                        </span>
                                                        {!g.isActive && (
                                                            <Badge
                                                                bg="secondary"
                                                                className="ms-2"
                                                            >
                                                                Архів
                                                            </Badge>
                                                        )}
                                                    </td>
                                                    <td>
                                                        <div className="small">
                                                            <Badge
                                                                bg="light"
                                                                text="dark"
                                                                className="border me-1"
                                                            >
                                                                {g.specialtyCode}
                                                            </Badge>
                                                            {g.programName}
                                                        </div>
                                                    </td>
                                                    <td className="small text-muted">
                                                        {g.departmentShortName ??
                                                            g.departmentName}
                                                    </td>
                                                    <td className="small">
                                                        <strong>{g.studentsTotal}</strong>{' '}
                                                        <span className="text-muted">
                                                            (акт. {g.activeStudentsCount}
                                                            {g.pendingStudentsCount > 0
                                                                ? `, очік. ${g.pendingStudentsCount}`
                                                                : ''}
                                                            )
                                                        </span>
                                                    </td>
                                                    <td className="small fw-semibold">
                                                        {g.assignedCount} / {g.studentsTotal}
                                                    </td>
                                                    {campaign.canManage && (
                                                        <td className="text-end">
                                                            <Button
                                                                size="sm"
                                                                variant="outline-danger"
                                                                disabled={busyKey !== null}
                                                                onClick={() =>
                                                                    setDetachGroupTarget(g)
                                                                }
                                                            >
                                                                Відключити
                                                            </Button>
                                                        </td>
                                                    )}
                                                </tr>
                                            ))}
                                        </tbody>
                                    </Table>
                                </div>
                            ) : (
                                <div className="d-flex flex-column gap-2">
                                    {groups.map((g) => (
                                        <Card key={g.groupId} className="border">
                                            <Card.Body className="p-3">
                                                <div className="d-flex justify-content-between align-items-start gap-2 mb-1">
                                                    <div>
                                                        <span className="fw-semibold">
                                                            {g.name}
                                                        </span>
                                                        <div className="small text-muted">
                                                            {g.specialtyCode} · {g.programName}
                                                        </div>
                                                    </div>
                                                    <Badge
                                                        bg="light"
                                                        text="dark"
                                                        className="border"
                                                    >
                                                        {g.departmentShortName ??
                                                            g.departmentName}
                                                    </Badge>
                                                </div>
                                                <div className="small text-muted mb-2">
                                                    Студентів: <strong>{g.studentsTotal}</strong>{' '}
                                                    (акт. {g.activeStudentsCount}, очік.{' '}
                                                    {g.pendingStudentsCount}) · Призначено:{' '}
                                                    <strong>{g.assignedCount}</strong>
                                                </div>
                                                {campaign.canManage && (
                                                    <Button
                                                        size="sm"
                                                        variant="outline-danger"
                                                        onClick={() =>
                                                            setDetachGroupTarget(g)
                                                        }
                                                    >
                                                        Відключити групу
                                                    </Button>
                                                )}
                                            </Card.Body>
                                        </Card>
                                    ))}
                                </div>
                            )}
                        </div>
                    )}
                </Card.Body>
            </Card>

            {/* ==================== МОДАЛЬНІ ВІКНА ==================== */}
            {showEditModal && (
                <EditCampaignModal
                    campaign={campaign}
                    onHide={() => setShowEditModal(false)}
                    onUpdated={onWorkspaceUpdated}
                />
            )}

            {showAttachGroupsModal && (
                <AttachGroupsModal
                    campaign={campaign}
                    attachedGroupIds={attachedGroupIds}
                    onHide={() => setShowAttachGroupsModal(false)}
                    onUpdated={onWorkspaceUpdated}
                />
            )}

            {showAddStudentModal && (
                <AddStudentOverrideModal
                    campaignId={campaign.id}
                    onHide={() => setShowAddStudentModal(false)}
                    onUpdated={onWorkspaceUpdated}
                />
            )}

            {showInviteSupervisorModal && (
                <InviteExternalSupervisorModal
                    campaign={campaign}
                    onHide={() => setShowInviteSupervisorModal(false)}
                    onUpdated={onWorkspaceUpdated}
                />
            )}

            {excludeTarget && (
                <ExcludeStudentModal
                    campaignId={campaign.id}
                    student={excludeTarget}
                    onHide={() => setExcludeTarget(null)}
                    onUpdated={onWorkspaceUpdated}
                />
            )}

            {supervisorTarget && (
                <ConfigureSupervisorModal
                    campaign={campaign}
                    supervisor={supervisorTarget}
                    onHide={() => setSupervisorTarget(null)}
                    onUpdated={onWorkspaceUpdated}
                />
            )}

            {thesisTarget && (
                <AssignOrEditThesisModal
                    campaignId={campaign.id}
                    participant={thesisTarget}
                    supervisors={supervisors}
                    onHide={() => setThesisTarget(null)}
                    onUpdated={onWorkspaceUpdated}
                />
            )}

            {/* Підтвердження зміни етапу */}
            <Modal
                show={pendingStatusTarget !== null}
                onHide={() => setPendingStatusTarget(null)}
                centered
            >
                <Modal.Header closeButton>
                    <Modal.Title>Зміна етапу кампанії</Modal.Title>
                </Modal.Header>
                <Modal.Body>
                    {pendingStatusTarget && (
                        <>
                            <p className="mb-2">
                                Перевести кампанію{' '}
                                <strong>{campaign.name}</strong> на етап{' '}
                                <Badge
                                    bg={
                                        CAMPAIGN_STATUS_META[pendingStatusTarget]
                                            .badgeBg
                                    }
                                >
                                    {CAMPAIGN_STATUS_META[pendingStatusTarget].label}
                                </Badge>
                                ?
                            </p>
                            <p className="small text-muted mb-3">
                                {
                                    CAMPAIGN_STATUS_META[pendingStatusTarget]
                                        .description
                                }
                            </p>
                            {warnings.length > 0 &&
                                pendingStatusTarget !== 'draft' && (
                                    <Alert variant="warning" className="small mb-0">
                                        <div className="fw-semibold mb-1">
                                            Поточні застереження:
                                        </div>
                                        <ul className="mb-0 ps-3">
                                            {warnings.map((w, i) => (
                                                <li key={i}>{w}</li>
                                            ))}
                                        </ul>
                                    </Alert>
                                )}
                        </>
                    )}
                </Modal.Body>
                <Modal.Footer>
                    <Button
                        variant="outline-secondary"
                        onClick={() => setPendingStatusTarget(null)}
                        disabled={busyKey === 'status'}
                    >
                        Скасувати
                    </Button>
                    <Button
                        variant="primary"
                        onClick={() => void handleConfirmStatusChange()}
                        disabled={busyKey === 'status'}
                    >
                        {busyKey === 'status' ? (
                            <>
                                <Spinner size="sm" className="me-2" />
                                Оновлення…
                            </>
                        ) : (
                            'Підтвердити перехід'
                        )}
                    </Button>
                </Modal.Footer>
            </Modal>

            {/* Підтвердження видалення чернетки */}
            <Modal
                show={showDeleteConfirm}
                onHide={() => setShowDeleteConfirm(false)}
                centered
            >
                <Modal.Header closeButton>
                    <Modal.Title>Видалення кампанії-чернетки</Modal.Title>
                </Modal.Header>
                <Modal.Body>
                    Ви дійсно бажаєте назавжди видалити кампанію{' '}
                    <strong>{campaign.name}</strong>? Цю дію неможливо скасувати.
                </Modal.Body>
                <Modal.Footer>
                    <Button
                        variant="outline-secondary"
                        onClick={() => setShowDeleteConfirm(false)}
                        disabled={busyKey === 'delete-campaign'}
                    >
                        Скасувати
                    </Button>
                    <Button
                        variant="danger"
                        onClick={() => void handleConfirmDeleteCampaign()}
                        disabled={busyKey === 'delete-campaign'}
                    >
                        {busyKey === 'delete-campaign' ? 'Видалення…' : 'Видалити'}
                    </Button>
                </Modal.Footer>
            </Modal>

            {/* Підтвердження відключення групи */}
            <Modal
                show={detachGroupTarget !== null}
                onHide={() => setDetachGroupTarget(null)}
                centered
            >
                <Modal.Header closeButton>
                    <Modal.Title>Відключення академічної групи</Modal.Title>
                </Modal.Header>
                <Modal.Body>
                    {detachGroupTarget && (
                        <>
                            Відключити групу <strong>{detachGroupTarget.name}</strong>{' '}
                            від кампанії? Студенти без призначеної кваліфікаційної
                            роботи втратять автоматичний доступ (уже створені роботи
                            збережуться).
                        </>
                    )}
                </Modal.Body>
                <Modal.Footer>
                    <Button
                        variant="outline-secondary"
                        onClick={() => setDetachGroupTarget(null)}
                        disabled={busyKey !== null}
                    >
                        Скасувати
                    </Button>
                    <Button
                        variant="danger"
                        onClick={() => void handleConfirmDetachGroup()}
                        disabled={busyKey !== null}
                    >
                        Відключити
                    </Button>
                </Modal.Footer>
            </Modal>

            {/* Підтвердження зняття призначення керівника */}
            <Modal
                show={removeThesisTarget !== null}
                onHide={() => setRemoveThesisTarget(null)}
                centered
            >
                <Modal.Header closeButton>
                    <Modal.Title>Зняття призначення керівника</Modal.Title>
                </Modal.Header>
                <Modal.Body>
                    {removeThesisTarget && (
                        <>
                            Видалити призначення наукового керівника для студента{' '}
                            <strong>{formatFullName(removeThesisTarget)}</strong>? Місце
                            у квоті керівника звільниться, і студенту можна буде обрати
                            або призначити іншого керівника.
                        </>
                    )}
                </Modal.Body>
                <Modal.Footer>
                    <Button
                        variant="outline-secondary"
                        onClick={() => setRemoveThesisTarget(null)}
                        disabled={busyKey !== null}
                    >
                        Скасувати
                    </Button>
                    <Button
                        variant="danger"
                        onClick={() => void handleConfirmRemoveThesis()}
                        disabled={busyKey !== null}
                    >
                        Зняти призначення
                    </Button>
                </Modal.Footer>
            </Modal>
        </div>
    );
}
