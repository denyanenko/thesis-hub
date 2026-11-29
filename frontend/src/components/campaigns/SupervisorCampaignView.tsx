import { useState, type FormEvent } from 'react';
import Alert from 'react-bootstrap/Alert';
import Badge from 'react-bootstrap/Badge';
import Button from 'react-bootstrap/Button';
import Card from 'react-bootstrap/Card';
import Col from 'react-bootstrap/Col';
import Form from 'react-bootstrap/Form';
import Modal from 'react-bootstrap/Modal';
import ProgressBar from 'react-bootstrap/ProgressBar';
import Row from 'react-bootstrap/Row';
import Spinner from 'react-bootstrap/Spinner';
import Table from 'react-bootstrap/Table';
import {
    updateMySupervisorQuota,
    type CampaignListItem,
    type CampaignMySupervisorSummary,
    type CampaignWorkspaceResponse,
} from '../../api/campaigns';
import { ApiError } from '../../api/client';
import { useIsDesktop } from '../../hooks/useMediaQuery';
import {
    formatDateTimeShort,
    formatFullName,
    THESIS_STATUS_META,
} from './campaignLabels';
import QuotaStepperInput from './QuotaStepperInput';

interface SupervisorCampaignViewProps {
    workspace: CampaignWorkspaceResponse;
    onWorkspaceUpdated: (next: CampaignWorkspaceResponse) => void;
}

interface EditMyQuotaModalProps {
    campaign: CampaignListItem;
    mySupervisor: CampaignMySupervisorSummary;
    onHide: () => void;
    onUpdated: (next: CampaignWorkspaceResponse) => void;
}

function EditMyQuotaModal({
    campaign,
    mySupervisor,
    onHide,
    onUpdated,
}: EditMyQuotaModalProps) {
    const [maxStudents, setMaxStudents] = useState(
        mySupervisor.overrideMaxStudents !== null
            ? String(mySupervisor.overrideMaxStudents)
            : '',
    );
    const [note, setNote] = useState(mySupervisor.note ?? '');
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const canInheritDefault =
        campaign.defaultSupervisorQuota === null ||
        campaign.defaultSupervisorQuota >= mySupervisor.assignedCount;

    const handleSubmit = async (e: FormEvent) => {
        e.preventDefault();
        setError(null);

        const trimmedQuota = maxStudents.trim();
        const parsedQuota = trimmedQuota === '' ? null : Number(trimmedQuota);

        if (
            parsedQuota !== null &&
            (!Number.isInteger(parsedQuota) || parsedQuota < 0 || parsedQuota > 200)
        ) {
            setError('Квота має бути цілим числом від 0 до 200.');
            return;
        }

        const effectiveQuota =
            parsedQuota !== null ? parsedQuota : campaign.defaultSupervisorQuota;

        if (effectiveQuota !== null && effectiveQuota < mySupervisor.assignedCount) {
            if (parsedQuota === null) {
                setError(
                    `Типова квота кампанії (${effectiveQuota}) менша за кількість уже закріплених за вами студентів (${mySupervisor.assignedCount}). Вкажіть квоту не менше ${mySupervisor.assignedCount}.`,
                );
            } else {
                setError(
                    `Квота не може бути меншою за кількість уже закріплених за вами студентів (${mySupervisor.assignedCount}).`,
                );
            }
            return;
        }

        setSaving(true);
        try {
            const next = await updateMySupervisorQuota(campaign.id, {
                maxStudents: parsedQuota,
                note: note.trim() ? note.trim() : null,
            });
            onUpdated(next);
            onHide();
        } catch (err) {
            setError(
                err instanceof ApiError
                    ? err.message
                    : 'Не вдалося оновити квоту. Спробуйте ще раз.',
            );
        } finally {
            setSaving(false);
        }
    };

    return (
        <Modal show onHide={onHide} centered>
            <Form onSubmit={handleSubmit}>
                <Modal.Header closeButton>
                    <Modal.Title>Моя квота в кампанії</Modal.Title>
                </Modal.Header>
                <Modal.Body>
                    {error && (
                        <Alert variant="danger" className="py-2">
                            {error}
                        </Alert>
                    )}

                    <div className="bg-light rounded-3 p-3 mb-3 small">
                        <div className="d-flex justify-content-between mb-1">
                            <span className="text-muted">Уже закріплено студентів:</span>
                            <span className="fw-semibold">{mySupervisor.assignedCount}</span>
                        </div>
                        <div className="d-flex justify-content-between">
                            <span className="text-muted">Типова квота кампанії:</span>
                            <span className="fw-semibold">
                                {campaign.defaultSupervisorQuota !== null
                                    ? campaign.defaultSupervisorQuota
                                    : 'Без обмеження'}
                            </span>
                        </div>
                    </div>

                    <Form.Group className="mb-3">
                        <div className="d-flex align-items-center justify-content-between gap-2 mb-1">
                            <Form.Label className="mb-0" htmlFor="my-supervisor-quota-input">
                                Індивідуальна квота студентів
                            </Form.Label>
                            {maxStudents.trim() !== '' && canInheritDefault && (
                                <Button
                                    type="button"
                                    size="sm"
                                    variant="link"
                                    className="p-0 text-decoration-none small"
                                    onClick={() => setMaxStudents('')}
                                    disabled={saving}
                                >
                                    Скинути до типової
                                </Button>
                            )}
                        </div>
                        <QuotaStepperInput
                            id="my-supervisor-quota-input"
                            value={maxStudents}
                            onChange={setMaxStudents}
                            defaultQuota={campaign.defaultSupervisorQuota}
                            min={mySupervisor.assignedCount}
                            max={200}
                            placeholder={
                                campaign.defaultSupervisorQuota !== null
                                    ? `Типова квота кампанії (${campaign.defaultSupervisorQuota})`
                                    : 'Типова квота кампанії (без обмеження)'
                            }
                            disabled={saving}
                        />
                        <Form.Text className="text-muted">
                            {mySupervisor.assignedCount > 0
                                ? `Мінімальне значення — ${mySupervisor.assignedCount} (кількість уже закріплених студентів). `
                                : 'Вкажіть 0, якщо наразі не плануєте брати студентів у цій кампанії. '}
                            {canInheritDefault
                                ? 'Залиште поле порожнім, щоб застосовувалася типова квота кампанії.'
                                : 'Типова квота кампанії менша за ваше поточне навантаження, тому потрібно задати індивідуальне значення.'}
                        </Form.Text>
                    </Form.Group>

                    <Form.Group>
                        <Form.Label htmlFor="my-supervisor-note-input">
                            Примітка / напрями робіт у цій кампанії
                        </Form.Label>
                        <Form.Control
                            id="my-supervisor-note-input"
                            as="textarea"
                            rows={3}
                            value={note}
                            onChange={(e) => setNote(e.target.value)}
                            maxLength={500}
                            placeholder="Напр.: Веб-системи, аналіз даних, рекомендаційні алгоритми…"
                            disabled={saving}
                        />
                        <Form.Text className="text-muted">
                            Студенти бачитимуть цей опис у каталозі керівників під час вибору.
                        </Form.Text>
                    </Form.Group>
                </Modal.Body>
                <Modal.Footer>
                    <Button variant="outline-secondary" onClick={onHide} disabled={saving}>
                        Скасувати
                    </Button>
                    <Button type="submit" variant="primary" disabled={saving}>
                        {saving ? (
                            <>
                                <Spinner size="sm" className="me-2" />
                                Збереження…
                            </>
                        ) : (
                            'Зберегти'
                        )}
                    </Button>
                </Modal.Footer>
            </Form>
        </Modal>
    );
}

export default function SupervisorCampaignView({
    workspace,
    onWorkspaceUpdated,
}: SupervisorCampaignViewProps) {
    const isDesktop = useIsDesktop();
    const { campaign, mySupervisor, mySupervisedTheses, uiMode } = workspace;

    const [showQuotaModal, setShowQuotaModal] = useState(false);
    const [quotaSavedNotice, setQuotaSavedNotice] = useState(false);

    const loadPercent =
        mySupervisor && mySupervisor.effectiveQuota && mySupervisor.effectiveQuota > 0
            ? Math.min(
                  100,
                  Math.round(
                      (mySupervisor.assignedCount / mySupervisor.effectiveQuota) * 100,
                  ),
              )
            : 0;

    return (
        <div className="d-flex flex-column gap-4">
            {quotaSavedNotice && (
                <Alert
                    variant="success"
                    dismissible
                    onClose={() => setQuotaSavedNotice(false)}
                    className="mb-0"
                >
                    <i className="bi bi-check-circle-fill me-2" />
                    Вашу квоту та примітку в кампанії оновлено.
                </Alert>
            )}

            <Row className="g-3">
                <Col md={5} lg={4}>
                    <Card className="border-0 shadow-sm h-100">
                        <Card.Body>
                            <div className="d-flex align-items-center justify-content-between gap-2 mb-1">
                                <div className="small text-muted">Моє навантаження</div>
                                {mySupervisor?.canEditQuota && (
                                    <Button
                                        size="sm"
                                        variant="outline-primary"
                                        onClick={() => {
                                            setQuotaSavedNotice(false);
                                            setShowQuotaModal(true);
                                        }}
                                    >
                                        <i className="bi bi-pencil me-1" />
                                        Змінити квоту
                                    </Button>
                                )}
                            </div>

                            <div className="fs-4 fw-bold">
                                {mySupervisor?.assignedCount ?? 0}
                                {mySupervisor?.effectiveQuota !== null &&
                                mySupervisor?.effectiveQuota !== undefined
                                    ? ` / ${mySupervisor.effectiveQuota}`
                                    : ' (без ліміту)'}
                            </div>

                            {mySupervisor?.effectiveQuota !== null &&
                                mySupervisor?.effectiveQuota !== undefined &&
                                mySupervisor.effectiveQuota > 0 && (
                                    <ProgressBar
                                        now={loadPercent}
                                        variant={loadPercent >= 100 ? 'warning' : 'primary'}
                                        className="mt-2"
                                        style={{ height: '6px' }}
                                    />
                                )}

                            <div className="small text-muted mt-2 d-flex flex-wrap align-items-center gap-2">
                                {mySupervisor?.isExternal && (
                                    <Badge bg="info-subtle" text="info">
                                        Зовнішній керівник
                                    </Badge>
                                )}
                                {mySupervisor?.effectiveQuota === 0 ? (
                                    <Badge bg="secondary">Набір закрито (0 місць)</Badge>
                                ) : mySupervisor?.remainingSlots !== null &&
                                  mySupervisor?.remainingSlots !== undefined ? (
                                    <span>Вільних місць: {mySupervisor.remainingSlots}</span>
                                ) : (
                                    <span>Квота не обмежена</span>
                                )}
                            </div>

                            {mySupervisor && (
                                <div className="small text-muted mt-1">
                                    {mySupervisor.overrideMaxStudents !== null
                                        ? 'Індивідуальна квота'
                                        : campaign.defaultSupervisorQuota !== null
                                          ? `Типова квота кампанії (${campaign.defaultSupervisorQuota})`
                                          : 'Типова квота кампанії (без обмеження)'}
                                </div>
                            )}

                            {mySupervisor?.note && (
                                <div className="small text-muted mt-2 pt-2 border-top">
                                    <i className="bi bi-bookmark-star me-1 text-primary" />
                                    {mySupervisor.note}
                                </div>
                            )}
                        </Card.Body>
                    </Card>
                </Col>

                <Col md={7} lg={8}>
                    <Card className="border-0 shadow-sm h-100">
                        <Card.Body className="d-flex flex-column justify-content-center">
                            {uiMode === 'supervisor_preparation' && (
                                <div className="text-muted">
                                    <i className="bi bi-sliders me-2 text-secondary" />
                                    Кампанія на етапі підготовки. Ви вже включені до пулу
                                    викладачів і можете заздалегідь налаштувати свою квоту та
                                    напрями робіт перед відкриттям етапу вибору.
                                </div>
                            )}
                            {uiMode === 'supervisor_selection' && (
                                <div>
                                    <div className="fw-semibold text-primary mb-1">
                                        <i className="bi bi-person-check me-2" />
                                        Відкрито етап вибору керівника
                                    </div>
                                    <div className="small text-muted">
                                        Студенти бачать ваш профіль, напрями робіт та вільну квоту в
                                        каталозі кампанії. За потреби ви можете скоригувати свою
                                        квоту. Черга вхідних заявок та пропозиції тем з’являться на
                                        наступному етапі розробки.
                                    </div>
                                </div>
                            )}
                            {uiMode === 'supervisor_in_progress' && (
                                <div>
                                    <div className="fw-semibold text-info-emphasis mb-1">
                                        <i className="bi bi-journal-code me-2" />
                                        Етап виконання кваліфікаційних робіт
                                    </div>
                                    <div className="small text-muted">
                                        Нижче наведено список закріплених за вами студентів у цій
                                        кампанії.
                                    </div>
                                </div>
                            )}
                            {uiMode === 'supervisor_defense' && (
                                <div>
                                    <div className="fw-semibold text-warning-emphasis mb-1">
                                        <i className="bi bi-award me-2" />
                                        Етап подання та захисту
                                    </div>
                                    <div className="small text-muted">
                                        Період захисту:{' '}
                                        {formatDateTimeShort(campaign.defenseStartsAt)} —{' '}
                                        {formatDateTimeShort(campaign.defenseEndsAt)}.
                                    </div>
                                </div>
                            )}
                            {uiMode === 'supervisor_completed' && (
                                <div>
                                    <div className="fw-semibold text-success mb-1">
                                        <i className="bi bi-check-circle-fill me-2" />
                                        Кампанію завершено
                                    </div>
                                    <div className="small text-muted">
                                        Дані архівовано. Нижче збережено список ваших випускників у
                                        цій кампанії.
                                    </div>
                                </div>
                            )}
                        </Card.Body>
                    </Card>
                </Col>
            </Row>

            <Card className="border-0 shadow-sm">
                <Card.Header className="bg-white py-3 d-flex align-items-center justify-content-between">
                    <h5 className="mb-0 fw-bold fs-6">
                        Мої закріплені студенти ({mySupervisedTheses.length})
                    </h5>
                </Card.Header>
                <Card.Body className={mySupervisedTheses.length > 0 && isDesktop ? 'p-0' : ''}>
                    {mySupervisedTheses.length === 0 ? (
                        <Alert variant="light" className="border mb-0 text-muted text-center py-4">
                            У цій кампанії за вами ще не закріплено жодного студента.
                        </Alert>
                    ) : isDesktop ? (
                        <Table hover responsive className="mb-0 align-middle">
                            <thead className="table-light">
                                <tr>
                                    <th>Студент</th>
                                    <th>Група</th>
                                    <th>Тема роботи</th>
                                    <th>Статус</th>
                                    <th>Закріплено</th>
                                </tr>
                            </thead>
                            <tbody>
                                {mySupervisedTheses.map((item) => {
                                    const meta = THESIS_STATUS_META[item.status];
                                    return (
                                        <tr key={item.id}>
                                            <td>
                                                <div className="fw-semibold">
                                                    {formatFullName(item.student)}
                                                </div>
                                                <div className="small text-muted">
                                                    {item.student.email} · {item.student.studentNumber}
                                                </div>
                                            </td>
                                            <td>{item.student.groupName ?? '—'}</td>
                                            <td>
                                                {item.titleUk ? (
                                                    <span>{item.titleUk}</span>
                                                ) : (
                                                    <span className="text-muted fst-italic">
                                                        Тему ще не задано
                                                    </span>
                                                )}
                                            </td>
                                            <td>
                                                <Badge bg={meta.badgeBg}>{meta.label}</Badge>
                                            </td>
                                            <td className="text-muted small">
                                                {formatDateTimeShort(item.assignedAt)}
                                            </td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </Table>
                    ) : (
                        <div className="d-flex flex-column gap-3">
                            {mySupervisedTheses.map((item) => {
                                const meta = THESIS_STATUS_META[item.status];
                                return (
                                    <div key={item.id} className="border rounded-3 p-3">
                                        <div className="d-flex justify-content-between align-items-start gap-2 mb-1">
                                            <div className="fw-semibold">
                                                {formatFullName(item.student)}
                                            </div>
                                            <Badge bg={meta.badgeBg}>{meta.label}</Badge>
                                        </div>
                                        <div className="small text-muted mb-2">
                                            {item.student.groupName ?? 'Без групи'} ·{' '}
                                            {item.student.studentNumber}
                                        </div>
                                        <div className="small">
                                            {item.titleUk || (
                                                <span className="text-muted fst-italic">
                                                    Тему ще не задано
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

            {showQuotaModal && mySupervisor && (
                <EditMyQuotaModal
                    campaign={campaign}
                    mySupervisor={mySupervisor}
                    onHide={() => setShowQuotaModal(false)}
                    onUpdated={(next) => {
                        onWorkspaceUpdated(next);
                        setQuotaSavedNotice(true);
                    }}
                />
            )}
        </div>
    );
}
