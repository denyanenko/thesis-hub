import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import Alert from 'react-bootstrap/Alert';
import Badge from 'react-bootstrap/Badge';
import Button from 'react-bootstrap/Button';
import Card from 'react-bootstrap/Card';
import Form from 'react-bootstrap/Form';
import Table from 'react-bootstrap/Table';
import type {
    CampaignGroupItem,
    CampaignSupervisorItem,
    CampaignWorkspaceResponse,
} from '../../api/campaigns';
import { useProgressiveList } from '../../hooks/useProgressiveList';
import SearchInput from '../SearchInput';
import { formatFullName } from './campaignLabels';

type SupervisorFilter = 'all' | 'participating' | 'external';

export interface AdminSupervisorsTabProps {
    campaign: CampaignWorkspaceResponse['campaign'];
    supervisors: CampaignSupervisorItem[];
    isDesktop: boolean;
    busyKey: string | null;
    onInviteExternal: () => void;
    onToggleParticipating: (sup: CampaignSupervisorItem) => void;
    onConfigure: (sup: CampaignSupervisorItem) => void;
    onResetOverride: (sup: CampaignSupervisorItem) => void;
}

export function AdminSupervisorsTab({
    campaign,
    supervisors,
    isDesktop,
    busyKey,
    onInviteExternal,
    onToggleParticipating,
    onConfigure,
    onResetOverride,
}: AdminSupervisorsTabProps) {
    const [supervisorQuery, setSupervisorQuery] = useState('');
    const [supervisorFilter, setSupervisorFilter] =
        useState<SupervisorFilter>('all');

    const { stats } = campaign;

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
        visibleItems: visibleSupervisors,
        hasMore: hasMoreSupervisors,
        remainingCount: remainingSupervisorsCount,
        nextBatchSize: nextSupervisorsBatchSize,
        loadMore: loadMoreSupervisors,
        sentinelRef: supervisorsSentinelRef,
    } = useProgressiveList(filteredSupervisors);

    return (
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
                            Беруть участь ({stats.participatingSupervisorsCount})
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
                        onClick={onInviteExternal}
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
                                            {sup.accountStatus !== 'active' && (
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
                                                checked={sup.isParticipating}
                                                disabled={busyKey !== null}
                                                onChange={() =>
                                                    onToggleParticipating(sup)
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
                                        {sup.overrideMaxStudents !== null && (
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
                                                        onConfigure(sup)
                                                    }
                                                    disabled={busyKey !== null}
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
                                                            onResetOverride(sup)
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
                                            onClick={() => onConfigure(sup)}
                                        >
                                            Налаштувати
                                        </Button>
                                        {sup.hasOverride && (
                                            <Button
                                                size="sm"
                                                variant="outline-secondary"
                                                onClick={() =>
                                                    onResetOverride(sup)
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
                <div ref={supervisorsSentinelRef} className="text-center pt-3">
                    <Button
                        size="sm"
                        variant="outline-secondary"
                        onClick={loadMoreSupervisors}
                    >
                        Показати ще {nextSupervisorsBatchSize} (залишилось{' '}
                        {remainingSupervisorsCount})
                    </Button>
                </div>
            )}
        </div>
    );
}

export interface AdminGroupsTabProps {
    canManage: boolean;
    groups: CampaignGroupItem[];
    isDesktop: boolean;
    busyKey: string | null;
    onAttachGroups: () => void;
    onDetachGroup: (group: CampaignGroupItem) => void;
}

export function AdminGroupsTab({
    canManage,
    groups,
    isDesktop,
    busyKey,
    onAttachGroups,
    onDetachGroup,
}: AdminGroupsTabProps) {
    return (
        <div>
            <div className="d-flex flex-wrap align-items-center justify-content-between gap-2 mb-3">
                <p className="text-muted small mb-0">
                    Кожен студент підключеної групи автоматично отримує доступ
                    до кампанії — зокрема ті, хто ще не активував запрошення.
                </p>
                {canManage && (
                    <Button size="sm" variant="primary" onClick={onAttachGroups}>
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
                                {canManage && <th className="text-end">Дії</th>}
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
                                    {canManage && (
                                        <td className="text-end">
                                            <Button
                                                size="sm"
                                                variant="outline-danger"
                                                disabled={busyKey !== null}
                                                onClick={() => onDetachGroup(g)}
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
                                    Студентів:{' '}
                                    <strong>{g.studentsTotal}</strong> (акт.{' '}
                                    {g.activeStudentsCount}, очік.{' '}
                                    {g.pendingStudentsCount}) · Призначено:{' '}
                                    <strong>{g.assignedCount}</strong>
                                </div>
                                {canManage && (
                                    <Button
                                        size="sm"
                                        variant="outline-danger"
                                        onClick={() => onDetachGroup(g)}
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
    );
}
