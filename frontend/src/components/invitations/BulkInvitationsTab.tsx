import {
    memo,
    useCallback,
    useMemo,
    useRef,
    useState,
    type ChangeEvent,
    type ClipboardEvent,
    type DragEvent,
} from 'react';
import Alert from 'react-bootstrap/Alert';
import Badge from 'react-bootstrap/Badge';
import Button from 'react-bootstrap/Button';
import ButtonGroup from 'react-bootstrap/ButtonGroup';
import Card from 'react-bootstrap/Card';
import Col from 'react-bootstrap/Col';
import Form from 'react-bootstrap/Form';
import Row from 'react-bootstrap/Row';
import Spinner from 'react-bootstrap/Spinner';
import Table from 'react-bootstrap/Table';
import type { UserRole } from '../../api/auth';
import {
    createBulkInvitations,
    downloadInvitationTemplate,
    previewBulkInvitations,
    uploadBulkInvitationsFile,
    type AppliedPreviewContext,
    type BulkCreateResponse,
    type BulkInvitationRowInput,
    type BulkPreviewRow,
    type CatalogOrgUnitItem,
    type InvitationCatalog,
} from '../../api/invitations';
import {
    DEGREE_LEVEL_LABELS,
    SUPERADMIN_LABEL,
    USER_ROLE_PLURAL_LABELS,
} from './invitationLabels';
import SearchableTargetSelect, {
    type SelectOptionItem,
} from './SearchableTargetSelect';

interface BulkInvitationsTabProps {
    catalog: InvitationCatalog | undefined;
    onBulkCreated: (result: BulkCreateResponse) => void;
}

interface EditableRow {
    localId: string;
    rowNumber: number;
    email: string;
    lastName: string;
    firstName: string;
    patronymic: string;
    studentNumber: string;
    groupId: number | null;
    groupRef: string;
    orgUnitId: number | null;
    orgUnitRef: string;
    position: string;
    academicDegree: string;
    academicTitle: string;
    validated: boolean;
    isValid: boolean;
    errors: string[];
}

interface RowScopeDefaults {
    groupId?: number | null;
    orgUnitId?: number | null;
}

const ROLES: UserRole[] = ['student', 'supervisor', 'admin'];
const SUPERADMIN_SELECT_VALUE = '__superadmin__';

let localRowCounter = 1;
function nextLocalId(): string {
    localRowCounter += 1;
    return `row-${localRowCounter}`;
}

function collectSubtreeIds(
    rootUnitId: number,
    orgUnits: CatalogOrgUnitItem[],
): Set<number> {
    const childrenByParent = new Map<number, number[]>();
    for (const unit of orgUnits) {
        if (unit.parentId === null) continue;
        const list = childrenByParent.get(unit.parentId) ?? [];
        list.push(unit.id);
        childrenByParent.set(unit.parentId, list);
    }

    const visited = new Set<number>();
    const queue: number[] = [rootUnitId];
    while (queue.length > 0) {
        const current = queue.shift()!;
        if (visited.has(current)) continue;
        visited.add(current);
        for (const childId of childrenByParent.get(current) ?? []) {
            if (!visited.has(childId)) {
                queue.push(childId);
            }
        }
    }
    return visited;
}

/**
 * Повертає множину всіх підрозділів із `seedUnitIds` та їхніх предків за O(U)
 * замість квадратичного обходу піддерев для кожного вузла.
 */
function collectAncestorsOfUnits(
    seedUnitIds: Iterable<number>,
    orgUnits: CatalogOrgUnitItem[],
): Set<number> {
    const parentById = new Map<number, number | null>();
    for (const unit of orgUnits) {
        parentById.set(unit.id, unit.parentId);
    }

    const allowed = new Set<number>();
    for (const startId of seedUnitIds) {
        let current: number | null | undefined = startId;
        while (
            current !== null &&
            current !== undefined &&
            !allowed.has(current)
        ) {
            allowed.add(current);
            current = parentById.get(current);
        }
    }
    return allowed;
}

function formatOrgUnitLabel(unit: CatalogOrgUnitItem): string {
    return unit.shortName ? `${unit.name} (${unit.shortName})` : unit.name;
}

function formatAppliedContextMessage(ctx: AppliedPreviewContext): string {
    if (ctx.source === 'header-picker') {
        return `Зчитано вибір із шапки файлу: ${ctx.label}.`;
    }
    if (ctx.source === 'template') {
        return `Автоматично застосовано привʼязку із шаблону: ${ctx.label}.`;
    }
    if (ctx.source === 'single-scope') {
        return `Автоматично підставлено єдиний доступний варіант: ${ctx.label}.`;
    }
    return `Для рядків без колонки застосовано обране значення: ${ctx.label}.`;
}

function createEmptyRow(
    rowNumber: number,
    defaults?: RowScopeDefaults,
): EditableRow {
    return {
        localId: nextLocalId(),
        rowNumber,
        email: '',
        lastName: '',
        firstName: '',
        patronymic: '',
        studentNumber: '',
        groupId: defaults?.groupId ?? null,
        groupRef: '',
        orgUnitId: defaults?.orgUnitId ?? null,
        orgUnitRef: '',
        position: '',
        academicDegree: '',
        academicTitle: '',
        validated: false,
        isValid: false,
        errors: [],
    };
}

function fromPreviewRow(row: BulkPreviewRow): EditableRow {
    return {
        localId: nextLocalId(),
        rowNumber: row.rowNumber,
        email: row.email,
        lastName: row.lastName,
        firstName: row.firstName,
        patronymic: row.patronymic ?? '',
        studentNumber: row.studentNumber ?? '',
        groupId: row.groupId,
        groupRef: row.groupRef ?? '',
        orgUnitId: row.orgUnitId,
        orgUnitRef: row.orgUnitRef ?? '',
        position: row.position ?? '',
        academicDegree: row.academicDegree ?? '',
        academicTitle: row.academicTitle ?? '',
        validated: true,
        isValid: row.isValid,
        errors: row.errors,
    };
}

function toApiRowInput(
    row: EditableRow,
    role: UserRole,
    singleScopeDefaults?: RowScopeDefaults,
): BulkInvitationRowInput {
    const effectiveGroupId =
        role === 'student'
            ? (row.groupId ??
              (!row.groupRef.trim()
                  ? (singleScopeDefaults?.groupId ?? null)
                  : null))
            : null;
    const effectiveOrgUnitId =
        role !== 'student'
            ? (row.orgUnitId ??
              (!row.orgUnitRef.trim()
                  ? (singleScopeDefaults?.orgUnitId ?? null)
                  : null))
            : null;

    return {
        rowNumber: row.rowNumber,
        email: row.email.trim(),
        lastName: row.lastName.trim(),
        firstName: row.firstName.trim(),
        patronymic: row.patronymic.trim() || null,
        studentNumber:
            role === 'student' ? row.studentNumber.trim() || null : null,
        groupId: effectiveGroupId,
        groupRef:
            role === 'student' && effectiveGroupId === null
                ? row.groupRef.trim() || null
                : null,
        orgUnitId: effectiveOrgUnitId,
        orgUnitRef:
            role !== 'student' && effectiveOrgUnitId === null
                ? row.orgUnitRef.trim() || null
                : null,
        position: role !== 'student' ? row.position.trim() || null : null,
        academicDegree:
            role === 'supervisor' ? row.academicDegree.trim() || null : null,
        academicTitle:
            role === 'supervisor' ? row.academicTitle.trim() || null : null,
    };
}

function parsePastedTsv(
    text: string,
    role: UserRole,
    defaults?: RowScopeDefaults,
): EditableRow[] {
    const lines = text
        .replace(/\r\n/g, '\n')
        .replace(/\r/g, '\n')
        .split('\n')
        .map((line) => line.split('\t').map((cell) => cell.trim()))
        .filter((cells) => cells.some((c) => c.length > 0));

    if (lines.length === 0) return [];

    // Пропускаємо рядок заголовків, якщо користувач скопіював його разом із даними
    const firstCell = (lines[0][0] ?? '')
        .toLowerCase()
        .replaceAll('*', '')
        .trim();
    const hasHeaderRow =
        firstCell === 'email' ||
        firstCell === 'e-mail' ||
        firstCell === 'пошта' ||
        firstCell === 'електронна пошта';
    const startIdx = hasHeaderRow ? 1 : 0;

    // Якщо скопійовано зі спрощеного шаблону керівників/адмінів без колонки підрозділу
    const fifthHeader = hasHeaderRow
        ? (lines[0][4] ?? '').toLowerCase().replaceAll('*', '').trim()
        : '';
    const isFixedUnitLayout =
        hasHeaderRow &&
        role !== 'student' &&
        (fifthHeader === 'посада' || fifthHeader === 'position');

    return lines.slice(startIdx).map((cells, idx) => {
        const base = createEmptyRow(idx + 1);
        base.email = cells[0] ?? '';
        base.lastName = cells[1] ?? '';
        base.firstName = cells[2] ?? '';
        base.patronymic = cells[3] ?? '';

        if (role === 'student') {
            base.studentNumber = cells[4] ?? '';
            base.groupRef = cells[5] ?? '';
            if (!base.groupRef && defaults?.groupId) {
                base.groupId = defaults.groupId;
            }
        } else if (role === 'supervisor') {
            if (isFixedUnitLayout) {
                base.orgUnitId = defaults?.orgUnitId ?? null;
                base.position = cells[4] ?? '';
                base.academicDegree = cells[5] ?? '';
                base.academicTitle = cells[6] ?? '';
            } else {
                base.orgUnitRef = cells[4] ?? '';
                if (!base.orgUnitRef && defaults?.orgUnitId) {
                    base.orgUnitId = defaults.orgUnitId;
                }
                base.position = cells[5] ?? '';
                base.academicDegree = cells[6] ?? '';
                base.academicTitle = cells[7] ?? '';
            }
        } else {
            if (isFixedUnitLayout) {
                base.orgUnitId = defaults?.orgUnitId ?? null;
                base.position = cells[4] ?? '';
            } else {
                base.orgUnitRef = cells[4] ?? '';
                if (!base.orgUnitRef && defaults?.orgUnitId) {
                    base.orgUnitId = defaults.orgUnitId;
                }
                base.position = cells[5] ?? '';
            }
        }
        return base;
    });
}

function getSingleScopeDefaultsForRole(
    targetRole: UserRole,
    catalog: InvitationCatalog | undefined,
): RowScopeDefaults {
    if (!catalog) return {};
    if (targetRole === 'student' && catalog.groups.length === 1) {
        return { groupId: catalog.groups[0].id };
    }
    if (targetRole === 'supervisor' && catalog.departments.length === 1) {
        return { orgUnitId: catalog.departments[0].id };
    }
    if (
        targetRole === 'admin' &&
        !catalog.isSuperAdmin &&
        catalog.orgUnits.length === 1
    ) {
        return { orgUnitId: catalog.orgUnits[0].id };
    }
    return {};
}

function isRowContentEmpty(row: EditableRow): boolean {
    return (
        !row.email.trim() &&
        !row.lastName.trim() &&
        !row.firstName.trim() &&
        !row.patronymic.trim() &&
        !row.studentNumber.trim() &&
        !row.position.trim() &&
        !row.academicDegree.trim() &&
        !row.academicTitle.trim()
    );
}

interface BulkInvitationRowProps {
    row: EditableRow;
    role: UserRole;
    targetOptions: readonly SelectOptionItem[];
    targetOptionLabels: ReadonlyMap<string, string>;
    singleScopeDefaults: RowScopeDefaults;
    isSingleGlobalScope: boolean;
    isSuperAdmin: boolean;
    busy: boolean;
    onUpdate: (localId: string, patch: Partial<EditableRow>) => void;
    onRemove: (localId: string) => void;
}

const BulkInvitationRow = memo(function BulkInvitationRow({
    row,
    role,
    targetOptions,
    targetOptionLabels,
    singleScopeDefaults,
    isSingleGlobalScope,
    isSuperAdmin,
    busy,
    onUpdate,
    onRemove,
}: BulkInvitationRowProps) {
    const rowClass = !row.validated
        ? ''
        : row.isValid
          ? 'table-success-subtle'
          : 'table-danger-subtle';

    const displayGroupId =
        row.groupId ??
        (!row.groupRef ? (singleScopeDefaults.groupId ?? null) : null);
    const displayOrgUnitId =
        row.orgUnitId ??
        (!row.orgUnitRef ? (singleScopeDefaults.orgUnitId ?? null) : null);

    const handleGroupChange = useCallback(
        (val: string) => {
            onUpdate(row.localId, {
                groupId: val ? Number(val) : null,
                groupRef: '',
            });
        },
        [onUpdate, row.localId],
    );

    const handleSupervisorUnitChange = useCallback(
        (val: string) => {
            onUpdate(row.localId, {
                orgUnitId: val ? Number(val) : null,
                orgUnitRef: '',
            });
        },
        [onUpdate, row.localId],
    );

    const handleAdminUnitChange = useCallback(
        (val: string) => {
            if (val === SUPERADMIN_SELECT_VALUE) {
                onUpdate(row.localId, {
                    orgUnitId: null,
                    orgUnitRef: SUPERADMIN_LABEL,
                });
            } else {
                onUpdate(row.localId, {
                    orgUnitId: val ? Number(val) : null,
                    orgUnitRef: '',
                });
            }
        },
        [onUpdate, row.localId],
    );

    const adminSelectValue =
        displayOrgUnitId !== null
            ? String(displayOrgUnitId)
            : isSuperAdmin && !row.orgUnitRef
              ? SUPERADMIN_SELECT_VALUE
              : row.orgUnitRef === SUPERADMIN_LABEL
                ? SUPERADMIN_SELECT_VALUE
                : '';

    const hasUnmatchedAdminRef =
        Boolean(row.orgUnitRef) &&
        row.orgUnitRef !== SUPERADMIN_LABEL &&
        displayOrgUnitId === null;

    return (
        <tr className={rowClass}>
            <td className="text-center small text-muted">{row.rowNumber}</td>
            <td>
                <Form.Control
                    size="sm"
                    type="email"
                    placeholder="user@kpi.ua"
                    value={row.email}
                    onChange={(e) =>
                        onUpdate(row.localId, { email: e.target.value })
                    }
                />
            </td>
            <td>
                <Form.Control
                    size="sm"
                    placeholder="Іваненко"
                    value={row.lastName}
                    onChange={(e) =>
                        onUpdate(row.localId, { lastName: e.target.value })
                    }
                />
            </td>
            <td>
                <Form.Control
                    size="sm"
                    placeholder="Іван"
                    value={row.firstName}
                    onChange={(e) =>
                        onUpdate(row.localId, { firstName: e.target.value })
                    }
                />
            </td>
            <td>
                <Form.Control
                    size="sm"
                    placeholder="Іванович"
                    value={row.patronymic}
                    onChange={(e) =>
                        onUpdate(row.localId, { patronymic: e.target.value })
                    }
                />
            </td>

            {role === 'student' && (
                <>
                    <td>
                        <Form.Control
                            size="sm"
                            placeholder="КВ12345678"
                            value={row.studentNumber}
                            onChange={(e) =>
                                onUpdate(row.localId, {
                                    studentNumber: e.target.value,
                                })
                            }
                        />
                    </td>
                    <td>
                        <SearchableTargetSelect
                            options={targetOptions}
                            optionLabels={targetOptionLabels}
                            value={
                                displayGroupId !== null
                                    ? String(displayGroupId)
                                    : ''
                            }
                            placeholder={
                                row.groupRef
                                    ? `Не знайдено: ${row.groupRef}`
                                    : '— Група —'
                            }
                            isUnmatched={
                                Boolean(row.groupRef) &&
                                displayGroupId === null
                            }
                            allowClear={
                                !isSingleGlobalScope || Boolean(row.groupRef)
                            }
                            clearLabel="— Група —"
                            ariaLabel={`Академічна група для рядка ${row.rowNumber}`}
                            onChange={handleGroupChange}
                        />
                    </td>
                </>
            )}

            {role === 'supervisor' && (
                <>
                    <td>
                        <SearchableTargetSelect
                            options={targetOptions}
                            optionLabels={targetOptionLabels}
                            value={
                                displayOrgUnitId !== null
                                    ? String(displayOrgUnitId)
                                    : ''
                            }
                            placeholder={
                                row.orgUnitRef
                                    ? `Не знайдено: ${row.orgUnitRef}`
                                    : '— Кафедра —'
                            }
                            isUnmatched={
                                Boolean(row.orgUnitRef) &&
                                displayOrgUnitId === null
                            }
                            allowClear={
                                !isSingleGlobalScope || Boolean(row.orgUnitRef)
                            }
                            clearLabel="— Кафедра —"
                            ariaLabel={`Кафедра для рядка ${row.rowNumber}`}
                            onChange={handleSupervisorUnitChange}
                        />
                    </td>
                    <td>
                        <Form.Control
                            size="sm"
                            placeholder="Доцент"
                            value={row.position}
                            onChange={(e) =>
                                onUpdate(row.localId, {
                                    position: e.target.value,
                                })
                            }
                        />
                    </td>
                    <td>
                        <Form.Control
                            size="sm"
                            placeholder="к.т.н."
                            value={row.academicDegree}
                            onChange={(e) =>
                                onUpdate(row.localId, {
                                    academicDegree: e.target.value,
                                })
                            }
                        />
                    </td>
                    <td>
                        <Form.Control
                            size="sm"
                            placeholder="доцент"
                            value={row.academicTitle}
                            onChange={(e) =>
                                onUpdate(row.localId, {
                                    academicTitle: e.target.value,
                                })
                            }
                        />
                    </td>
                </>
            )}

            {role === 'admin' && (
                <>
                    <td>
                        <SearchableTargetSelect
                            options={targetOptions}
                            optionLabels={targetOptionLabels}
                            value={adminSelectValue}
                            placeholder={
                                hasUnmatchedAdminRef
                                    ? `Не знайдено: ${row.orgUnitRef}`
                                    : '— Підрозділ —'
                            }
                            isUnmatched={hasUnmatchedAdminRef}
                            allowClear={
                                !isSuperAdmin &&
                                (!isSingleGlobalScope ||
                                    Boolean(row.orgUnitRef))
                            }
                            clearLabel="— Підрозділ —"
                            ariaLabel={`Підрозділ для рядка ${row.rowNumber}`}
                            onChange={handleAdminUnitChange}
                        />
                    </td>
                    <td>
                        <Form.Control
                            size="sm"
                            placeholder="Посада"
                            value={row.position}
                            onChange={(e) =>
                                onUpdate(row.localId, {
                                    position: e.target.value,
                                })
                            }
                        />
                    </td>
                </>
            )}

            <td className="bulk-status-cell">
                {!row.validated ? (
                    <span className="small text-muted">Очікує перевірки</span>
                ) : row.isValid ? (
                    <Badge bg="success">
                        <i className="bi bi-check-lg me-1" />
                        Готово
                    </Badge>
                ) : (
                    <ul className="mb-0 ps-3 small text-danger">
                        {row.errors.map((errText, i) => (
                            <li key={i}>{errText}</li>
                        ))}
                    </ul>
                )}
            </td>

            <td className="text-center">
                <Button
                    size="sm"
                    variant="link"
                    className="text-danger p-0"
                    onClick={() => onRemove(row.localId)}
                    disabled={busy}
                    aria-label="Видалити рядок"
                    title="Видалити рядок"
                >
                    <i className="bi bi-trash" />
                </Button>
            </td>
        </tr>
    );
});

export default function BulkInvitationsTab({
    catalog,
    onBulkCreated,
}: BulkInvitationsTabProps) {
    const [role, setRole] = useState<UserRole>('student');
    const [selectedOrgUnitId, setSelectedOrgUnitId] = useState<number | null>(
        null,
    );
    // Для студентів за замовчуванням зручніше «Одна група на файл» (для розсилки старостам)
    const [singleTargetHeader, setSingleTargetHeader] = useState<boolean>(true);
    const [appendUploads, setAppendUploads] = useState<boolean>(false);
    const [quickAssignTarget, setQuickAssignTarget] = useState<string>('');
    const [rows, setRows] = useState<EditableRow[]>(() => [
        createEmptyRow(1, getSingleScopeDefaultsForRole('student', catalog)),
    ]);
    const [isDragging, setIsDragging] = useState(false);
    const [downloading, setDownloading] = useState(false);
    const [uploading, setUploading] = useState(false);
    const [validating, setValidating] = useState(false);
    const [submitting, setSubmitting] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [infoBanner, setInfoBanner] = useState<string | null>(null);

    const fileInputRef = useRef<HTMLInputElement | null>(null);

    // Підрозділи, у піддереві яких реально є групи або кафедри (для фільтру шаблону)
    const filterUnitsForRole = useMemo(() => {
        if (!catalog) return [];
        if (role === 'student') {
            if (catalog.groups.length <= 1) return [];
            const allowedUnitIds = collectAncestorsOfUnits(
                catalog.groups.map((g) => g.departmentId),
                catalog.orgUnits,
            );
            return catalog.orgUnits.filter((unit) =>
                allowedUnitIds.has(unit.id),
            );
        }
        if (role === 'supervisor') {
            if (catalog.departments.length <= 1) return [];
            const allowedUnitIds = collectAncestorsOfUnits(
                catalog.departments.map((d) => d.id),
                catalog.orgUnits,
            );
            return catalog.orgUnits.filter((unit) =>
                allowedUnitIds.has(unit.id),
            );
        }
        if (!catalog.isSuperAdmin && catalog.orgUnits.length <= 1) return [];
        return catalog.orgUnits;
    }, [catalog, role]);

    // Мемоїзовані списки опцій та O(1)-словники для легких селекторів
    const scopeUnitOptions = useMemo<SelectOptionItem[]>(
        () =>
            filterUnitsForRole.map((u) => {
                const label = `${u.orgPath} — ${u.name}`;
                return {
                    value: String(u.id),
                    label,
                    searchText: `${label} ${u.shortName ?? ''}`.toLowerCase(),
                };
            }),
        [filterUnitsForRole],
    );

    const scopeUnitLabels = useMemo(
        () => new Map(scopeUnitOptions.map((o) => [o.value, o.label])),
        [scopeUnitOptions],
    );

    const targetOptions = useMemo<SelectOptionItem[]>(() => {
        if (!catalog) return [];
        if (role === 'student') {
            return catalog.groups.map((g) => {
                const label = `${g.name} — ${g.educationalProgramName} (${DEGREE_LEVEL_LABELS[g.degreeLevel]})`;
                return {
                    value: String(g.id),
                    label,
                    searchText:
                        `${label} ${g.departmentName} ${g.specialtyCode} ${g.specialtyName}`.toLowerCase(),
                };
            });
        }
        if (role === 'supervisor') {
            return catalog.departments.map((d) => {
                const label = d.shortName
                    ? `${d.shortName} — ${d.name}`
                    : d.name;
                return {
                    value: String(d.id),
                    label,
                    searchText: `${label} ${d.orgPath}`.toLowerCase(),
                };
            });
        }
        const items: SelectOptionItem[] = [];
        if (catalog.isSuperAdmin) {
            items.push({
                value: SUPERADMIN_SELECT_VALUE,
                label: SUPERADMIN_LABEL,
                searchText: SUPERADMIN_LABEL.toLowerCase(),
            });
        }
        for (const u of catalog.orgUnits) {
            const label = `${u.orgPath} — ${u.name}`;
            items.push({
                value: String(u.id),
                label,
                searchText: `${label} ${u.shortName ?? ''}`.toLowerCase(),
            });
        }
        return items;
    }, [catalog, role]);

    const targetOptionLabels = useMemo(
        () => new Map(targetOptions.map((o) => [o.value, o.label])),
        [targetOptions],
    );

    const visibleGroups = useMemo(() => {
        if (!catalog) return [];
        if (selectedOrgUnitId === null) return catalog.groups;
        const subtree = collectSubtreeIds(selectedOrgUnitId, catalog.orgUnits);
        return catalog.groups.filter((g) => subtree.has(g.departmentId));
    }, [catalog, selectedOrgUnitId]);

    const visibleDepartments = useMemo(() => {
        if (!catalog) return [];
        if (selectedOrgUnitId === null) return catalog.departments;
        const subtree = collectSubtreeIds(selectedOrgUnitId, catalog.orgUnits);
        return catalog.departments.filter((d) => subtree.has(d.id));
    }, [catalog, selectedOrgUnitId]);

    const visibleAdminUnits = useMemo(() => {
        if (!catalog) return [];
        if (selectedOrgUnitId === null) return catalog.orgUnits;
        const subtree = collectSubtreeIds(selectedOrgUnitId, catalog.orgUnits);
        return catalog.orgUnits.filter((u) => subtree.has(u.id));
    }, [catalog, selectedOrgUnitId]);

    const isSingleGlobalScope = useMemo(() => {
        if (!catalog) return false;
        if (role === 'student') return catalog.groups.length === 1;
        if (role === 'supervisor') return catalog.departments.length === 1;
        return !catalog.isSuperAdmin && catalog.orgUnits.length === 1;
    }, [catalog, role]);

    const selectedScopeUnit = useMemo(() => {
        if (!catalog || selectedOrgUnitId === null) return null;
        return (
            catalog.orgUnits.find((u) => u.id === selectedOrgUnitId) ?? null
        );
    }, [catalog, selectedOrgUnitId]);

    // Чи призведе поточний фільтр до автофіксації єдиного варіанту
    const autoFixedGroup = useMemo(() => {
        if (role !== 'student' || !catalog) return null;
        return visibleGroups.length === 1 ? visibleGroups[0] : null;
    }, [role, catalog, visibleGroups]);

    const autoFixedOrgUnit = useMemo(() => {
        if (role === 'student' || !catalog) return null;
        if (role === 'supervisor') {
            return visibleDepartments.length === 1
                ? visibleDepartments[0]
                : null;
        }
        if (selectedOrgUnitId !== null && visibleAdminUnits.length === 1) {
            return visibleAdminUnits[0];
        }
        if (!catalog.isSuperAdmin && catalog.orgUnits.length === 1) {
            return catalog.orgUnits[0];
        }
        return null;
    }, [
        role,
        catalog,
        visibleDepartments,
        selectedOrgUnitId,
        visibleAdminUnits,
    ]);

    const isAutoFixed = Boolean(autoFixedGroup || autoFixedOrgUnit);

    const singleScopeDefaults: RowScopeDefaults = useMemo(
        () => getSingleScopeDefaultsForRole(role, catalog),
        [role, catalog],
    );

    const activeRowDefaults: RowScopeDefaults = useMemo(
        () => ({
            groupId: role === 'student' ? (autoFixedGroup?.id ?? null) : null,
            orgUnitId:
                role !== 'student' ? (autoFixedOrgUnit?.id ?? null) : null,
        }),
        [role, autoFixedGroup, autoFixedOrgUnit],
    );

    const templateButtonLabel = useMemo(() => {
        if (autoFixedGroup) {
            return `Шаблон для ${autoFixedGroup.name} (.xlsx)`;
        }
        if (autoFixedOrgUnit) {
            return `Шаблон для ${autoFixedOrgUnit.shortName || autoFixedOrgUnit.name} (.xlsx)`;
        }
        const scopeShort = selectedScopeUnit
            ? selectedScopeUnit.shortName || selectedScopeUnit.name
            : null;
        if (singleTargetHeader) {
            const noun =
                role === 'student'
                    ? 'по групах'
                    : role === 'supervisor'
                      ? 'по кафедрах'
                      : 'по підрозділах';
            return scopeShort
                ? `Шаблон ${noun} · ${scopeShort} (.xlsx)`
                : `Шаблон ${noun} (.xlsx)`;
        }
        return scopeShort
            ? `Зведений шаблон · ${scopeShort} (.xlsx)`
            : 'Завантажити шаблон Excel (.xlsx)';
    }, [
        autoFixedGroup,
        autoFixedOrgUnit,
        selectedScopeUnit,
        singleTargetHeader,
        role,
    ]);

    const handleRoleChange = (nextRole: UserRole) => {
        if (nextRole === role) return;
        setRole(nextRole);
        setSelectedOrgUnitId(null);
        setSingleTargetHeader(nextRole === 'student');
        setAppendUploads(false);
        setQuickAssignTarget('');
        setRows([
            createEmptyRow(1, getSingleScopeDefaultsForRole(nextRole, catalog)),
        ]);
        setError(null);
        setInfoBanner(null);
    };

    const handleOrgUnitScopeChange = useCallback((rawVal: string) => {
        const nextUnitId = rawVal ? Number(rawVal) : null;
        setSelectedOrgUnitId(nextUnitId);
    }, []);

    const handleDownloadTemplate = async () => {
        setDownloading(true);
        setError(null);
        try {
            await downloadInvitationTemplate(role, {
                orgUnitId: selectedOrgUnitId ?? undefined,
                layout: singleTargetHeader ? 'header' : 'column',
            });
        } catch (err: unknown) {
            setError(
                err instanceof Error
                    ? err.message
                    : 'Не вдалося завантажити шаблон Excel',
            );
        } finally {
            setDownloading(false);
        }
    };

    const runServerPreview = async (
        targetRole: UserRole,
        currentRows: EditableRow[],
    ) => {
        const nonEmpty = currentRows.filter(
            (r) =>
                r.email.trim() ||
                r.lastName.trim() ||
                r.firstName.trim() ||
                r.studentNumber.trim() ||
                r.groupRef.trim() ||
                r.orgUnitRef.trim(),
        );

        if (nonEmpty.length === 0) {
            setError('Заповніть щонайменше один рядок перед перевіркою.');
            return null;
        }

        setValidating(true);
        setError(null);
        try {
            const defaultsForRole = getSingleScopeDefaultsForRole(
                targetRole,
                catalog,
            );
            const payload = nonEmpty.map((r, idx) =>
                toApiRowInput(
                    { ...r, rowNumber: idx + 1 },
                    targetRole,
                    defaultsForRole,
                ),
            );
            const preview = await previewBulkInvitations(targetRole, payload);
            const mapped = preview.rows.map(fromPreviewRow);
            setRows(mapped);
            return preview;
        } catch (err: unknown) {
            setError(
                err instanceof Error
                    ? err.message
                    : 'Не вдалося перевірити список рядків',
            );
            return null;
        } finally {
            setValidating(false);
        }
    };

    const hasFilledRows = useMemo(
        () => rows.some((r) => !isRowContentEmpty(r)),
        [rows],
    );

    const handleFilesSelected = async (
        fileList: FileList | File[] | null | undefined,
    ) => {
        if (!fileList || fileList.length === 0) return;
        const files = Array.from(fileList);

        setUploading(true);
        setError(null);
        setInfoBanner(null);

        try {
            const shouldAppendExisting = appendUploads && hasFilledRows;

            // Швидкий шлях для одного файлу без додавання до поточного списку
            if (files.length === 1 && !shouldAppendExisting) {
                const file = files[0];
                const preview = await uploadBulkInvitationsFile(role, file);
                const mappedRows = preview.rows.map(fromPreviewRow);
                setRows(mappedRows);

                const missingTargetCount = mappedRows.filter((r) =>
                    role === 'student'
                        ? r.groupId === null && !r.groupRef.trim()
                        : role === 'supervisor'
                          ? r.orgUnitId === null && !r.orgUnitRef.trim()
                          : !catalog?.isSuperAdmin &&
                            r.orgUnitId === null &&
                            !r.orgUnitRef.trim(),
                ).length;

                const parts: string[] = [
                    `Файл «${file.name}» оброблено: знайдено ${preview.totalCount} рядків (готові: ${preview.validCount}, з помилками: ${preview.invalidCount}).`,
                ];
                if (preview.appliedContext) {
                    parts.push(
                        formatAppliedContextMessage(preview.appliedContext),
                    );
                } else if (missingTargetCount > 0) {
                    const targetWord =
                        role === 'student'
                            ? 'групу'
                            : role === 'supervisor'
                              ? 'кафедру'
                              : 'підрозділ';
                    parts.push(
                        `У файлі не вказано ${targetWord} (${missingTargetCount} рядків) — оберіть значення у панелі «Швидке призначення» нижче та натисніть «Заповнити порожні».`,
                    );
                }
                setInfoBanner(parts.join(' '));
                return;
            }

            // Мультизавантаження кількох файлів або довантаження до поточного списку
            const collectedEditable: EditableRow[] = shouldAppendExisting
                ? rows.filter((r) => !isRowContentEmpty(r))
                : [];
            const fileSummaries: string[] = [];
            const failedFiles: string[] = [];

            for (const file of files) {
                try {
                    const preview = await uploadBulkInvitationsFile(role, file);
                    collectedEditable.push(...preview.rows.map(fromPreviewRow));
                    const ctxShort = preview.appliedContext
                        ? `${preview.appliedContext.label.split(' — ')[0]}: ${preview.totalCount}`
                        : `${preview.totalCount} ряд.`;
                    fileSummaries.push(`${file.name} (${ctxShort})`);
                } catch (err: unknown) {
                    const reason =
                        err instanceof Error
                            ? err.message
                            : 'Не вдалося обробити файл';
                    failedFiles.push(`«${file.name}»: ${reason}`);
                }
            }

            if (failedFiles.length > 0) {
                setError(
                    `Деякі файли не вдалося обробити: ${failedFiles.join('; ')}`,
                );
            }

            if (fileSummaries.length === 0) {
                return;
            }

            // Повторна серверна перевірка обʼєднаного пакету для виявлення міжфайлових дублікатів
            const combinedPayload = collectedEditable.map((r, idx) =>
                toApiRowInput(
                    { ...r, rowNumber: idx + 1 },
                    role,
                    singleScopeDefaults,
                ),
            );
            const mergedPreview = await previewBulkInvitations(
                role,
                combinedPayload,
            );
            setRows(mergedPreview.rows.map(fromPreviewRow));

            const actionWord = shouldAppendExisting
                ? 'Додано до списку'
                : 'Оброблено';
            setInfoBanner(
                `${actionWord} ${fileSummaries.length} ф. (${fileSummaries.join(', ')}). Усього в таблиці: ${mergedPreview.totalCount} рядків (готові: ${mergedPreview.validCount}, з помилками: ${mergedPreview.invalidCount}).`,
            );
        } catch (err: unknown) {
            setError(
                err instanceof Error
                    ? err.message
                    : 'Не вдалося обробити файли',
            );
        } finally {
            setUploading(false);
            if (fileInputRef.current) {
                fileInputRef.current.value = '';
            }
        }
    };

    const handleFileInputChange = (e: ChangeEvent<HTMLInputElement>) => {
        void handleFilesSelected(e.target.files);
    };

    const handleDrop = (e: DragEvent<HTMLDivElement>) => {
        e.preventDefault();
        setIsDragging(false);
        void handleFilesSelected(e.dataTransfer.files);
    };

    const handleTablePaste = (e: ClipboardEvent<HTMLDivElement>) => {
        const text = e.clipboardData.getData('text/plain');
        if (!text.includes('\t') && !text.includes('\n')) {
            return; // звичайна вставка в одне поле
        }
        const parsed = parsePastedTsv(text, role, activeRowDefaults);
        if (parsed.length === 0) return;

        e.preventDefault();
        setError(null);

        const existingNonEmpty = rows.filter(
            (r) => r.email.trim() || r.lastName.trim() || r.firstName.trim(),
        );
        const combined = [...existingNonEmpty, ...parsed].map((r, idx) => ({
            ...r,
            rowNumber: idx + 1,
        }));
        setRows(combined);
        setInfoBanner(
            `Вставлено ${parsed.length} рядків із буфера обміну. Виконується перевірка…`,
        );
        void runServerPreview(role, combined);
    };

    const updateRow = useCallback(
        (localId: string, patch: Partial<EditableRow>) => {
            setRows((prev) =>
                prev.map((row) =>
                    row.localId === localId
                        ? {
                              ...row,
                              ...patch,
                              validated: false,
                              isValid: false,
                              errors: [],
                          }
                        : row,
                ),
            );
        },
        [],
    );

    const handleQuickAssign = (onlyMissing: boolean) => {
        if (!quickAssignTarget) return;

        setRows((prev) =>
            prev.map((row) => {
                if (role === 'student') {
                    const isMissing = row.groupId === null;
                    if (onlyMissing && !isMissing) return row;
                    return {
                        ...row,
                        groupId: Number(quickAssignTarget),
                        groupRef: '',
                        validated: false,
                        isValid: false,
                        errors: [],
                    };
                }

                if (
                    role === 'admin' &&
                    quickAssignTarget === SUPERADMIN_SELECT_VALUE
                ) {
                    const isMissing =
                        row.orgUnitId === null &&
                        row.orgUnitRef !== SUPERADMIN_LABEL;
                    if (onlyMissing && !isMissing) return row;
                    return {
                        ...row,
                        orgUnitId: null,
                        orgUnitRef: SUPERADMIN_LABEL,
                        validated: false,
                        isValid: false,
                        errors: [],
                    };
                }

                const isMissing = row.orgUnitId === null;
                if (onlyMissing && !isMissing) return row;
                return {
                    ...row,
                    orgUnitId: Number(quickAssignTarget),
                    orgUnitRef: '',
                    validated: false,
                    isValid: false,
                    errors: [],
                };
            }),
        );
    };

    const addRows = useCallback(
        (count: number) => {
            setRows((prev) => {
                const added = Array.from({ length: count }, (_, idx) =>
                    createEmptyRow(prev.length + idx + 1, activeRowDefaults),
                );
                return [...prev, ...added];
            });
        },
        [activeRowDefaults],
    );

    const removeRow = useCallback(
        (localId: string) => {
            setRows((prev) => {
                const next = prev.filter((r) => r.localId !== localId);
                return next.length > 0
                    ? next.map((r, idx) =>
                          r.rowNumber === idx + 1
                              ? r
                              : { ...r, rowNumber: idx + 1 },
                      )
                    : [createEmptyRow(1, activeRowDefaults)];
            });
        },
        [activeRowDefaults],
    );

    const removeInvalidRows = () => {
        setRows((prev) => {
            const validOnly = prev.filter((r) => r.validated && r.isValid);
            return validOnly.length > 0
                ? validOnly.map((r, idx) =>
                      r.rowNumber === idx + 1
                          ? r
                          : { ...r, rowNumber: idx + 1 },
                  )
                : [createEmptyRow(1, activeRowDefaults)];
        });
    };

    const handleSubmitBulk = async () => {
        setError(null);
        setInfoBanner(null);

        // Спочатку актуалізуємо валідацію, якщо користувач редагував рядки після останньої перевірки
        const hasUnvalidated = rows.some((r) => !r.validated);
        let rowsToSend = rows;

        if (hasUnvalidated) {
            const preview = await runServerPreview(role, rows);
            if (!preview) return;
            rowsToSend = preview.rows.map(fromPreviewRow);
            if (preview.validCount === 0) {
                setError(
                    'Жоден рядок не готовий до відправки. Виправте виділені помилки в таблиці.',
                );
                return;
            }
            if (preview.invalidCount > 0) {
                setInfoBanner(
                    `Перевірку завершено: готові ${preview.validCount} із ${preview.totalCount}. Виправте помилки або натисніть «Надіслати лише валідні (${preview.validCount})».`,
                );
                return;
            }
        }

        const validCountNow = rowsToSend.filter(
            (r) => r.validated && r.isValid,
        ).length;
        if (validCountNow === 0) {
            setError('Немає валідних рядків для відправки.');
            return;
        }

        setSubmitting(true);
        try {
            const payload = rowsToSend.map((r, idx) =>
                toApiRowInput(
                    { ...r, rowNumber: idx + 1 },
                    role,
                    singleScopeDefaults,
                ),
            );
            const result = await createBulkInvitations(role, payload, true);
            onBulkCreated(result);

            if (result.skipped.length > 0) {
                setRows(result.skipped.map(fromPreviewRow));
                setInfoBanner(
                    `Надіслано ${result.createdCount} запрошень. У таблиці залишилося ${result.skippedCount} рядків із помилками — ви можете виправити їх і довідправити.`,
                );
            } else {
                setRows([createEmptyRow(1, activeRowDefaults)]);
                setInfoBanner(null);
            }
        } catch (err: unknown) {
            setError(
                err instanceof Error
                    ? err.message
                    : 'Не вдалося надіслати масові запрошення',
            );
        } finally {
            setSubmitting(false);
        }
    };

    const totalCount = rows.length;
    const validCount = rows.filter((r) => r.validated && r.isValid).length;
    const invalidCount = rows.filter((r) => r.validated && !r.isValid).length;
    const unvalidatedCount = rows.filter((r) => !r.validated).length;

    const missingTargetRowCount = useMemo(() => {
        return rows.filter((r) => {
            if (role === 'student') return r.groupId === null;
            if (role === 'supervisor') return r.orgUnitId === null;
            return (
                r.orgUnitId === null && r.orgUnitRef !== SUPERADMIN_LABEL
            );
        }).length;
    }, [rows, role]);

    const busy = uploading || validating || submitting;
    const isSuperAdmin = Boolean(catalog?.isSuperAdmin);

    const singleHeaderCheckboxLabel =
        role === 'student'
            ? 'Одна група на файл (вибір у шапці)'
            : role === 'supervisor'
              ? 'Одна кафедра на файл (вибір у шапці)'
              : 'Один підрозділ на файл (вибір у шапці)';

    const targetColumnNoun =
        role === 'student'
            ? '«Група»'
            : role === 'supervisor'
              ? '«Кафедра»'
              : '«Підрозділ»';

    const scopedOptionsCount =
        role === 'student'
            ? visibleGroups.length
            : role === 'supervisor'
              ? visibleDepartments.length
              : visibleAdminUnits.length;

    const quickAssignPlaceholder =
        role === 'student'
            ? '— Оберіть групу —'
            : role === 'supervisor'
              ? '— Оберіть кафедру —'
              : '— Оберіть підрозділ —';

    return (
        <div className="d-flex flex-column gap-3">
            {/* Крок 1: Роль + Налаштування шаблону + Завантаження файлів */}
            <Card className="border-0 shadow-sm">
                <Card.Body>
                    <div className="d-flex flex-wrap justify-content-between align-items-center gap-3 mb-3">
                        <div>
                            <div className="small text-muted mb-1">
                                1. Оберіть роль користувачів для масового
                                запрошення
                            </div>
                            <ButtonGroup className="flex-wrap">
                                {ROLES.map((item) => (
                                    <Button
                                        key={item}
                                        type="button"
                                        size="sm"
                                        variant={
                                            role === item
                                                ? 'primary'
                                                : 'outline-primary'
                                        }
                                        onClick={() => handleRoleChange(item)}
                                        disabled={busy}
                                    >
                                        {USER_ROLE_PLURAL_LABELS[item]}
                                    </Button>
                                ))}
                            </ButtonGroup>
                        </div>

                        <Button
                            variant="outline-success"
                            onClick={() => void handleDownloadTemplate()}
                            disabled={downloading}
                        >
                            {downloading ? (
                                <>
                                    <Spinner size="sm" className="me-2" />
                                    Генерація шаблону…
                                </>
                            ) : (
                                <>
                                    <i className="bi bi-file-earmark-excel me-2" />
                                    {templateButtonLabel}
                                </>
                            )}
                        </Button>
                    </div>

                    {/* Налаштування Excel-шаблону */}
                    {catalog && (
                        <div className="bg-light border rounded p-3 mb-3">
                            {isSingleGlobalScope ? (
                                <div className="d-flex flex-wrap align-items-center gap-2 small">
                                    <Badge bg="primary">
                                        Спрощений шаблон
                                    </Badge>
                                    <span className="fw-medium">
                                        {role === 'student' &&
                                            autoFixedGroup &&
                                            `Група: ${autoFixedGroup.name} — ${autoFixedGroup.educationalProgramName} (${DEGREE_LEVEL_LABELS[autoFixedGroup.degreeLevel]})`}
                                        {role === 'supervisor' &&
                                            autoFixedOrgUnit &&
                                            `Кафедра: ${formatOrgUnitLabel(autoFixedOrgUnit)}`}
                                        {role === 'admin' &&
                                            autoFixedOrgUnit &&
                                            `Підрозділ: ${formatOrgUnitLabel(autoFixedOrgUnit)}`}
                                    </span>
                                    <span className="text-muted">
                                        — у межах ваших прав доступний лише цей
                                        варіант, тому колонку {targetColumnNoun}{' '}
                                        автоматично прибрано з шаблону.
                                    </span>
                                </div>
                            ) : (
                                <>
                                    <Row className="g-3 align-items-center">
                                        {filterUnitsForRole.length > 1 && (
                                            <Col xs={12} lg={6}>
                                                <div className="small text-muted mb-1">
                                                    Область підрозділу
                                                    (необовʼязково — звузити
                                                    список у шаблоні)
                                                </div>
                                                <SearchableTargetSelect
                                                    options={scopeUnitOptions}
                                                    optionLabels={
                                                        scopeUnitLabels
                                                    }
                                                    value={
                                                        selectedOrgUnitId !==
                                                        null
                                                            ? String(
                                                                  selectedOrgUnitId,
                                                              )
                                                            : ''
                                                    }
                                                    placeholder="Усі доступні підрозділи"
                                                    allowClear
                                                    clearLabel="Усі доступні підрозділи"
                                                    disabled={busy}
                                                    ariaLabel="Область підрозділу для шаблону"
                                                    onChange={
                                                        handleOrgUnitScopeChange
                                                    }
                                                />
                                            </Col>
                                        )}

                                        {!isAutoFixed && (
                                            <Col
                                                xs={12}
                                                lg={
                                                    filterUnitsForRole.length >
                                                    1
                                                        ? 6
                                                        : 12
                                                }
                                            >
                                                <Form.Check
                                                    id="bulk-single-target-header"
                                                    type="switch"
                                                    className="pt-lg-3"
                                                    checked={singleTargetHeader}
                                                    onChange={(e) =>
                                                        setSingleTargetHeader(
                                                            e.target.checked,
                                                        )
                                                    }
                                                    disabled={busy}
                                                    label={
                                                        <span className="fw-medium small">
                                                            {
                                                                singleHeaderCheckboxLabel
                                                            }
                                                        </span>
                                                    }
                                                />
                                            </Col>
                                        )}
                                    </Row>

                                    <div className="small text-muted mt-2">
                                        {isAutoFixed ? (
                                            <>
                                                <i className="bi bi-magic text-primary me-1" />
                                                <strong>
                                                    Автоспрощення:
                                                </strong>{' '}
                                                в обраному підрозділі лише 1
                                                варіант (
                                                <strong>
                                                    {autoFixedGroup
                                                        ? autoFixedGroup.name
                                                        : autoFixedOrgUnit
                                                          ? formatOrgUnitLabel(
                                                                autoFixedOrgUnit,
                                                            )
                                                          : ''}
                                                </strong>
                                                ) — його буде зафіксовано в
                                                шапці файлу без зайвої колонки.
                                            </>
                                        ) : singleTargetHeader ? (
                                            <>
                                                <i className="bi bi-card-heading text-primary me-1" />
                                                <strong>
                                                    Зручно для розсилки:
                                                </strong>{' '}
                                                у файлі буде одна клітинка
                                                вибору вгорі (<code>B2</code>,{' '}
                                                {scopedOptionsCount} вар.), а
                                                колонки {targetColumnNoun} у
                                                таблиці не буде — заповнювач
                                                обирає її один раз на весь файл.
                                            </>
                                        ) : (
                                            <>
                                                <i className="bi bi-table text-primary me-1" />
                                                <strong>
                                                    Зведений формат:
                                                </strong>{' '}
                                                колонка {targetColumnNoun} буде
                                                в кожному рядку (
                                                {scopedOptionsCount} вар. у
                                                випадаючому списку) — зручно для
                                                різних{' '}
                                                {role === 'student'
                                                    ? 'груп'
                                                    : role === 'supervisor'
                                                      ? 'кафедр'
                                                      : 'підрозділів'}{' '}
                                                в одному файлі.
                                            </>
                                        )}
                                    </div>
                                </>
                            )}
                        </div>
                    )}

                    {/* Drag-and-drop зона для одного або кількох .xlsx / .csv файлів */}
                    <div
                        className={`bulk-dropzone rounded p-4 text-center ${isDragging ? 'bulk-dropzone-active' : ''}`}
                        onDragOver={(e) => {
                            e.preventDefault();
                            setIsDragging(true);
                        }}
                        onDragLeave={() => setIsDragging(false)}
                        onDrop={handleDrop}
                    >
                        <input
                            ref={fileInputRef}
                            type="file"
                            accept=".xlsx,.csv"
                            multiple
                            className="d-none"
                            onChange={handleFileInputChange}
                        />
                        {uploading ? (
                            <div className="py-2">
                                <Spinner
                                    animation="border"
                                    variant="primary"
                                    size="sm"
                                    className="me-2"
                                />
                                Читання та перевірка файлів…
                            </div>
                        ) : (
                            <>
                                <i className="bi bi-cloud-arrow-up fs-2 text-primary d-block mb-1" />
                                <div className="fw-medium mb-1">
                                    Перетягніть один або кілька файлів{' '}
                                    <code>.xlsx</code> / <code>.csv</code> сюди
                                </div>
                                <div className="small text-muted mb-2">
                                    Можна завантажити одразу пачку файлів (напр.,
                                    від кількох старост груп) — система зчитає
                                    привʼязку з кожного файлу й обʼєднає їх у
                                    єдиний список. Також працює вставка{' '}
                                    <kbd>Ctrl+V</kbd> у таблицю нижче.
                                </div>
                                <div className="d-flex flex-wrap justify-content-center align-items-center gap-3">
                                    <Button
                                        size="sm"
                                        variant="primary"
                                        onClick={() =>
                                            fileInputRef.current?.click()
                                        }
                                        disabled={busy}
                                    >
                                        <i className="bi bi-upload me-1" />
                                        Обрати файли з компʼютера
                                    </Button>

                                    {hasFilledRows && (
                                        <Form.Check
                                            id="bulk-append-uploads"
                                            type="checkbox"
                                            className="small text-start mb-0"
                                            checked={appendUploads}
                                            onChange={(e) =>
                                                setAppendUploads(
                                                    e.target.checked,
                                                )
                                            }
                                            disabled={busy}
                                            label={`Додати до поточного списку (зараз ${totalCount})`}
                                        />
                                    )}
                                </div>
                            </>
                        )}
                    </div>
                </Card.Body>
            </Card>

            {error && (
                <Alert
                    variant="danger"
                    dismissible
                    onClose={() => setError(null)}
                    className="py-2 small mb-0"
                >
                    {error}
                </Alert>
            )}

            {infoBanner && (
                <Alert
                    variant="info"
                    dismissible
                    onClose={() => setInfoBanner(null)}
                    className="py-2 small mb-0"
                >
                    {infoBanner}
                </Alert>
            )}

            {/* Крок 2: Інтерактивна редагована таблиця */}
            <Card
                className="border-0 shadow-sm"
                onPaste={handleTablePaste}
            >
                <Card.Header className="bg-white d-flex flex-wrap justify-content-between align-items-center gap-2 py-2">
                    <div className="d-flex flex-wrap align-items-center gap-2">
                        <span className="fw-semibold">
                            2. Редактор списку ({USER_ROLE_PLURAL_LABELS[role]})
                        </span>
                        <Badge bg="secondary">Усього: {totalCount}</Badge>
                        {validCount > 0 && (
                            <Badge bg="success">Готові: {validCount}</Badge>
                        )}
                        {invalidCount > 0 && (
                            <Badge bg="danger">
                                З помилками: {invalidCount}
                            </Badge>
                        )}
                        {unvalidatedCount > 0 && (
                            <Badge bg="warning" text="dark">
                                Не перевірено: {unvalidatedCount}
                            </Badge>
                        )}
                    </div>

                    <div className="d-flex flex-wrap gap-1">
                        <Button
                            size="sm"
                            variant="outline-primary"
                            onClick={() => addRows(1)}
                            disabled={busy}
                        >
                            <i className="bi bi-plus-lg me-1" />
                            Рядок
                        </Button>
                        <Button
                            size="sm"
                            variant="outline-secondary"
                            onClick={() => addRows(5)}
                            disabled={busy}
                        >
                            +5 рядків
                        </Button>
                        {invalidCount > 0 && (
                            <Button
                                size="sm"
                                variant="outline-danger"
                                onClick={removeInvalidRows}
                                disabled={busy}
                            >
                                Видалити помилкові
                            </Button>
                        )}
                        <Button
                            size="sm"
                            variant="outline-secondary"
                            onClick={() => {
                                setRows([createEmptyRow(1, activeRowDefaults)]);
                                setError(null);
                                setInfoBanner(null);
                            }}
                            disabled={busy}
                        >
                            Очистити
                        </Button>
                    </div>
                </Card.Header>

                {/* Панель швидкого масового призначення (якщо варіантів > 1) */}
                {catalog && !isSingleGlobalScope && (
                    <div className="bg-light border-bottom px-3 py-2 d-flex flex-wrap align-items-center gap-2">
                        <span className="small text-muted text-nowrap">
                            <i className="bi bi-lightning-charge me-1" />
                            Швидке призначення:
                        </span>
                        <SearchableTargetSelect
                            options={targetOptions}
                            optionLabels={targetOptionLabels}
                            value={quickAssignTarget}
                            placeholder={quickAssignPlaceholder}
                            allowClear
                            clearLabel={quickAssignPlaceholder}
                            disabled={busy}
                            className="w-auto flex-grow-1"
                            style={{ maxWidth: '420px', minWidth: '200px' }}
                            ariaLabel="Швидке призначення привʼязки для рядків таблиці"
                            onChange={setQuickAssignTarget}
                        />
                        {missingTargetRowCount > 0 && (
                            <Button
                                size="sm"
                                variant="outline-primary"
                                onClick={() => handleQuickAssign(true)}
                                disabled={busy || !quickAssignTarget}
                            >
                                Заповнити порожні ({missingTargetRowCount})
                            </Button>
                        )}
                        <Button
                            size="sm"
                            variant="outline-secondary"
                            onClick={() => handleQuickAssign(false)}
                            disabled={busy || !quickAssignTarget}
                        >
                            До всіх ({totalCount})
                        </Button>
                    </div>
                )}

                <div className="table-responsive">
                    <Table
                        bordered
                        size="sm"
                        className="mb-0 align-middle bulk-grid-table"
                    >
                        <thead className="table-light small">
                            <tr>
                                <th className="text-center">#</th>
                                <th>Email *</th>
                                <th>Прізвище *</th>
                                <th>Імʼя *</th>
                                <th>По батькові</th>
                                {role === 'student' && (
                                    <>
                                        <th>№ студентського *</th>
                                        <th>Група *</th>
                                    </>
                                )}
                                {role === 'supervisor' && (
                                    <>
                                        <th>Кафедра *</th>
                                        <th>Посада</th>
                                        <th>Ступінь</th>
                                        <th>Звання</th>
                                    </>
                                )}
                                {role === 'admin' && (
                                    <>
                                        <th>
                                            Підрозділ
                                            {!isSuperAdmin ? ' *' : ''}
                                        </th>
                                        <th>Посада</th>
                                    </>
                                )}
                                <th>Статус перевірки</th>
                                <th />
                            </tr>
                        </thead>
                        <tbody>
                            {rows.map((row) => (
                                <BulkInvitationRow
                                    key={row.localId}
                                    row={row}
                                    role={role}
                                    targetOptions={targetOptions}
                                    targetOptionLabels={targetOptionLabels}
                                    singleScopeDefaults={singleScopeDefaults}
                                    isSingleGlobalScope={isSingleGlobalScope}
                                    isSuperAdmin={isSuperAdmin}
                                    busy={busy}
                                    onUpdate={updateRow}
                                    onRemove={removeRow}
                                />
                            ))}
                        </tbody>
                    </Table>
                </div>

                <Card.Footer className="bg-white d-flex flex-wrap justify-content-between align-items-center gap-2 py-3">
                    <div className="small text-muted">
                        Підказка: після редагування клітинок натисніть
                        «Перевірити список», а потім надішліть запрошення.
                    </div>
                    <div className="d-flex flex-wrap gap-2">
                        <Button
                            variant="outline-primary"
                            onClick={() => void runServerPreview(role, rows)}
                            disabled={busy}
                        >
                            {validating ? (
                                <>
                                    <Spinner size="sm" className="me-2" />
                                    Перевірка…
                                </>
                            ) : (
                                <>
                                    <i className="bi bi-shield-check me-1" />
                                    Перевірити список
                                </>
                            )}
                        </Button>

                        <Button
                            variant="primary"
                            onClick={() => void handleSubmitBulk()}
                            disabled={
                                busy ||
                                (unvalidatedCount === 0 && validCount === 0)
                            }
                        >
                            {submitting ? (
                                <>
                                    <Spinner size="sm" className="me-2" />
                                    Надсилання…
                                </>
                            ) : invalidCount > 0 && validCount > 0 ? (
                                <>
                                    <i className="bi bi-send-check me-1" />
                                    Надіслати лише валідні ({validCount})
                                </>
                            ) : (
                                <>
                                    <i className="bi bi-send me-1" />
                                    Надіслати запрошення
                                    {validCount > 0 ? ` (${validCount})` : ''}
                                </>
                            )}
                        </Button>
                    </div>
                </Card.Footer>
            </Card>
        </div>
    );
}
