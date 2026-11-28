import { useCallback, useMemo, useState, type CSSProperties } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import Alert from 'react-bootstrap/Alert';
import Badge from 'react-bootstrap/Badge';
import Button from 'react-bootstrap/Button';
import ButtonGroup from 'react-bootstrap/ButtonGroup';
import Card from 'react-bootstrap/Card';
import Col from 'react-bootstrap/Col';
import Container from 'react-bootstrap/Container';
import Form from 'react-bootstrap/Form';
import Row from 'react-bootstrap/Row';
import Spinner from 'react-bootstrap/Spinner';
import Table from 'react-bootstrap/Table';
import {
    DEGREE_LEVELS,
    DEGREE_LEVEL_LABELS,
    DEGREE_LEVEL_SHORT_LABELS,
    EDUCATIONAL_PROGRAMS_KEY,
    type DegreeLevel,
    type ProgramDepartmentRef,
} from '../api/educationalPrograms';
import {
    GROUPS_KEY,
    activateGroup,
    fetchGroups,
    type GroupItem,
    type GroupProgramRef,
} from '../api/groups';
import { INVITATIONS_KEY } from '../api/invitations';
import { ORG_TREE_KEY, fetchOrgUnitsTree, type OrgUnitTreeItem } from '../api/orgUnits';
import { USERS_KEY } from '../api/users';
import SearchInput from '../components/SearchInput';
import ConfirmGroupActionModal from '../components/groups/ConfirmGroupActionModal';
import GroupFormModal from '../components/groups/GroupFormModal';
import SearchableTargetSelect, {
    type SelectOptionItem,
} from '../components/invitations/SearchableTargetSelect';
import { getSpecialtyCodeStyle } from '../components/specialties/branchColors';
import { useIsDesktop } from '../hooks/useMediaQuery';
import { useProgressiveList } from '../hooks/useProgressiveList';

type StatusFilter = 'active' | 'all' | 'inactive';

type FormModalState =
    | { mode: 'create' }
    | { mode: 'edit'; group: GroupItem }
    | null;

type ConfirmModalState = {
    action: 'deactivate' | 'delete';
    group: GroupItem;
} | null;

const VALID_STATUS_FILTERS: readonly StatusFilter[] = ['active', 'all', 'inactive'];

const DEGREE_BADGE_STYLES: Record<DegreeLevel, CSSProperties> = {
    bachelor: {
        backgroundColor: 'hsl(215, 70%, 90%)',
        color: 'hsl(215, 65%, 24%)',
        border: '1px solid hsl(215, 55%, 74%)',
    },
    master: {
        backgroundColor: 'hsl(268, 60%, 90%)',
        color: 'hsl(268, 55%, 26%)',
        border: '1px solid hsl(268, 48%, 74%)',
    },
    phd: {
        backgroundColor: 'hsl(168, 52%, 88%)',
        color: 'hsl(168, 58%, 22%)',
        border: '1px solid hsl(168, 44%, 70%)',
    },
};

function parsePositiveInt(value: string | null): number | null {
    if (!value) return null;
    const parsed = Number(value);
    return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
}

function parseStatusFilter(value: string | null): StatusFilter {
    if (value && (VALID_STATUS_FILTERS as readonly string[]).includes(value)) {
        return value as StatusFilter;
    }
    return 'active';
}

function parseDegreeFilter(value: string | null): 'ALL' | DegreeLevel {
    if (value && (DEGREE_LEVELS as readonly string[]).includes(value)) {
        return value as DegreeLevel;
    }
    return 'ALL';
}

function formatDateUk(iso: string | null): string | null {
    if (!iso) return null;
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return null;
    return date.toLocaleDateString('uk-UA', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
    });
}

export default function GroupsPage() {
    const queryClient = useQueryClient();
    const isDesktop = useIsDesktop();
    const [searchParams, setSearchParams] = useSearchParams();

    const statusFilter = parseStatusFilter(searchParams.get('status'));
    const degreeFilter = parseDegreeFilter(searchParams.get('degree'));
    const unitFilterId = parsePositiveInt(searchParams.get('unitId'));
    const departmentFilterId = parsePositiveInt(searchParams.get('departmentId'));
    const programFilterId = parsePositiveInt(searchParams.get('programId'));
    const yearFilterValue = parsePositiveInt(searchParams.get('year'));
    const searchQuery = searchParams.get('q') ?? '';

    const yearFilter = yearFilterValue !== null ? String(yearFilterValue) : 'ALL';

    const [successMessage, setSuccessMessage] = useState<string | null>(null);
    const [actionError, setActionError] = useState<string | null>(null);
    const [activatingId, setActivatingId] = useState<number | null>(null);
    const [searchResetNonce, setSearchResetNonce] = useState(0);

    const [formModal, setFormModal] = useState<FormModalState>(null);
    const [confirmModal, setConfirmModal] = useState<ConfirmModalState>(null);

    const updateSearchParams = useCallback(
        (updater: (next: URLSearchParams) => void) => {
            setSearchParams(
                (prev) => {
                    const next = new URLSearchParams(prev);
                    updater(next);
                    return next;
                },
                { replace: true },
            );
        },
        [setSearchParams],
    );

    const setStatusFilter = (nextStatus: StatusFilter) => {
        updateSearchParams((next) => {
            if (nextStatus === 'active') next.delete('status');
            else next.set('status', nextStatus);
        });
    };

    const setDegreeFilter = (nextDegree: 'ALL' | DegreeLevel) => {
        updateSearchParams((next) => {
            if (nextDegree === 'ALL') next.delete('degree');
            else next.set('degree', nextDegree);
        });
    };

    const setDepartmentFilter = (nextDepartment: string) => {
        updateSearchParams((next) => {
            if (!nextDepartment || nextDepartment === 'ALL') {
                next.delete('departmentId');
            } else {
                next.set('departmentId', nextDepartment);
            }
        });
    };

    const setProgramFilter = (nextProgram: string) => {
        updateSearchParams((next) => {
            if (!nextProgram || nextProgram === 'ALL') next.delete('programId');
            else next.set('programId', nextProgram);
        });
    };

    const setYearFilter = (nextYear: string) => {
        updateSearchParams((next) => {
            if (nextYear === 'ALL') next.delete('year');
            else next.set('year', nextYear);
        });
    };

    const setSearchQuery = useCallback(
        (nextQuery: string) => {
            updateSearchParams((next) => {
                if (!nextQuery) next.delete('q');
                else next.set('q', nextQuery);
            });
        },
        [updateSearchParams],
    );

    const clearUnitFilter = () => {
        updateSearchParams((next) => {
            next.delete('unitId');
        });
    };

    const resetAllFilters = () => {
        setSearchResetNonce((prev) => prev + 1);
        setSearchParams(new URLSearchParams(), { replace: true });
    };

    const { data, isLoading, isError, error, refetch } = useQuery({
        queryKey: [...GROUPS_KEY, true],
        queryFn: () => fetchGroups(true),
    });

    const { data: orgTreeData } = useQuery({
        queryKey: [...ORG_TREE_KEY, true],
        queryFn: () => fetchOrgUnitsTree(true),
        enabled: unitFilterId !== null,
    });

    const groups = useMemo(() => data?.groups ?? [], [data]);
    const availablePrograms = useMemo(() => data?.availablePrograms ?? [], [data]);
    const availableDepartments = useMemo(() => data?.availableDepartments ?? [], [data]);
    const actor = data?.actor;

    const groupSearchIndex = useMemo(() => {
        const map = new Map<number, string>();
        for (const g of groups) {
            map.set(
                g.id,
                [
                    g.name,
                    g.enrollmentYear !== null ? String(g.enrollmentYear) : '',
                    g.program.name,
                    g.program.specialty.code,
                    g.program.specialty.name,
                    g.program.department.name,
                    g.program.department.shortName ?? '',
                    g.program.department.parentName ?? '',
                    g.program.department.parentShortName ?? '',
                ]
                    .join(' ')
                    .toLowerCase(),
            );
        }
        return map;
    }, [groups]);

    const { scopedUnit, unitSubtreeDepartmentIds } = useMemo(() => {
        if (unitFilterId === null || !orgTreeData?.units) {
            return {
                scopedUnit: null as OrgUnitTreeItem | null,
                unitSubtreeDepartmentIds: null as Set<number> | null,
            };
        }
        const byId = new Map<number, OrgUnitTreeItem>();
        const childrenByParent = new Map<number, OrgUnitTreeItem[]>();
        for (const u of orgTreeData.units) {
            byId.set(u.id, u);
            if (u.parentId !== null) {
                const list = childrenByParent.get(u.parentId) ?? [];
                list.push(u);
                childrenByParent.set(u.parentId, list);
            }
        }
        const target = byId.get(unitFilterId) ?? null;
        if (!target) {
            return { scopedUnit: null, unitSubtreeDepartmentIds: null };
        }

        const deptIds = new Set<number>();
        const queue: OrgUnitTreeItem[] = [target];
        const visited = new Set<number>([target.id]);
        while (queue.length > 0) {
            const cur = queue.shift()!;
            if (cur.unitType === 'department') {
                deptIds.add(cur.id);
            }
            for (const child of childrenByParent.get(cur.id) ?? []) {
                if (!visited.has(child.id)) {
                    visited.add(child.id);
                    queue.push(child);
                }
            }
        }
        return { scopedUnit: target, unitSubtreeDepartmentIds: deptIds };
    }, [unitFilterId, orgTreeData]);

    const departmentOptions = useMemo(() => {
        const map = new Map<number, ProgramDepartmentRef>();
        for (const g of groups) {
            if (!unitSubtreeDepartmentIds || unitSubtreeDepartmentIds.has(g.program.department.id)) {
                map.set(g.program.department.id, g.program.department);
            }
        }
        if (departmentFilterId !== null && !map.has(departmentFilterId)) {
            const found = availableDepartments.find((d) => d.id === departmentFilterId);
            if (found) map.set(found.id, found);
        }
        return [...map.values()].sort((a, b) => {
            const pCmp = (a.parentShortName ?? a.parentName ?? '').localeCompare(
                b.parentShortName ?? b.parentName ?? '',
                'uk',
            );
            if (pCmp !== 0) return pCmp;
            return a.name.localeCompare(b.name, 'uk');
        });
    }, [groups, availableDepartments, departmentFilterId, unitSubtreeDepartmentIds]);

    const departmentSelectData = useMemo(() => {
        const options: SelectOptionItem[] = [];
        const labels = new Map<string, string>();
        for (const dept of departmentOptions) {
            const val = String(dept.id);
            const label = `${dept.parentShortName ? `[${dept.parentShortName}] ` : ''}${dept.shortName ? `${dept.shortName} — ` : ''}${dept.name}`;
            options.push({
                value: val,
                label,
                searchText: `${dept.parentShortName ?? ''} ${dept.parentName ?? ''} ${dept.shortName ?? ''} ${dept.name}`.toLowerCase(),
            });
            labels.set(val, label);
        }
        return { options, labels };
    }, [departmentOptions]);

    const programOptions = useMemo(() => {
        const map = new Map<number, GroupProgramRef>();
        for (const g of groups) {
            if (unitSubtreeDepartmentIds && !unitSubtreeDepartmentIds.has(g.program.department.id)) {
                continue;
            }
            if (departmentFilterId !== null && g.program.department.id !== departmentFilterId) {
                continue;
            }
            map.set(g.program.id, g.program);
        }
        if (programFilterId !== null && !map.has(programFilterId)) {
            const found = availablePrograms.find((p) => p.id === programFilterId);
            if (found) map.set(found.id, found);
        }
        return [...map.values()].sort((a, b) => {
            const specCmp = a.specialty.code.localeCompare(b.specialty.code, 'uk', {
                numeric: true,
                sensitivity: 'base',
            });
            if (specCmp !== 0) return specCmp;
            return a.name.localeCompare(b.name, 'uk');
        });
    }, [
        groups,
        availablePrograms,
        programFilterId,
        departmentFilterId,
        unitSubtreeDepartmentIds,
    ]);

    const programSelectData = useMemo(() => {
        const options: SelectOptionItem[] = [];
        const labels = new Map<string, string>();
        for (const prog of programOptions) {
            const val = String(prog.id);
            const label = `[${prog.specialty.code} · ${DEGREE_LEVEL_SHORT_LABELS[prog.degreeLevel]}] ${prog.name}`;
            options.push({
                value: val,
                label,
                searchText: `${prog.specialty.code} ${prog.specialty.name} ${DEGREE_LEVEL_LABELS[prog.degreeLevel]} ${prog.name} ${prog.department.shortName ?? ''} ${prog.department.name}`.toLowerCase(),
            });
            labels.set(val, label);
        }
        return { options, labels };
    }, [programOptions]);

    const yearOptions = useMemo(() => {
        const set = new Set<number>();
        for (const g of groups) {
            if (g.enrollmentYear !== null) set.add(g.enrollmentYear);
        }
        if (yearFilterValue !== null) set.add(yearFilterValue);
        return [...set].sort((a, b) => b - a);
    }, [groups, yearFilterValue]);

    const selectedDepartmentObj = useMemo(
        () =>
            departmentFilterId !== null
                ? (availableDepartments.find((d) => d.id === departmentFilterId) ??
                  groups.find((g) => g.program.department.id === departmentFilterId)?.program
                      .department ??
                  null)
                : null,
        [departmentFilterId, availableDepartments, groups],
    );

    const selectedProgramObj = useMemo(
        () =>
            programFilterId !== null
                ? (availablePrograms.find((p) => p.id === programFilterId) ??
                  groups.find((g) => g.educationalProgramId === programFilterId)?.program ??
                  null)
                : null,
        [programFilterId, availablePrograms, groups],
    );

    const contextGroups = useMemo(() => {
        const tokens = searchQuery.trim().toLowerCase().split(/\s+/).filter(Boolean);
        return groups.filter((g) => {
            if (
                unitSubtreeDepartmentIds &&
                !unitSubtreeDepartmentIds.has(g.program.department.id)
            ) {
                return false;
            }
            if (departmentFilterId !== null && g.program.department.id !== departmentFilterId) {
                return false;
            }
            if (programFilterId !== null && g.educationalProgramId !== programFilterId) {
                return false;
            }
            if (degreeFilter !== 'ALL' && g.program.degreeLevel !== degreeFilter) {
                return false;
            }
            if (yearFilterValue !== null && g.enrollmentYear !== yearFilterValue) {
                return false;
            }

            if (tokens.length > 0) {
                const haystack = groupSearchIndex.get(g.id) ?? '';
                if (!tokens.every((token) => haystack.includes(token))) return false;
            }

            return true;
        });
    }, [
        groups,
        groupSearchIndex,
        unitSubtreeDepartmentIds,
        departmentFilterId,
        programFilterId,
        degreeFilter,
        yearFilterValue,
        searchQuery,
    ]);

    const counts = useMemo(() => {
        let active = 0;
        let inactive = 0;
        for (const g of contextGroups) {
            if (g.isActive) active += 1;
            else inactive += 1;
        }
        return { total: contextGroups.length, active, inactive };
    }, [contextGroups]);

    const filteredGroups = useMemo(() => {
        return contextGroups.filter((g) => {
            if (statusFilter === 'active' && !g.isActive) return false;
            if (statusFilter === 'inactive' && g.isActive) return false;
            return true;
        });
    }, [contextGroups, statusFilter]);

    const {
        visibleItems: visibleGroups,
        hasMore: hasMoreGroups,
        remainingCount: remainingGroupsCount,
        nextBatchSize: nextGroupsBatchSize,
        loadMore: loadMoreGroups,
        sentinelRef: groupsSentinelRef,
    } = useProgressiveList(filteredGroups, { initialCount: 50, step: 50 });

    const hasActivePrograms = useMemo(
        () => availablePrograms.some((p) => p.isActive && p.department.isActive),
        [availablePrograms],
    );

    const hasActiveContextFilters =
        unitFilterId !== null ||
        departmentFilterId !== null ||
        programFilterId !== null ||
        degreeFilter !== 'ALL' ||
        yearFilterValue !== null ||
        searchQuery.trim().length > 0;

    const invalidateRelatedQueries = async () => {
        await Promise.all([
            queryClient.invalidateQueries({ queryKey: GROUPS_KEY }),
            queryClient.invalidateQueries({ queryKey: EDUCATIONAL_PROGRAMS_KEY }),
            queryClient.invalidateQueries({ queryKey: USERS_KEY }),
            queryClient.invalidateQueries({ queryKey: INVITATIONS_KEY }),
            queryClient.invalidateQueries({ queryKey: ORG_TREE_KEY }),
        ]);
    };

    const handleActionSuccess = async (message: string) => {
        setActionError(null);
        await invalidateRelatedQueries();
        setSuccessMessage(message);
    };

    const handleActivate = async (group: GroupItem) => {
        setActionError(null);
        setActivatingId(group.id);
        try {
            await activateGroup(group.id);
            await handleActionSuccess(`Групу «${group.name}» відновлено з архіву.`);
        } catch (err) {
            setActionError(
                err instanceof Error ? err.message : 'Не вдалося активувати академічну групу',
            );
        } finally {
            setActivatingId(null);
        }
    };

    const renderDegreeBadge = (level: DegreeLevel) => (
        <span className="badge fw-semibold" style={DEGREE_BADGE_STYLES[level]}>
            {DEGREE_LEVEL_SHORT_LABELS[level]}
        </span>
    );

    const renderSpecialtyBadgeLink = (g: GroupItem) => (
        <Link
            to={`/admin/specialties?q=${encodeURIComponent(g.program.specialty.code)}&status=all`}
            className="badge font-monospace specialty-code-badge specialty-code-badge-link"
            style={getSpecialtyCodeStyle(
                g.program.specialty.code,
                g.program.specialty.isActive && g.isActive,
            )}
            title={`Перейти до спеціальності ${g.program.specialty.code} — ${g.program.specialty.name}`}
        >
            {g.program.specialty.code}
        </Link>
    );

    const renderStatusBadge = (g: GroupItem) =>
        g.isActive ? (
            <Badge bg="success">Активна</Badge>
        ) : (
            <Badge bg="secondary">Архівна</Badge>
        );

    const renderStudentsCountLink = (g: GroupItem, compact = false) => {
        const activeCount = g.counts.activeStudents;
        const totalCount = g.counts.students;
        const to = `/admin/users?role=student&groupId=${g.id}`;
        const title =
            totalCount > 0
                ? `Перейти до студентів групи «${g.name}» (активних: ${activeCount}, усього: ${totalCount})`
                : `Перейти до студентів групи «${g.name}» (поки немає студентів)`;

        if (totalCount === 0 && !g.isActive) {
            return (
                <span className="small text-muted text-nowrap" title="Студентів немає">
                    {compact ? 'Студентів: 0' : '0'}
                </span>
            );
        }

        return (
            <Link
                to={to}
                className={`small entity-link text-nowrap ${
                    totalCount > 0 ? 'text-primary' : 'text-muted'
                }`}
                title={title}
            >
                {compact && 'Студентів: '}
                {totalCount > 0 ? <strong>{activeCount}</strong> : <span>0</span>}
                {totalCount > 0 && (
                    <i
                        className="bi bi-arrow-up-right ms-1"
                        style={{ fontSize: '0.65rem' }}
                        aria-hidden="true"
                    />
                )}
            </Link>
        );
    };

    const renderActions = (g: GroupItem) => {
        const isActivating = activatingId === g.id;

        return (
            <div className="d-flex flex-wrap gap-1 justify-content-lg-end">
                <Link
                    to={`/admin/users?role=student&groupId=${g.id}`}
                    className="btn btn-outline-primary btn-sm"
                    title={`Перейти до студентів групи «${g.name}»`}
                >
                    <i className="bi bi-people" />
                    <span className="d-lg-none ms-1">Студенти</span>
                </Link>

                <Button
                    size="sm"
                    variant="outline-secondary"
                    title="Редагувати групу"
                    onClick={() => setFormModal({ mode: 'edit', group: g })}
                >
                    <i className="bi bi-pencil" />
                    <span className="d-lg-none ms-1">Редагувати</span>
                </Button>

                {g.isActive ? (
                    <Button
                        size="sm"
                        variant="outline-warning"
                        title="Перевести групу в архів (випуск)"
                        onClick={() => setConfirmModal({ action: 'deactivate', group: g })}
                    >
                        <i className="bi bi-archive" />
                        <span className="d-lg-none ms-1">В архів</span>
                    </Button>
                ) : (
                    <Button
                        size="sm"
                        variant="outline-success"
                        title="Відновити з архіву"
                        disabled={isActivating}
                        onClick={() => handleActivate(g)}
                    >
                        {isActivating ? (
                            <Spinner size="sm" aria-hidden="true" />
                        ) : (
                            <i className="bi bi-arrow-counterclockwise" />
                        )}
                        <span className="d-lg-none ms-1">Активувати</span>
                    </Button>
                )}

                {g.canDelete && (
                    <Button
                        size="sm"
                        variant="outline-danger"
                        title="Видалити порожню групу"
                        onClick={() => setConfirmModal({ action: 'delete', group: g })}
                    >
                        <i className="bi bi-trash" />
                        <span className="d-lg-none ms-1">Видалити</span>
                    </Button>
                )}
            </div>
        );
    };

    if (isLoading) {
        return (
            <Container className="py-5 text-center">
                <Spinner />
            </Container>
        );
    }

    if (isError || !data || !actor) {
        return (
            <Container className="py-4">
                <Alert variant="danger" className="d-flex justify-content-between align-items-center">
                    <span>
                        {error instanceof Error
                            ? error.message
                            : 'Не вдалося завантажити академічні групи'}
                    </span>
                    <Button size="sm" variant="outline-danger" onClick={() => refetch()}>
                        Спробувати ще раз
                    </Button>
                </Alert>
            </Container>
        );
    }

    return (
        <Container className="py-4">
            <div className="d-flex flex-wrap justify-content-between align-items-start gap-3 mb-3">
                <div>
                    <h1 className="h4 mb-1">Академічні групи</h1>
                    <div className="text-muted small">
                        {actor.isSuperAdmin ? (
                            <span>
                                Режим: <Badge bg="primary">Головний адміністратор</Badge> —
                                керування академічними групами всіх освітніх програм університету
                            </span>
                        ) : (
                            <span>
                                Режим: <Badge bg="secondary">Адміністратор підрозділу</Badge> —
                                керування групами кафедр у межах вашого підрозділу
                            </span>
                        )}
                    </div>
                </div>

                <Button
                    variant="primary"
                    disabled={!hasActivePrograms}
                    onClick={() => setFormModal({ mode: 'create' })}
                    title={
                        !hasActivePrograms
                            ? 'У вашій зоні відповідальності немає активних освітніх програм'
                            : undefined
                    }
                >
                    <i className="bi bi-plus-lg me-1" />
                    Додати групу
                </Button>
            </div>

            {successMessage && (
                <Alert
                    variant="success"
                    dismissible
                    onClose={() => setSuccessMessage(null)}
                    className="py-2 small"
                >
                    {successMessage}
                </Alert>
            )}

            {actionError && (
                <Alert
                    variant="danger"
                    dismissible
                    onClose={() => setActionError(null)}
                    className="py-2 small"
                >
                    {actionError}
                </Alert>
            )}

            {(scopedUnit || selectedDepartmentObj || selectedProgramObj) && (
                <Alert
                    variant="light"
                    className="border py-2 px-3 mb-3 small d-flex flex-wrap justify-content-between align-items-center gap-2"
                >
                    <div className="d-flex flex-wrap align-items-center gap-2">
                        <span className="text-muted">Контекст фільтра:</span>

                        {scopedUnit && (
                            <span className="d-inline-flex align-items-center gap-1 bg-white border rounded px-2 py-1">
                                <i className="bi bi-diagram-3 text-primary" />
                                <Link
                                    to={`/admin/org-structure?unitId=${scopedUnit.id}${
                                        !scopedUnit.isActive ? '&includeInactive=1' : ''
                                    }`}
                                    className="entity-link fw-medium"
                                    title="Повернутися до підрозділу в оргструктурі"
                                >
                                    {scopedUnit.shortName
                                        ? `${scopedUnit.shortName} — ${scopedUnit.name}`
                                        : scopedUnit.name}
                                </Link>
                                <button
                                    type="button"
                                    className="btn-close ms-1"
                                    style={{ fontSize: '0.6rem' }}
                                    aria-label="Скинути фільтр підрозділу"
                                    onClick={clearUnitFilter}
                                />
                            </span>
                        )}

                        {selectedDepartmentObj && (
                            <span className="d-inline-flex align-items-center gap-1 bg-white border rounded px-2 py-1">
                                <i className="bi bi-building text-primary" />
                                <Link
                                    to={`/admin/org-structure?unitId=${selectedDepartmentObj.id}${
                                        !selectedDepartmentObj.isActive ? '&includeInactive=1' : ''
                                    }`}
                                    className="entity-link fw-medium"
                                    title="Відкрити кафедру в організаційній структурі"
                                >
                                    {selectedDepartmentObj.shortName
                                        ? `${selectedDepartmentObj.shortName} — ${selectedDepartmentObj.name}`
                                        : selectedDepartmentObj.name}
                                </Link>
                                <button
                                    type="button"
                                    className="btn-close ms-1"
                                    style={{ fontSize: '0.6rem' }}
                                    aria-label="Скинути фільтр кафедри"
                                    onClick={() => setDepartmentFilter('ALL')}
                                />
                            </span>
                        )}

                        {selectedProgramObj && (
                            <span className="d-inline-flex align-items-center gap-1 bg-white border rounded px-2 py-1">
                                <i className="bi bi-mortarboard text-primary" />
                                <Link
                                    to={`/admin/educational-programs?departmentId=${selectedProgramObj.department.id}&q=${encodeURIComponent(
                                        selectedProgramObj.name,
                                    )}${!selectedProgramObj.isActive ? '&status=all' : ''}`}
                                    className="entity-link fw-medium"
                                    title="Відкрити освітню програму"
                                >
                                    [{selectedProgramObj.specialty.code} ·{' '}
                                    {DEGREE_LEVEL_SHORT_LABELS[selectedProgramObj.degreeLevel]}]{' '}
                                    {selectedProgramObj.name}
                                </Link>
                                <button
                                    type="button"
                                    className="btn-close ms-1"
                                    style={{ fontSize: '0.6rem' }}
                                    aria-label="Скинути фільтр освітньої програми"
                                    onClick={() => setProgramFilter('ALL')}
                                />
                            </span>
                        )}
                    </div>

                    <Button
                        size="sm"
                        variant="outline-secondary"
                        className="py-0 px-2"
                        onClick={resetAllFilters}
                    >
                        Скинути все
                    </Button>
                </Alert>
            )}

            <Card className="shadow-sm border-0">
                <Card.Body className="border-bottom">
                    <Row className="g-2 align-items-center">
                        <Col xs={12} lg={4}>
                            <ButtonGroup size="sm" className="w-100 flex-wrap">
                                <Button
                                    variant={statusFilter === 'active' ? 'primary' : 'outline-secondary'}
                                    onClick={() => setStatusFilter('active')}
                                >
                                    Активні ({counts.active})
                                </Button>
                                <Button
                                    variant={statusFilter === 'all' ? 'primary' : 'outline-secondary'}
                                    onClick={() => setStatusFilter('all')}
                                >
                                    Усі ({counts.total})
                                </Button>
                                <Button
                                    variant={
                                        statusFilter === 'inactive' ? 'primary' : 'outline-secondary'
                                    }
                                    onClick={() => setStatusFilter('inactive')}
                                >
                                    Архівні ({counts.inactive})
                                </Button>
                            </ButtonGroup>
                        </Col>

                        <Col xs={6} md={3} lg={2}>
                            <Form.Select
                                size="sm"
                                aria-label="Фільтр за рівнем освіти"
                                value={degreeFilter}
                                onChange={(e) =>
                                    setDegreeFilter(e.target.value as 'ALL' | DegreeLevel)
                                }
                            >
                                <option value="ALL">Усі рівні</option>
                                {DEGREE_LEVELS.map((level) => (
                                    <option key={level} value={level}>
                                        {DEGREE_LEVEL_LABELS[level]}
                                    </option>
                                ))}
                            </Form.Select>
                        </Col>

                        <Col xs={6} md={3} lg={2}>
                            <Form.Select
                                size="sm"
                                aria-label="Фільтр за роком вступу"
                                value={yearFilter}
                                onChange={(e) => setYearFilter(e.target.value)}
                            >
                                <option value="ALL">Усі роки</option>
                                {yearOptions.map((y) => (
                                    <option key={y} value={String(y)}>
                                        {y} р. вступу
                                    </option>
                                ))}
                            </Form.Select>
                        </Col>

                        <Col xs={12} md={6} lg={4}>
                            <SearchInput
                                key={searchResetNonce}
                                size="sm"
                                value={searchQuery}
                                onCommit={setSearchQuery}
                                delayMs={260}
                                placeholder="Пошук за шифром, ОП, кафедрою…"
                                ariaLabel="Пошук академічних груп"
                            />
                        </Col>

                        {(departmentOptions.length > 1 || departmentFilterId !== null) && (
                            <Col xs={12} md={6}>
                                <SearchableTargetSelect
                                    options={departmentSelectData.options}
                                    optionLabels={departmentSelectData.labels}
                                    value={
                                        departmentFilterId !== null
                                            ? String(departmentFilterId)
                                            : ''
                                    }
                                    placeholder={`Усі кафедри (${departmentOptions.length})`}
                                    allowClear
                                    clearLabel={`Усі кафедри (${departmentOptions.length})`}
                                    ariaLabel="Фільтр за кафедрою"
                                    onChange={(val) => setDepartmentFilter(val || 'ALL')}
                                />
                            </Col>
                        )}

                        {(programOptions.length > 1 || programFilterId !== null) && (
                            <Col xs={12} md={6}>
                                <SearchableTargetSelect
                                    options={programSelectData.options}
                                    optionLabels={programSelectData.labels}
                                    value={
                                        programFilterId !== null
                                            ? String(programFilterId)
                                            : ''
                                    }
                                    placeholder={`Усі освітні програми (${programOptions.length})`}
                                    allowClear
                                    clearLabel={`Усі освітні програми (${programOptions.length})`}
                                    ariaLabel="Фільтр за освітньою програмою"
                                    onChange={(val) => setProgramFilter(val || 'ALL')}
                                />
                            </Col>
                        )}
                    </Row>
                </Card.Body>

                {filteredGroups.length === 0 ? (
                    <Card.Body className="text-center text-muted py-5">
                        <i className="bi bi-people fs-1 d-block mb-2 opacity-50" />
                        {groups.length === 0 ? (
                            <div>
                                У вашій зоні відповідальності поки немає академічних груп.
                                Натисніть <strong>«Додати групу»</strong>, щоб створити першу.
                            </div>
                        ) : (
                            <div className="d-flex flex-column align-items-center gap-2">
                                <span>
                                    {statusFilter === 'active' && counts.inactive > 0
                                        ? 'Активних груп за обраними фільтрами немає.'
                                        : 'За обраними фільтрами академічних груп не знайдено.'}
                                </span>
                                <div className="d-flex flex-wrap gap-2 justify-content-center">
                                    {statusFilter === 'active' && counts.inactive > 0 && (
                                        <Button
                                            size="sm"
                                            variant="outline-primary"
                                            onClick={() => setStatusFilter('all')}
                                        >
                                            Показати архівні ({counts.inactive})
                                        </Button>
                                    )}
                                    {hasActiveContextFilters && (
                                        <Button
                                            size="sm"
                                            variant="outline-secondary"
                                            onClick={resetAllFilters}
                                        >
                                            Скинути фільтри
                                        </Button>
                                    )}
                                </div>
                            </div>
                        )}
                    </Card.Body>
                ) : (
                    <div>
                        {isDesktop ? (
                            /* Десктопна таблиця */
                            <div className="table-responsive">
                                <Table hover className="mb-0 align-middle">
                                    <thead className="table-light">
                                        <tr>
                                            <th style={{ width: '135px' }}>Група</th>
                                            <th>Освітня програма</th>
                                            <th style={{ width: '115px' }}>Рівень</th>
                                            <th style={{ width: '210px' }}>Кафедра</th>
                                            <th style={{ width: '115px' }}>Статус</th>
                                            <th style={{ width: '95px' }} className="text-center">
                                                Студенти
                                            </th>
                                            <th style={{ width: '185px' }} className="text-end">
                                                Дії
                                            </th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {visibleGroups.map((g) => {
                                            const deactivatedDate = formatDateUk(g.deactivatedAt);
                                            return (
                                                <tr
                                                    key={g.id}
                                                    className={g.isActive ? undefined : 'table-light'}
                                                >
                                                    <td>
                                                        <div
                                                            className={`fw-semibold font-monospace ${
                                                                g.isActive ? 'text-dark' : 'text-muted'
                                                            }`}
                                                        >
                                                            {g.name}
                                                        </div>
                                                        {g.enrollmentYear !== null && (
                                                            <div className="small text-muted">
                                                                {g.enrollmentYear} р. вступу
                                                            </div>
                                                        )}
                                                    </td>
                                                    <td>
                                                        <div className="d-flex align-items-start gap-2">
                                                            <div className="flex-shrink-0 pt-1">
                                                                {renderSpecialtyBadgeLink(g)}
                                                            </div>
                                                            <div>
                                                                <div className="specialty-name">
                                                                    <Link
                                                                        to={`/admin/educational-programs?departmentId=${g.program.department.id}&q=${encodeURIComponent(
                                                                            g.program.name,
                                                                        )}${
                                                                            !g.program.isActive
                                                                                ? '&status=all'
                                                                                : ''
                                                                        }`}
                                                                        className={`entity-link ${
                                                                            g.isActive
                                                                                ? 'fw-medium'
                                                                                : 'text-muted'
                                                                        }`}
                                                                        title="Відкрити освітню програму"
                                                                    >
                                                                        {g.program.name}
                                                                    </Link>
                                                                </div>
                                                                <div className="small text-muted">
                                                                    {g.program.specialty.name}
                                                                    {!g.program.isActive && (
                                                                        <span className="ms-1 text-warning-emphasis">
                                                                            (ОП неактивна)
                                                                        </span>
                                                                    )}
                                                                </div>
                                                                {!g.isActive && deactivatedDate && (
                                                                    <div className="small text-muted">
                                                                        В архіві з {deactivatedDate}
                                                                    </div>
                                                                )}
                                                            </div>
                                                        </div>
                                                    </td>
                                                    <td>{renderDegreeBadge(g.program.degreeLevel)}</td>
                                                    <td>
                                                        <div className="small fw-medium specialty-name">
                                                            <Link
                                                                to={`/admin/org-structure?unitId=${g.program.department.id}${
                                                                    !g.program.department.isActive
                                                                        ? '&includeInactive=1'
                                                                        : ''
                                                                }`}
                                                                className="entity-link"
                                                                title="Відкрити кафедру в організаційній структурі"
                                                            >
                                                                {g.program.department.shortName ??
                                                                    g.program.department.name}
                                                            </Link>
                                                        </div>
                                                        <div className="small text-muted specialty-name">
                                                            {g.program.department.parentShortName
                                                                ? `${g.program.department.parentShortName} · `
                                                                : ''}
                                                            {g.program.department.shortName
                                                                ? g.program.department.name
                                                                : (g.program.department.parentName ??
                                                                  '')}
                                                        </div>
                                                    </td>
                                                    <td>{renderStatusBadge(g)}</td>
                                                    <td className="text-center">
                                                        {renderStudentsCountLink(g, false)}
                                                    </td>
                                                    <td className="text-end">{renderActions(g)}</td>
                                                </tr>
                                            );
                                        })}
                                    </tbody>
                                </Table>
                            </div>
                        ) : (
                            /* Мобільний / планшетний список карток */
                            <div>
                                {visibleGroups.map((g) => {
                                    const deactivatedDate = formatDateUk(g.deactivatedAt);
                                    return (
                                        <div
                                            key={g.id}
                                            className={`p-3 border-bottom ${g.isActive ? '' : 'bg-light'}`}
                                        >
                                            <div className="d-flex justify-content-between align-items-start gap-2 mb-1">
                                                <div className="d-flex align-items-center gap-2 flex-wrap">
                                                    <span
                                                        className={`fw-semibold font-monospace fs-6 ${
                                                            g.isActive ? 'text-dark' : 'text-muted'
                                                        }`}
                                                    >
                                                        {g.name}
                                                    </span>
                                                    {renderDegreeBadge(g.program.degreeLevel)}
                                                    {renderStatusBadge(g)}
                                                </div>
                                                {renderStudentsCountLink(g, true)}
                                            </div>

                                            {g.enrollmentYear !== null && (
                                                <div className="small text-muted mb-1">
                                                    {g.enrollmentYear} р. вступу
                                                    {!g.isActive && deactivatedDate
                                                        ? ` · В архіві з ${deactivatedDate}`
                                                        : ''}
                                                </div>
                                            )}

                                            <div className="d-flex align-items-start gap-2 mt-1">
                                                <div className="flex-shrink-0">
                                                    {renderSpecialtyBadgeLink(g)}
                                                </div>
                                                <div className="specialty-name small">
                                                    <Link
                                                        to={`/admin/educational-programs?departmentId=${g.program.department.id}&q=${encodeURIComponent(
                                                            g.program.name,
                                                        )}${!g.program.isActive ? '&status=all' : ''}`}
                                                        className="entity-link fw-medium"
                                                    >
                                                        {g.program.name}
                                                    </Link>
                                                </div>
                                            </div>

                                            <div className="small text-muted mt-1">
                                                <i className="bi bi-building me-1" />
                                                {g.program.department.parentShortName
                                                    ? `${g.program.department.parentShortName} → `
                                                    : ''}
                                                <Link
                                                    to={`/admin/org-structure?unitId=${g.program.department.id}${
                                                        !g.program.department.isActive
                                                            ? '&includeInactive=1'
                                                            : ''
                                                    }`}
                                                    className="entity-link"
                                                >
                                                    {g.program.department.shortName
                                                        ? `${g.program.department.shortName} (${g.program.department.name})`
                                                        : g.program.department.name}
                                                </Link>
                                            </div>

                                            <div className="mt-2 pt-2 border-top">
                                                {renderActions(g)}
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        )}
                    </div>
                )}

                <Card.Footer className="bg-white text-muted small">
                    <div ref={groupsSentinelRef} />
                    <div className="d-flex justify-content-between align-items-center flex-wrap gap-2">
                        <span>
                            Показано: <strong>{visibleGroups.length}</strong> із{' '}
                            <strong>{filteredGroups.length}</strong>
                            {filteredGroups.length !== groups.length && (
                                <> (усього: {groups.length})</>
                            )}
                        </span>
                        {hasMoreGroups ? (
                            <Button
                                size="sm"
                                variant="outline-secondary"
                                onClick={loadMoreGroups}
                            >
                                Показати ще {nextGroupsBatchSize} (залишилось{' '}
                                {remainingGroupsCount})
                            </Button>
                        ) : (
                            <span>Студенти — кількість активних студентів у групі</span>
                        )}
                    </div>
                </Card.Footer>
            </Card>

            {formModal && (
                <GroupFormModal
                    key={
                        formModal.mode === 'edit'
                            ? `edit-${formModal.group.id}`
                            : `create-${departmentFilterId ?? 'any'}-${programFilterId ?? 'any'}`
                    }
                    show
                    mode={formModal.mode}
                    editingGroup={formModal.mode === 'edit' ? formModal.group : null}
                    availablePrograms={availablePrograms}
                    availableDepartments={availableDepartments}
                    defaultDepartmentId={departmentFilterId}
                    defaultProgramId={programFilterId}
                    onHide={() => setFormModal(null)}
                    onSaved={handleActionSuccess}
                />
            )}

            {confirmModal && (
                <ConfirmGroupActionModal
                    key={`${confirmModal.action}-${confirmModal.group.id}`}
                    show
                    action={confirmModal.action}
                    group={confirmModal.group}
                    onHide={() => setConfirmModal(null)}
                    onCompleted={handleActionSuccess}
                />
            )}
        </Container>
    );
}
