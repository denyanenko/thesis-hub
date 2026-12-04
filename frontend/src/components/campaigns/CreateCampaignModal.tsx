import { useMemo, useState } from 'react';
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
    createCampaign,
    type CampaignCatalogResponse,
    type CampaignListItem,
    type CreateCampaignPayload,
} from '../../api/campaigns';
import type { DegreeLevel } from '../../api/educationalPrograms';
import { ApiError } from '../../api/client';
import SearchableTargetSelect, {
    type SelectOptionItem,
} from '../invitations/SearchableTargetSelect';
import {
    buildSuggestedCampaignName,
    DEGREE_LEVEL_LABELS,
    fromDateInputValue,
    getDefaultAcademicYear,
} from './campaignLabels';

interface CreateCampaignModalProps {
    show: boolean;
    catalog: CampaignCatalogResponse | undefined;
    catalogLoading: boolean;
    onHide: () => void;
    onCreated: (created: CampaignListItem[]) => void;
}

const UNIT_TYPE_SHORT: Record<string, string> = {
    university: 'Університет',
    institute: 'Інститут',
    faculty: 'Факультет',
    department: 'Кафедра',
};

const NO_ENROLLMENT_YEAR = '__NONE__';

export default function CreateCampaignModal({
    show,
    catalog,
    catalogLoading,
    onHide,
    onCreated,
}: CreateCampaignModalProps) {
    const defaultOrgUnitId = useMemo(() => {
        if (!catalog || catalog.orgUnits.length === 0) return '';
        const own = catalog.actor.orgUnitId;
        if (own && catalog.orgUnits.some((u) => u.id === own)) {
            return String(own);
        }
        return String(catalog.orgUnits[0].id);
    }, [catalog]);

    const [orgUnitIdStr, setOrgUnitIdStr] = useState<string>('');
    const [mode, setMode] = useState<'single' | 'per_department'>('single');
    const [name, setName] = useState('');
    const [degreeLevel, setDegreeLevel] = useState<DegreeLevel>('bachelor');
    const [academicYear, setAcademicYear] = useState(getDefaultAcademicYear());
    const [description, setDescription] = useState('');
    const [defaultQuotaStr, setDefaultQuotaStr] = useState('5');
    const [maxActiveRequestsStr, setMaxActiveRequestsStr] = useState('3');
    const [requireEnglishTitle, setRequireEnglishTitle] = useState(true);
    const [selectionStart, setSelectionStart] = useState('');
    const [selectionEnd, setSelectionEnd] = useState('');
    const [defenseStart, setDefenseStart] = useState('');
    const [defenseEnd, setDefenseEnd] = useState('');
    const [selectedGroupIds, setSelectedGroupIds] = useState<number[]>([]);
    const [selectedDepartmentIds, setSelectedDepartmentIds] = useState<number[]>([]);
    const [deptSearch, setDeptSearch] = useState('');
    const [groupSearch, setGroupSearch] = useState('');
    const [enrollmentYearFilter, setEnrollmentYearFilter] = useState<string>('');
    const [prependDepartmentName, setPrependDepartmentName] = useState(true);
    const [autoAttachDepartmentGroups, setAutoAttachDepartmentGroups] = useState(true);
    const [submitting, setSubmitting] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const orgUnitSelectData = useMemo(() => {
        const options: SelectOptionItem[] = [];
        const labels = new Map<string, string>();
        for (const u of catalog?.orgUnits ?? []) {
            const typeLabel = UNIT_TYPE_SHORT[u.unitType] ?? u.unitType;
            const label = `[${typeLabel}] ${u.shortName ? `${u.shortName} — ` : ''}${u.name}${
                u.parentShortName ? ` (${u.parentShortName})` : ''
            }`;
            const searchText = [
                typeLabel,
                u.shortName ?? '',
                u.name,
                u.parentShortName ?? '',
                u.parentName ?? '',
            ]
                .join(' ')
                .toLowerCase();
            const val = String(u.id);
            options.push({ value: val, label, searchText });
            labels.set(val, label);
        }
        return { options, labels };
    }, [catalog]);

    const activeOrgUnitId = Number(orgUnitIdStr || defaultOrgUnitId) || null;

    const selectedOrgUnit = useMemo(
        () => catalog?.orgUnits.find((u) => u.id === activeOrgUnitId) ?? null,
        [catalog, activeOrgUnitId],
    );

    const childDepartments = useMemo(() => {
        if (!catalog || !selectedOrgUnit) return [];
        const allowed = new Set(selectedOrgUnit.activeDepartmentIds);
        return catalog.departments.filter((d) => allowed.has(d.id));
    }, [catalog, selectedOrgUnit]);

    const filteredChildDepartments = useMemo(() => {
        const needle = deptSearch.trim().toLowerCase();
        if (!needle) return childDepartments;
        const tokens = needle.split(/\s+/).filter(Boolean);
        return childDepartments.filter((d) => {
            const hay = `${d.shortName ?? ''} ${d.name} ${d.parentShortName ?? ''} ${d.parentName ?? ''}`.toLowerCase();
            return tokens.every((t) => hay.includes(t));
        });
    }, [childDepartments, deptSearch]);

    const canSplitByDepartments =
        selectedOrgUnit !== null &&
        selectedOrgUnit.unitType !== 'department' &&
        childDepartments.length > 0;

    const effectiveMode = canSplitByDepartments ? mode : 'single';

    const suggestedName = useMemo(
        () =>
            buildSuggestedCampaignName({
                orgUnitLabel: selectedOrgUnit?.shortName || selectedOrgUnit?.name,
                degreeLevel,
                academicYear,
                includeOrgUnit: !(
                    effectiveMode === 'per_department' && prependDepartmentName
                ),
            }),
        [
            selectedOrgUnit,
            degreeLevel,
            academicYear,
            effectiveMode,
            prependDepartmentName,
        ],
    );

    const handleApplyAutoName = () => {
        if (suggestedName) {
            setName(suggestedName);
        }
    };

    const eligibleGroupsForSingle = useMemo(() => {
        if (!catalog || !selectedOrgUnit) return [];
        const deptSet = new Set(selectedOrgUnit.activeDepartmentIds);
        return catalog.groups.filter(
            (g) => g.degreeLevel === degreeLevel && deptSet.has(g.departmentId),
        );
    }, [catalog, selectedOrgUnit, degreeLevel]);

    const { availableEnrollmentYears, hasGroupsWithoutEnrollmentYear } = useMemo(() => {
        const years = new Set<number>();
        let hasNull = false;
        for (const g of eligibleGroupsForSingle) {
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
    }, [eligibleGroupsForSingle]);

    const effectiveEnrollmentYearFilter = useMemo(() => {
        if (!enrollmentYearFilter) return '';
        if (enrollmentYearFilter === NO_ENROLLMENT_YEAR) {
            return effectiveMode === 'single' && hasGroupsWithoutEnrollmentYear
                ? NO_ENROLLMENT_YEAR
                : '';
        }
        const num = Number(enrollmentYearFilter);
        return availableEnrollmentYears.includes(num) ? enrollmentYearFilter : '';
    }, [
        enrollmentYearFilter,
        effectiveMode,
        availableEnrollmentYears,
        hasGroupsWithoutEnrollmentYear,
    ]);

    const selectedAutoAttachYear: number | null = useMemo(() => {
        if (
            !effectiveEnrollmentYearFilter ||
            effectiveEnrollmentYearFilter === NO_ENROLLMENT_YEAR
        ) {
            return null;
        }
        const parsed = Number(effectiveEnrollmentYearFilter);
        return Number.isInteger(parsed) ? parsed : null;
    }, [effectiveEnrollmentYearFilter]);

    const deptGroupsCountById = useMemo(() => {
        const counts = new Map<number, number>();
        for (const g of eligibleGroupsForSingle) {
            if (
                autoAttachDepartmentGroups &&
                selectedAutoAttachYear !== null &&
                g.enrollmentYear !== selectedAutoAttachYear
            ) {
                continue;
            }
            counts.set(g.departmentId, (counts.get(g.departmentId) ?? 0) + 1);
        }
        return counts;
    }, [eligibleGroupsForSingle, autoAttachDepartmentGroups, selectedAutoAttachYear]);

    const filteredEligibleGroups = useMemo(() => {
        const needle = groupSearch.trim().toLowerCase();
        const tokens = needle ? needle.split(/\s+/).filter(Boolean) : [];
        return eligibleGroupsForSingle.filter((g) => {
            if (effectiveEnrollmentYearFilter === NO_ENROLLMENT_YEAR) {
                if (g.enrollmentYear !== null) return false;
            } else if (effectiveEnrollmentYearFilter) {
                if (g.enrollmentYear !== Number(effectiveEnrollmentYearFilter)) {
                    return false;
                }
            }
            if (tokens.length === 0) return true;
            const hay = `${g.name} ${g.programName} ${g.specialtyCode} ${g.departmentShortName ?? ''} ${g.departmentName} ${g.enrollmentYear ?? ''}`.toLowerCase();
            return tokens.every((t) => hay.includes(t));
        });
    }, [eligibleGroupsForSingle, groupSearch, effectiveEnrollmentYearFilter]);

    const previewNames = useMemo(() => {
        if (effectiveMode !== 'per_department') return [];
        const baseName = name.trim() || 'Назва кампанії';
        return childDepartments
            .filter((d) => selectedDepartmentIds.includes(d.id))
            .map((d) => {
                const label = d.shortName?.trim() || d.name;
                const alreadyPrefixed = baseName
                    .toLocaleLowerCase('uk')
                    .startsWith(label.toLocaleLowerCase('uk'));
                const finalName =
                    prependDepartmentName && !alreadyPrefixed
                        ? `${label} — ${baseName}`
                        : baseName;
                return {
                    id: d.id,
                    finalName,
                    groupsCount: deptGroupsCountById.get(d.id) ?? 0,
                    supervisorsCount: d.activeSupervisorsCount,
                };
            });
    }, [
        effectiveMode,
        name,
        childDepartments,
        selectedDepartmentIds,
        prependDepartmentName,
        deptGroupsCountById,
    ]);

    const resetState = () => {
        setOrgUnitIdStr('');
        setMode('single');
        setName('');
        setDegreeLevel('bachelor');
        setAcademicYear(getDefaultAcademicYear());
        setDescription('');
        setDefaultQuotaStr('5');
        setMaxActiveRequestsStr('3');
        setRequireEnglishTitle(true);
        setSelectionStart('');
        setSelectionEnd('');
        setDefenseStart('');
        setDefenseEnd('');
        setSelectedGroupIds([]);
        setSelectedDepartmentIds([]);
        setDeptSearch('');
        setGroupSearch('');
        setEnrollmentYearFilter('');
        setPrependDepartmentName(true);
        setAutoAttachDepartmentGroups(true);
        setError(null);
    };

    const handleClose = () => {
        if (submitting) return;
        resetState();
        onHide();
    };

    const handleOrgUnitChange = (nextId: string) => {
        setOrgUnitIdStr(nextId);
        setSelectedGroupIds([]);
        setSelectedDepartmentIds([]);
        setDeptSearch('');
        setGroupSearch('');
        setEnrollmentYearFilter('');
        const unit = catalog?.orgUnits.find((u) => u.id === Number(nextId));
        if (!unit || unit.unitType === 'department' || unit.activeDepartmentIds.length === 0) {
            setMode('single');
        }
    };

    const toggleGroup = (groupId: number) => {
        setSelectedGroupIds((prev) =>
            prev.includes(groupId)
                ? prev.filter((id) => id !== groupId)
                : [...prev, groupId],
        );
    };

    const toggleDepartment = (deptId: number) => {
        setSelectedDepartmentIds((prev) =>
            prev.includes(deptId)
                ? prev.filter((id) => id !== deptId)
                : [...prev, deptId],
        );
    };

    const handleSelectAllDepartments = () => {
        const targetIds = filteredChildDepartments.map((d) => d.id);
        const allSelected =
            targetIds.length > 0 &&
            targetIds.every((id) => selectedDepartmentIds.includes(id));
        if (allSelected) {
            const removeSet = new Set(targetIds);
            setSelectedDepartmentIds((prev) => prev.filter((id) => !removeSet.has(id)));
        } else {
            setSelectedDepartmentIds((prev) => Array.from(new Set([...prev, ...targetIds])));
        }
    };

    const handleSelectAllGroups = () => {
        const targetIds = filteredEligibleGroups.map((g) => g.id);
        const allSelected =
            targetIds.length > 0 &&
            targetIds.every((id) => selectedGroupIds.includes(id));
        if (allSelected) {
            const removeSet = new Set(targetIds);
            setSelectedGroupIds((prev) => prev.filter((id) => !removeSet.has(id)));
        } else {
            setSelectedGroupIds((prev) => Array.from(new Set([...prev, ...targetIds])));
        }
    };

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setError(null);

        if (!activeOrgUnitId) {
            setError('Оберіть підрозділ');
            return;
        }
        if (!name.trim()) {
            setError('Вкажіть назву кампанії');
            return;
        }
        if (effectiveMode === 'per_department' && selectedDepartmentIds.length === 0) {
            setError('Оберіть принаймні одну кафедру для створення кампаній');
            return;
        }

        const parsedQuota =
            defaultQuotaStr.trim() === '' ? null : Number(defaultQuotaStr.trim());
        if (parsedQuota !== null && (!Number.isInteger(parsedQuota) || parsedQuota < 0)) {
            setError('Типова квота має бути цілим невід’ємним числом або порожньою');
            return;
        }

        const parsedMaxReq = Number(maxActiveRequestsStr.trim() || '3');
        if (!Number.isInteger(parsedMaxReq) || parsedMaxReq < 1 || parsedMaxReq > 20) {
            setError('Максимум заявок у черзі має бути від 1 до 20');
            return;
        }

        const payload: CreateCampaignPayload = {
            mode: effectiveMode,
            orgUnitId: activeOrgUnitId,
            name: name.trim(),
            degreeLevel,
            academicYear: academicYear.trim(),
            description: description.trim() || null,
            defaultSupervisorQuota: parsedQuota,
            maxActiveRequests: parsedMaxReq,
            requireEnglishTitle,
            selectionStartsAt: fromDateInputValue(selectionStart, 'start'),
            selectionEndsAt: fromDateInputValue(selectionEnd, 'end'),
            defenseStartsAt: fromDateInputValue(defenseStart, 'start'),
            defenseEndsAt: fromDateInputValue(defenseEnd, 'end'),
        };

        if (effectiveMode === 'single') {
            payload.groupIds = selectedGroupIds;
        } else {
            payload.departmentIds = selectedDepartmentIds;
            payload.prependDepartmentName = prependDepartmentName;
            payload.autoAttachDepartmentGroups = autoAttachDepartmentGroups;
            if (autoAttachDepartmentGroups && selectedAutoAttachYear !== null) {
                payload.autoAttachEnrollmentYear = selectedAutoAttachYear;
            }
        }

        setSubmitting(true);
        try {
            const res = await createCampaign(payload);
            resetState();
            onCreated(res.created);
        } catch (err) {
            setError(
                err instanceof ApiError
                    ? err.message
                    : 'Не вдалося створити кампанію',
            );
        } finally {
            setSubmitting(false);
        }
    };

    return (
        <Modal
            show={show}
            onHide={handleClose}
            size="lg"
            backdrop="static"
            centered
            enforceFocus={false}
        >
            <Form onSubmit={handleSubmit}>
                <Modal.Header closeButton={!submitting}>
                    <Modal.Title className="fs-5">
                        <i className="bi bi-folder-plus me-2 text-primary" />
                        Нова кампанія кваліфікаційних робіт
                    </Modal.Title>
                </Modal.Header>

                <Modal.Body>
                    {error && (
                        <Alert variant="danger" dismissible onClose={() => setError(null)}>
                            {error}
                        </Alert>
                    )}

                    {catalogLoading || !catalog ? (
                        <div className="text-center py-4">
                            <Spinner animation="border" size="sm" className="me-2" />
                            Завантаження підрозділів і груп…
                        </div>
                    ) : (
                        <>
                            <Row className="g-3">
                                <Col md={12}>
                                    <Form.Group controlId="campaign-org-unit">
                                        <Form.Label className="fw-semibold">
                                            Підрозділ <span className="text-danger">*</span>
                                        </Form.Label>
                                        <SearchableTargetSelect
                                            id="campaign-org-unit"
                                            size="md"
                                            alwaysShowSearch
                                            options={orgUnitSelectData.options}
                                            optionLabels={orgUnitSelectData.labels}
                                            value={String(activeOrgUnitId ?? '')}
                                            placeholder="Оберіть підрозділ…"
                                            searchPlaceholder="Пошук за назвою, абревіатурою або типом підрозділу…"
                                            ariaLabel="Підрозділ кампанії"
                                            onChange={handleOrgUnitChange}
                                        />
                                        <Form.Text className="text-muted">
                                            Студентам кампанії за замовчуванням будуть доступні
                                            викладачі цього підрозділу та всіх його дочірніх кафедр.
                                        </Form.Text>
                                    </Form.Group>
                                </Col>

                                {canSplitByDepartments && (
                                    <Col md={12}>
                                        <div className="border rounded-3 p-3 bg-light">
                                            <div className="fw-semibold small mb-2">
                                                Режим запуску для обраного підрозділу
                                            </div>
                                            <div className="d-flex flex-column flex-sm-row gap-3">
                                                <Form.Check
                                                    type="radio"
                                                    id="mode-single"
                                                    name="campaign-mode"
                                                    label="Одна спільна кампанія (спільний пул викладачів підрозділу)"
                                                    checked={mode === 'single'}
                                                    onChange={() => setMode('single')}
                                                />
                                                <Form.Check
                                                    type="radio"
                                                    id="mode-per-dept"
                                                    name="campaign-mode"
                                                    label={`Окремі кампанії по кафедрах (${childDepartments.length})`}
                                                    checked={mode === 'per_department'}
                                                    onChange={() => {
                                                        setMode('per_department');
                                                        if (selectedDepartmentIds.length === 0) {
                                                            setSelectedDepartmentIds(
                                                                childDepartments.map((d) => d.id),
                                                            );
                                                        }
                                                    }}
                                                />
                                            </div>
                                        </div>
                                    </Col>
                                )}

                                <Col md={6}>
                                    <Form.Group controlId="campaign-name">
                                        <Form.Label className="fw-semibold">
                                            {effectiveMode === 'per_department'
                                                ? 'Базова назва кампаній'
                                                : 'Назва кампанії'}{' '}
                                            <span className="text-danger">*</span>
                                        </Form.Label>
                                        <InputGroup>
                                            <Form.Control
                                                type="text"
                                                placeholder={
                                                    effectiveMode === 'per_department'
                                                        ? 'Напр.: Бакалаври 2025/2026'
                                                        : 'Напр.: ІСТ — Бакалаври 2025/2026'
                                                }
                                                value={name}
                                                onChange={(e) => setName(e.target.value)}
                                                maxLength={200}
                                                required
                                            />
                                            <Button
                                                type="button"
                                                variant="outline-secondary"
                                                onClick={handleApplyAutoName}
                                                disabled={!suggestedName || submitting}
                                                title={
                                                    suggestedName
                                                        ? `Підставити автоназву: «${suggestedName}»`
                                                        : 'Згенерувати назву автоматично'
                                                }
                                            >
                                                <i className="bi bi-magic me-1" />
                                                Автоназва
                                            </Button>
                                        </InputGroup>
                                    </Form.Group>
                                </Col>

                                <Col sm={6} md={3}>
                                    <Form.Group controlId="campaign-degree">
                                        <Form.Label className="fw-semibold">
                                            Рівень освіти <span className="text-danger">*</span>
                                        </Form.Label>
                                        <Form.Select
                                            value={degreeLevel}
                                            onChange={(e) => {
                                                setDegreeLevel(e.target.value as DegreeLevel);
                                                setSelectedGroupIds([]);
                                                setEnrollmentYearFilter('');
                                            }}
                                        >
                                            {(['bachelor', 'master', 'phd'] as DegreeLevel[]).map(
                                                (lvl) => (
                                                    <option key={lvl} value={lvl}>
                                                        {DEGREE_LEVEL_LABELS[lvl]}
                                                    </option>
                                                ),
                                            )}
                                        </Form.Select>
                                    </Form.Group>
                                </Col>

                                <Col sm={6} md={3}>
                                    <Form.Group controlId="campaign-year">
                                        <Form.Label className="fw-semibold">
                                            Навчальний рік <span className="text-danger">*</span>
                                        </Form.Label>
                                        <Form.Control
                                            type="text"
                                            placeholder="2025/2026"
                                            value={academicYear}
                                            onChange={(e) => setAcademicYear(e.target.value)}
                                            pattern="[0-9]{4}/[0-9]{4}"
                                            required
                                        />
                                    </Form.Group>
                                </Col>

                                {effectiveMode === 'per_department' ? (
                                    <Col md={12}>
                                        <div className="border rounded-3 p-3">
                                            <div className="d-flex align-items-center justify-content-between mb-2">
                                                <span className="fw-semibold small">
                                                    Оберіть кафедри ({selectedDepartmentIds.length} з{' '}
                                                    {childDepartments.length})
                                                </span>
                                                <Button
                                                    variant="link"
                                                    size="sm"
                                                    className="p-0 text-decoration-none"
                                                    onClick={handleSelectAllDepartments}
                                                >
                                                    {filteredChildDepartments.length > 0 &&
                                                    filteredChildDepartments.every((d) =>
                                                        selectedDepartmentIds.includes(d.id),
                                                    )
                                                        ? 'Зняти вибір'
                                                        : 'Обрати всі'}
                                                </Button>
                                            </div>

                                            {childDepartments.length > 0 && (
                                                <Form.Control
                                                    size="sm"
                                                    type="search"
                                                    className="mb-2"
                                                    placeholder="Пошук кафедри за назвою або абревіатурою…"
                                                    value={deptSearch}
                                                    onChange={(e) => setDeptSearch(e.target.value)}
                                                />
                                            )}

                                            <div
                                                className="border rounded-2 p-2 mb-3 bg-white"
                                                style={{ maxHeight: '170px', overflowY: 'auto' }}
                                            >
                                                {filteredChildDepartments.length === 0 ? (
                                                    <div className="small text-muted text-center py-2">
                                                        Кафедр за запитом не знайдено
                                                    </div>
                                                ) : (
                                                    filteredChildDepartments.map((dept) => (
                                                        <Form.Check
                                                            key={dept.id}
                                                            type="checkbox"
                                                            id={`dept-${dept.id}`}
                                                            className="mb-1"
                                                            checked={selectedDepartmentIds.includes(
                                                                dept.id,
                                                            )}
                                                            onChange={() =>
                                                                toggleDepartment(dept.id)
                                                            }
                                                            label={
                                                                <span className="small">
                                                                    <strong>
                                                                        {dept.shortName ||
                                                                            dept.name}
                                                                    </strong>
                                                                    {dept.shortName
                                                                        ? ` — ${dept.name}`
                                                                        : ''}{' '}
                                                                    <span className="text-muted">
                                                                        (груп:{' '}
                                                                        {deptGroupsCountById.get(
                                                                            dept.id,
                                                                        ) ?? 0}
                                                                        , викладачів:{' '}
                                                                        {
                                                                            dept.activeSupervisorsCount
                                                                        }
                                                                        )
                                                                    </span>
                                                                </span>
                                                            }
                                                        />
                                                    ))
                                                )}
                                            </div>

                                            <div className="d-flex flex-column gap-2">
                                                <Form.Check
                                                    type="switch"
                                                    id="prepend-dept-name"
                                                    label="Автоматично додавати назву кафедри на початок (напр. «ІСТ — Бакалаври 2025/2026»)"
                                                    checked={prependDepartmentName}
                                                    onChange={(e) =>
                                                        setPrependDepartmentName(e.target.checked)
                                                    }
                                                />
                                                <Form.Check
                                                    type="switch"
                                                    id="auto-attach-groups"
                                                    label={`Автоматично підключити активні групи рівня «${DEGREE_LEVEL_LABELS[degreeLevel]}» для кожної кафедри`}
                                                    checked={autoAttachDepartmentGroups}
                                                    onChange={(e) =>
                                                        setAutoAttachDepartmentGroups(
                                                            e.target.checked,
                                                        )
                                                    }
                                                />
                                                {autoAttachDepartmentGroups &&
                                                    availableEnrollmentYears.length > 0 && (
                                                        <div className="d-flex flex-wrap align-items-center gap-2 ps-4">
                                                            <Form.Label
                                                                htmlFor="auto-attach-enrollment-year"
                                                                className="small text-muted mb-0"
                                                            >
                                                                Відсіяти за роком вступу:
                                                            </Form.Label>
                                                            <Form.Select
                                                                id="auto-attach-enrollment-year"
                                                                size="sm"
                                                                style={{ maxWidth: '210px' }}
                                                                value={
                                                                    selectedAutoAttachYear !== null
                                                                        ? String(
                                                                              selectedAutoAttachYear,
                                                                          )
                                                                        : ''
                                                                }
                                                                onChange={(e) =>
                                                                    setEnrollmentYearFilter(
                                                                        e.target.value,
                                                                    )
                                                                }
                                                            >
                                                                <option value="">
                                                                    Усі роки вступу
                                                                </option>
                                                                {availableEnrollmentYears.map(
                                                                    (year) => (
                                                                        <option
                                                                            key={year}
                                                                            value={String(year)}
                                                                        >
                                                                            {year} р. вступу
                                                                        </option>
                                                                    ),
                                                                )}
                                                            </Form.Select>
                                                        </div>
                                                    )}
                                            </div>

                                            {previewNames.length > 0 && (
                                                <div className="mt-3 pt-2 border-top">
                                                    <div className="small text-muted mb-1">
                                                        Буде створено кампаній ({previewNames.length}
                                                        ):
                                                    </div>
                                                    <div className="d-flex flex-wrap gap-1">
                                                        {previewNames.map((p) => (
                                                            <Badge
                                                                key={p.id}
                                                                bg="light"
                                                                text="dark"
                                                                className="border fw-normal"
                                                            >
                                                                {p.finalName}
                                                                {autoAttachDepartmentGroups && (
                                                                    <span className="text-muted ms-1">
                                                                        ({p.groupsCount} гр.)
                                                                    </span>
                                                                )}
                                                            </Badge>
                                                        ))}
                                                    </div>
                                                </div>
                                            )}
                                        </div>
                                    </Col>
                                ) : (
                                    <Col md={12}>
                                        <div className="border rounded-3 p-3">
                                            <div className="d-flex align-items-center justify-content-between mb-2">
                                                <span className="fw-semibold small">
                                                    Академічні групи ({selectedGroupIds.length} з{' '}
                                                    {eligibleGroupsForSingle.length})
                                                </span>
                                                {filteredEligibleGroups.length > 0 && (
                                                    <Button
                                                        variant="link"
                                                        size="sm"
                                                        className="p-0 text-decoration-none"
                                                        onClick={handleSelectAllGroups}
                                                    >
                                                        {filteredEligibleGroups.every((g) =>
                                                            selectedGroupIds.includes(g.id),
                                                        )
                                                            ? 'Зняти вибір'
                                                            : 'Обрати всі'}
                                                    </Button>
                                                )}
                                            </div>
                                            {eligibleGroupsForSingle.length > 0 && (
                                                <Row className="g-2 mb-2">
                                                    <Col sm={8}>
                                                        <Form.Control
                                                            size="sm"
                                                            type="search"
                                                            placeholder="Пошук групи за шифром, ОП, кафедрою або роком…"
                                                            value={groupSearch}
                                                            onChange={(e) =>
                                                                setGroupSearch(e.target.value)
                                                            }
                                                        />
                                                    </Col>
                                                    <Col sm={4}>
                                                        <Form.Select
                                                            size="sm"
                                                            aria-label="Фільтр груп за роком вступу"
                                                            value={effectiveEnrollmentYearFilter}
                                                            onChange={(e) =>
                                                                setEnrollmentYearFilter(
                                                                    e.target.value,
                                                                )
                                                            }
                                                        >
                                                            <option value="">
                                                                Усі роки вступу
                                                            </option>
                                                            {availableEnrollmentYears.map(
                                                                (year) => (
                                                                    <option
                                                                        key={year}
                                                                        value={String(year)}
                                                                    >
                                                                        {year} р. вступу
                                                                    </option>
                                                                ),
                                                            )}
                                                            {hasGroupsWithoutEnrollmentYear && (
                                                                <option value={NO_ENROLLMENT_YEAR}>
                                                                    Без року вступу
                                                                </option>
                                                            )}
                                                        </Form.Select>
                                                    </Col>
                                                </Row>
                                            )}
                                            {eligibleGroupsForSingle.length === 0 ? (
                                                <div className="small text-muted">
                                                    Немає активних груп рівня «
                                                    {DEGREE_LEVEL_LABELS[degreeLevel]}» у цьому
                                                    підрозділі. Їх можна буде підключити пізніше.
                                                </div>
                                            ) : filteredEligibleGroups.length === 0 ? (
                                                <div className="small text-muted text-center py-2">
                                                    Груп за обраними фільтрами не знайдено
                                                </div>
                                            ) : (
                                                <div
                                                    className="row g-1"
                                                    style={{
                                                        maxHeight: '150px',
                                                        overflowY: 'auto',
                                                    }}
                                                >
                                                    {filteredEligibleGroups.map((g) => (
                                                        <div key={g.id} className="col-sm-6">
                                                            <Form.Check
                                                                type="checkbox"
                                                                id={`group-${g.id}`}
                                                                checked={selectedGroupIds.includes(
                                                                    g.id,
                                                                )}
                                                                onChange={() => toggleGroup(g.id)}
                                                                label={
                                                                    <span className="small">
                                                                        <strong>{g.name}</strong>{' '}
                                                                        <span className="text-muted">
                                                                            (
                                                                            {g.departmentShortName ||
                                                                                g.departmentName}
                                                                            {g.enrollmentYear
                                                                                ? ` · ${g.enrollmentYear} р.`
                                                                                : ''}
                                                                            , {g.studentsTotal}{' '}
                                                                            студ.)
                                                                        </span>
                                                                    </span>
                                                                }
                                                            />
                                                        </div>
                                                    ))}
                                                </div>
                                            )}
                                            <div className="small text-muted mt-2">
                                                Усі студенти підключених груп (навіть запрошені,
                                                які активуються пізніше) автоматично отримають
                                                доступ до кампанії.
                                            </div>
                                        </div>
                                    </Col>
                                )}

                                <Col sm={6}>
                                    <Form.Group controlId="campaign-quota">
                                        <Form.Label className="fw-semibold">
                                            Типова квота на керівника
                                        </Form.Label>
                                        <Form.Control
                                            type="number"
                                            min={0}
                                            max={200}
                                            placeholder="Порожньо — без обмеження"
                                            value={defaultQuotaStr}
                                            onChange={(e) => setDefaultQuotaStr(e.target.value)}
                                        />
                                        <Form.Text className="text-muted">
                                            Залиште порожнім для «без ліміту» або 0, щоб задавати
                                            квоту кожному викладачу вручну.
                                        </Form.Text>
                                    </Form.Group>
                                </Col>

                                <Col sm={6}>
                                    <Form.Group controlId="campaign-max-requests">
                                        <Form.Label className="fw-semibold">
                                            Макс. заявок у черзі студента
                                        </Form.Label>
                                        <Form.Control
                                            type="number"
                                            min={1}
                                            max={20}
                                            value={maxActiveRequestsStr}
                                            onChange={(e) =>
                                                setMaxActiveRequestsStr(e.target.value)
                                            }
                                            required
                                        />
                                        <Form.Text className="text-muted">
                                            Максимальна довжина пріоритетної черги: 1 заявка на
                                            розгляді у керівника + решта в резерві.
                                        </Form.Text>
                                    </Form.Group>
                                </Col>

                                <Col md={12}>
                                    <Form.Check
                                        type="switch"
                                        id="campaign-require-en-title"
                                        label="Вимагати переклад теми англійською мовою під час подання теми на затвердження"
                                        checked={requireEnglishTitle}
                                        onChange={(e) =>
                                            setRequireEnglishTitle(e.target.checked)
                                        }
                                    />
                                </Col>

                                <Col sm={6} md={3}>
                                    <Form.Group controlId="selection-start">
                                        <Form.Label className="small fw-semibold">
                                            Початок вибору
                                        </Form.Label>
                                        <Form.Control
                                            type="date"
                                            value={selectionStart}
                                            onChange={(e) => setSelectionStart(e.target.value)}
                                        />
                                    </Form.Group>
                                </Col>
                                <Col sm={6} md={3}>
                                    <Form.Group controlId="selection-end">
                                        <Form.Label className="small fw-semibold">
                                            Дедлайн вибору
                                        </Form.Label>
                                        <Form.Control
                                            type="date"
                                            value={selectionEnd}
                                            onChange={(e) => setSelectionEnd(e.target.value)}
                                        />
                                    </Form.Group>
                                </Col>
                                <Col sm={6} md={3}>
                                    <Form.Group controlId="defense-start">
                                        <Form.Label className="small fw-semibold">
                                            Початок захисту
                                        </Form.Label>
                                        <Form.Control
                                            type="date"
                                            value={defenseStart}
                                            onChange={(e) => setDefenseStart(e.target.value)}
                                        />
                                    </Form.Group>
                                </Col>
                                <Col sm={6} md={3}>
                                    <Form.Group controlId="defense-end">
                                        <Form.Label className="small fw-semibold">
                                            Завершення захисту
                                        </Form.Label>
                                        <Form.Control
                                            type="date"
                                            value={defenseEnd}
                                            onChange={(e) => setDefenseEnd(e.target.value)}
                                        />
                                    </Form.Group>
                                </Col>

                                <Col md={12}>
                                    <Form.Group controlId="campaign-description">
                                        <Form.Label className="fw-semibold">
                                            Опис / інструкція для учасників
                                        </Form.Label>
                                        <Form.Control
                                            as="textarea"
                                            rows={2}
                                            placeholder="Необов’язкові рекомендації або посилання на методичні матеріали…"
                                            value={description}
                                            onChange={(e) => setDescription(e.target.value)}
                                            maxLength={4000}
                                        />
                                    </Form.Group>
                                </Col>
                            </Row>
                        </>
                    )}
                </Modal.Body>

                <Modal.Footer>
                    <Button variant="outline-secondary" onClick={handleClose} disabled={submitting}>
                        Скасувати
                    </Button>
                    <Button
                        type="submit"
                        variant="primary"
                        disabled={submitting || catalogLoading || !catalog}
                    >
                        {submitting ? (
                            <>
                                <Spinner animation="border" size="sm" className="me-2" />
                                Створення…
                            </>
                        ) : effectiveMode === 'per_department' ? (
                            `Створити кампанії (${selectedDepartmentIds.length})`
                        ) : (
                            'Створити кампанію'
                        )}
                    </Button>
                </Modal.Footer>
            </Form>
        </Modal>
    );
}
