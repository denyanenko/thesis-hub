import { useMemo, useState } from 'react';
import Alert from 'react-bootstrap/Alert';
import Badge from 'react-bootstrap/Badge';
import Button from 'react-bootstrap/Button';
import Card from 'react-bootstrap/Card';
import Col from 'react-bootstrap/Col';
import Dropdown from 'react-bootstrap/Dropdown';
import Modal from 'react-bootstrap/Modal';
import Nav from 'react-bootstrap/Nav';
import ProgressBar from 'react-bootstrap/ProgressBar';
import Row from 'react-bootstrap/Row';
import Spinner from 'react-bootstrap/Spinner';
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
import {
    AddStudentOverrideModal,
    AssignOrEditThesisModal,
    AttachGroupsModal,
    ConfigureSupervisorModal,
    EditCampaignModal,
    ExcludeStudentModal,
    InviteExternalSupervisorModal,
} from './AdminCampaignModals';
import AdminDefenseGradingTab from './AdminDefenseGradingTab';
import AdminParticipantsTab from './AdminParticipantsTab';
import {
    AdminGroupsTab,
    AdminSupervisorsTab,
} from './AdminSupervisorsAndGroupsTabs';
import CampaignExportModal from './CampaignExportModal';
import {
    CAMPAIGN_STATUS_META,
    CAMPAIGN_STATUS_STEPS,
    formatFullName,
} from './campaignLabels';
import {
    EditThesisTopicModal,
    ReviewTopicModal,
    type TopicModalTarget,
} from './TopicDecisionModals';

interface AdminCampaignWorkspaceProps {
    workspace: CampaignWorkspaceResponse;
    onWorkspaceUpdated: (next: CampaignWorkspaceResponse) => void;
    onDeleted: () => void;
}

type AdminTab = 'participants' | 'defense' | 'supervisors' | 'groups';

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
    const {
        campaign,
        groups,
        supervisors,
        participants,
        excludedStudents,
        warnings,
        defenseStats,
    } = workspace;

    const [activeTab, setActiveTab] = useState<AdminTab>(
        campaign.status === 'defense' ? 'defense' : 'participants',
    );
    const [actionError, setActionError] = useState<string | null>(null);
    const [busyKey, setBusyKey] = useState<string | null>(null);

    // Модальні вікна
    const [showEditModal, setShowEditModal] = useState(false);
    const [showExportModal, setShowExportModal] = useState(false);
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
    const [reviewTopicTarget, setReviewTopicTarget] =
        useState<TopicModalTarget | null>(null);
    const [editTopicTarget, setEditTopicTarget] =
        useState<TopicModalTarget | null>(null);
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

    const topicStats = useMemo(() => {
        let pending = 0;
        let approved = 0;
        for (const p of participants) {
            if (!p.thesis) continue;
            if (p.thesis.topicApprovalStatus === 'pending') pending += 1;
            if (p.thesis.topicApprovalStatus === 'approved' && p.thesis.titleUk) {
                approved += 1;
            }
        }
        return { pending, approved };
    }, [participants]);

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
            <Card className="border-0 shadow-sm mb-4">
                <Card.Body className="d-flex flex-column flex-lg-row align-items-lg-center justify-content-between gap-3">
                    {campaign.canManage ? (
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
                                        Назад:{' '}
                                        {
                                            CAMPAIGN_STATUS_META[prevStatus]
                                                .shortLabel
                                        }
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
                                        Перейти до:{' '}
                                        {
                                            CAMPAIGN_STATUS_META[nextStatus]
                                                .shortLabel
                                        }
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
                    ) : (
                        <div className="small text-muted">
                            Режим перегляду кампанії та експорту звітності
                        </div>
                    )}

                    <div className="d-flex flex-wrap gap-2">
                        <Button
                            size="sm"
                            variant="outline-success"
                            onClick={() => setShowExportModal(true)}
                            disabled={busyKey !== null}
                        >
                            <i className="bi bi-file-earmark-spreadsheet me-1" />
                            Експорт Excel (.xlsx)
                        </Button>
                        {campaign.canManage && (
                            <Button
                                size="sm"
                                variant="outline-secondary"
                                onClick={() => setShowEditModal(true)}
                                disabled={busyKey !== null}
                            >
                                <i className="bi bi-pencil-square me-1" />
                                Параметри та графік
                            </Button>
                        )}
                        {campaign.canManage && campaign.canDelete && (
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
                            <div className="text-muted small">
                                Академічні групи
                            </div>
                            <div className="fs-3 fw-bold">
                                {stats.groupsCount}
                            </div>
                            <div className="small text-muted">
                                Динамічний доступ для всіх студентів груп
                            </div>
                        </Card.Body>
                    </Card>
                </Col>
                <Col sm={6} xl={3}>
                    <Card className="border-0 shadow-sm h-100">
                        <Card.Body>
                            <div className="text-muted small">
                                Допущені студенти
                            </div>
                            <div className="fs-3 fw-bold">
                                {stats.eligibleStudentsCount}
                            </div>
                            <div className="small text-muted">
                                Активних:{' '}
                                <strong>{stats.activeStudentsCount}</strong>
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
                            <div className="text-muted small">
                                Розподіл і теми
                            </div>
                            <div className="fs-3 fw-bold">
                                {stats.assignedStudentsCount}{' '}
                                <span className="fs-6 fw-normal text-muted">
                                    / {stats.eligibleStudentsCount}
                                </span>
                            </div>
                            <ProgressBar
                                now={assignedPct}
                                variant={
                                    assignedPct === 100 ? 'success' : 'primary'
                                }
                                style={{ height: '6px' }}
                                className="my-1"
                            />
                            <div className="small text-muted">
                                Тем затверджено:{' '}
                                <strong>{topicStats.approved}</strong>
                                {topicStats.pending > 0 && (
                                    <>
                                        {' '}
                                        · На розгляді:{' '}
                                        <span className="text-warning-emphasis fw-semibold">
                                            {topicStats.pending}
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
                            <div className="text-muted small">
                                Керівники та квоти
                            </div>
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
                            <Nav.Link eventKey="defense">
                                <i className="bi bi-award me-1" />
                                Захист та оцінки{' '}
                                <Badge
                                    bg={
                                        campaign.status === 'defense'
                                            ? 'warning'
                                            : 'secondary'
                                    }
                                    text={
                                        campaign.status === 'defense'
                                            ? 'dark'
                                            : undefined
                                    }
                                    pill
                                    className="ms-1"
                                >
                                    {defenseStats?.gradedCount ?? 0}/
                                    {defenseStats?.totalThesesCount ?? 0}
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
                    {activeTab === 'participants' && (
                        <AdminParticipantsTab
                            campaign={campaign}
                            participants={participants}
                            excludedStudents={excludedStudents}
                            topicStats={topicStats}
                            isDesktop={isDesktop}
                            busyKey={busyKey}
                            onAddStudent={() => setShowAddStudentModal(true)}
                            onReviewTopic={(target) =>
                                setReviewTopicTarget(target)
                            }
                            onEditTopic={(target) => setEditTopicTarget(target)}
                            onOpenThesis={(p) => setThesisTarget(p)}
                            onRemoveThesis={(p) => setRemoveThesisTarget(p)}
                            onRemoveStudentOverride={(studentUserId) =>
                                void handleRemoveStudentOverride(studentUserId)
                            }
                            onExcludeStudent={(p) => setExcludeTarget(p)}
                        />
                    )}

                    {activeTab === 'defense' && (
                        <AdminDefenseGradingTab
                            workspace={workspace}
                            onWorkspaceUpdated={onWorkspaceUpdated}
                        />
                    )}

                    {activeTab === 'supervisors' && (
                        <AdminSupervisorsTab
                            campaign={campaign}
                            supervisors={supervisors}
                            isDesktop={isDesktop}
                            busyKey={busyKey}
                            onInviteExternal={() =>
                                setShowInviteSupervisorModal(true)
                            }
                            onToggleParticipating={(sup) =>
                                void handleToggleSupervisorParticipating(sup)
                            }
                            onConfigure={(sup) => setSupervisorTarget(sup)}
                            onResetOverride={(sup) =>
                                void handleResetSupervisorOverride(sup)
                            }
                        />
                    )}

                    {activeTab === 'groups' && (
                        <AdminGroupsTab
                            canManage={campaign.canManage}
                            groups={groups}
                            isDesktop={isDesktop}
                            busyKey={busyKey}
                            onAttachGroups={() =>
                                setShowAttachGroupsModal(true)
                            }
                            onDetachGroup={(g) => setDetachGroupTarget(g)}
                        />
                    )}
                </Card.Body>
            </Card>

            {/* ==================== МОДАЛЬНІ ВІКНА ==================== */}
            {showExportModal && (
                <CampaignExportModal
                    campaignId={campaign.id}
                    onHide={() => setShowExportModal(false)}
                />
            )}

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

            {reviewTopicTarget && (
                <ReviewTopicModal
                    campaignId={campaign.id}
                    target={reviewTopicTarget}
                    onHide={() => setReviewTopicTarget(null)}
                    onDecided={(next) => onWorkspaceUpdated(next)}
                />
            )}

            {editTopicTarget && (
                <EditThesisTopicModal
                    campaignId={campaign.id}
                    requireEnglishTitle={campaign.requireEnglishTitle}
                    target={editTopicTarget}
                    onHide={() => setEditTopicTarget(null)}
                    onSaved={(next) => onWorkspaceUpdated(next)}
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
                                    {
                                        CAMPAIGN_STATUS_META[pendingStatusTarget]
                                            .label
                                    }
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
                                    <Alert
                                        variant="warning"
                                        className="small mb-0"
                                    >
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
                        {busyKey === 'delete-campaign'
                            ? 'Видалення…'
                            : 'Видалити'}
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
                            Відключити групу{' '}
                            <strong>{detachGroupTarget.name}</strong> від
                            кампанії? Студенти без призначеної кваліфікаційної
                            роботи втратять автоматичний доступ (уже створені
                            роботи збережуться).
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
                            Видалити призначення наукового керівника для
                            студента{' '}
                            <strong>
                                {formatFullName(removeThesisTarget)}
                            </strong>
                            ? Місце у квоті керівника звільниться, і студенту
                            можна буде обрати або призначити іншого керівника.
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
