import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import Alert from 'react-bootstrap/Alert';
import Badge from 'react-bootstrap/Badge';
import Button from 'react-bootstrap/Button';
import Card from 'react-bootstrap/Card';
import Form from 'react-bootstrap/Form';
import Table from 'react-bootstrap/Table';
import type {
    CampaignParticipantItem,
    CampaignWorkspaceResponse,
} from '../../api/campaigns';
import { useProgressiveList } from '../../hooks/useProgressiveList';
import SearchInput from '../SearchInput';
import {
    formatFullName,
    getDefenseGradeScale,
    THESIS_STATUS_META,
    TOPIC_APPROVAL_STATUS_META,
} from './campaignLabels';
import type { TopicModalTarget } from './TopicDecisionModals';

type ParticipantFilter =
    | 'all'
    | 'assigned'
    | 'unassigned'
    | 'pending'
    | 'pending_topic'
    | 'approved_topic';

export interface AdminParticipantsTabProps {
    campaign: CampaignWorkspaceResponse['campaign'];
    participants: CampaignParticipantItem[];
    excludedStudents: CampaignWorkspaceResponse['excludedStudents'];
    topicStats: { pending: number; approved: number };
    isDesktop: boolean;
    busyKey: string | null;
    onAddStudent: () => void;
    onReviewTopic: (target: TopicModalTarget) => void;
    onEditTopic: (target: TopicModalTarget) => void;
    onOpenThesis: (participant: CampaignParticipantItem) => void;
    onRemoveThesis: (participant: CampaignParticipantItem) => void;
    onRemoveStudentOverride: (studentUserId: number) => void;
    onExcludeStudent: (participant: CampaignParticipantItem) => void;
}

function participantToTopicTarget(
    p: CampaignParticipantItem,
): TopicModalTarget | null {
    if (!p.thesis) return null;
    return {
        thesisId: p.thesis.id,
        studentFullName: formatFullName(p),
        groupName: p.groupName,
        titleUk: p.thesis.titleUk,
        titleEn: p.thesis.titleEn,
        proposedTitleUk: p.thesis.proposedTitleUk,
        proposedTitleEn: p.thesis.proposedTitleEn,
        topicApprovalStatus: p.thesis.topicApprovalStatus,
        topicStudentComment: p.thesis.topicStudentComment,
        topicReviewComment: p.thesis.topicReviewComment,
    };
}

export default function AdminParticipantsTab({
    campaign,
    participants,
    excludedStudents,
    topicStats,
    isDesktop,
    busyKey,
    onAddStudent,
    onReviewTopic,
    onEditTopic,
    onOpenThesis,
    onRemoveThesis,
    onRemoveStudentOverride,
    onExcludeStudent,
}: AdminParticipantsTabProps) {
    const [participantQuery, setParticipantQuery] = useState('');
    const [participantFilter, setParticipantFilter] =
        useState<ParticipantFilter>('all');

    const { stats } = campaign;

    const filteredParticipants = useMemo(() => {
        const needle = participantQuery.trim().toLocaleLowerCase('uk');
        return participants.filter((p) => {
            if (participantFilter === 'assigned' && !p.thesis) return false;
            if (participantFilter === 'unassigned' && p.thesis) return false;
            if (
                participantFilter === 'pending' &&
                p.accountStatus !== 'pending_activation'
            ) {
                return false;
            }
            if (
                participantFilter === 'pending_topic' &&
                p.thesis?.topicApprovalStatus !== 'pending'
            ) {
                return false;
            }
            if (
                participantFilter === 'approved_topic' &&
                !(p.thesis?.topicApprovalStatus === 'approved' && p.thesis.titleUk)
            ) {
                return false;
            }
            if (!needle) return true;
            const supName = p.thesis ? formatFullName(p.thesis.supervisor) : '';
            const hay = `${formatFullName(p)} ${p.email} ${p.studentNumber} ${p.groupName ?? ''} ${supName} ${p.thesis?.titleUk ?? ''} ${p.thesis?.titleEn ?? ''} ${p.thesis?.proposedTitleUk ?? ''}`.toLocaleLowerCase(
                'uk',
            );
            return hay.includes(needle);
        });
    }, [participants, participantFilter, participantQuery]);

    const {
        visibleItems: visibleParticipants,
        hasMore: hasMoreParticipants,
        remainingCount: remainingParticipantsCount,
        nextBatchSize: nextParticipantsBatchSize,
        loadMore: loadMoreParticipants,
        sentinelRef: participantsSentinelRef,
    } = useProgressiveList(filteredParticipants);

    return (
        <div>
            <div className="d-flex flex-column flex-md-row align-items-md-center justify-content-between gap-2 mb-3">
                <div className="d-flex flex-column flex-sm-row gap-2 flex-grow-1">
                    <div style={{ maxWidth: '380px', width: '100%' }}>
                        <SearchInput
                            value={participantQuery}
                            onCommit={setParticipantQuery}
                            placeholder="Пошук студента, групи, керівника або теми…"
                            ariaLabel="Пошук учасників"
                            size="sm"
                        />
                    </div>
                    <Form.Select
                        size="sm"
                        value={participantFilter}
                        onChange={(e) =>
                            setParticipantFilter(
                                e.target.value as ParticipantFilter,
                            )
                        }
                        style={{ maxWidth: '250px' }}
                        aria-label="Фільтр учасників"
                    >
                        <option value="all">
                            Усі допущені ({participants.length})
                        </option>
                        <option value="unassigned">
                            Без керівника ({stats.unassignedStudentsCount})
                        </option>
                        <option value="assigned">
                            З керівником ({stats.assignedStudentsCount})
                        </option>
                        <option value="pending_topic">
                            Теми на затвердженні ({topicStats.pending})
                        </option>
                        <option value="approved_topic">
                            Затверджені теми ({topicStats.approved})
                        </option>
                        <option value="pending">
                            Очікують активації ({stats.pendingStudentsCount})
                        </option>
                    </Form.Select>
                </div>

                {campaign.canManage && (
                    <Button
                        size="sm"
                        variant="outline-primary"
                        onClick={onAddStudent}
                    >
                        <i className="bi bi-person-plus me-1" />
                        Додати студента вручну
                    </Button>
                )}
            </div>

            {filteredParticipants.length === 0 ? (
                <Alert variant="light" className="border text-muted mb-0">
                    {participants.length === 0
                        ? 'У кампанії ще немає допущених студентів. Підключіть академічні групи у вкладці «Академічні групи» або додайте студента індивідуально.'
                        : 'За заданими умовами пошуку учасників не знайдено.'}
                </Alert>
            ) : isDesktop ? (
                <div className="table-responsive">
                    <Table hover className="align-middle mb-0">
                        <thead className="table-light">
                            <tr>
                                <th>Студент</th>
                                <th>Група / Допуск</th>
                                <th>Науковий керівник та тема</th>
                                <th>Статус роботи</th>
                                {campaign.canManage && (
                                    <th className="text-end">Дії</th>
                                )}
                            </tr>
                        </thead>
                        <tbody>
                            {visibleParticipants.map((p) => {
                                const topicMeta = p.thesis
                                    ? TOPIC_APPROVAL_STATUS_META[
                                          p.thesis.topicApprovalStatus
                                      ]
                                    : null;
                                const isPendingTopic =
                                    p.thesis?.topicApprovalStatus === 'pending' &&
                                    Boolean(p.thesis.proposedTitleUk);
                                const gradeScale =
                                    p.thesis?.defenseGrade !== null &&
                                    p.thesis?.defenseGrade !== undefined
                                        ? getDefenseGradeScale(
                                              p.thesis.defenseGrade,
                                          )
                                        : null;
                                return (
                                    <tr key={p.userId}>
                                        <td>
                                            <div className="fw-semibold">
                                                <Link
                                                    to={`/users/${p.userId}`}
                                                    className="entity-link"
                                                >
                                                    {formatFullName(p)}
                                                </Link>
                                            </div>
                                            <div className="small text-muted">
                                                {p.email} · № {p.studentNumber}
                                            </div>
                                            {p.accountStatus ===
                                                'pending_activation' && (
                                                <Badge
                                                    bg="warning"
                                                    text="dark"
                                                    className="mt-1"
                                                >
                                                    Очікує активації
                                                </Badge>
                                            )}
                                            {p.accountStatus ===
                                                'deactivated' && (
                                                <Badge
                                                    bg="secondary"
                                                    className="mt-1"
                                                >
                                                    Акаунт деактивовано
                                                </Badge>
                                            )}
                                        </td>
                                        <td>
                                            <div>
                                                {p.groupName ? (
                                                    <Badge
                                                        bg="light"
                                                        text="dark"
                                                        className="border"
                                                    >
                                                        {p.groupName}
                                                    </Badge>
                                                ) : (
                                                    <span className="text-muted">
                                                        —
                                                    </span>
                                                )}
                                            </div>
                                            <div className="small text-muted mt-1">
                                                {p.eligibilitySource ===
                                                'include_override'
                                                    ? 'Індивідуальний допуск'
                                                    : p.eligibilitySource ===
                                                        'thesis_only'
                                                      ? 'За існуючою роботою'
                                                      : 'Через групу'}
                                            </div>
                                            {p.overrideReason && (
                                                <div className="small text-muted fst-italic">
                                                    {p.overrideReason}
                                                </div>
                                            )}
                                        </td>
                                        <td style={{ maxWidth: '380px' }}>
                                            {p.thesis ? (
                                                <div>
                                                    <div className="d-flex flex-wrap align-items-center gap-2 mb-1">
                                                        <span className="fw-semibold">
                                                            <Link
                                                                to={`/users/${p.thesis.supervisor.userId}`}
                                                                className="entity-link"
                                                            >
                                                                {formatFullName(
                                                                    p.thesis
                                                                        .supervisor,
                                                                )}
                                                            </Link>
                                                        </span>
                                                        {topicMeta && (
                                                            <Badge
                                                                bg={
                                                                    topicMeta.badgeBg
                                                                }
                                                                text={
                                                                    topicMeta.badgeText
                                                                }
                                                            >
                                                                {topicMeta.label}
                                                            </Badge>
                                                        )}
                                                    </div>
                                                    {p.thesis.titleUk ? (
                                                        <>
                                                            <div className="small">
                                                                {p.thesis.titleUk}
                                                            </div>
                                                            {p.thesis.titleEn && (
                                                                <div className="small text-muted fst-italic">
                                                                    {
                                                                        p.thesis
                                                                            .titleEn
                                                                    }
                                                                </div>
                                                            )}
                                                        </>
                                                    ) : (
                                                        !isPendingTopic && (
                                                            <div className="small text-muted fst-italic">
                                                                Тему ще не вказано
                                                            </div>
                                                        )
                                                    )}
                                                    {isPendingTopic && (
                                                        <div className="small mt-1 px-2 py-1 rounded bg-warning bg-opacity-10 border border-warning-subtle">
                                                            <span className="fw-semibold">
                                                                Подано:{' '}
                                                            </span>
                                                            {
                                                                p.thesis
                                                                    .proposedTitleUk
                                                            }
                                                        </div>
                                                    )}
                                                </div>
                                            ) : (
                                                <span className="text-muted small">
                                                    Не призначено
                                                </span>
                                            )}
                                        </td>
                                        <td>
                                            {p.thesis ? (
                                                <div className="d-flex flex-column align-items-start gap-1">
                                                    <Badge
                                                        bg={
                                                            THESIS_STATUS_META[
                                                                p.thesis.status
                                                            ].badgeBg
                                                        }
                                                    >
                                                        {
                                                            THESIS_STATUS_META[
                                                                p.thesis.status
                                                            ].label
                                                        }
                                                    </Badge>
                                                    {gradeScale && (
                                                        <Badge
                                                            bg={gradeScale.badgeBg}
                                                            text={
                                                                gradeScale.badgeBg ===
                                                                    'warning' ||
                                                                gradeScale.badgeBg ===
                                                                    'info'
                                                                    ? 'dark'
                                                                    : undefined
                                                            }
                                                            title={
                                                                gradeScale.national
                                                            }
                                                        >
                                                            {
                                                                p.thesis
                                                                    .defenseGrade
                                                            }{' '}
                                                            / 100 ·{' '}
                                                            {gradeScale.ects}
                                                        </Badge>
                                                    )}
                                                </div>
                                            ) : (
                                                <Badge
                                                    bg="light"
                                                    text="dark"
                                                    className="border"
                                                >
                                                    Без роботи
                                                </Badge>
                                            )}
                                        </td>
                                        {campaign.canManage && (
                                            <td className="text-end">
                                                <div className="d-inline-flex flex-wrap justify-content-end gap-1">
                                                    {isPendingTopic && (
                                                        <Button
                                                            size="sm"
                                                            variant="warning"
                                                            title="Розглянути подану тему"
                                                            onClick={() => {
                                                                const target =
                                                                    participantToTopicTarget(
                                                                        p,
                                                                    );
                                                                if (target) {
                                                                    onReviewTopic(
                                                                        target,
                                                                    );
                                                                }
                                                            }}
                                                            disabled={
                                                                busyKey !== null
                                                            }
                                                        >
                                                            <i className="bi bi-check2-square" />
                                                        </Button>
                                                    )}
                                                    {p.thesis && (
                                                        <Button
                                                            size="sm"
                                                            variant="outline-secondary"
                                                            title="Затвердити / редагувати тему (УКР + ENG)"
                                                            onClick={() => {
                                                                const target =
                                                                    participantToTopicTarget(
                                                                        p,
                                                                    );
                                                                if (target) {
                                                                    onEditTopic(
                                                                        target,
                                                                    );
                                                                }
                                                            }}
                                                            disabled={
                                                                busyKey !== null
                                                            }
                                                        >
                                                            <i className="bi bi-file-earmark-text" />
                                                        </Button>
                                                    )}
                                                    <Button
                                                        size="sm"
                                                        variant={
                                                            p.thesis
                                                                ? 'outline-primary'
                                                                : 'primary'
                                                        }
                                                        onClick={() =>
                                                            onOpenThesis(p)
                                                        }
                                                        disabled={
                                                            busyKey !== null
                                                        }
                                                    >
                                                        {p.thesis
                                                            ? 'Робота'
                                                            : 'Призначити'}
                                                    </Button>
                                                    {p.thesis &&
                                                        p.thesis.status ===
                                                            'assigned' && (
                                                            <Button
                                                                size="sm"
                                                                variant="outline-danger"
                                                                title="Зняти призначення керівника"
                                                                onClick={() =>
                                                                    onRemoveThesis(
                                                                        p,
                                                                    )
                                                                }
                                                                disabled={
                                                                    busyKey !==
                                                                    null
                                                                }
                                                            >
                                                                <i className="bi bi-x-circle" />
                                                            </Button>
                                                        )}
                                                    {p.overrideType ===
                                                    'include' ? (
                                                        <Button
                                                            size="sm"
                                                            variant="outline-secondary"
                                                            title="Прибрати індивідуальний допуск"
                                                            onClick={() =>
                                                                onRemoveStudentOverride(
                                                                    p.userId,
                                                                )
                                                            }
                                                            disabled={
                                                                busyKey !== null
                                                            }
                                                        >
                                                            <i className="bi bi-arrow-counterclockwise" />
                                                        </Button>
                                                    ) : (
                                                        !p.thesis && (
                                                            <Button
                                                                size="sm"
                                                                variant="outline-secondary"
                                                                title="Виключити з кампанії"
                                                                onClick={() =>
                                                                    onExcludeStudent(
                                                                        p,
                                                                    )
                                                                }
                                                                disabled={
                                                                    busyKey !==
                                                                    null
                                                                }
                                                            >
                                                                <i className="bi bi-person-dash" />
                                                            </Button>
                                                        )
                                                    )}
                                                </div>
                                            </td>
                                        )}
                                    </tr>
                                );
                            })}
                        </tbody>
                    </Table>
                </div>
            ) : (
                <div className="d-flex flex-column gap-2">
                    {visibleParticipants.map((p) => {
                        const topicMeta = p.thesis
                            ? TOPIC_APPROVAL_STATUS_META[
                                  p.thesis.topicApprovalStatus
                              ]
                            : null;
                        const isPendingTopic =
                            p.thesis?.topicApprovalStatus === 'pending' &&
                            Boolean(p.thesis.proposedTitleUk);
                        const gradeScale =
                            p.thesis?.defenseGrade !== null &&
                            p.thesis?.defenseGrade !== undefined
                                ? getDefenseGradeScale(p.thesis.defenseGrade)
                                : null;
                        return (
                            <Card key={p.userId} className="border">
                                <Card.Body className="p-3">
                                    <div className="d-flex justify-content-between align-items-start gap-2 mb-1">
                                        <div>
                                            <div className="fw-semibold">
                                                <Link
                                                    to={`/users/${p.userId}`}
                                                    className="entity-link"
                                                >
                                                    {formatFullName(p)}
                                                </Link>
                                            </div>
                                            <div className="small text-muted">
                                                {p.groupName ?? 'Без групи'} · №{' '}
                                                {p.studentNumber}
                                            </div>
                                        </div>
                                        <div className="d-flex flex-column align-items-end gap-1">
                                            {p.thesis ? (
                                                <>
                                                    <Badge
                                                        bg={
                                                            THESIS_STATUS_META[
                                                                p.thesis.status
                                                            ].badgeBg
                                                        }
                                                    >
                                                        {
                                                            THESIS_STATUS_META[
                                                                p.thesis.status
                                                            ].label
                                                        }
                                                    </Badge>
                                                    {gradeScale && (
                                                        <Badge
                                                            bg={gradeScale.badgeBg}
                                                            text={
                                                                gradeScale.badgeBg ===
                                                                    'warning' ||
                                                                gradeScale.badgeBg ===
                                                                    'info'
                                                                    ? 'dark'
                                                                    : undefined
                                                            }
                                                            title={
                                                                gradeScale.national
                                                            }
                                                        >
                                                            {
                                                                p.thesis
                                                                    .defenseGrade
                                                            }{' '}
                                                            / 100 ·{' '}
                                                            {gradeScale.ects}
                                                        </Badge>
                                                    )}
                                                </>
                                            ) : (
                                                <Badge
                                                    bg="light"
                                                    text="dark"
                                                    className="border"
                                                >
                                                    Без керівника
                                                </Badge>
                                            )}
                                        </div>
                                    </div>

                                    {p.accountStatus ===
                                        'pending_activation' && (
                                        <div className="mb-2">
                                            <Badge bg="warning" text="dark">
                                                Очікує активації
                                            </Badge>
                                        </div>
                                    )}

                                    {p.thesis && (
                                        <div className="small mb-2">
                                            <div className="d-flex flex-wrap align-items-center gap-2 mb-1">
                                                <span className="text-muted">
                                                    Керівник:{' '}
                                                    <strong className="text-body">
                                                        <Link
                                                            to={`/users/${p.thesis.supervisor.userId}`}
                                                            className="entity-link"
                                                        >
                                                            {formatFullName(
                                                                p.thesis.supervisor,
                                                            )}
                                                        </Link>
                                                    </strong>
                                                </span>
                                                {topicMeta && (
                                                    <Badge
                                                        bg={topicMeta.badgeBg}
                                                        text={topicMeta.badgeText}
                                                    >
                                                        {topicMeta.label}
                                                    </Badge>
                                                )}
                                            </div>
                                            {p.thesis.titleUk && (
                                                <div>{p.thesis.titleUk}</div>
                                            )}
                                            {p.thesis.titleEn && (
                                                <div className="text-muted fst-italic">
                                                    {p.thesis.titleEn}
                                                </div>
                                            )}
                                            {isPendingTopic && (
                                                <div className="mt-1 px-2 py-1 rounded bg-warning bg-opacity-10 border border-warning-subtle">
                                                    <strong>Подано: </strong>
                                                    {p.thesis.proposedTitleUk}
                                                </div>
                                            )}
                                        </div>
                                    )}

                                    {campaign.canManage && (
                                        <div className="d-flex flex-wrap gap-2 mt-2">
                                            {isPendingTopic && (
                                                <Button
                                                    size="sm"
                                                    variant="warning"
                                                    onClick={() => {
                                                        const target =
                                                            participantToTopicTarget(
                                                                p,
                                                            );
                                                        if (target) {
                                                            onReviewTopic(target);
                                                        }
                                                    }}
                                                >
                                                    Розглянути тему
                                                </Button>
                                            )}
                                            {p.thesis && (
                                                <Button
                                                    size="sm"
                                                    variant="outline-secondary"
                                                    onClick={() => {
                                                        const target =
                                                            participantToTopicTarget(
                                                                p,
                                                            );
                                                        if (target) {
                                                            onEditTopic(target);
                                                        }
                                                    }}
                                                >
                                                    Тема
                                                </Button>
                                            )}
                                            <Button
                                                size="sm"
                                                variant={
                                                    p.thesis
                                                        ? 'outline-primary'
                                                        : 'primary'
                                                }
                                                onClick={() => onOpenThesis(p)}
                                            >
                                                {p.thesis
                                                    ? 'Редагувати роботу'
                                                    : 'Призначити керівника'}
                                            </Button>
                                            {p.thesis &&
                                                p.thesis.status ===
                                                    'assigned' && (
                                                    <Button
                                                        size="sm"
                                                        variant="outline-danger"
                                                        onClick={() =>
                                                            onRemoveThesis(p)
                                                        }
                                                    >
                                                        Зняти призначення
                                                    </Button>
                                                )}
                                            {p.overrideType === 'include' ? (
                                                <Button
                                                    size="sm"
                                                    variant="outline-secondary"
                                                    onClick={() =>
                                                        onRemoveStudentOverride(
                                                            p.userId,
                                                        )
                                                    }
                                                >
                                                    Прибрати допуск
                                                </Button>
                                            ) : (
                                                !p.thesis && (
                                                    <Button
                                                        size="sm"
                                                        variant="outline-secondary"
                                                        onClick={() =>
                                                            onExcludeStudent(p)
                                                        }
                                                    >
                                                        Виключити
                                                    </Button>
                                                )
                                            )}
                                        </div>
                                    )}
                                </Card.Body>
                            </Card>
                        );
                    })}
                </div>
            )}

            {hasMoreParticipants && (
                <div ref={participantsSentinelRef} className="text-center pt-3">
                    <Button
                        size="sm"
                        variant="outline-secondary"
                        onClick={loadMoreParticipants}
                    >
                        Показати ще {nextParticipantsBatchSize} (залишилось{' '}
                        {remainingParticipantsCount})
                    </Button>
                </div>
            )}

            {/* Виключені студенти */}
            {excludedStudents.length > 0 && (
                <div className="mt-4 pt-3 border-top">
                    <h6 className="text-muted mb-2">
                        Виключені студенти ({excludedStudents.length})
                    </h6>
                    <div className="d-flex flex-column gap-2">
                        {excludedStudents.map((ex) => (
                            <div
                                key={ex.userId}
                                className="border rounded-2 p-2 px-3 bg-light d-flex flex-wrap align-items-center justify-content-between gap-2"
                            >
                                <div className="small">
                                    <strong>
                                        <Link
                                            to={`/users/${ex.userId}`}
                                            className="entity-link"
                                        >
                                            {formatFullName(ex)}
                                        </Link>
                                    </strong>{' '}
                                    ({ex.groupName ?? 'без групи'})
                                    {ex.overrideReason && (
                                        <span className="text-muted ms-2">
                                            — {ex.overrideReason}
                                        </span>
                                    )}
                                </div>
                                {campaign.canManage && (
                                    <Button
                                        size="sm"
                                        variant="outline-primary"
                                        disabled={busyKey !== null}
                                        onClick={() =>
                                            onRemoveStudentOverride(ex.userId)
                                        }
                                    >
                                        Повернути до кампанії
                                    </Button>
                                )}
                            </div>
                        ))}
                    </div>
                </div>
            )}
        </div>
    );
}
