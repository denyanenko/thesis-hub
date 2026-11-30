import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
    keepPreviousData,
    useInfiniteQuery,
    useQuery,
    useQueryClient,
} from '@tanstack/react-query';
import Alert from 'react-bootstrap/Alert';
import Badge from 'react-bootstrap/Badge';
import Breadcrumb from 'react-bootstrap/Breadcrumb';
import Button from 'react-bootstrap/Button';
import ButtonGroup from 'react-bootstrap/ButtonGroup';
import Card from 'react-bootstrap/Card';
import Col from 'react-bootstrap/Col';
import Container from 'react-bootstrap/Container';
import Form from 'react-bootstrap/Form';
import OverlayTrigger from 'react-bootstrap/OverlayTrigger';
import Row from 'react-bootstrap/Row';
import Spinner from 'react-bootstrap/Spinner';
import Table from 'react-bootstrap/Table';
import Tooltip from 'react-bootstrap/Tooltip';
import type { UserRole } from '../api/auth';
import { DEGREE_LEVEL_SHORT_LABELS } from '../api/educationalPrograms';
import { GROUPS_KEY } from '../api/groups';
import { INVITATIONS_KEY } from '../api/invitations';
import { ORG_TREE_KEY, ORG_UNIT_TYPE_LABELS } from '../api/orgUnits';
import {
    fetchUsers,
    fetchUsersCatalog,
    formatUserFullName,
    USER_ROLE_BADGE_BG,
    USER_ROLE_LABELS,
    USER_STATUS_BADGE_BG,
    USER_STATUS_LABELS,
    USERS_CATALOG_KEY,
    USERS_KEY,
    type UserAccountStatus,
    type UserListItem,
} from '../api/users';
import SearchInput from '../components/SearchInput';
import SearchableTargetSelect, {
    type SelectOptionItem,
} from '../components/invitations/SearchableTargetSelect';
import ConfirmDeleteUserModal from '../components/users/ConfirmDeleteUserModal';
import ConfirmUserStatusModal from '../components/users/ConfirmUserStatusModal';
import EditUserModal from '../components/users/EditUserModal';
import { useIsDesktop } from '../hooks/useMediaQuery';

const BATCH_SIZE = 40;

function parsePositiveInt(raw: string | null): number | undefined {
    if (!raw) return undefined;
    const num = Number(raw);
    return Number.isInteger(num) && num > 0 ? num : undefined;
}

function parseRole(raw: string | null): UserRole | undefined {
    if (raw === 'student' || raw === 'supervisor' || raw === 'admin') {
        return raw;
    }
    return undefined;
}

function parseStatus(raw: string | null): UserAccountStatus | undefined {
    if (
        raw === 'active' ||
        raw === 'pending_activation' ||
        raw === 'deactivated'
    ) {
        return raw;
    }
    return undefined;
}

export default function UsersPage() {
    const queryClient = useQueryClient();
    const isDesktop = useIsDesktop();
    const [searchParams, setSearchParams] = useSearchParams();

    const roleFilter = parseRole(searchParams.get('role'));
    const statusFilter = parseStatus(searchParams.get('status'));
    const unitId = parsePositiveInt(searchParams.get('unitId'));
    const programId = parsePositiveInt(searchParams.get('programId'));
    const groupId = parsePositiveInt(searchParams.get('groupId'));
    const urlQuery = searchParams.get('q') ?? '';

    const [editingUser, setEditingUser] = useState<UserListItem | null>(null);
    const [statusModal, setStatusModal] = useState<{
        action: 'deactivate' | 'activate';
        user: UserListItem;
    } | null>(null);
    const [deletingUser, setDeletingUser] = useState<UserListItem | null>(null);
    const [successMessage, setSuccessMessage] = useState<string | null>(null);
    const [searchResetNonce, setSearchResetNonce] = useState(0);

    const sentinelRef = useRef<HTMLDivElement | null>(null);

    const updateParams = useCallback(
        (patch: Record<string, string | number | undefined | null>) => {
            setSearchParams(
                (prev) => {
                    const next = new URLSearchParams(prev);
                    next.delete('page');
                    next.delete('pageSize');
                    for (const [key, val] of Object.entries(patch)) {
                        if (val === undefined || val === null || val === '') {
                            next.delete(key);
                        } else {
                            next.set(key, String(val));
                        }
                    }
                    return next;
                },
                { replace: true },
            );
        },
        [setSearchParams],
    );

    const handleSearchCommit = useCallback(
        (nextQuery: string) => {
            updateParams({ q: nextQuery || undefined });
        },
        [updateParams],
    );

    const filterParams = useMemo(
        () => ({
            role: roleFilter,
            status: statusFilter,
            unitId,
            programId,
            groupId,
            q: urlQuery || undefined,
        }),
        [roleFilter, statusFilter, unitId, programId, groupId, urlQuery],
    );

    const {
        data,
        isLoading,
        isFetching,
        isFetchingNextPage,
        isPlaceholderData,
        hasNextPage,
        fetchNextPage,
        error,
    } = useInfiniteQuery({
        queryKey: [...USERS_KEY, filterParams],
        initialPageParam: 1,
        queryFn: ({ pageParam }) =>
            fetchUsers({
                ...filterParams,
                page: pageParam,
                pageSize: BATCH_SIZE,
            }),
        getNextPageParam: (lastPage) =>
            lastPage.page < lastPage.totalPages ? lastPage.page + 1 : undefined,
        placeholderData: keepPreviousData,
    });

    const isRefetchingList = isFetching && !isLoading && !isFetchingNextPage;

    const { data: catalog } = useQuery({
        queryKey: USERS_CATALOG_KEY,
        queryFn: fetchUsersCatalog,
        staleTime: 60_000,
    });

    // Автоматичне підвантаження наступної порції при прокручуванні до низу списку
    useEffect(() => {
        const sentinel = sentinelRef.current;
        if (
            !sentinel ||
            !hasNextPage ||
            isFetchingNextPage ||
            isPlaceholderData
        ) {
            return;
        }

        const observer = new IntersectionObserver(
            (entries) => {
                if (entries[0]?.isIntersecting) {
                    void fetchNextPage();
                }
            },
            { rootMargin: '320px 0px' },
        );

        observer.observe(sentinel);
        return () => observer.disconnect();
    }, [hasNextPage, isFetchingNextPage, isPlaceholderData, fetchNextPage]);

    // Обчислюємо підмножину підрозділів під обраним unitId для звуження фільтрів ОП і груп
    const selectedUnitSubtreeIds = useMemo(() => {
        if (unitId === undefined || !catalog) return null;
        const childrenByParent = new Map<number, number[]>();
        for (const u of catalog.orgUnits) {
            if (u.parentId !== null) {
                const list = childrenByParent.get(u.parentId) ?? [];
                list.push(u.id);
                childrenByParent.set(u.parentId, list);
            }
        }
        const ids = new Set<number>([unitId]);
        const queue: number[] = [unitId];
        while (queue.length > 0) {
            const cur = queue.shift()!;
            for (const childId of childrenByParent.get(cur) ?? []) {
                if (!ids.has(childId)) {
                    ids.add(childId);
                    queue.push(childId);
                }
            }
        }
        return ids;
    }, [unitId, catalog]);

    const unitSelectData = useMemo(() => {
        const options: SelectOptionItem[] = [];
        const labels = new Map<string, string>();
        for (const u of catalog?.orgUnits ?? []) {
            const parentPrefix = u.parentShortName
                ? `${u.parentShortName} → `
                : '';
            const label = `${ORG_UNIT_TYPE_LABELS[u.unitType]}: ${parentPrefix}${u.shortName ? `${u.shortName} — ` : ''}${u.name}${u.isActive ? '' : ' [неакт.]'}`;
            const val = String(u.id);
            options.push({
                value: val,
                label,
                searchText: `${ORG_UNIT_TYPE_LABELS[u.unitType]} ${u.name} ${u.shortName ?? ''} ${u.parentName ?? ''} ${u.parentShortName ?? ''}`.toLowerCase(),
            });
            labels.set(val, u.shortName ?? u.name);
        }
        return { options, labels };
    }, [catalog]);

    const programSelectData = useMemo(() => {
        const options: SelectOptionItem[] = [];
        const labels = new Map<string, string>();
        for (const p of catalog?.programs ?? []) {
            if (
                selectedUnitSubtreeIds &&
                !selectedUnitSubtreeIds.has(p.departmentId) &&
                p.id !== programId
            ) {
                continue;
            }
            const deptLabel = p.departmentShortName ?? p.departmentName;
            const label = `[${p.specialtyCode} · ${DEGREE_LEVEL_SHORT_LABELS[p.degreeLevel]}] ${p.name} (${deptLabel})${p.isActive ? '' : ' [неакт.]'}`;
            const val = String(p.id);
            options.push({
                value: val,
                label,
                searchText: `${p.specialtyCode} ${p.specialtyName} ${p.name} ${p.departmentName} ${p.departmentShortName ?? ''}`.toLowerCase(),
            });
            labels.set(val, `${p.specialtyCode} · ${p.name}`);
        }
        return { options, labels };
    }, [catalog, selectedUnitSubtreeIds, programId]);

    const groupSelectData = useMemo(() => {
        const options: SelectOptionItem[] = [];
        const labels = new Map<string, string>();
        for (const g of catalog?.groups ?? []) {
            if (
                selectedUnitSubtreeIds &&
                !selectedUnitSubtreeIds.has(g.departmentId) &&
                g.id !== groupId
            ) {
                continue;
            }
            if (
                programId !== undefined &&
                g.programId !== programId &&
                g.id !== groupId
            ) {
                continue;
            }
            const deptLabel = g.departmentShortName ?? g.departmentName;
            const label = `${g.name} — ${deptLabel} (${g.specialtyCode} · ${DEGREE_LEVEL_SHORT_LABELS[g.degreeLevel]})${g.isActive ? '' : ' [архів]'}`;
            const val = String(g.id);
            options.push({
                value: val,
                label,
                searchText: `${g.name} ${g.programName} ${g.specialtyCode} ${g.departmentName} ${g.departmentShortName ?? ''} ${g.enrollmentYear ?? ''}`.toLowerCase(),
            });
            labels.set(val, g.name);
        }
        return { options, labels };
    }, [catalog, selectedUnitSubtreeIds, programId, groupId]);

    const showStudentHierarchyFilters =
        roleFilter === undefined || roleFilter === 'student';

    const hasActiveFilters =
        roleFilter !== undefined ||
        statusFilter !== undefined ||
        unitId !== undefined ||
        programId !== undefined ||
        groupId !== undefined ||
        urlQuery.length > 0;

    const handleRoleTabClick = (nextRole: UserRole | undefined) => {
        if (nextRole === 'supervisor' || nextRole === 'admin') {
            // Керівники та адміни не прив’язані до ОП чи груп, але зберігаємо фільтр підрозділу
            updateParams({
                role: nextRole,
                programId: undefined,
                groupId: undefined,
            });
        } else {
            updateParams({ role: nextRole });
        }
    };

    const handleUnitFilterChange = (nextVal: string) => {
        const nextUnitId = nextVal ? Number(nextVal) : undefined;
        updateParams({
            unitId: nextUnitId,
            programId: undefined,
            groupId: undefined,
        });
    };

    const handleProgramFilterChange = (nextVal: string) => {
        const nextProgramId = nextVal ? Number(nextVal) : undefined;
        updateParams({
            programId: nextProgramId,
            groupId: undefined,
        });
    };

    const handleGroupFilterChange = (nextVal: string) => {
        const nextGroupId = nextVal ? Number(nextVal) : undefined;
        updateParams({
            groupId: nextGroupId,
        });
    };

    const resetAllFilters = () => {
        setSearchResetNonce((prev) => prev + 1);
        setSearchParams(new URLSearchParams(), { replace: true });
    };

    const handleMutationSuccess = async (message: string) => {
        setSuccessMessage(message);
        await Promise.all([
            queryClient.invalidateQueries({ queryKey: USERS_KEY }),
            queryClient.invalidateQueries({ queryKey: ORG_TREE_KEY }),
            queryClient.invalidateQueries({ queryKey: GROUPS_KEY }),
            queryClient.invalidateQueries({ queryKey: INVITATIONS_KEY }),
        ]);
    };

    const items = useMemo(() => {
        if (!data?.pages) return [];
        const seen = new Set<number>();
        const merged: UserListItem[] = [];
        for (const page of data.pages) {
            for (const item of page.items) {
                if (!seen.has(item.id)) {
                    seen.add(item.id);
                    merged.push(item);
                }
            }
        }
        return merged;
    }, [data]);

    const firstPage = data?.pages[0];
    const stats = firstPage?.stats;
    const context = firstPage?.context;
    const total = firstPage?.total ?? 0;

    const statusTotalCount = stats
        ? stats.byStatus.active +
          stats.byStatus.pending_activation +
          stats.byStatus.deactivated
        : 0;

    const renderStatusBadge = (item: UserListItem) => (
        <div className="d-flex flex-column align-items-start gap-1">
            <Badge
                bg={USER_STATUS_BADGE_BG[item.status]}
                text={item.status === 'pending_activation' ? 'dark' : undefined}
            >
                {USER_STATUS_LABELS[item.status]}
            </Badge>
            {item.status === 'pending_activation' && (
                <Link
                    to={`/admin/invitations?tab=registry&q=${encodeURIComponent(item.email)}`}
                    className="small text-decoration-none"
                    title="Перейти до запрошення цього користувача"
                >
                    До запрошень{' '}
                    <i
                        className="bi bi-arrow-up-right"
                        style={{ fontSize: '0.68rem' }}
                    />
                </Link>
            )}
        </div>
    );

    const renderBindingCell = (item: UserListItem) => {
        if (item.role === 'student' && item.student) {
            const grp = item.student.group;
            if (!grp) {
                return <span className="small text-muted">Без групи</span>;
            }
            const dept = grp.program.department;
            return (
                <div className="small">
                    <div className="d-flex flex-wrap align-items-center gap-1">
                        <button
                            type="button"
                            className="btn btn-link btn-sm p-0 fw-semibold font-monospace text-decoration-none"
                            title={`Показати всіх студентів групи ${grp.name}`}
                            onClick={() =>
                                updateParams({
                                    role: 'student',
                                    groupId: grp.id,
                                    programId: undefined,
                                    unitId: undefined,
                                })
                            }
                        >
                            {grp.name}
                        </button>
                        {!grp.isActive && (
                            <Badge bg="secondary" className="fw-normal">
                                архів
                            </Badge>
                        )}
                        <span className="text-muted">·</span>
                        <button
                            type="button"
                            className="btn btn-link btn-sm p-0 text-muted text-decoration-none text-start"
                            title={`Показати студентів ОП «${grp.program.name}»`}
                            onClick={() =>
                                updateParams({
                                    role: 'student',
                                    programId: grp.program.id,
                                    groupId: undefined,
                                })
                            }
                        >
                            {grp.program.specialtyCode} ·{' '}
                            {DEGREE_LEVEL_SHORT_LABELS[grp.program.degreeLevel]}
                        </button>
                    </div>
                    <div className="text-muted text-break">
                        {dept.parentShortName ? `${dept.parentShortName} → ` : ''}
                        <Link
                            to={`/admin/org-structure?unitId=${dept.id}${!dept.isActive ? '&includeInactive=1' : ''}`}
                            className="entity-link"
                            title="Відкрити кафедру в оргструктурі"
                        >
                            {dept.shortName ?? dept.name}
                        </Link>
                        {' · '}
                        <span>{grp.program.name}</span>
                    </div>
                </div>
            );
        }

        if (item.role === 'supervisor' && item.supervisor) {
            const dept = item.supervisor.department;
            const metaParts = [
                item.supervisor.position,
                item.supervisor.academicDegree,
                item.supervisor.academicTitle,
            ].filter(Boolean);

            return (
                <div className="small">
                    {dept ? (
                        <div className="fw-medium text-break">
                            {dept.parentShortName ? (
                                <span className="text-muted fw-normal">
                                    {dept.parentShortName} →{' '}
                                </span>
                            ) : null}
                            <Link
                                to={`/admin/org-structure?unitId=${dept.id}${!dept.isActive ? '&includeInactive=1' : ''}`}
                                className="entity-link"
                                title="Відкрити кафедру в оргструктурі"
                            >
                                {dept.shortName
                                    ? `${dept.shortName} (${dept.name})`
                                    : dept.name}
                            </Link>
                        </div>
                    ) : (
                        <div className="text-muted">Кафедру не призначено</div>
                    )}
                    {metaParts.length > 0 && (
                        <div className="text-muted text-break">
                            {metaParts.join(' · ')}
                        </div>
                    )}
                </div>
            );
        }

        if (item.role === 'admin' && item.admin) {
            return (
                <div className="small">
                    {item.admin.isSuperAdmin ? (
                        <div className="fw-medium">
                            <i className="bi bi-shield-lock-fill text-primary me-1" />
                            Увесь університет (Головний адміністратор)
                        </div>
                    ) : item.admin.orgUnit ? (
                        <div className="fw-medium text-break">
                            <span className="text-muted fw-normal">
                                {ORG_UNIT_TYPE_LABELS[item.admin.orgUnit.unitType]}:{' '}
                            </span>
                            <Link
                                to={`/admin/org-structure?unitId=${item.admin.orgUnit.id}${!item.admin.orgUnit.isActive ? '&includeInactive=1' : ''}`}
                                className="entity-link"
                                title="Відкрити підрозділ в оргструктурі"
                            >
                                {item.admin.orgUnit.shortName
                                    ? `${item.admin.orgUnit.shortName} — ${item.admin.orgUnit.name}`
                                    : item.admin.orgUnit.name}
                            </Link>
                        </div>
                    ) : (
                        <div className="text-muted">Підрозділ не вказано</div>
                    )}
                    {item.admin.position && (
                        <div className="text-muted text-break">
                            {item.admin.position}
                        </div>
                    )}
                </div>
            );
        }

        return null;
    };

    const renderActions = (item: UserListItem) => {
        if (item.isSelf) {
            return (
                <Link
                    to="/profile"
                    className="btn btn-outline-secondary btn-sm text-nowrap"
                >
                    <i className="bi bi-person-gear me-1" />
                    Профіль
                </Link>
            );
        }

        if (
            !item.canEdit &&
            !item.canDeactivate &&
            !item.canActivate &&
            !item.canDelete
        ) {
            return (
                <span
                    className="small text-muted text-nowrap"
                    title="Адміністратор вашого ж рівня підрозділу доступний лише для перегляду"
                >
                    <i className="bi bi-lock me-1" />
                    Лише перегляд
                </span>
            );
        }

        return (
            <div className="d-inline-flex flex-wrap gap-1 justify-content-end">
                {item.canEdit && (
                    <Button
                        size="sm"
                        variant="outline-primary"
                        onClick={() => setEditingUser(item)}
                        title="Редагувати дані та прив’язку"
                    >
                        <i className="bi bi-pencil me-1" />
                        Редагувати
                    </Button>
                )}
                {item.canDeactivate && (
                    <Button
                        size="sm"
                        variant="outline-warning"
                        onClick={() =>
                            setStatusModal({ action: 'deactivate', user: item })
                        }
                        title="Деактивувати обліковий запис і завершити сесії"
                    >
                        <i className="bi bi-pause-circle" />
                        <span className="d-lg-none ms-1">Деактивувати</span>
                    </Button>
                )}
                {item.canActivate && (
                    <Button
                        size="sm"
                        variant="outline-success"
                        onClick={() =>
                            setStatusModal({ action: 'activate', user: item })
                        }
                        title="Повторно активувати обліковий запис"
                    >
                        <i className="bi bi-play-circle" />
                        <span className="d-lg-none ms-1">Активувати</span>
                    </Button>
                )}
                {item.canDelete ? (
                    <Button
                        size="sm"
                        variant="outline-danger"
                        onClick={() => setDeletingUser(item)}
                        title="Видалити користувача назавжди"
                    >
                        <i className="bi bi-trash" />
                        <span className="d-lg-none ms-1">Видалити</span>
                    </Button>
                ) : !item.isActive && item.deleteBlockedReason ? (
                    <OverlayTrigger
                        placement="top"
                        overlay={
                            <Tooltip id={`delete-blocked-${item.id}`}>
                                {item.deleteBlockedReason}
                            </Tooltip>
                        }
                    >
                        <span className="d-inline-block" tabIndex={0}>
                            <Button
                                size="sm"
                                variant="outline-danger"
                                disabled
                                style={{ pointerEvents: 'none' }}
                                aria-label="Видалення недоступне"
                            >
                                <i className="bi bi-trash" />
                                <span className="d-lg-none ms-1">Видалити</span>
                            </Button>
                        </span>
                    </OverlayTrigger>
                ) : null}
            </div>
        );
    };

    return (
        <Container className="py-4">
            <div className="d-flex flex-wrap justify-content-between align-items-start gap-2 mb-3">
                <div>
                    <h1 className="h3 mb-1">Користувачі</h1>
                    <p className="text-muted small mb-0">
                        Керування студентами, науковими керівниками та адміністраторами
                        у вашій зоні відповідальності.
                    </p>
                </div>
                <div className="d-flex flex-wrap gap-2">
                    <Link
                        to="/admin/invitations"
                        className="btn btn-primary btn-sm d-inline-flex align-items-center"
                    >
                        <i className="bi bi-person-plus me-1" />
                        Запросити користувачів
                    </Link>
                </div>
            </div>

            {successMessage && (
                <Alert
                    variant="success"
                    dismissible
                    onClose={() => setSuccessMessage(null)}
                    className="py-2 small"
                >
                    <i className="bi bi-check-circle me-2" />
                    {successMessage}
                </Alert>
            )}

            {/* Контекстний банер для зручної крос-навігації */}
            {(context?.unit || context?.program || context?.group) && (
                <Card className="border-primary-subtle bg-primary-subtle bg-opacity-10 mb-3 shadow-sm">
                    <Card.Body className="py-2 px-3 d-flex flex-column gap-2">
                        {context.unit && (
                            <div className="d-flex flex-wrap justify-content-between align-items-center gap-2">
                                <div>
                                    {context.unit.ancestors.length > 0 && (
                                        <Breadcrumb className="small mb-1">
                                            {context.unit.ancestors.map((anc) => (
                                                <Breadcrumb.Item
                                                    key={anc.id}
                                                    onClick={() =>
                                                        updateParams({
                                                            unitId: anc.id,
                                                            programId: undefined,
                                                            groupId: undefined,
                                                        })
                                                    }
                                                >
                                                    {anc.shortName ?? anc.name}
                                                </Breadcrumb.Item>
                                            ))}
                                            <Breadcrumb.Item active>
                                                {context.unit.shortName ??
                                                    context.unit.name}
                                            </Breadcrumb.Item>
                                        </Breadcrumb>
                                    )}
                                    <div className="d-flex flex-wrap align-items-center gap-2">
                                        <Badge bg="primary">
                                            {ORG_UNIT_TYPE_LABELS[context.unit.unitType]}
                                        </Badge>
                                        <span className="fw-semibold">
                                            {context.unit.name}
                                        </span>
                                        {!context.unit.isActive && (
                                            <Badge bg="secondary">Неактивний</Badge>
                                        )}
                                    </div>
                                </div>
                                <div className="d-flex flex-wrap align-items-center gap-2">
                                    <Link
                                        to={`/admin/org-structure?unitId=${context.unit.id}${!context.unit.isActive ? '&includeInactive=1' : ''}`}
                                        className="btn btn-outline-primary btn-sm"
                                    >
                                        <i className="bi bi-diagram-3 me-1" />
                                        Оргструктура
                                    </Link>
                                    <Link
                                        to={`/admin/educational-programs?${context.unit.unitType === 'department' ? 'departmentId' : 'unitId'}=${context.unit.id}`}
                                        className="btn btn-outline-secondary btn-sm"
                                    >
                                        <i className="bi bi-mortarboard me-1" />
                                        ОП
                                    </Link>
                                    <Link
                                        to={`/admin/groups?${context.unit.unitType === 'department' ? 'departmentId' : 'unitId'}=${context.unit.id}`}
                                        className="btn btn-outline-secondary btn-sm"
                                    >
                                        <i className="bi bi-collection me-1" />
                                        Групи
                                    </Link>
                                    <Button
                                        size="sm"
                                        variant="outline-secondary"
                                        onClick={() =>
                                            updateParams({ unitId: undefined })
                                        }
                                        title="Зняти фільтр підрозділу"
                                    >
                                        <i className="bi bi-x-lg" />
                                    </Button>
                                </div>
                            </div>
                        )}

                        {context.program && (
                            <div className="d-flex flex-wrap justify-content-between align-items-center gap-2">
                                <div className="d-flex flex-wrap align-items-center gap-2">
                                    <Badge bg="info" text="dark">
                                        Освітня програма
                                    </Badge>
                                    <span className="fw-semibold">
                                        [{context.program.specialtyCode} ·{' '}
                                        {
                                            DEGREE_LEVEL_SHORT_LABELS[
                                                context.program.degreeLevel
                                            ]
                                        }
                                        ] {context.program.name}
                                    </span>
                                    <span className="small text-muted">
                                        (
                                        {context.program.departmentShortName ??
                                            context.program.departmentName}
                                        )
                                    </span>
                                </div>
                                <div className="d-flex flex-wrap align-items-center gap-2">
                                    <Link
                                        to={`/admin/groups?programId=${context.program.id}`}
                                        className="btn btn-outline-secondary btn-sm"
                                    >
                                        <i className="bi bi-collection me-1" />
                                        Групи ОП
                                    </Link>
                                    <Button
                                        size="sm"
                                        variant="outline-secondary"
                                        onClick={() =>
                                            updateParams({
                                                unitId: context.program?.departmentId,
                                                programId: undefined,
                                                groupId: undefined,
                                            })
                                        }
                                    >
                                        Уся кафедра
                                    </Button>
                                    <Button
                                        size="sm"
                                        variant="outline-secondary"
                                        onClick={() =>
                                            updateParams({ programId: undefined })
                                        }
                                        title="Зняти фільтр ОП"
                                    >
                                        <i className="bi bi-x-lg" />
                                    </Button>
                                </div>
                            </div>
                        )}

                        {context.group && (
                            <div className="d-flex flex-wrap justify-content-between align-items-center gap-2">
                                <div className="d-flex flex-wrap align-items-center gap-2">
                                    <Badge bg="success">Академічна група</Badge>
                                    <span className="fw-semibold font-monospace">
                                        {context.group.name}
                                    </span>
                                    {context.group.enrollmentYear !== null && (
                                        <span className="small text-muted">
                                            ({context.group.enrollmentYear} р.)
                                        </span>
                                    )}
                                    {!context.group.isActive && (
                                        <Badge bg="secondary">Архівна</Badge>
                                    )}
                                    <span className="small text-muted">
                                        · {context.group.programName} ·{' '}
                                        {context.group.departmentShortName ??
                                            context.group.departmentName}
                                    </span>
                                </div>
                                <div className="d-flex flex-wrap align-items-center gap-2">
                                    <Link
                                        to={`/admin/groups?programId=${context.group.programId}&q=${encodeURIComponent(context.group.name)}${!context.group.isActive ? '&status=all' : ''}`}
                                        className="btn btn-outline-primary btn-sm"
                                    >
                                        <i className="bi bi-collection me-1" />
                                        Відкрити групу
                                    </Link>
                                    <Button
                                        size="sm"
                                        variant="outline-secondary"
                                        onClick={() =>
                                            updateParams({
                                                programId: context.group?.programId,
                                                groupId: undefined,
                                            })
                                        }
                                    >
                                        Уся ОП
                                    </Button>
                                    <Button
                                        size="sm"
                                        variant="outline-secondary"
                                        onClick={() =>
                                            updateParams({
                                                unitId: context.group?.departmentId,
                                                programId: undefined,
                                                groupId: undefined,
                                            })
                                        }
                                    >
                                        Уся кафедра
                                    </Button>
                                    <Button
                                        size="sm"
                                        variant="outline-secondary"
                                        onClick={() =>
                                            updateParams({ groupId: undefined })
                                        }
                                        title="Зняти фільтр групи"
                                    >
                                        <i className="bi bi-x-lg" />
                                    </Button>
                                </div>
                            </div>
                        )}
                    </Card.Body>
                </Card>
            )}

            <Card className="shadow-sm border-0">
                <Card.Body className="border-bottom">
                    {/* Вкладки ролей та статусів */}
                    <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
                        <ButtonGroup size="sm" className="flex-wrap">
                            <Button
                                variant={
                                    roleFilter === undefined
                                        ? 'primary'
                                        : 'outline-secondary'
                                }
                                onClick={() => handleRoleTabClick(undefined)}
                            >
                                Усі{stats ? ` (${stats.total})` : ''}
                            </Button>
                            <Button
                                variant={
                                    roleFilter === 'student'
                                        ? 'primary'
                                        : 'outline-secondary'
                                }
                                onClick={() => handleRoleTabClick('student')}
                            >
                                Студенти
                                {stats ? ` (${stats.byRole.student})` : ''}
                            </Button>
                            <Button
                                variant={
                                    roleFilter === 'supervisor'
                                        ? 'primary'
                                        : 'outline-secondary'
                                }
                                onClick={() => handleRoleTabClick('supervisor')}
                            >
                                Керівники
                                {stats ? ` (${stats.byRole.supervisor})` : ''}
                            </Button>
                            <Button
                                variant={
                                    roleFilter === 'admin'
                                        ? 'primary'
                                        : 'outline-secondary'
                                }
                                onClick={() => handleRoleTabClick('admin')}
                            >
                                Адміністратори
                                {stats ? ` (${stats.byRole.admin})` : ''}
                            </Button>
                        </ButtonGroup>

                        <ButtonGroup size="sm" className="flex-wrap">
                            <Button
                                variant={
                                    statusFilter === undefined
                                        ? 'dark'
                                        : 'outline-secondary'
                                }
                                onClick={() =>
                                    updateParams({ status: undefined })
                                }
                            >
                                Усі статуси
                                {stats ? ` (${statusTotalCount})` : ''}
                            </Button>
                            <Button
                                variant={
                                    statusFilter === 'active'
                                        ? 'success'
                                        : 'outline-secondary'
                                }
                                onClick={() =>
                                    updateParams({ status: 'active' })
                                }
                            >
                                Активні
                                {stats ? ` (${stats.byStatus.active})` : ''}
                            </Button>
                            <Button
                                variant={
                                    statusFilter === 'pending_activation'
                                        ? 'warning'
                                        : 'outline-secondary'
                                }
                                onClick={() =>
                                    updateParams({
                                        status: 'pending_activation',
                                    })
                                }
                            >
                                Очікують
                                {stats
                                    ? ` (${stats.byStatus.pending_activation})`
                                    : ''}
                            </Button>
                            <Button
                                variant={
                                    statusFilter === 'deactivated'
                                        ? 'secondary'
                                        : 'outline-secondary'
                                }
                                onClick={() =>
                                    updateParams({ status: 'deactivated' })
                                }
                            >
                                Деактивовані
                                {stats ? ` (${stats.byStatus.deactivated})` : ''}
                            </Button>
                        </ButtonGroup>
                    </div>

                    {/* Пошук і структурні фільтри */}
                    <Row className="g-2 align-items-end">
                        <Col xs={12} md={6} xl={4}>
                            <Form.Label className="small text-muted mb-1">
                                Пошук
                            </Form.Label>
                            <SearchInput
                                key={searchResetNonce}
                                size="sm"
                                value={urlQuery}
                                onCommit={handleSearchCommit}
                                isLoading={isRefetchingList}
                                delayMs={280}
                                placeholder="ПІБ, email, № студентського, група, посада…"
                                ariaLabel="Пошук користувачів"
                            />
                        </Col>

                        <Col
                            xs={12}
                            md={6}
                            xl={showStudentHierarchyFilters ? 3 : 6}
                        >
                            <Form.Label className="small text-muted mb-1">
                                Підрозділ (із піддеревом)
                            </Form.Label>
                            <SearchableTargetSelect
                                options={unitSelectData.options}
                                optionLabels={unitSelectData.labels}
                                value={unitId !== undefined ? String(unitId) : ''}
                                placeholder="Усі підрозділи"
                                allowClear
                                clearLabel="Усі підрозділи"
                                ariaLabel="Фільтр за підрозділом"
                                onChange={handleUnitFilterChange}
                            />
                        </Col>

                        {showStudentHierarchyFilters && (
                            <>
                                <Col xs={12} md={6} xl={3}>
                                    <Form.Label className="small text-muted mb-1">
                                        Освітня програма
                                    </Form.Label>
                                    <SearchableTargetSelect
                                        options={programSelectData.options}
                                        optionLabels={programSelectData.labels}
                                        value={
                                            programId !== undefined
                                                ? String(programId)
                                                : ''
                                        }
                                        placeholder="Усі освітні програми"
                                        allowClear
                                        clearLabel="Усі освітні програми"
                                        ariaLabel="Фільтр за освітньою програмою"
                                        onChange={handleProgramFilterChange}
                                    />
                                </Col>

                                <Col xs={12} md={6} xl={2}>
                                    <Form.Label className="small text-muted mb-1">
                                        Група
                                    </Form.Label>
                                    <SearchableTargetSelect
                                        options={groupSelectData.options}
                                        optionLabels={groupSelectData.labels}
                                        value={
                                            groupId !== undefined
                                                ? String(groupId)
                                                : ''
                                        }
                                        placeholder="Усі групи"
                                        allowClear
                                        clearLabel="Усі групи"
                                        ariaLabel="Фільтр за академічною групою"
                                        onChange={handleGroupFilterChange}
                                    />
                                </Col>
                            </>
                        )}
                    </Row>

                    <div className="mt-2 d-flex flex-wrap justify-content-between align-items-center gap-2 small text-muted">
                        <div>
                            {!isLoading && !error && (
                                <span>
                                    Знайдено:{' '}
                                    <strong>{total.toLocaleString('uk-UA')}</strong>
                                    {items.length > 0 && items.length < total
                                        ? ` (завантажено ${items.length.toLocaleString('uk-UA')})`
                                        : ''}
                                </span>
                            )}
                        </div>
                        {hasActiveFilters && (
                            <Button
                                size="sm"
                                variant="link"
                                className="text-decoration-none p-0 small"
                                onClick={resetAllFilters}
                            >
                                <i className="bi bi-arrow-counterclockwise me-1" />
                                Скинути всі фільтри
                            </Button>
                        )}
                    </div>
                </Card.Body>

                {error ? (
                    <Card.Body>
                        <Alert variant="danger" className="mb-0">
                            {error instanceof Error
                                ? error.message
                                : 'Не вдалося завантажити список користувачів'}
                        </Alert>
                    </Card.Body>
                ) : isLoading ? (
                    <Card.Body className="text-center py-5">
                        <Spinner animation="border" variant="primary" />
                        <div className="small text-muted mt-2">
                            Завантаження користувачів…
                        </div>
                    </Card.Body>
                ) : items.length === 0 ? (
                    <Card.Body className="text-center text-muted py-5">
                        <i className="bi bi-people fs-1 d-block mb-2 opacity-50" />
                        <div className="mb-2">
                            За обраними фільтрами користувачів не знайдено.
                        </div>
                        {hasActiveFilters && (
                            <Button
                                size="sm"
                                variant="outline-secondary"
                                onClick={resetAllFilters}
                            >
                                Скинути фільтри
                            </Button>
                        )}
                    </Card.Body>
                ) : (
                    <div
                        style={{
                            opacity: isRefetchingList ? 0.65 : 1,
                            transition: 'opacity 150ms ease',
                        }}
                    >
                        {isDesktop ? (
                            /* Десктопна таблиця */
                            <div className="table-responsive">
                                <Table hover className="mb-0 align-middle">
                                    <thead className="table-light">
                                        <tr>
                                            <th>Користувач</th>
                                            <th style={{ width: '145px' }}>Роль</th>
                                            <th>Прив’язка та деталі</th>
                                            <th style={{ width: '155px' }}>Статус</th>
                                            <th
                                                style={{ width: '215px' }}
                                                className="text-end"
                                            >
                                                Дії
                                            </th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {items.map((item) => (
                                            <tr
                                                key={item.id}
                                                className={
                                                    item.status === 'deactivated'
                                                        ? 'table-light'
                                                        : undefined
                                                }
                                            >
                                                <td>
                                                    <div className="d-flex flex-wrap align-items-center gap-2">
                                                        <Link
                                                            to={`/users/${item.id}`}
                                                            className="entity-link fw-semibold text-break"
                                                        >
                                                            {formatUserFullName(item)}
                                                        </Link>
                                                        {item.isSelf && (
                                                            <Badge
                                                                bg="primary"
                                                                pill
                                                                className="fw-normal"
                                                            >
                                                                Це ви
                                                            </Badge>
                                                        )}
                                                    </div>
                                                    <div className="small text-muted text-break">
                                                        {item.email}
                                                        {item.student?.studentNumber && (
                                                            <>
                                                                {' · '}
                                                                <span className="font-monospace">
                                                                    {
                                                                        item.student
                                                                            .studentNumber
                                                                    }
                                                                </span>
                                                            </>
                                                        )}
                                                    </div>
                                                </td>
                                                <td>
                                                    <Badge
                                                        bg={USER_ROLE_BADGE_BG[item.role]}
                                                        text={
                                                            item.role === 'supervisor'
                                                                ? 'dark'
                                                                : undefined
                                                        }
                                                    >
                                                        {USER_ROLE_LABELS[item.role]}
                                                    </Badge>
                                                </td>
                                                <td>{renderBindingCell(item)}</td>
                                                <td>{renderStatusBadge(item)}</td>
                                                <td className="text-end">
                                                    {renderActions(item)}
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </Table>
                            </div>
                        ) : (
                            /* Мобільні картки */
                            <div>
                                {items.map((item) => (
                                    <div
                                        key={item.id}
                                        className={`p-3 border-bottom ${
                                            item.status === 'deactivated'
                                                ? 'bg-light'
                                                : ''
                                        }`}
                                    >
                                        <div className="d-flex justify-content-between align-items-start gap-2 mb-1">
                                            <div>
                                                <div className="fw-semibold text-break d-flex flex-wrap align-items-center gap-1">
                                                    <Link
                                                        to={`/users/${item.id}`}
                                                        className="entity-link"
                                                    >
                                                        {formatUserFullName(item)}
                                                    </Link>
                                                    {item.isSelf && (
                                                        <Badge
                                                            bg="primary"
                                                            pill
                                                            className="fw-normal"
                                                        >
                                                            Це ви
                                                        </Badge>
                                                    )}
                                                </div>
                                                <div className="small text-muted text-break">
                                                    {item.email}
                                                    {item.student?.studentNumber && (
                                                        <>
                                                            {' · '}
                                                            <span className="font-monospace">
                                                                {
                                                                    item.student
                                                                        .studentNumber
                                                                }
                                                            </span>
                                                        </>
                                                    )}
                                                </div>
                                            </div>
                                            <div className="d-flex flex-column align-items-end gap-1 flex-shrink-0">
                                                <Badge
                                                    bg={USER_ROLE_BADGE_BG[item.role]}
                                                    text={
                                                        item.role === 'supervisor'
                                                            ? 'dark'
                                                            : undefined
                                                    }
                                                >
                                                    {USER_ROLE_LABELS[item.role]}
                                                </Badge>
                                                <Badge
                                                    bg={
                                                        USER_STATUS_BADGE_BG[
                                                            item.status
                                                        ]
                                                    }
                                                    text={
                                                        item.status ===
                                                        'pending_activation'
                                                            ? 'dark'
                                                            : undefined
                                                    }
                                                >
                                                    {USER_STATUS_LABELS[item.status]}
                                                </Badge>
                                            </div>
                                        </div>

                                        <div className="mt-2">
                                            {renderBindingCell(item)}
                                        </div>

                                        {item.status === 'pending_activation' && (
                                            <div className="mt-1">
                                                <Link
                                                    to={`/admin/invitations?tab=registry&q=${encodeURIComponent(item.email)}`}
                                                    className="small text-decoration-none"
                                                >
                                                    Відкрити в «Запрошеннях»{' '}
                                                    <i className="bi bi-arrow-up-right" />
                                                </Link>
                                            </div>
                                        )}

                                        <div className="mt-2 pt-2 border-top d-flex justify-content-end">
                                            {renderActions(item)}
                                        </div>
                                    </div>
                                ))}
                            </div>
                        )}
                    </div>
                )}

                {/* Зона автоматичного підвантаження при гортанні вниз */}
                {items.length > 0 && (
                    <Card.Footer className="bg-white py-3">
                        <div ref={sentinelRef} />
                        <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 small text-muted">
                            <span>
                                Показано{' '}
                                <strong>{items.length.toLocaleString('uk-UA')}</strong>{' '}
                                із{' '}
                                <strong>{total.toLocaleString('uk-UA')}</strong>
                            </span>

                            <div className="d-flex align-items-center gap-2">
                                {isFetchingNextPage ? (
                                    <span className="d-inline-flex align-items-center gap-2 text-primary">
                                        <Spinner size="sm" animation="border" />
                                        Завантаження наступних користувачів…
                                    </span>
                                ) : hasNextPage ? (
                                    <Button
                                        size="sm"
                                        variant="outline-primary"
                                        onClick={() => void fetchNextPage()}
                                    >
                                        <i className="bi bi-chevron-down me-1" />
                                        Завантажити ще
                                    </Button>
                                ) : (
                                    <span>Усіх користувачів завантажено</span>
                                )}

                                {items.length > BATCH_SIZE && (
                                    <Button
                                        size="sm"
                                        variant="outline-secondary"
                                        onClick={() =>
                                            window.scrollTo({
                                                top: 0,
                                                behavior: 'smooth',
                                            })
                                        }
                                        title="Повернутися догори"
                                    >
                                        <i className="bi bi-arrow-up" />
                                    </Button>
                                )}
                            </div>
                        </div>
                    </Card.Footer>
                )}
            </Card>

            {editingUser && (
                <EditUserModal
                    key={editingUser.id}
                    show
                    user={editingUser}
                    catalog={catalog}
                    onHide={() => setEditingUser(null)}
                    onSaved={handleMutationSuccess}
                />
            )}

            {statusModal && (
                <ConfirmUserStatusModal
                    key={`${statusModal.action}-${statusModal.user.id}`}
                    show
                    action={statusModal.action}
                    user={statusModal.user}
                    onHide={() => setStatusModal(null)}
                    onCompleted={handleMutationSuccess}
                />
            )}

            {deletingUser && (
                <ConfirmDeleteUserModal
                    key={deletingUser.id}
                    show
                    user={deletingUser}
                    onHide={() => setDeletingUser(null)}
                    onDeleted={handleMutationSuccess}
                />
            )}
        </Container>
    );
}
