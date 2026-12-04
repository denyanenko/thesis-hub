import { useId, useMemo, useState, type FormEvent } from 'react';
import Alert from 'react-bootstrap/Alert';
import Button from 'react-bootstrap/Button';
import Col from 'react-bootstrap/Col';
import Form from 'react-bootstrap/Form';
import Modal from 'react-bootstrap/Modal';
import Row from 'react-bootstrap/Row';
import Spinner from 'react-bootstrap/Spinner';
import {
    createDeadline,
    updateDeadline,
    type CalendarCampaignOption,
    type CalendarEventItem,
    type DeadlineKind,
    type DeadlineScope,
} from '../../api/deadlines';
import { ApiError } from '../../api/client';
import {
    buildLocalIso,
    DEADLINE_KIND_META,
    SCOPE_LABELS,
    toDateInputLocal,
    toDayKey,
    toTimeInputLocal,
} from './deadlineMeta';

interface DeadlineFormModalProps {
    campaigns: CalendarCampaignOption[];
    fixedCampaignId?: number;
    defaultDueDate?: Date | null;
    editingEvent?: CalendarEventItem | null;
    onHide: () => void;
    onSaved: () => void;
}

export default function DeadlineFormModal({
    campaigns,
    fixedCampaignId,
    defaultDueDate,
    editingEvent,
    onHide,
    onSaved,
}: DeadlineFormModalProps) {
    const formId = useId();
    const isEdit = Boolean(editingEvent?.deadlineId);

    const defaultCampaignId = useMemo(() => {
        if (editingEvent?.campaignId) return String(editingEvent.campaignId);
        if (fixedCampaignId) return String(fixedCampaignId);
        const manageable = campaigns.find(
            (c) => c.canCreateAdminDeadlines || c.canCreateSupervisorDeadlines,
        );
        return manageable
            ? String(manageable.id)
            : campaigns[0]
              ? String(campaigns[0].id)
              : '';
    }, [editingEvent, fixedCampaignId, campaigns]);

    const [campaignIdStr, setCampaignIdStr] = useState(defaultCampaignId);

    const selectedCampaign = useMemo(
        () => campaigns.find((c) => String(c.id) === campaignIdStr) ?? null,
        [campaigns, campaignIdStr],
    );

    const allowedScopes = useMemo((): DeadlineScope[] => {
        const scopes: DeadlineScope[] = [];
        if (selectedCampaign?.canCreateAdminDeadlines) {
            scopes.push('campaign');
            if (selectedCampaign.groups.length > 0) {
                scopes.push('group');
            }
        }
        if (selectedCampaign?.canCreateSupervisorDeadlines) {
            scopes.push('supervisor_group');
        }
        if (
            selectedCampaign &&
            (selectedCampaign.canCreateAdminDeadlines ||
                selectedCampaign.canCreateSupervisorDeadlines) &&
            selectedCampaign.theses.length > 0
        ) {
            scopes.push('thesis');
        }
        scopes.push('personal');
        return scopes;
    }, [selectedCampaign]);

    const initialScope: DeadlineScope = editingEvent?.scope
        ? editingEvent.scope
        : allowedScopes[0] ?? 'personal';

    const [scope, setScope] = useState<DeadlineScope>(initialScope);
    const [groupIdStr, setGroupIdStr] = useState(
        editingEvent?.groupId
            ? String(editingEvent.groupId)
            : selectedCampaign?.groups[0]
              ? String(selectedCampaign.groups[0].id)
              : '',
    );
    const [thesisIdStr, setThesisIdStr] = useState(
        editingEvent?.thesisId
            ? String(editingEvent.thesisId)
            : selectedCampaign?.theses[0]
              ? String(selectedCampaign.theses[0].thesisId)
              : '',
    );
    const [kind, setKind] = useState<DeadlineKind>(
        editingEvent?.kind ?? 'milestone',
    );
    const [title, setTitle] = useState(editingEvent?.title ?? '');
    const [description, setDescription] = useState(
        editingEvent?.description ?? '',
    );
    const [hasStartDate, setHasStartDate] = useState(
        Boolean(editingEvent?.startAt),
    );
    const [startDate, setStartDate] = useState(
        editingEvent?.startAt ? toDateInputLocal(editingEvent.startAt) : '',
    );
    const [dueDate, setDueDate] = useState(() =>
        editingEvent
            ? toDateInputLocal(editingEvent.dueAt)
            : defaultDueDate
              ? toDayKey(defaultDueDate)
              : toDayKey(new Date(Date.now() + 7 * 24 * 60 * 60 * 1000)),
    );
    const [dueTime, setDueTime] = useState(
        editingEvent ? toTimeInputLocal(editingEvent.dueAt) : '23:59',
    );
    const [countsForStats, setCountsForStats] = useState(
        editingEvent ? editingEvent.countsForStats : initialScope !== 'personal',
    );

    const [saving, setSaving] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const effectiveScope: DeadlineScope = allowedScopes.includes(scope)
        ? scope
        : allowedScopes[0] ?? 'personal';

    const effectiveCountsForStats =
        effectiveScope === 'personal' || kind === 'info'
            ? false
            : countsForStats;

    const handleCampaignChange = (nextId: string) => {
        setCampaignIdStr(nextId);
        const nextCamp = campaigns.find((c) => String(c.id) === nextId) ?? null;
        setGroupIdStr(nextCamp?.groups[0] ? String(nextCamp.groups[0].id) : '');
        setThesisIdStr(
            nextCamp?.theses[0] ? String(nextCamp.theses[0].thesisId) : '',
        );
    };

    const handleScopeChange = (nextScope: DeadlineScope) => {
        setScope(nextScope);
        if (nextScope === 'personal') {
            setCountsForStats(false);
            if (kind === 'topic_approval') {
                setKind('milestone');
            }
        } else if (kind !== 'info') {
            setCountsForStats(true);
        }
    };

    const handleKindChange = (nextKind: DeadlineKind) => {
        setKind(nextKind);
        if (nextKind === 'info') {
            setCountsForStats(false);
        } else if (effectiveScope !== 'personal') {
            setCountsForStats(true);
        }
    };

    const handleSubmit = async (e: FormEvent) => {
        e.preventDefault();
        setError(null);

        const trimmedTitle = title.trim();
        if (trimmedTitle.length < 3) {
            setError('Вкажіть назву дедлайну (щонайменше 3 символи).');
            return;
        }

        const dueIso = buildLocalIso(dueDate, dueTime, true);
        if (!dueIso) {
            setError('Вкажіть коректну кінцеву дату дедлайну.');
            return;
        }

        const startIso = hasStartDate
            ? buildLocalIso(startDate, '00:00', false)
            : null;
        if (hasStartDate && !startIso) {
            setError('Вкажіть коректну дату початку періоду або вимкніть інтервал.');
            return;
        }
        if (startIso && new Date(startIso).getTime() > new Date(dueIso).getTime()) {
            setError('Дата початку не може бути пізнішою за кінцеву дату дедлайну.');
            return;
        }

        setSaving(true);
        try {
            if (isEdit && editingEvent?.deadlineId) {
                await updateDeadline(editingEvent.deadlineId, {
                    title: trimmedTitle,
                    description: description.trim() || null,
                    startAt: startIso,
                    dueAt: dueIso,
                    kind,
                    countsForStats: effectiveCountsForStats,
                });
            } else {
                const parsedCampId = campaignIdStr ? Number(campaignIdStr) : null;
                if (effectiveScope !== 'personal' && !parsedCampId) {
                    setError('Оберіть кампанію для цього дедлайну.');
                    setSaving(false);
                    return;
                }
                if (effectiveScope === 'group' && !groupIdStr) {
                    setError('Оберіть академічну групу.');
                    setSaving(false);
                    return;
                }
                if (effectiveScope === 'thesis' && !thesisIdStr) {
                    setError('Оберіть студента для індивідуального дедлайну.');
                    setSaving(false);
                    return;
                }

                await createDeadline({
                    scope: effectiveScope,
                    kind,
                    campaignId: parsedCampId,
                    groupId:
                        effectiveScope === 'group' ? Number(groupIdStr) : null,
                    thesisId:
                        effectiveScope === 'thesis' ? Number(thesisIdStr) : null,
                    title: trimmedTitle,
                    description: description.trim() || null,
                    startAt: startIso,
                    dueAt: dueIso,
                    countsForStats: effectiveCountsForStats,
                });
            }

            onSaved();
            onHide();
        } catch (err) {
            setError(
                err instanceof ApiError
                    ? err.message
                    : 'Не вдалося зберегти дедлайн.',
            );
        } finally {
            setSaving(false);
        }
    };

    const kindOptions: DeadlineKind[] =
        effectiveScope === 'personal'
            ? ['milestone', 'info']
            : ['milestone', 'topic_approval', 'info'];

    return (
        <Modal
            show
            onHide={() => !saving && onHide()}
            size="lg"
            centered
            scrollable
        >
            <Modal.Header closeButton={!saving}>
                <Modal.Title className="fs-5">
                    <i className="bi bi-calendar-plus me-2 text-primary" />
                    {isEdit ? 'Редагувати дедлайн' : 'Новий дедлайн / подія'}
                </Modal.Title>
            </Modal.Header>

            <Modal.Body>
                <Form id={formId} onSubmit={handleSubmit}>
                    {error && (
                        <Alert
                            variant="danger"
                            dismissible
                            onClose={() => setError(null)}
                            className="py-2 small"
                        >
                            {error}
                        </Alert>
                    )}

                    {!isEdit && (
                        <Row className="g-3 mb-3">
                            {campaigns.length > 0 && !fixedCampaignId && (
                                <Col md={6}>
                                    <Form.Group controlId="deadline-campaign">
                                        <Form.Label className="fw-semibold small">
                                            Кампанія{' '}
                                            {effectiveScope === 'personal' && (
                                                <span className="text-muted fw-normal">
                                                    (необов’язково)
                                                </span>
                                            )}
                                        </Form.Label>
                                        <Form.Select
                                            size="sm"
                                            value={campaignIdStr}
                                            onChange={(e) =>
                                                handleCampaignChange(e.target.value)
                                            }
                                        >
                                            <option value="">Без прив’язки до кампанії</option>
                                            {campaigns.map((c) => (
                                                <option key={c.id} value={String(c.id)}>
                                                    {c.name}
                                                </option>
                                            ))}
                                        </Form.Select>
                                    </Form.Group>
                                </Col>
                            )}

                            <Col md={!fixedCampaignId && campaigns.length > 0 ? 6 : 12}>
                                <Form.Group controlId="deadline-scope">
                                    <Form.Label className="fw-semibold small">
                                        Для кого призначається
                                    </Form.Label>
                                    <Form.Select
                                        size="sm"
                                        value={effectiveScope}
                                        onChange={(e) =>
                                            handleScopeChange(
                                                e.target.value as DeadlineScope,
                                            )
                                        }
                                    >
                                        {allowedScopes.map((sc) => (
                                            <option key={sc} value={sc}>
                                                {SCOPE_LABELS[sc]}
                                            </option>
                                        ))}
                                    </Form.Select>
                                </Form.Group>
                            </Col>

                            {effectiveScope === 'group' && selectedCampaign && (
                                <Col md={12}>
                                    <Form.Group controlId="deadline-group">
                                        <Form.Label className="fw-semibold small">
                                            Академічна група{' '}
                                            <span className="text-danger">*</span>
                                        </Form.Label>
                                        <Form.Select
                                            size="sm"
                                            value={groupIdStr}
                                            onChange={(e) => setGroupIdStr(e.target.value)}
                                            required
                                        >
                                            <option value="">Оберіть групу…</option>
                                            {selectedCampaign.groups.map((g) => (
                                                <option key={g.id} value={String(g.id)}>
                                                    {g.name}
                                                </option>
                                            ))}
                                        </Form.Select>
                                    </Form.Group>
                                </Col>
                            )}

                            {effectiveScope === 'thesis' && selectedCampaign && (
                                <Col md={12}>
                                    <Form.Group controlId="deadline-thesis">
                                        <Form.Label className="fw-semibold small">
                                            Студент (кваліфікаційна робота){' '}
                                            <span className="text-danger">*</span>
                                        </Form.Label>
                                        <Form.Select
                                            size="sm"
                                            value={thesisIdStr}
                                            onChange={(e) => setThesisIdStr(e.target.value)}
                                            required
                                        >
                                            <option value="">Оберіть студента…</option>
                                            {selectedCampaign.theses.map((t) => (
                                                <option
                                                    key={t.thesisId}
                                                    value={String(t.thesisId)}
                                                >
                                                    {t.studentName}
                                                    {t.groupName ? ` (${t.groupName})` : ''}
                                                </option>
                                            ))}
                                        </Form.Select>
                                    </Form.Group>
                                </Col>
                            )}
                        </Row>
                    )}

                    <Form.Group className="mb-3" controlId="deadline-title">
                        <Form.Label className="fw-semibold small">
                            Назва дедлайну / завдання{' '}
                            <span className="text-danger">*</span>
                        </Form.Label>
                        <Form.Control
                            type="text"
                            value={title}
                            onChange={(e) => setTitle(e.target.value)}
                            maxLength={255}
                            required
                            placeholder="Напр.: Надіслати роботу на нормоконтроль"
                        />
                    </Form.Group>

                    <Form.Group className="mb-3" controlId="deadline-description">
                        <Form.Label className="fw-semibold small">
                            Деталі / інструкція (необов’язково)
                        </Form.Label>
                        <Form.Control
                            as="textarea"
                            rows={3}
                            value={description}
                            onChange={(e) => setDescription(e.target.value)}
                            maxLength={2000}
                            placeholder="Пояснення, куди надсилати матеріали, критерії готовності або посилання на форму…"
                        />
                    </Form.Group>

                    <Row className="g-3 mb-3">
                        <Col md={12}>
                            <Form.Check
                                type="switch"
                                id="deadline-has-start"
                                label="Задати період виконання (дата початку — кінцева дата, напр. 07.12.2026 — 20.12.2026)"
                                checked={hasStartDate}
                                onChange={(e) => {
                                    setHasStartDate(e.target.checked);
                                    if (e.target.checked && !startDate) {
                                        setStartDate(toDayKey(new Date()));
                                    }
                                }}
                            />
                        </Col>

                        {hasStartDate && (
                            <Col sm={6} md={4}>
                                <Form.Group controlId="deadline-start-date">
                                    <Form.Label className="fw-semibold small">
                                        Дата початку <span className="text-danger">*</span>
                                    </Form.Label>
                                    <Form.Control
                                        type="date"
                                        size="sm"
                                        value={startDate}
                                        onChange={(e) => setStartDate(e.target.value)}
                                        required={hasStartDate}
                                    />
                                </Form.Group>
                            </Col>
                        )}

                        <Col sm={6} md={hasStartDate ? 4 : 6}>
                            <Form.Group controlId="deadline-due-date">
                                <Form.Label className="fw-semibold small">
                                    Кінцева дата (дедлайн){' '}
                                    <span className="text-danger">*</span>
                                </Form.Label>
                                <Form.Control
                                    type="date"
                                    size="sm"
                                    value={dueDate}
                                    onChange={(e) => setDueDate(e.target.value)}
                                    required
                                />
                            </Form.Group>
                        </Col>

                        <Col sm={6} md={hasStartDate ? 4 : 6}>
                            <Form.Group controlId="deadline-due-time">
                                <Form.Label className="fw-semibold small">
                                    Час завершення
                                </Form.Label>
                                <Form.Control
                                    type="time"
                                    size="sm"
                                    value={dueTime}
                                    onChange={(e) => setDueTime(e.target.value)}
                                />
                            </Form.Group>
                        </Col>
                    </Row>

                    <Form.Group className="mb-3" controlId="deadline-kind">
                        <Form.Label className="fw-semibold small">
                            Тип події
                        </Form.Label>
                        <Form.Select
                            size="sm"
                            value={kind}
                            onChange={(e) =>
                                handleKindChange(e.target.value as DeadlineKind)
                            }
                        >
                            {kindOptions.map((k) => (
                                <option key={k} value={k}>
                                    {DEADLINE_KIND_META[k].label}
                                </option>
                            ))}
                        </Form.Select>
                        <Form.Text className="text-muted">
                            {DEADLINE_KIND_META[kind].description}
                        </Form.Text>
                    </Form.Group>

                    <div className="border rounded-3 p-3 bg-light bg-opacity-50">
                        <Form.Check
                            type="switch"
                            id="deadline-counts-stats"
                            label="Враховувати в аналітиці дотримання дедлайнів керівника"
                            checked={effectiveCountsForStats}
                            disabled={
                                effectiveScope === 'personal' || kind === 'info'
                            }
                            onChange={(e) => setCountsForStats(e.target.checked)}
                        />
                        <div className="small text-muted mt-1">
                            {effectiveScope === 'personal'
                                ? 'Особисті дедлайни призначені для самоорганізації і ніколи не впливають на статистику.'
                                : kind === 'info'
                                  ? 'Інформаційні нагадування не враховуються у статистиці виконання.'
                                  : 'Своєчасне виконання цього етапу автоматично оновлюватиме відсоток дотримання дедлайнів.'}
                        </div>
                    </div>
                </Form>
            </Modal.Body>

            <Modal.Footer>
                <Button
                    variant="outline-secondary"
                    onClick={onHide}
                    disabled={saving}
                >
                    Скасувати
                </Button>
                <Button
                    type="submit"
                    form={formId}
                    variant="primary"
                    disabled={saving}
                >
                    {saving ? (
                        <>
                            <Spinner size="sm" className="me-2" />
                            Збереження…
                        </>
                    ) : isEdit ? (
                        'Зберегти зміни'
                    ) : (
                        'Створити дедлайн'
                    )}
                </Button>
            </Modal.Footer>
        </Modal>
    );
}
