import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import Alert from 'react-bootstrap/Alert';
import Badge from 'react-bootstrap/Badge';
import Button from 'react-bootstrap/Button';
import Col from 'react-bootstrap/Col';
import Form from 'react-bootstrap/Form';
import InputGroup from 'react-bootstrap/InputGroup';
import Modal from 'react-bootstrap/Modal';
import Row from 'react-bootstrap/Row';
import Spinner from 'react-bootstrap/Spinner';
import {
    assignCampaignThesis,
    attachCampaignGroups,
    CAMPAIGNS_CATALOG_KEY,
    fetchCampaignCatalog,
    searchCampaignCandidateStudents,
    searchCampaignCandidateSupervisors,
    updateCampaign,
    updateCampaignThesis,
    upsertCampaignStudentOverride,
    upsertCampaignSupervisor,
    type CampaignListItem,
    type CampaignParticipantItem,
    type CampaignSupervisorItem,
    type CampaignWorkspaceResponse,
    type ThesisStatus,
} from '../../api/campaigns';
import { ApiError } from '../../api/client';
import SearchableTargetSelect, {
    type SelectOptionItem,
} from '../invitations/SearchableTargetSelect';
import SearchInput from '../SearchInput';
import {
    buildSuggestedCampaignName,
    DEGREE_LEVEL_LABELS,
    formatFullName,
    fromDateInputValue,
    getDefenseGradeScale,
    THESIS_STATUS_META,
    toDateInputValue,
} from './campaignLabels';
import QuotaStepperInput from './QuotaStepperInput';

const THESIS_STATUS_OPTIONS: ThesisStatus[] = [
    'assigned',
    'topic_submitted',
    'topic_approved',
    'in_progress',
    'ready_for_defense',
    'defended',
    'failed',
    'withdrawn',
];

const NO_ENROLLMENT_YEAR = '__NONE__';

function getErrorMessage(err: unknown, fallback: string): string {
    if (err instanceof ApiError) return err.message;
    if (err instanceof Error && err.message) return err.message;
    return fallback;
}

/* ============================================================================
 * 1. Редагування параметрів кампанії
 * ============================================================================ */

interface EditCampaignModalProps {
    campaign: CampaignListItem;
    onHide: () => void;
    onUpdated: (next: CampaignWorkspaceResponse) => void;
}

export function EditCampaignModal({
    campaign,
    onHide,
    onUpdated,
}: EditCampaignModalProps) {
    const [name, setName] = useState(campaign.name);
    const [description, setDescription] = useState(campaign.description ?? '');
    const [defaultQuota, setDefaultQuota] = useState(
        campaign.defaultSupervisorQuota !== null
            ? String(campaign.defaultSupervisorQuota)
            : '',
    );
    const [maxActiveRequests, setMaxActiveRequests] = useState(
        String(campaign.maxActiveRequests),
    );
    const [requireEnglishTitle, setRequireEnglishTitle] = useState(
        campaign.requireEnglishTitle,
    );
    const [selectionStart, setSelectionStart] = useState(
        toDateInputValue(campaign.selectionStartsAt),
    );
    const [selectionEnd, setSelectionEnd] = useState(
        toDateInputValue(campaign.selectionEndsAt),
    );
    const [defenseStart, setDefenseStart] = useState(
        toDateInputValue(campaign.defenseStartsAt),
    );
    const [defenseEnd, setDefenseEnd] = useState(
        toDateInputValue(campaign.defenseEndsAt),
    );
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const suggestedName = useMemo(
        () =>
            buildSuggestedCampaignName({
                orgUnitLabel: campaign.orgUnit.shortName || campaign.orgUnit.name,
                degreeLevel: campaign.degreeLevel,
                academicYear: campaign.academicYear,
                includeOrgUnit: true,
            }),
        [campaign.orgUnit, campaign.degreeLevel, campaign.academicYear],
    );

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setError(null);

        const trimmedName = name.trim();
        if (!trimmedName) {
            setError('Вкажіть назву кампанії.');
            return;
        }

        const parsedQuota =
            defaultQuota.trim() === '' ? null : Number(defaultQuota.trim());
        if (
            parsedQuota !== null &&
            (!Number.isInteger(parsedQuota) || parsedQuota < 0 || parsedQuota > 200)
        ) {
            setError('Типова квота керівника має бути цілим числом від 0 до 200.');
            return;
        }

        const parsedMaxReq = Number(maxActiveRequests.trim());
        if (!Number.isInteger(parsedMaxReq) || parsedMaxReq < 1 || parsedMaxReq > 20) {
            setError('Максимум заявок у черзі має бути цілим числом від 1 до 20.');
            return;
        }

        setSaving(true);
        try {
            const next = await updateCampaign(campaign.id, {
                name: trimmedName,
                description: description.trim() ? description.trim() : null,
                defaultSupervisorQuota: parsedQuota,
                maxActiveRequests: parsedMaxReq,
                requireEnglishTitle,
                selectionStartsAt: fromDateInputValue(selectionStart, 'start'),
                selectionEndsAt: fromDateInputValue(selectionEnd, 'end'),
                defenseStartsAt: fromDateInputValue(defenseStart, 'start'),
                defenseEndsAt: fromDateInputValue(defenseEnd, 'end'),
            });
            onUpdated(next);
            onHide();
        } catch (err) {
            setError(getErrorMessage(err, 'Не вдалося зберегти зміни кампанії.'));
        } finally {
            setSaving(false);
        }
    };

    return (
        <Modal show onHide={onHide} size="lg" centered>
            <Form onSubmit={handleSubmit}>
                <Modal.Header closeButton>
                    <Modal.Title>Параметри кампанії</Modal.Title>
                </Modal.Header>
                <Modal.Body>
                    {error && (
                        <Alert variant="danger" className="py-2">
                            {error}
                        </Alert>
                    )}

                    <Form.Group className="mb-3">
                        <Form.Label>Назва кампанії *</Form.Label>
                        <InputGroup>
                            <Form.Control
                                type="text"
                                value={name}
                                onChange={(e) => setName(e.target.value)}
                                maxLength={255}
                                required
                            />
                            <Button
                                type="button"
                                variant="outline-secondary"
                                onClick={() => setName(suggestedName)}
                                disabled={!suggestedName || saving}
                                title={`Підставити автоназву: «${suggestedName}»`}
                            >
                                <i className="bi bi-magic me-1" />
                                Автоназва
                            </Button>
                        </InputGroup>
                    </Form.Group>

                    <Form.Group className="mb-3">
                        <Form.Label>Опис / інструкція для учасників</Form.Label>
                        <Form.Control
                            as="textarea"
                            rows={3}
                            value={description}
                            onChange={(e) => setDescription(e.target.value)}
                            maxLength={2000}
                            placeholder="Необов'язкові рекомендації або деталі для студентів та керівників…"
                        />
                    </Form.Group>

                    <Row className="g-3 mb-3">
                        <Col md={6}>
                            <Form.Group>
                                <Form.Label>Типова квота керівника</Form.Label>
                                <Form.Control
                                    type="number"
                                    min={0}
                                    max={200}
                                    value={defaultQuota}
                                    onChange={(e) => setDefaultQuota(e.target.value)}
                                    placeholder="Без обмеження"
                                />
                                <Form.Text className="text-muted">
                                    Порожнє поле — без типового ліміту місць (можна перевизначити індивідуально).
                                </Form.Text>
                            </Form.Group>
                        </Col>
                        <Col md={6}>
                            <Form.Group>
                                <Form.Label>Макс. заявок у черзі студента</Form.Label>
                                <Form.Control
                                    type="number"
                                    min={1}
                                    max={20}
                                    value={maxActiveRequests}
                                    onChange={(e) => setMaxActiveRequests(e.target.value)}
                                    required
                                />
                                <Form.Text className="text-muted">
                                    Довжина пріоритетної черги: 1 активна на розгляді + решта в резерві.
                                </Form.Text>
                            </Form.Group>
                        </Col>
                    </Row>

                    <Form.Check
                        type="switch"
                        id="edit-campaign-require-en-title"
                        className="mb-3"
                        label="Вимагати переклад теми англійською мовою під час подання теми"
                        checked={requireEnglishTitle}
                        onChange={(e) => setRequireEnglishTitle(e.target.checked)}
                    />

                    <Row className="g-3">
                        <Col sm={6}>
                            <Form.Group>
                                <Form.Label>Вибір керівника — початок</Form.Label>
                                <Form.Control
                                    type="date"
                                    value={selectionStart}
                                    onChange={(e) => setSelectionStart(e.target.value)}
                                />
                            </Form.Group>
                        </Col>
                        <Col sm={6}>
                            <Form.Group>
                                <Form.Label>Вибір керівника — завершення</Form.Label>
                                <Form.Control
                                    type="date"
                                    value={selectionEnd}
                                    onChange={(e) => setSelectionEnd(e.target.value)}
                                />
                            </Form.Group>
                        </Col>
                        <Col sm={6}>
                            <Form.Group>
                                <Form.Label>Захист — початок</Form.Label>
                                <Form.Control
                                    type="date"
                                    value={defenseStart}
                                    onChange={(e) => setDefenseStart(e.target.value)}
                                />
                            </Form.Group>
                        </Col>
                        <Col sm={6}>
                            <Form.Group>
                                <Form.Label>Захист — завершення</Form.Label>
                                <Form.Control
                                    type="date"
                                    value={defenseEnd}
                                    onChange={(e) => setDefenseEnd(e.target.value)}
                                />
                            </Form.Group>
                        </Col>
                    </Row>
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

/* ============================================================================
 * 2. Підключення академічних груп
 * ============================================================================ */

interface AttachGroupsModalProps {
    campaign: CampaignListItem;
    attachedGroupIds: Set<number>;
    onHide: () => void;
    onUpdated: (next: CampaignWorkspaceResponse) => void;
}

export function AttachGroupsModal({
    campaign,
    attachedGroupIds,
    onHide,
    onUpdated,
}: AttachGroupsModalProps) {
    const [searchQuery, setSearchQuery] = useState('');
    const [enrollmentYearFilter, setEnrollmentYearFilter] = useState('');
    const [selectedIds, setSelectedIds] = useState<number[]>([]);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const { data: catalog, isLoading } = useQuery({
        queryKey: CAMPAIGNS_CATALOG_KEY,
        queryFn: fetchCampaignCatalog,
    });

    const baseEligibleGroups = useMemo(() => {
        if (!catalog) return [];
        const unit = catalog.orgUnits.find((u) => u.id === campaign.orgUnit.id);
        const allowedDeptIds = new Set(unit?.activeDepartmentIds ?? []);

        return catalog.groups.filter((g) => {
            if (attachedGroupIds.has(g.id)) return false;
            if (g.degreeLevel !== campaign.degreeLevel) return false;
            if (allowedDeptIds.size > 0 && !allowedDeptIds.has(g.departmentId)) {
                return false;
            }
            return true;
        });
    }, [catalog, campaign.orgUnit.id, campaign.degreeLevel, attachedGroupIds]);

    const { availableEnrollmentYears, hasGroupsWithoutEnrollmentYear } = useMemo(() => {
        const years = new Set<number>();
        let hasNull = false;
        for (const g of baseEligibleGroups) {
            if (g.enrollmentYear !== null) {
                years.add(g.enrollmentYear);
            } else {
                hasNull = true;
            }
        }
        return {
            availableEnrollmentYears: Array.from(years).sort((a, b) => b - a),
            hasGroupsWithoutEnrollmentYear: hasNull,
        };
    }, [baseEligibleGroups]);

    const eligibleGroups = useMemo(() => {
        const needle = searchQuery.trim().toLocaleLowerCase('uk');
        return baseEligibleGroups.filter((g) => {
            if (enrollmentYearFilter === NO_ENROLLMENT_YEAR) {
                if (g.enrollmentYear !== null) return false;
            } else if (enrollmentYearFilter) {
                if (g.enrollmentYear !== Number(enrollmentYearFilter)) return false;
            }
            if (!needle) return true;
            const hay = `${g.name} ${g.programName} ${g.specialtyCode} ${g.departmentName} ${g.departmentShortName ?? ''} ${g.enrollmentYear ?? ''}`.toLocaleLowerCase(
                'uk',
            );
            return hay.includes(needle);
        });
    }, [baseEligibleGroups, searchQuery, enrollmentYearFilter]);

    const toggleGroup = (groupId: number) => {
        setSelectedIds((prev) =>
            prev.includes(groupId)
                ? prev.filter((id) => id !== groupId)
                : [...prev, groupId],
        );
    };

    const handleToggleAllVisible = () => {
        const targetIds = eligibleGroups.map((g) => g.id);
        const allSelected =
            targetIds.length > 0 && targetIds.every((id) => selectedIds.includes(id));
        if (allSelected) {
            const removeSet = new Set(targetIds);
            setSelectedIds((prev) => prev.filter((id) => !removeSet.has(id)));
        } else {
            setSelectedIds((prev) => Array.from(new Set([...prev, ...targetIds])));
        }
    };

    const handleAttach = async () => {
        if (selectedIds.length === 0) return;
        setError(null);
        setSaving(true);
        try {
            const next = await attachCampaignGroups(campaign.id, selectedIds);
            onUpdated(next);
            onHide();
        } catch (err) {
            setError(getErrorMessage(err, 'Не вдалося підключити групи.'));
        } finally {
            setSaving(false);
        }
    };

    return (
        <Modal show onHide={onHide} size="lg" centered>
            <Modal.Header closeButton>
                <Modal.Title>Підключити академічні групи</Modal.Title>
            </Modal.Header>
            <Modal.Body>
                <p className="text-muted small mb-3">
                    Показано активні групи рівня{' '}
                    <strong>{DEGREE_LEVEL_LABELS[campaign.degreeLevel]}</strong> у підрозділі{' '}
                    <strong>{campaign.orgUnit.shortName ?? campaign.orgUnit.name}</strong>.
                    Усі студенти підключеної групи (зокрема ті, хто активує акаунт пізніше)
                    автоматично отримають доступ до кампанії.
                </p>

                {error && (
                    <Alert variant="danger" className="py-2">
                        {error}
                    </Alert>
                )}

                <Row className="g-2 mb-3">
                    <Col md={8}>
                        <SearchInput
                            value={searchQuery}
                            onCommit={setSearchQuery}
                            placeholder="Пошук за шифром групи, ОП, спеціальністю, кафедрою або роком…"
                            ariaLabel="Пошук груп"
                        />
                    </Col>
                    <Col md={4}>
                        <Form.Select
                            aria-label="Фільтр груп за роком вступу"
                            value={enrollmentYearFilter}
                            onChange={(e) => setEnrollmentYearFilter(e.target.value)}
                        >
                            <option value="">Усі роки вступу</option>
                            {availableEnrollmentYears.map((year) => (
                                <option key={year} value={String(year)}>
                                    {year} р. вступу
                                </option>
                            ))}
                            {hasGroupsWithoutEnrollmentYear && (
                                <option value={NO_ENROLLMENT_YEAR}>Без року вступу</option>
                            )}
                        </Form.Select>
                    </Col>
                </Row>

                {isLoading ? (
                    <div className="text-center py-4">
                        <Spinner animation="border" size="sm" className="me-2" />
                        Завантаження доступних груп…
                    </div>
                ) : baseEligibleGroups.length === 0 ? (
                    <Alert variant="light" className="border text-muted mb-0">
                        Немає нових активних груп, які відповідають підрозділу та рівню освіти цієї кампанії.
                    </Alert>
                ) : eligibleGroups.length === 0 ? (
                    <Alert variant="light" className="border text-muted mb-0">
                        Груп за обраними фільтрами не знайдено.
                    </Alert>
                ) : (
                    <>
                        <div className="d-flex align-items-center justify-content-between mb-2">
                            <span className="small text-muted">
                                Показано груп: {eligibleGroups.length} із{' '}
                                {baseEligibleGroups.length}
                            </span>
                            <Button
                                variant="link"
                                size="sm"
                                className="p-0 text-decoration-none"
                                onClick={handleToggleAllVisible}
                            >
                                {eligibleGroups.every((g) => selectedIds.includes(g.id))
                                    ? 'Зняти вибір'
                                    : 'Обрати всі показані'}
                            </Button>
                        </div>
                        <div
                            className="border rounded-2 p-2"
                            style={{ maxHeight: '340px', overflowY: 'auto' }}
                        >
                            {eligibleGroups.map((group) => {
                                const checked = selectedIds.includes(group.id);
                                return (
                                    <Form.Check
                                        key={group.id}
                                        type="checkbox"
                                        id={`attach-group-${group.id}`}
                                        checked={checked}
                                        onChange={() => toggleGroup(group.id)}
                                        className="py-2 px-3 border-bottom last-border-0"
                                        label={
                                            <div className="d-flex flex-wrap align-items-center justify-content-between gap-2">
                                                <div>
                                                    <span className="fw-semibold me-2">
                                                        {group.name}
                                                    </span>
                                                    {group.enrollmentYear && (
                                                        <Badge
                                                            bg="secondary"
                                                            className="bg-opacity-10 text-secondary border fw-normal me-2"
                                                        >
                                                            {group.enrollmentYear} р.
                                                        </Badge>
                                                    )}
                                                    <span className="text-muted small">
                                                        {group.specialtyCode} · {group.programName}
                                                    </span>
                                                </div>
                                                <div className="d-flex align-items-center gap-2 small">
                                                    <Badge bg="light" text="dark" className="border">
                                                        {group.departmentShortName ??
                                                            group.departmentName}
                                                    </Badge>
                                                    <span className="text-muted">
                                                        Студентів: {group.studentsTotal} (акт.{' '}
                                                        {group.activeStudentsCount})
                                                    </span>
                                                </div>
                                            </div>
                                        }
                                    />
                                );
                            })}
                        </div>
                    </>
                )}
            </Modal.Body>
            <Modal.Footer>
                <Button variant="outline-secondary" onClick={onHide} disabled={saving}>
                    Скасувати
                </Button>
                <Button
                    variant="primary"
                    onClick={handleAttach}
                    disabled={saving || selectedIds.length === 0}
                >
                    {saving ? (
                        <>
                            <Spinner size="sm" className="me-2" />
                            Підключення…
                        </>
                    ) : (
                        `Підключити обрані (${selectedIds.length})`
                    )}
                </Button>
            </Modal.Footer>
        </Modal>
    );
}

/* ============================================================================
 * 3. Індивідуальне додавання студента (override: include)
 * ============================================================================ */

interface AddStudentOverrideModalProps {
    campaignId: number;
    onHide: () => void;
    onUpdated: (next: CampaignWorkspaceResponse) => void;
}

export function AddStudentOverrideModal({
    campaignId,
    onHide,
    onUpdated,
}: AddStudentOverrideModalProps) {
    const [searchQuery, setSearchQuery] = useState('');
    const [selectedStudentId, setSelectedStudentId] = useState<number | null>(null);
    const [reason, setReason] = useState('');
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const { data: candidates = [], isFetching } = useQuery({
        queryKey: ['campaigns', campaignId, 'candidate-students', searchQuery],
        queryFn: () => searchCampaignCandidateStudents(campaignId, searchQuery),
    });

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!selectedStudentId) return;
        setError(null);
        setSaving(true);
        try {
            const next = await upsertCampaignStudentOverride(
                campaignId,
                selectedStudentId,
                {
                    overrideType: 'include',
                    reason: reason.trim() ? reason.trim() : null,
                },
            );
            onUpdated(next);
            onHide();
        } catch (err) {
            setError(getErrorMessage(err, 'Не вдалося додати студента до кампанії.'));
        } finally {
            setSaving(false);
        }
    };

    return (
        <Modal show onHide={onHide} size="lg" centered>
            <Form onSubmit={handleSubmit}>
                <Modal.Header closeButton>
                    <Modal.Title>Додати студента індивідуально</Modal.Title>
                </Modal.Header>
                <Modal.Body>
                    <p className="text-muted small mb-3">
                        Використовуйте для студентів з академвідпусткою, поновленням або з іншої
                        групи, які мають проходити захист у межах цієї кампанії.
                    </p>

                    {error && (
                        <Alert variant="danger" className="py-2">
                            {error}
                        </Alert>
                    )}

                    <div className="mb-3">
                        <SearchInput
                            value={searchQuery}
                            onCommit={setSearchQuery}
                            isLoading={isFetching}
                            placeholder="Пошук за ПІБ, email, номером студентського або групою…"
                            ariaLabel="Пошук студента"
                        />
                    </div>

                    <div
                        className="border rounded-2 mb-3"
                        style={{ maxHeight: '280px', overflowY: 'auto' }}
                    >
                        {candidates.length === 0 ? (
                            <div className="p-3 text-muted small text-center">
                                {isFetching
                                    ? 'Пошук студентів…'
                                    : 'Студентів за вашим запитом не знайдено.'}
                            </div>
                        ) : (
                            candidates.map((s) => {
                                const disabled = s.alreadyEligible;
                                const selected = selectedStudentId === s.userId;
                                return (
                                    <div
                                        key={s.userId}
                                        role="button"
                                        tabIndex={disabled ? -1 : 0}
                                        onClick={() => {
                                            if (!disabled) setSelectedStudentId(s.userId);
                                        }}
                                        onKeyDown={(e) => {
                                            if (!disabled && (e.key === 'Enter' || e.key === ' ')) {
                                                e.preventDefault();
                                                setSelectedStudentId(s.userId);
                                            }
                                        }}
                                        className={`p-2 px-3 border-bottom d-flex flex-wrap align-items-center justify-content-between gap-2 ${
                                            disabled
                                                ? 'bg-light text-muted'
                                                : selected
                                                  ? 'bg-primary bg-opacity-10'
                                                  : 'bg-white'
                                        }`}
                                        style={{ cursor: disabled ? 'not-allowed' : 'pointer' }}
                                    >
                                        <div>
                                            <div className="fw-semibold">
                                                {formatFullName(s)}
                                                {s.accountStatus === 'pending_activation' && (
                                                    <Badge bg="warning" text="dark" className="ms-2">
                                                        Очікує активації
                                                    </Badge>
                                                )}
                                            </div>
                                            <div className="small text-muted">
                                                {s.email} · № {s.studentNumber}
                                            </div>
                                        </div>
                                        <div className="d-flex align-items-center gap-2 small">
                                            {s.groupName && (
                                                <Badge bg="light" text="dark" className="border">
                                                    {s.groupName}
                                                </Badge>
                                            )}
                                            {s.departmentShortName && (
                                                <span className="text-muted">
                                                    {s.departmentShortName}
                                                </span>
                                            )}
                                            {s.alreadyEligible ? (
                                                <Badge bg="secondary">Вже у кампанії</Badge>
                                            ) : selected ? (
                                                <Badge bg="primary">Обрано</Badge>
                                            ) : null}
                                        </div>
                                    </div>
                                );
                            })
                        )}
                    </div>

                    <Form.Group>
                        <Form.Label>Причина / примітка (необов&apos;язково)</Form.Label>
                        <Form.Control
                            type="text"
                            value={reason}
                            onChange={(e) => setReason(e.target.value)}
                            maxLength={500}
                            placeholder="Напр.: поновлення після академічної відпустки"
                        />
                    </Form.Group>
                </Modal.Body>
                <Modal.Footer>
                    <Button variant="outline-secondary" onClick={onHide} disabled={saving}>
                        Скасувати
                    </Button>
                    <Button
                        type="submit"
                        variant="primary"
                        disabled={saving || !selectedStudentId}
                    >
                        {saving ? (
                            <>
                                <Spinner size="sm" className="me-2" />
                                Додавання…
                            </>
                        ) : (
                            'Додати до кампанії'
                        )}
                    </Button>
                </Modal.Footer>
            </Form>
        </Modal>
    );
}

/* ============================================================================
 * 4. Виключення студента з кампанії (override: exclude)
 * ============================================================================ */

interface ExcludeStudentModalProps {
    campaignId: number;
    student: CampaignParticipantItem;
    onHide: () => void;
    onUpdated: (next: CampaignWorkspaceResponse) => void;
}

export function ExcludeStudentModal({
    campaignId,
    student,
    onHide,
    onUpdated,
}: ExcludeStudentModalProps) {
    const [reason, setReason] = useState(student.overrideReason ?? '');
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setError(null);
        setSaving(true);
        try {
            const next = await upsertCampaignStudentOverride(campaignId, student.userId, {
                overrideType: 'exclude',
                reason: reason.trim() ? reason.trim() : null,
            });
            onUpdated(next);
            onHide();
        } catch (err) {
            setError(getErrorMessage(err, 'Не вдалося виключити студента з кампанії.'));
        } finally {
            setSaving(false);
        }
    };

    return (
        <Modal show onHide={onHide} centered>
            <Form onSubmit={handleSubmit}>
                <Modal.Header closeButton>
                    <Modal.Title>Виключити студента з кампанії</Modal.Title>
                </Modal.Header>
                <Modal.Body>
                    {error && (
                        <Alert variant="danger" className="py-2">
                            {error}
                        </Alert>
                    )}
                    <p className="mb-3">
                        Студент <strong>{formatFullName(student)}</strong> ({student.groupName ?? 'без групи'})
                        втратить доступ до цієї кампанії, навіть якщо його академічна група залишається підключеною.
                    </p>
                    <Form.Group>
                        <Form.Label>Причина виключення (необов&apos;язково)</Form.Label>
                        <Form.Control
                            type="text"
                            value={reason}
                            onChange={(e) => setReason(e.target.value)}
                            maxLength={500}
                            placeholder="Напр.: академічна відпустка або відрахування"
                        />
                    </Form.Group>
                </Modal.Body>
                <Modal.Footer>
                    <Button variant="outline-secondary" onClick={onHide} disabled={saving}>
                        Скасувати
                    </Button>
                    <Button type="submit" variant="danger" disabled={saving}>
                        {saving ? 'Збереження…' : 'Виключити'}
                    </Button>
                </Modal.Footer>
            </Form>
        </Modal>
    );
}

/* ============================================================================
 * 5. Налаштування квоти / участі наукового керівника
 * ============================================================================ */

interface ConfigureSupervisorModalProps {
    campaign: CampaignListItem;
    supervisor: CampaignSupervisorItem;
    onHide: () => void;
    onUpdated: (next: CampaignWorkspaceResponse) => void;
}

export function ConfigureSupervisorModal({
    campaign,
    supervisor,
    onHide,
    onUpdated,
}: ConfigureSupervisorModalProps) {
    const [isParticipating, setIsParticipating] = useState(supervisor.isParticipating);
    const [maxStudents, setMaxStudents] = useState(
        supervisor.overrideMaxStudents !== null
            ? String(supervisor.overrideMaxStudents)
            : '',
    );
    const [note, setNote] = useState(supervisor.note ?? '');
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setError(null);

        const parsedQuota =
            maxStudents.trim() === '' ? null : Number(maxStudents.trim());
        if (
            parsedQuota !== null &&
            (!Number.isInteger(parsedQuota) || parsedQuota < 0 || parsedQuota > 200)
        ) {
            setError('Індивідуальна квота має бути цілим числом від 0 до 200.');
            return;
        }

        setSaving(true);
        try {
            const next = await upsertCampaignSupervisor(campaign.id, supervisor.userId, {
                isParticipating,
                maxStudents: parsedQuota,
                note: note.trim() ? note.trim() : null,
            });
            onUpdated(next);
            onHide();
        } catch (err) {
            setError(getErrorMessage(err, 'Не вдалося оновити параметри керівника.'));
        } finally {
            setSaving(false);
        }
    };

    return (
        <Modal show onHide={onHide} centered>
            <Form onSubmit={handleSubmit}>
                <Modal.Header closeButton>
                    <Modal.Title>Налаштування керівника</Modal.Title>
                </Modal.Header>
                <Modal.Body>
                    {error && (
                        <Alert variant="danger" className="py-2">
                            {error}
                        </Alert>
                    )}

                    <div className="mb-3">
                        <div className="fw-semibold">{formatFullName(supervisor)}</div>
                        <div className="small text-muted">
                            {supervisor.department?.shortName ??
                                supervisor.department?.name ??
                                '—'}{' '}
                            · Призначено робіт: {supervisor.assignedCount}
                        </div>
                    </div>

                    <Form.Check
                        type="switch"
                        id="sup-participating-switch"
                        className="mb-3"
                        label="Бере участь у цій кампанії (видимий студентам під час вибору)"
                        checked={isParticipating}
                        onChange={(e) => setIsParticipating(e.target.checked)}
                    />

                    <Form.Group className="mb-3">
                        <div className="d-flex align-items-center justify-content-between gap-2 mb-1">
                            <Form.Label
                                className="mb-0"
                                htmlFor="configure-supervisor-quota-input"
                            >
                                Індивідуальна квота студентів
                            </Form.Label>
                            {maxStudents.trim() !== '' && (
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
                            id="configure-supervisor-quota-input"
                            value={maxStudents}
                            onChange={setMaxStudents}
                            defaultQuota={campaign.defaultSupervisorQuota}
                            min={0}
                            max={200}
                            placeholder={
                                campaign.defaultSupervisorQuota !== null
                                    ? `Типова квота кампанії (${campaign.defaultSupervisorQuota})`
                                    : 'Типова квота кампанії (без обмеження)'
                            }
                            disabled={saving}
                        />
                        <Form.Text className="text-muted">
                            Залиште порожнім, щоб застосовувалася типова квота кампанії.
                        </Form.Text>
                    </Form.Group>

                    <Form.Group>
                        <Form.Label>Примітка / напрями робіт у цій кампанії</Form.Label>
                        <Form.Control
                            as="textarea"
                            rows={2}
                            value={note}
                            onChange={(e) => setNote(e.target.value)}
                            maxLength={500}
                            placeholder="Напр.: Веб-системи, аналіз даних, рекомендаційні алгоритми…"
                        />
                    </Form.Group>
                </Modal.Body>
                <Modal.Footer>
                    <Button variant="outline-secondary" onClick={onHide} disabled={saving}>
                        Скасувати
                    </Button>
                    <Button type="submit" variant="primary" disabled={saving}>
                        {saving ? 'Збереження…' : 'Зберегти'}
                    </Button>
                </Modal.Footer>
            </Form>
        </Modal>
    );
}

/* ============================================================================
 * 6. Запрошення зовнішнього наукового керівника
 * ============================================================================ */

interface InviteExternalSupervisorModalProps {
    campaign: CampaignListItem;
    onHide: () => void;
    onUpdated: (next: CampaignWorkspaceResponse) => void;
}

export function InviteExternalSupervisorModal({
    campaign,
    onHide,
    onUpdated,
}: InviteExternalSupervisorModalProps) {
    const [searchQuery, setSearchQuery] = useState('');
    const [selectedId, setSelectedId] = useState<number | null>(null);
    const [maxStudents, setMaxStudents] = useState('');
    const [note, setNote] = useState('');
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const { data: candidates = [], isFetching } = useQuery({
        queryKey: ['campaigns', campaign.id, 'candidate-supervisors', searchQuery],
        queryFn: () => searchCampaignCandidateSupervisors(campaign.id, searchQuery),
    });

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!selectedId) return;
        setError(null);

        const parsedQuota =
            maxStudents.trim() === '' ? null : Number(maxStudents.trim());
        if (
            parsedQuota !== null &&
            (!Number.isInteger(parsedQuota) || parsedQuota < 0 || parsedQuota > 200)
        ) {
            setError('Квота має бути цілим числом від 0 до 200.');
            return;
        }

        setSaving(true);
        try {
            const next = await upsertCampaignSupervisor(campaign.id, selectedId, {
                isParticipating: true,
                maxStudents: parsedQuota,
                note: note.trim() ? note.trim() : null,
            });
            onUpdated(next);
            onHide();
        } catch (err) {
            setError(getErrorMessage(err, 'Не вдалося запросити керівника до кампанії.'));
        } finally {
            setSaving(false);
        }
    };

    return (
        <Modal show onHide={onHide} size="lg" centered>
            <Form onSubmit={handleSubmit}>
                <Modal.Header closeButton>
                    <Modal.Title>Запросити зовнішнього керівника</Modal.Title>
                </Modal.Header>
                <Modal.Body>
                    <p className="text-muted small mb-3">
                        Дозволяє залучити викладача з іншої кафедри або факультету до пулу
                        керівників цієї кампанії.
                    </p>

                    {error && (
                        <Alert variant="danger" className="py-2">
                            {error}
                        </Alert>
                    )}

                    <div className="mb-3">
                        <SearchInput
                            value={searchQuery}
                            onCommit={setSearchQuery}
                            isLoading={isFetching}
                            placeholder="Пошук за ПІБ, email або кафедрою…"
                            ariaLabel="Пошук керівника"
                        />
                    </div>

                    <div
                        className="border rounded-2 mb-3"
                        style={{ maxHeight: '260px', overflowY: 'auto' }}
                    >
                        {candidates.length === 0 ? (
                            <div className="p-3 text-muted small text-center">
                                {isFetching
                                    ? 'Пошук наукових керівників…'
                                    : 'Керівників за вашим запитом не знайдено.'}
                            </div>
                        ) : (
                            candidates.map((sup) => {
                                const disabled = sup.alreadyInPool;
                                const selected = selectedId === sup.userId;
                                return (
                                    <div
                                        key={sup.userId}
                                        role="button"
                                        tabIndex={disabled ? -1 : 0}
                                        onClick={() => {
                                            if (!disabled) setSelectedId(sup.userId);
                                        }}
                                        onKeyDown={(e) => {
                                            if (!disabled && (e.key === 'Enter' || e.key === ' ')) {
                                                e.preventDefault();
                                                setSelectedId(sup.userId);
                                            }
                                        }}
                                        className={`p-2 px-3 border-bottom d-flex flex-wrap align-items-center justify-content-between gap-2 ${
                                            disabled
                                                ? 'bg-light text-muted'
                                                : selected
                                                  ? 'bg-primary bg-opacity-10'
                                                  : 'bg-white'
                                        }`}
                                        style={{ cursor: disabled ? 'not-allowed' : 'pointer' }}
                                    >
                                        <div>
                                            <div className="fw-semibold">
                                                {formatFullName(sup)}
                                            </div>
                                            <div className="small text-muted">
                                                {[sup.academicDegree, sup.academicTitle, sup.position]
                                                    .filter(Boolean)
                                                    .join(', ') || sup.email}
                                            </div>
                                        </div>
                                        <div className="d-flex align-items-center gap-2 small">
                                            {(sup.departmentShortName || sup.departmentName) && (
                                                <Badge bg="light" text="dark" className="border">
                                                    {sup.departmentShortName ?? sup.departmentName}
                                                </Badge>
                                            )}
                                            {sup.alreadyInPool ? (
                                                <Badge bg="secondary">Вже у пулі</Badge>
                                            ) : selected ? (
                                                <Badge bg="primary">Обрано</Badge>
                                            ) : null}
                                        </div>
                                    </div>
                                );
                            })
                        )}
                    </div>

                    <Row className="g-3">
                        <Col md={5}>
                            <Form.Group>
                                <Form.Label htmlFor="invite-supervisor-quota-input">
                                    Індивідуальна квота
                                </Form.Label>
                                <QuotaStepperInput
                                    id="invite-supervisor-quota-input"
                                    value={maxStudents}
                                    onChange={setMaxStudents}
                                    defaultQuota={campaign.defaultSupervisorQuota}
                                    min={0}
                                    max={200}
                                    placeholder={
                                        campaign.defaultSupervisorQuota !== null
                                            ? `Типова (${campaign.defaultSupervisorQuota})`
                                            : 'Без ліміту'
                                    }
                                    disabled={saving}
                                />
                            </Form.Group>
                        </Col>
                        <Col md={7}>
                            <Form.Group>
                                <Form.Label>Примітка</Form.Label>
                                <Form.Control
                                    type="text"
                                    value={note}
                                    onChange={(e) => setNote(e.target.value)}
                                    maxLength={500}
                                    placeholder="Напр.: зовнішній консультант / спільна тематика"
                                />
                            </Form.Group>
                        </Col>
                    </Row>
                </Modal.Body>
                <Modal.Footer>
                    <Button variant="outline-secondary" onClick={onHide} disabled={saving}>
                        Скасувати
                    </Button>
                    <Button type="submit" variant="primary" disabled={saving || !selectedId}>
                        {saving ? 'Додавання…' : 'Запросити керівника'}
                    </Button>
                </Modal.Footer>
            </Form>
        </Modal>
    );
}

/* ============================================================================
 * 7. Призначення керівника / редагування кваліфікаційної роботи
 * ============================================================================ */

interface AssignOrEditThesisModalProps {
    campaignId: number;
    participant: CampaignParticipantItem;
    supervisors: CampaignSupervisorItem[];
    onHide: () => void;
    onUpdated: (next: CampaignWorkspaceResponse) => void;
}

function getTodayDateString(): string {
    const now = new Date();
    const yyyy = now.getFullYear();
    const mm = String(now.getMonth() + 1).padStart(2, '0');
    const dd = String(now.getDate()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}`;
}

export function AssignOrEditThesisModal({
    campaignId,
    participant,
    supervisors,
    onHide,
    onUpdated,
}: AssignOrEditThesisModalProps) {
    const existing = participant.thesis;
    const isEdit = Boolean(existing);

    const selectableSupervisors = useMemo(
        () =>
            supervisors.filter(
                (s) =>
                    (s.isParticipating && s.accountStatus === 'active') ||
                    (existing && s.userId === existing.supervisor.userId),
            ),
        [supervisors, existing],
    );

    const supervisorSelectData = useMemo(() => {
        const options: SelectOptionItem[] = [];
        const labels = new Map<string, string>();

        for (const sup of selectableSupervisors) {
            const quotaLabel =
                sup.effectiveQuota === null
                    ? `призначено ${sup.assignedCount}, без ліміту`
                    : `призначено ${sup.assignedCount} / ${sup.effectiveQuota}`;
            const deptLabel = sup.department?.shortName ?? sup.department?.name ?? '—';
            const label = `${formatFullName(sup)} (${deptLabel} · ${quotaLabel})`;
            const val = String(sup.userId);
            options.push({
                value: val,
                label,
                searchText: [
                    formatFullName(sup),
                    sup.email,
                    sup.department?.name ?? '',
                    sup.department?.shortName ?? '',
                    sup.academicDegree ?? '',
                    sup.academicTitle ?? '',
                    sup.position ?? '',
                ]
                    .join(' ')
                    .toLowerCase(),
            });
            labels.set(val, label);
        }

        return { options, labels };
    }, [selectableSupervisors]);

    const [supervisorUserId, setSupervisorUserId] = useState<string>(
        existing
            ? String(existing.supervisor.userId)
            : selectableSupervisors[0]
              ? String(selectableSupervisors[0].userId)
              : '',
    );
    const [status, setStatus] = useState<ThesisStatus>(existing?.status ?? 'assigned');
    const [defenseGradeText, setDefenseGradeText] = useState<string>(
        existing?.defenseGrade !== null && existing?.defenseGrade !== undefined
            ? String(existing.defenseGrade)
            : '',
    );
    const [defendedDate, setDefendedDate] = useState<string>(
        toDateInputValue(existing?.defendedAt ?? null),
    );
    const [titleUk, setTitleUk] = useState(existing?.titleUk ?? '');
    const [titleEn, setTitleEn] = useState(existing?.titleEn ?? '');
    const [ignoreQuota, setIgnoreQuota] = useState(false);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const selectedSupervisor = selectableSupervisors.find(
        (s) => String(s.userId) === supervisorUserId,
    );
    const quotaFull =
        selectedSupervisor &&
        selectedSupervisor.remainingSlots !== null &&
        selectedSupervisor.remainingSlots <= 0 &&
        (!existing || existing.supervisor.userId !== selectedSupervisor.userId);

    const parsedGrade = useMemo(() => {
        const trimmed = defenseGradeText.trim();
        if (!trimmed) return { valid: true, value: null as number | null };
        if (!/^\d+$/.test(trimmed)) return { valid: false, value: null as number | null };
        const num = Number(trimmed);
        if (!Number.isInteger(num) || num < 0 || num > 100) {
            return { valid: false, value: null as number | null };
        }
        return { valid: true, value: num };
    }, [defenseGradeText]);

    const gradeScale =
        parsedGrade.valid && parsedGrade.value !== null
            ? getDefenseGradeScale(parsedGrade.value)
            : null;

    const handleStatusChange = (nextStatus: ThesisStatus) => {
        setStatus(nextStatus);
        if (nextStatus === 'defended') {
            if (!defendedDate) {
                setDefendedDate(getTodayDateString());
            }
        } else {
            setDefenseGradeText('');
            setDefendedDate('');
        }
    };

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setError(null);
        const supId = Number(supervisorUserId);
        if (!Number.isInteger(supId) || supId <= 0) {
            setError('Оберіть наукового керівника.');
            return;
        }

        if (isEdit && status === 'defended' && !parsedGrade.valid) {
            setError('Оцінка захисту має бути цілим числом від 0 до 100.');
            return;
        }

        setSaving(true);
        try {
            const next = existing
                ? await updateCampaignThesis(campaignId, existing.id, {
                      supervisorUserId: supId,
                      status,
                      titleUk: titleUk.trim() ? titleUk.trim() : null,
                      titleEn: titleEn.trim() ? titleEn.trim() : null,
                      defenseGrade: status === 'defended' ? parsedGrade.value : null,
                      defendedAt:
                          status === 'defended' && defendedDate.trim()
                              ? `${defendedDate.trim()}T12:00:00.000Z`
                              : null,
                      ignoreQuota,
                  })
                : await assignCampaignThesis(campaignId, {
                      studentUserId: participant.userId,
                      supervisorUserId: supId,
                      titleUk: titleUk.trim() ? titleUk.trim() : null,
                      titleEn: titleEn.trim() ? titleEn.trim() : null,
                      ignoreQuota,
                  });
            onUpdated(next);
            onHide();
        } catch (err) {
            setError(
                getErrorMessage(
                    err,
                    isEdit
                        ? 'Не вдалося оновити кваліфікаційну роботу.'
                        : 'Не вдалося призначити наукового керівника.',
                ),
            );
        } finally {
            setSaving(false);
        }
    };

    return (
        <Modal show onHide={onHide} size="lg" centered enforceFocus={false}>
            <Form onSubmit={handleSubmit}>
                <Modal.Header closeButton>
                    <Modal.Title>
                        {isEdit
                            ? 'Редагування кваліфікаційної роботи'
                            : 'Призначення наукового керівника'}
                    </Modal.Title>
                </Modal.Header>
                <Modal.Body>
                    {error && (
                        <Alert variant="danger" className="py-2">
                            {error}
                        </Alert>
                    )}

                    <div className="bg-light border rounded-2 p-3 mb-3">
                        <div className="fw-semibold">{formatFullName(participant)}</div>
                        <div className="small text-muted">
                            {participant.groupName ?? 'Без групи'} · №{' '}
                            {participant.studentNumber} · {participant.email}
                        </div>
                    </div>

                    {selectableSupervisors.length === 0 ? (
                        <Alert variant="warning">
                            У пулі кампанії немає активних керівників, що беруть участь.
                            Спершу налаштуйте керівників у вкладці «Керівники та квоти».
                        </Alert>
                    ) : (
                        <>
                            <Form.Group className="mb-3">
                                <Form.Label htmlFor="assign-thesis-supervisor">
                                    Науковий керівник *
                                </Form.Label>
                                <SearchableTargetSelect
                                    id="assign-thesis-supervisor"
                                    size="md"
                                    alwaysShowSearch
                                    options={supervisorSelectData.options}
                                    optionLabels={supervisorSelectData.labels}
                                    value={supervisorUserId}
                                    placeholder="Оберіть наукового керівника…"
                                    searchPlaceholder="Пошук за ПІБ, кафедрою, ступенем або email…"
                                    ariaLabel="Науковий керівник"
                                    disabled={saving}
                                    onChange={setSupervisorUserId}
                                />
                            </Form.Group>

                            {quotaFull && (
                                <Alert variant="warning" className="py-2 small">
                                    У обраного керівника вичерпано квоту. Позначте опцію нижче,
                                    якщо потрібно призначити понад ліміт.
                                </Alert>
                            )}

                            <Form.Check
                                type="checkbox"
                                id="thesis-ignore-quota"
                                className="mb-3"
                                label="Дозволити перевищення квоти керівника"
                                checked={ignoreQuota}
                                onChange={(e) => setIgnoreQuota(e.target.checked)}
                            />
                        </>
                    )}

                    {isEdit && (
                        <Form.Group className="mb-3">
                            <Form.Label>Статус роботи</Form.Label>
                            <Form.Select
                                value={status}
                                onChange={(e) =>
                                    handleStatusChange(e.target.value as ThesisStatus)
                                }
                            >
                                {THESIS_STATUS_OPTIONS.map((st) => (
                                    <option key={st} value={st}>
                                        {THESIS_STATUS_META[st].label}
                                    </option>
                                ))}
                            </Form.Select>
                        </Form.Group>
                    )}

                    {isEdit && status === 'defended' && (
                        <Row className="g-3 mb-3">
                            <Col sm={6}>
                                <Form.Group>
                                    <div className="d-flex align-items-center justify-content-between gap-2 mb-1">
                                        <Form.Label
                                            htmlFor="edit-thesis-defense-grade"
                                            className="mb-0"
                                        >
                                            Оцінка захисту (0–100)
                                        </Form.Label>
                                        {gradeScale && (
                                            <Badge bg={gradeScale.badgeBg}>
                                                {gradeScale.ects} · {gradeScale.national}
                                            </Badge>
                                        )}
                                    </div>
                                    <Form.Control
                                        id="edit-thesis-defense-grade"
                                        type="text"
                                        inputMode="numeric"
                                        value={defenseGradeText}
                                        onChange={(e) =>
                                            setDefenseGradeText(
                                                e.target.value.replace(/[^\d]/g, '').slice(0, 3),
                                            )
                                        }
                                        placeholder="Напр.: 95"
                                        isInvalid={!parsedGrade.valid}
                                        disabled={saving}
                                    />
                                    <Form.Text className="text-muted">
                                        Після виставлення оцінки студенту автоматично відкриється
                                        анонімне опитування про наукового керівника.
                                    </Form.Text>
                                </Form.Group>
                            </Col>
                            <Col sm={6}>
                                <Form.Group>
                                    <Form.Label htmlFor="edit-thesis-defended-at">
                                        Дата захисту
                                    </Form.Label>
                                    <Form.Control
                                        id="edit-thesis-defended-at"
                                        type="date"
                                        value={defendedDate}
                                        onChange={(e) => setDefendedDate(e.target.value)}
                                        disabled={saving}
                                    />
                                </Form.Group>
                            </Col>
                        </Row>
                    )}

                    <Form.Group className="mb-3">
                        <Form.Label>Тема роботи українською (необов&apos;язково)</Form.Label>
                        <Form.Control
                            as="textarea"
                            rows={2}
                            value={titleUk}
                            onChange={(e) => setTitleUk(e.target.value)}
                            maxLength={500}
                            placeholder="Можна заповнити пізніше на етапі затвердження теми…"
                        />
                    </Form.Group>

                    <Form.Group>
                        <Form.Label>Тема роботи англійською (необов&apos;язково)</Form.Label>
                        <Form.Control
                            as="textarea"
                            rows={2}
                            value={titleEn}
                            onChange={(e) => setTitleEn(e.target.value)}
                            maxLength={500}
                            placeholder="Optional English thesis title…"
                        />
                    </Form.Group>
                </Modal.Body>
                <Modal.Footer>
                    <Button variant="outline-secondary" onClick={onHide} disabled={saving}>
                        Скасувати
                    </Button>
                    <Button
                        type="submit"
                        variant="primary"
                        disabled={
                            saving ||
                            selectableSupervisors.length === 0 ||
                            !supervisorUserId
                        }
                    >
                        {saving ? (
                            <>
                                <Spinner size="sm" className="me-2" />
                                Збереження…
                            </>
                        ) : isEdit ? (
                            'Зберегти зміни'
                        ) : (
                            'Призначити керівника'
                        )}
                    </Button>
                </Modal.Footer>
            </Form>
        </Modal>
    );
}
