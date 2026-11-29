import { useMemo, useState } from 'react';
import Alert from 'react-bootstrap/Alert';
import Badge from 'react-bootstrap/Badge';
import Button from 'react-bootstrap/Button';
import Card from 'react-bootstrap/Card';
import Form from 'react-bootstrap/Form';
import Table from 'react-bootstrap/Table';
import type {
    CampaignWorkspaceResponse,
    SupervisionRequestStatus,
} from '../../api/campaigns';
import { useIsDesktop } from '../../hooks/useMediaQuery';
import { useProgressiveList } from '../../hooks/useProgressiveList';
import SearchInput from '../SearchInput';
import {
    formatDateTimeShort,
    formatFullName,
    SUPERVISION_REQUEST_STATUS_META,
} from './campaignLabels';

interface AdminCampaignRequestsSectionProps {
    workspace: CampaignWorkspaceResponse;
}

type StatusFilter = 'all' | SupervisionRequestStatus;

export default function AdminCampaignRequestsSection({
    workspace,
}: AdminCampaignRequestsSectionProps) {
    const isDesktop = useIsDesktop();
    const { requests, campaign } = workspace;
    const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
    const [searchQuery, setSearchQuery] = useState('');

    const pendingCount = useMemo(
        () => requests.filter((r) => r.status === 'pending').length,
        [requests],
    );

    const filteredRequests = useMemo(() => {
        const needle = searchQuery.trim().toLocaleLowerCase('uk');
        return requests.filter((req) => {
            if (statusFilter !== 'all' && req.status !== statusFilter) {
                return false;
            }
            if (!needle) return true;
            const hay = [
                formatFullName(req.student),
                req.student.groupName,
                req.student.studentNumber,
                formatFullName(req.supervisor),
                req.proposedTitleUk,
                req.motivationMessage,
                req.supervisorComment,
            ]
                .filter(Boolean)
                .join(' ')
                .toLocaleLowerCase('uk');
            return hay.includes(needle);
        });
    }, [requests, statusFilter, searchQuery]);

    const {
        visibleItems,
        hasMore,
        remainingCount,
        nextBatchSize,
        loadMore,
        sentinelRef,
    } = useProgressiveList(filteredRequests);

    if (requests.length === 0 && campaign.status !== 'supervisor_selection') {
        return null;
    }

    return (
        <Card className="border-0 shadow-sm mt-4">
            <Card.Header className="bg-white py-3 d-flex flex-column flex-md-row align-items-md-center justify-content-between gap-2">
                <div className="d-flex flex-wrap align-items-center gap-2">
                    <h5 className="mb-0 fw-bold fs-6">
                        <i className="bi bi-envelope-paper me-2 text-primary" />
                        Заявки студентів на керівництво
                    </h5>
                    <Badge bg="secondary" pill>
                        {requests.length}
                    </Badge>
                    {pendingCount > 0 && (
                        <Badge bg="primary" pill>
                            Очікують розгляду: {pendingCount}
                        </Badge>
                    )}
                </div>

                {requests.length > 0 && (
                    <div className="d-flex flex-column flex-sm-row gap-2">
                        <div style={{ minWidth: '220px' }}>
                            <SearchInput
                                size="sm"
                                value={searchQuery}
                                onCommit={setSearchQuery}
                                placeholder="Студент, керівник, тема…"
                                ariaLabel="Пошук заявок"
                            />
                        </div>
                        <Form.Select
                            size="sm"
                            value={statusFilter}
                            onChange={(e) =>
                                setStatusFilter(e.target.value as StatusFilter)
                            }
                            style={{ maxWidth: '220px' }}
                            aria-label="Фільтр статусу заявок"
                        >
                            <option value="all">Усі статуси ({requests.length})</option>
                            <option value="pending">
                                Очікують розгляду ({pendingCount})
                            </option>
                            <option value="accepted">Прийняті</option>
                            <option value="rejected">Відхилені</option>
                            <option value="withdrawn">Відкликані</option>
                            <option value="expired">Скасовані автоматично</option>
                        </Form.Select>
                    </div>
                )}
            </Card.Header>

            <Card.Body className={visibleItems.length > 0 && isDesktop ? 'p-0' : ''}>
                {filteredRequests.length === 0 ? (
                    <Alert variant="light" className="border mb-0 text-muted text-center py-4">
                        {requests.length === 0
                            ? 'Студенти ще не подавали заявок у цій кампанії.'
                            : 'За обраним фільтром заявок не знайдено.'}
                    </Alert>
                ) : isDesktop ? (
                    <Table hover responsive className="mb-0 align-middle">
                        <thead className="table-light">
                            <tr>
                                <th>Студент</th>
                                <th>Науковий керівник</th>
                                <th>Орієнтовна тема / коментар</th>
                                <th>Статус</th>
                                <th>Подано</th>
                            </tr>
                        </thead>
                        <tbody>
                            {visibleItems.map((req) => {
                                const meta = SUPERVISION_REQUEST_STATUS_META[req.status];
                                return (
                                    <tr key={req.id}>
                                        <td>
                                            <div className="fw-semibold">
                                                {formatFullName(req.student)}
                                            </div>
                                            <div className="small text-muted">
                                                {req.student.groupName ?? 'Без групи'} ·{' '}
                                                {req.student.studentNumber}
                                            </div>
                                        </td>
                                        <td>
                                            <div className="fw-semibold">
                                                {formatFullName(req.supervisor)}
                                            </div>
                                            {req.supervisor.departmentShortName && (
                                                <div className="small text-muted">
                                                    {req.supervisor.departmentShortName}
                                                </div>
                                            )}
                                        </td>
                                        <td style={{ maxWidth: '340px' }}>
                                            {req.proposedTitleUk ? (
                                                <div className="small fw-semibold">
                                                    {req.proposedTitleUk}
                                                </div>
                                            ) : (
                                                <div className="small text-muted fst-italic">
                                                    Тему не запропоновано
                                                </div>
                                            )}
                                            {req.supervisorComment && (
                                                <div className="small text-muted mt-1">
                                                    <i className="bi bi-chat-left-text me-1" />
                                                    {req.supervisorComment}
                                                </div>
                                            )}
                                        </td>
                                        <td>
                                            <Badge bg={meta.badgeBg}>
                                                <i className={`bi ${meta.icon} me-1`} />
                                                {meta.label}
                                            </Badge>
                                        </td>
                                        <td className="small text-muted text-nowrap">
                                            {formatDateTimeShort(req.createdAt)}
                                        </td>
                                    </tr>
                                );
                            })}
                        </tbody>
                    </Table>
                ) : (
                    <div className="d-flex flex-column gap-3">
                        {visibleItems.map((req) => {
                            const meta = SUPERVISION_REQUEST_STATUS_META[req.status];
                            return (
                                <div key={req.id} className="border rounded-3 p-3">
                                    <div className="d-flex justify-content-between align-items-start gap-2 mb-2">
                                        <div>
                                            <div className="fw-semibold">
                                                {formatFullName(req.student)}
                                            </div>
                                            <div className="small text-muted">
                                                {req.student.groupName ?? 'Без групи'}
                                            </div>
                                        </div>
                                        <Badge bg={meta.badgeBg}>{meta.label}</Badge>
                                    </div>
                                    <div className="small mb-1">
                                        <span className="text-muted">Керівник: </span>
                                        <span className="fw-semibold">
                                            {formatFullName(req.supervisor)}
                                        </span>
                                    </div>
                                    {req.proposedTitleUk && (
                                        <div className="small mb-1">
                                            <span className="text-muted">Тема: </span>
                                            {req.proposedTitleUk}
                                        </div>
                                    )}
                                    {req.supervisorComment && (
                                        <div className="small text-muted bg-light rounded-2 p-2 mt-2">
                                            <i className="bi bi-chat-left-text me-1" />
                                            {req.supervisorComment}
                                        </div>
                                    )}
                                    <div className="small text-muted mt-2">
                                        Подано: {formatDateTimeShort(req.createdAt)}
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                )}

                {hasMore && (
                    <div ref={sentinelRef} className="text-center py-3">
                        <Button
                            size="sm"
                            variant="outline-secondary"
                            onClick={loadMore}
                        >
                            Показати ще {nextBatchSize} (залишилось {remainingCount})
                        </Button>
                    </div>
                )}
            </Card.Body>
        </Card>
    );
}
