import { useMemo, useState } from 'react';
import Alert from 'react-bootstrap/Alert';
import Badge from 'react-bootstrap/Badge';
import Button from 'react-bootstrap/Button';
import Card from 'react-bootstrap/Card';
import Col from 'react-bootstrap/Col';
import Form from 'react-bootstrap/Form';
import ProgressBar from 'react-bootstrap/ProgressBar';
import Row from 'react-bootstrap/Row';
import Spinner from 'react-bootstrap/Spinner';
import Table from 'react-bootstrap/Table';
import {
    batchUpdateDefenseResults,
    sendSupervisorReviewReminders,
    type CampaignParticipantItem,
    type CampaignWorkspaceResponse,
    type DefenseResultEntryPayload,
    type ThesisStatus,
} from '../../api/campaigns';
import { ApiError } from '../../api/client';
import { useIsDesktop } from '../../hooks/useMediaQuery';
import { useProgressiveList } from '../../hooks/useProgressiveList';
import SearchInput from '../SearchInput';
import {
    formatDateTimeShort,
    formatFullName,
    getDefenseGradeScale,
    THESIS_STATUS_META,
    toDateInputValue,
} from './campaignLabels';

interface AdminDefenseGradingTabProps {
    workspace: CampaignWorkspaceResponse;
    onWorkspaceUpdated: (next: CampaignWorkspaceResponse) => void;
}

type EditableDefenseStatus =
    | 'in_progress'
    | 'ready_for_defense'
    | 'defended'
    | 'failed';

type DefenseFilter =
    | 'all'
    | 'ready_for_defense'
    | 'pending_defense'
    | 'defended_ungraded'
    | 'graded'
    | 'failed';

interface RowDraft {
    status: ThesisStatus;
    gradeText: string;
    defendedDate: string;
}

const EDITABLE_STATUS_OPTIONS: Array<{
    value: EditableDefenseStatus;
    label: string;
}> = [
    { value: 'in_progress', label: 'У виконанні' },
    { value: 'ready_for_defense', label: 'Допущено до захисту' },
    { value: 'defended', label: 'Захищено' },
    { value: 'failed', label: 'Не захищено' },
];

function isEditableDefenseStatus(
    status: ThesisStatus,
): status is EditableDefenseStatus {
    return (
        status === 'in_progress' ||
        status === 'ready_for_defense' ||
        status === 'defended' ||
        status === 'failed'
    );
}

function getTodayDateInput(): string {
    const now = new Date();
    const yyyy = now.getFullYear();
    const mm = String(now.getMonth() + 1).padStart(2, '0');
    const dd = String(now.getDate()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}`;
}

function parseGradeInput(raw: string): {
    valid: boolean;
    value: number | null;
} {
    const trimmed = raw.trim();
    if (!trimmed) return { valid: true, value: null };
    if (!/^\d+$/.test(trimmed)) return { valid: false, value: null };
    const num = Number(trimmed);
    if (!Number.isInteger(num) || num < 0 || num > 100) {
        return { valid: false, value: null };
    }
    return { valid: true, value: num };
}

function toInitialDraft(participant: CampaignParticipantItem): RowDraft {
    const thesis = participant.thesis!;
    return {
        status: thesis.status,
        gradeText:
            thesis.defenseGrade !== null && thesis.defenseGrade !== undefined
                ? String(thesis.defenseGrade)
                : '',
        defendedDate: toDateInputValue(thesis.defendedAt),
    };
}

function isRowDirty(
    participant: CampaignParticipantItem,
    draft: RowDraft | undefined,
): boolean {
    if (!draft) return false;
    const base = toInitialDraft(participant);
    return (
        draft.status !== base.status ||
        draft.gradeText.trim() !== base.gradeText.trim() ||
        draft.defendedDate.trim() !== base.defendedDate.trim()
    );
}

export default function AdminDefenseGradingTab({
    workspace,
    onWorkspaceUpdated,
}: AdminDefenseGradingTabProps) {
    const isDesktop = useIsDesktop();
    const { campaign, participants, groups, defenseStats } = workspace;

    const canEdit =
        campaign.canManage &&
        campaign.status !== 'draft' &&
        campaign.status !== 'completed';

    const [search, setSearch] = useState('');
    const [groupFilter, setGroupFilter] = useState('');
    const [statusFilter, setStatusFilter] = useState<DefenseFilter>('all');
    const [defaultDate, setDefaultDate] = useState<string>(() =>
        getTodayDateInput(),
    );

    const [drafts, setDrafts] = useState<Record<number, RowDraft>>({});
    const [saving, setSaving] = useState(false);
    const [reminding, setReminding] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [notice, setNotice] = useState<string | null>(null);

    const participantsWithThesis = useMemo(
        () =>
            participants.filter(
                (p) => p.thesis !== null && p.thesis.status !== 'withdrawn',
            ),
        [participants],
    );

    const withdrawnCount = useMemo(
        () =>
            participants.filter((p) => p.thesis?.status === 'withdrawn').length,
        [participants],
    );

    const filteredRows = useMemo(() => {
        const needle = search.trim().toLowerCase();
        return participantsWithThesis.filter((p) => {
            const thesis = p.thesis!;
            const draft = drafts[thesis.id];
            const effectiveStatus = draft ? draft.status : thesis.status;
            const effectiveGrade = draft
                ? parseGradeInput(draft.gradeText).value
                : (thesis.defenseGrade ?? null);

            if (groupFilter && String(p.groupId ?? '') !== groupFilter) {
                return false;
            }

            if (statusFilter === 'ready_for_defense') {
                if (effectiveStatus !== 'ready_for_defense') return false;
            } else if (statusFilter === 'pending_defense') {
                if (
                    effectiveStatus === 'defended' ||
                    effectiveStatus === 'failed'
                ) {
                    return false;
                }
            } else if (statusFilter === 'defended_ungraded') {
                if (effectiveStatus !== 'defended' || effectiveGrade !== null) {
                    return false;
                }
            } else if (statusFilter === 'graded') {
                if (effectiveStatus !== 'defended' || effectiveGrade === null) {
                    return false;
                }
            } else if (statusFilter === 'failed') {
                if (effectiveStatus !== 'failed') return false;
            }

            if (needle) {
                const haystack = [
                    formatFullName(p),
                    p.studentNumber,
                    p.groupName ?? '',
                    formatFullName(thesis.supervisor),
                    thesis.titleUk ?? '',
                    thesis.titleEn ?? '',
                ]
                    .join(' ')
                    .toLowerCase();
                if (!haystack.includes(needle)) return false;
            }

            return true;
        });
    }, [participantsWithThesis, drafts, groupFilter, statusFilter, search]);

    const {
        visibleItems,
        hasMore,
        remainingCount,
        nextBatchSize,
        loadMore,
        sentinelRef,
    } = useProgressiveList(filteredRows);

    const dirtyEntries = useMemo(() => {
        const list: Array<{
            participant: CampaignParticipantItem;
            draft: RowDraft;
            gradeValid: boolean;
            gradeValue: number | null;
        }> = [];
        for (const p of participantsWithThesis) {
            const thesis = p.thesis!;
            const draft = drafts[thesis.id];
            if (!isRowDirty(p, draft) || !draft) continue;
            const parsed = parseGradeInput(draft.gradeText);
            list.push({
                participant: p,
                draft,
                gradeValid: parsed.valid,
                gradeValue: parsed.value,
            });
        }
        return list;
    }, [participantsWithThesis, drafts]);

    const hasInvalidDirtyRows = dirtyEntries.some(
        (entry) =>
            !entry.gradeValid ||
            !isEditableDefenseStatus(entry.draft.status) ||
            (entry.draft.status !== 'defended' && entry.gradeValue !== null),
    );

    const getRowDraft = (p: CampaignParticipantItem): RowDraft =>
        drafts[p.thesis!.id] ?? toInitialDraft(p);

    const updateRowDraft = (
        p: CampaignParticipantItem,
        updater: (prev: RowDraft) => RowDraft,
    ) => {
        const thesisId = p.thesis!.id;
        setDrafts((prev) => {
            const current = prev[thesisId] ?? toInitialDraft(p);
            const next = updater(current);
            if (!isRowDirty(p, next)) {
                const copy = { ...prev };
                delete copy[thesisId];
                return copy;
            }
            return { ...prev, [thesisId]: next };
        });
    };

    const handleStatusChange = (
        p: CampaignParticipantItem,
        nextStatus: EditableDefenseStatus,
    ) => {
        updateRowDraft(p, (prev) => {
            if (nextStatus === 'defended') {
                return {
                    ...prev,
                    status: 'defended',
                    defendedDate: prev.defendedDate || defaultDate,
                };
            }
            return {
                ...prev,
                status: nextStatus,
                gradeText: '',
                defendedDate: '',
            };
        });
    };

    const handleGradeChange = (
        p: CampaignParticipantItem,
        nextRaw: string,
    ) => {
        const cleaned = nextRaw.replace(/[^\d]/g, '').slice(0, 3);
        updateRowDraft(p, (prev) => {
            if (!cleaned) {
                return { ...prev, gradeText: '' };
            }
            return {
                ...prev,
                status: 'defended',
                gradeText: cleaned,
                defendedDate: prev.defendedDate || defaultDate,
            };
        });
    };

    const handleDateChange = (
        p: CampaignParticipantItem,
        nextDate: string,
    ) => {
        updateRowDraft(p, (prev) => ({
            ...prev,
            defendedDate: nextDate,
        }));
    };

    const handleSaveAll = async () => {
        if (dirtyEntries.length === 0 || hasInvalidDirtyRows) return;
        setError(null);
        setNotice(null);
        setSaving(true);
        try {
            const items: DefenseResultEntryPayload[] = dirtyEntries.map(
                ({ participant, draft, gradeValue }) => {
                    const status = draft.status as EditableDefenseStatus;
                    if (status !== 'defended') {
                        return {
                            thesisId: participant.thesis!.id,
                            status,
                            defenseGrade: null,
                            defendedAt: null,
                        };
                    }
                    const dateTrimmed = draft.defendedDate.trim();
                    return {
                        thesisId: participant.thesis!.id,
                        status: 'defended',
                        defenseGrade: gradeValue,
                        defendedAt: dateTrimmed
                            ? `${dateTrimmed}T12:00:00.000Z`
                            : null,
                    };
                },
            );

            const updated = await batchUpdateDefenseResults(campaign.id, items);
            setDrafts({});
            onWorkspaceUpdated(updated);
            setNotice(
                `Збережено результати захисту для ${items.length} ${
                    items.length === 1 ? 'роботи' : 'робіт'
                }. Студентам із виставленою оцінкою надіслано сповіщення та відкрито анонімне опитування про керівника.`,
            );
        } catch (err) {
            setError(
                err instanceof ApiError
                    ? err.message
                    : 'Не вдалося зберегти результати захисту.',
            );
        } finally {
            setSaving(false);
        }
    };

    const handleSendReminders = async () => {
        setError(null);
        setNotice(null);
        setReminding(true);
        try {
            const res = await sendSupervisorReviewReminders(campaign.id);
            setNotice(res.message);
        } catch (err) {
            setError(
                err instanceof ApiError
                    ? err.message
                    : 'Не вдалося надіслати нагадування про опитування.',
            );
        } finally {
            setReminding(false);
        }
    };

    const stats = defenseStats ?? {
        totalThesesCount: participantsWithThesis.length,
        readyForDefenseCount: 0,
        defendedCount: 0,
        gradedCount: 0,
        failedCount: 0,
        averageDefenseGrade: null,
        submittedReviewsCount: 0,
        eligibleForReviewCount: 0,
    };

    const avgScale =
        stats.averageDefenseGrade !== null
            ? getDefenseGradeScale(stats.averageDefenseGrade)
            : null;

    const surveyPct =
        stats.eligibleForReviewCount > 0
            ? Math.round(
                  (stats.submittedReviewsCount / stats.eligibleForReviewCount) *
                      100,
              )
            : 0;

    const unreviewedCount = Math.max(
        0,
        stats.eligibleForReviewCount - stats.submittedReviewsCount,
    );

    return (
        <div>
            {error && (
                <Alert
                    variant="danger"
                    dismissible
                    onClose={() => setError(null)}
                    className="mb-3"
                >
                    <i className="bi bi-exclamation-triangle-fill me-2" />
                    {error}
                </Alert>
            )}

            {notice && (
                <Alert
                    variant="success"
                    dismissible
                    onClose={() => setNotice(null)}
                    className="mb-3"
                >
                    <i className="bi bi-check-circle-fill me-2" />
                    {notice}
                </Alert>
            )}

            {campaign.status === 'draft' && (
                <Alert variant="secondary" className="mb-3 small">
                    <i className="bi bi-info-circle me-2" />
                    Кампанія перебуває у статусі «Підготовка (чернетка)».
                    Виставлення оцінок захисту стане доступним після запуску
                    кампанії.
                </Alert>
            )}

            {campaign.status === 'completed' && (
                <Alert variant="info" className="mb-3 small">
                    <i className="bi bi-lock-fill me-2" />
                    Кампанію завершено — відомість захисту відкрито в режимі
                    перегляду. Якщо потрібно скоригувати оцінки, тимчасово
                    поверніть етап кампанії на «Подання та захист».
                </Alert>
            )}

            {/* Зведені картки захисту та анонімного опитування */}
            <Row className="g-3 mb-4">
                <Col sm={6} lg={3}>
                    <Card className="border-0 shadow-sm h-100">
                        <Card.Body>
                            <div className="small text-muted mb-1">
                                Допущено до захисту
                            </div>
                            <div className="fs-4 fw-bold">
                                {stats.readyForDefenseCount}
                                <span className="fs-6 fw-normal text-muted">
                                    {' '}
                                    / {stats.totalThesesCount}
                                </span>
                            </div>
                            <div className="small text-muted mt-1">
                                Керівники можуть змінювати допуск своїх
                                підопічних
                            </div>
                        </Card.Body>
                    </Card>
                </Col>

                <Col sm={6} lg={3}>
                    <Card className="border-0 shadow-sm h-100">
                        <Card.Body>
                            <div className="small text-muted mb-1">
                                Оцінено / Захищено
                            </div>
                            <div className="fs-4 fw-bold text-success">
                                {stats.gradedCount}
                                <span className="fs-6 fw-normal text-muted">
                                    {' '}
                                    / {stats.defendedCount} захищених
                                </span>
                            </div>
                            <div className="small text-muted mt-1">
                                {stats.failedCount > 0 ? (
                                    <span className="text-danger">
                                        Не захищено: {stats.failedCount}
                                    </span>
                                ) : (
                                    'Незахищених робіт немає'
                                )}
                            </div>
                        </Card.Body>
                    </Card>
                </Col>

                <Col sm={6} lg={3}>
                    <Card className="border-0 shadow-sm h-100">
                        <Card.Body>
                            <div className="small text-muted mb-1">
                                Середній бал захисту
                            </div>
                            {stats.averageDefenseGrade !== null && avgScale ? (
                                <>
                                    <div className="d-flex align-items-center gap-2">
                                        <span className="fs-4 fw-bold">
                                            {stats.averageDefenseGrade}
                                        </span>
                                        <Badge bg={avgScale.badgeBg}>
                                            {avgScale.ects} · {avgScale.national}
                                        </Badge>
                                    </div>
                                    <div className="small text-muted mt-1">
                                        За {stats.gradedCount} оціненими роботами
                                    </div>
                                </>
                            ) : (
                                <>
                                    <div className="fs-4 fw-bold text-muted">
                                        —
                                    </div>
                                    <div className="small text-muted mt-1">
                                        Оцінки ще не виставлено
                                    </div>
                                </>
                            )}
                        </Card.Body>
                    </Card>
                </Col>

                <Col sm={6} lg={3}>
                    <Card className="border-0 shadow-sm h-100">
                        <Card.Body className="d-flex flex-column">
                            <div className="d-flex align-items-center justify-content-between gap-2 mb-1">
                                <span className="small text-muted">
                                    Опитування про керівників
                                </span>
                                <Badge
                                    bg="success-subtle"
                                    text="success"
                                    title="Індивідуальні відповіді приховано — доступний лише загальний лічильник"
                                >
                                    <i className="bi bi-incognito me-1" />
                                    Анонімно
                                </Badge>
                            </div>
                            <div className="fs-4 fw-bold">
                                {stats.submittedReviewsCount}
                                <span className="fs-6 fw-normal text-muted">
                                    {' '}
                                    / {stats.eligibleForReviewCount}
                                </span>
                            </div>
                            <ProgressBar
                                now={surveyPct}
                                variant={
                                    surveyPct === 100 &&
                                    stats.eligibleForReviewCount > 0
                                        ? 'success'
                                        : 'primary'
                                }
                                style={{ height: '6px' }}
                                className="my-2"
                            />
                            <div className="mt-auto d-flex align-items-center justify-content-between gap-2">
                                <span className="small text-muted">
                                    {stats.eligibleForReviewCount === 0
                                        ? 'Відкриється після оцінок'
                                        : unreviewedCount === 0
                                          ? 'Усі оцінили'
                                          : `Ще не пройшли: ${unreviewedCount}`}
                                </span>
                                {campaign.canManage && unreviewedCount > 0 && (
                                    <Button
                                        size="sm"
                                        variant="outline-primary"
                                        disabled={reminding}
                                        onClick={() => void handleSendReminders()}
                                        title="Надіслати анонімне нагадування студентам із виставленою оцінкою, які ще не пройшли опитування"
                                    >
                                        {reminding ? (
                                            <Spinner size="sm" />
                                        ) : (
                                            <>
                                                <i className="bi bi-bell me-1" />
                                                Нагадати
                                            </>
                                        )}
                                    </Button>
                                )}
                            </div>
                        </Card.Body>
                    </Card>
                </Col>
            </Row>

            {/* Панель фільтрів і дати за замовчуванням */}
            <Card className="border-0 shadow-sm mb-3">
                <Card.Body className="py-3">
                    <Row className="g-2 align-items-end">
                        <Col lg={4} md={6}>
                            <Form.Label className="small text-muted mb-1">
                                Пошук у відомості
                            </Form.Label>
                            <SearchInput
                                value={search}
                                onCommit={setSearch}
                                placeholder="ПІБ студента, група, керівник або тема…"
                                ariaLabel="Пошук у відомості захисту"
                            />
                        </Col>
                        <Col lg={3} md={6}>
                            <Form.Label className="small text-muted mb-1">
                                Статус захисту
                            </Form.Label>
                            <Form.Select
                                size="sm"
                                value={statusFilter}
                                onChange={(e) =>
                                    setStatusFilter(
                                        e.target.value as DefenseFilter,
                                    )
                                }
                            >
                                <option value="all">
                                    Усі роботи ({participantsWithThesis.length})
                                </option>
                                <option value="ready_for_defense">
                                    Допущено до захисту
                                </option>
                                <option value="pending_defense">
                                    Очікують захисту
                                </option>
                                <option value="defended_ungraded">
                                    Захищено без оцінки
                                </option>
                                <option value="graded">
                                    Оцінено (з балом)
                                </option>
                                <option value="failed">Не захищено</option>
                            </Form.Select>
                        </Col>
                        {groups.length > 1 && (
                            <Col lg={2} md={6}>
                                <Form.Label className="small text-muted mb-1">
                                    Група
                                </Form.Label>
                                <Form.Select
                                    size="sm"
                                    value={groupFilter}
                                    onChange={(e) =>
                                        setGroupFilter(e.target.value)
                                    }
                                >
                                    <option value="">Усі групи</option>
                                    {groups.map((g) => (
                                        <option
                                            key={g.groupId}
                                            value={String(g.groupId)}
                                        >
                                            {g.name}
                                        </option>
                                    ))}
                                </Form.Select>
                            </Col>
                        )}
                        {canEdit && (
                            <Col lg={groups.length > 1 ? 3 : 5} md={6}>
                                <Form.Label className="small text-muted mb-1">
                                    Дата захисту за замовчуванням
                                </Form.Label>
                                <Form.Control
                                    type="date"
                                    size="sm"
                                    value={defaultDate}
                                    onChange={(e) =>
                                        setDefaultDate(e.target.value)
                                    }
                                />
                            </Col>
                        )}
                    </Row>
                </Card.Body>
            </Card>

            {/* Панель збереження незбережених змін */}
            {canEdit && dirtyEntries.length > 0 && (
                <Alert
                    variant="warning"
                    className="d-flex flex-wrap align-items-center justify-content-between gap-2 shadow-sm mb-3"
                >
                    <div className="small">
                        <i className="bi bi-pencil-square me-2" />
                        <strong>
                            Незбережених змін: {dirtyEntries.length}
                        </strong>
                        {hasInvalidDirtyRows && (
                            <span className="text-danger ms-2">
                                Перевірте коректність введених оцінок (ціле
                                число від 0 до 100).
                            </span>
                        )}
                    </div>
                    <div className="d-flex gap-2">
                        <Button
                            size="sm"
                            variant="outline-secondary"
                            disabled={saving}
                            onClick={() => setDrafts({})}
                        >
                            Скасувати
                        </Button>
                        <Button
                            size="sm"
                            variant="primary"
                            disabled={saving || hasInvalidDirtyRows}
                            onClick={() => void handleSaveAll()}
                        >
                            {saving ? (
                                <>
                                    <Spinner size="sm" className="me-2" />
                                    Збереження…
                                </>
                            ) : (
                                <>
                                    <i className="bi bi-check2-all me-1" />
                                    Зберегти зміни ({dirtyEntries.length})
                                </>
                            )}
                        </Button>
                    </div>
                </Alert>
            )}

            {/* Відомість захисту */}
            {filteredRows.length === 0 ? (
                <Card className="border-0 shadow-sm text-center py-5">
                    <Card.Body>
                        <i className="bi bi-award fs-1 text-muted d-block mb-2" />
                        <div className="fw-semibold mb-1">
                            {participantsWithThesis.length === 0
                                ? 'У кампанії ще немає призначених робіт'
                                : 'За обраними фільтрами робіт не знайдено'}
                        </div>
                        <div className="small text-muted">
                            {participantsWithThesis.length === 0
                                ? 'Призначте студентам наукових керівників, після чого тут з’явиться відомість захисту.'
                                : 'Спробуйте змінити пошуковий запит або фільтр статусу.'}
                        </div>
                    </Card.Body>
                </Card>
            ) : isDesktop ? (
                <Card className="border-0 shadow-sm">
                    <div className="table-responsive">
                        <Table hover className="align-middle mb-0">
                            <thead className="table-light">
                                <tr>
                                    <th>Студент / Група</th>
                                    <th>Керівник та тема</th>
                                    <th style={{ minWidth: '185px' }}>
                                        Статус захисту
                                    </th>
                                    <th style={{ minWidth: '190px' }}>
                                        Оцінка (0–100)
                                    </th>
                                    <th style={{ minWidth: '150px' }}>
                                        Дата захисту
                                    </th>
                                </tr>
                            </thead>
                            <tbody>
                                {visibleItems.map((p) => {
                                    const thesis = p.thesis!;
                                    const draft = getRowDraft(p);
                                    const dirty = isRowDirty(p, drafts[thesis.id]);
                                    const parsed = parseGradeInput(
                                        draft.gradeText,
                                    );
                                    const scale =
                                        parsed.valid && parsed.value !== null
                                            ? getDefenseGradeScale(parsed.value)
                                            : null;

                                    return (
                                        <tr
                                            key={thesis.id}
                                            className={
                                                dirty ? 'table-warning' : ''
                                            }
                                        >
                                            <td>
                                                <div className="fw-semibold">
                                                    {formatFullName(p)}
                                                </div>
                                                <div className="small text-muted">
                                                    {p.groupName ?? 'Без групи'} ·{' '}
                                                    {p.studentNumber}
                                                </div>
                                            </td>
                                            <td style={{ maxWidth: '340px' }}>
                                                <div className="small fw-semibold">
                                                    {formatFullName(
                                                        thesis.supervisor,
                                                    )}
                                                </div>
                                                <div className="small text-muted text-break">
                                                    {thesis.titleUk ?? (
                                                        <span className="fst-italic">
                                                            Тему ще не
                                                            затверджено
                                                        </span>
                                                    )}
                                                </div>
                                            </td>
                                            <td>
                                                {canEdit ? (
                                                    <Form.Select
                                                        size="sm"
                                                        value={draft.status}
                                                        disabled={saving}
                                                        onChange={(e) =>
                                                            handleStatusChange(
                                                                p,
                                                                e.target
                                                                    .value as EditableDefenseStatus,
                                                            )
                                                        }
                                                        aria-label={`Статус захисту для ${formatFullName(p)}`}
                                                    >
                                                        {!isEditableDefenseStatus(
                                                            draft.status,
                                                        ) && (
                                                            <option
                                                                value={
                                                                    draft.status
                                                                }
                                                                disabled
                                                            >
                                                                {
                                                                    THESIS_STATUS_META[
                                                                        draft
                                                                            .status
                                                                    ].label
                                                                }
                                                            </option>
                                                        )}
                                                        {EDITABLE_STATUS_OPTIONS.map(
                                                            (opt) => (
                                                                <option
                                                                    key={
                                                                        opt.value
                                                                    }
                                                                    value={
                                                                        opt.value
                                                                    }
                                                                >
                                                                    {opt.label}
                                                                </option>
                                                            ),
                                                        )}
                                                    </Form.Select>
                                                ) : (
                                                    <Badge
                                                        bg={
                                                            THESIS_STATUS_META[
                                                                thesis.status
                                                            ].badgeBg
                                                        }
                                                    >
                                                        {
                                                            THESIS_STATUS_META[
                                                                thesis.status
                                                            ].label
                                                        }
                                                    </Badge>
                                                )}
                                            </td>
                                            <td>
                                                {canEdit ? (
                                                    <div>
                                                        <div className="d-flex align-items-center gap-2">
                                                            <Form.Control
                                                                type="text"
                                                                inputMode="numeric"
                                                                size="sm"
                                                                value={
                                                                    draft.gradeText
                                                                }
                                                                onChange={(e) =>
                                                                    handleGradeChange(
                                                                        p,
                                                                        e.target
                                                                            .value,
                                                                    )
                                                                }
                                                                placeholder="0–100"
                                                                disabled={
                                                                    saving
                                                                }
                                                                isInvalid={
                                                                    !parsed.valid
                                                                }
                                                                style={{
                                                                    width: '82px',
                                                                }}
                                                                aria-label={`Оцінка захисту для ${formatFullName(p)}`}
                                                            />
                                                            {scale ? (
                                                                <Badge
                                                                    bg={
                                                                        scale.badgeBg
                                                                    }
                                                                >
                                                                    {scale.ects}{' '}
                                                                    ·{' '}
                                                                    {
                                                                        scale.national
                                                                    }
                                                                </Badge>
                                                            ) : (
                                                                <span className="small text-muted">
                                                                    —
                                                                </span>
                                                            )}
                                                        </div>
                                                        {!parsed.valid && (
                                                            <div className="small text-danger mt-1">
                                                                Ціле 0–100
                                                            </div>
                                                        )}
                                                        {parsed.valid &&
                                                            parsed.value !==
                                                                null &&
                                                            parsed.value < 60 && (
                                                                <div className="small text-warning-emphasis mt-1">
                                                                    Нижче 60
                                                                    балів
                                                                </div>
                                                            )}
                                                    </div>
                                                ) : scale ? (
                                                    <div className="d-flex align-items-center gap-2">
                                                        <strong>
                                                            {
                                                                thesis.defenseGrade
                                                            }{' '}
                                                            / 100
                                                        </strong>
                                                        <Badge
                                                            bg={scale.badgeBg}
                                                        >
                                                            {scale.ects}
                                                        </Badge>
                                                    </div>
                                                ) : (
                                                    <span className="text-muted">
                                                        —
                                                    </span>
                                                )}
                                            </td>
                                            <td>
                                                {canEdit ? (
                                                    <Form.Control
                                                        type="date"
                                                        size="sm"
                                                        value={
                                                            draft.defendedDate
                                                        }
                                                        disabled={
                                                            saving ||
                                                            draft.status !==
                                                                'defended'
                                                        }
                                                        onChange={(e) =>
                                                            handleDateChange(
                                                                p,
                                                                e.target.value,
                                                            )
                                                        }
                                                        aria-label={`Дата захисту для ${formatFullName(p)}`}
                                                    />
                                                ) : (
                                                    <span className="small text-muted">
                                                        {formatDateTimeShort(
                                                            thesis.defendedAt,
                                                        )}
                                                    </span>
                                                )}
                                            </td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </Table>
                    </div>
                </Card>
            ) : (
                <div className="d-flex flex-column gap-3">
                    {visibleItems.map((p) => {
                        const thesis = p.thesis!;
                        const draft = getRowDraft(p);
                        const dirty = isRowDirty(p, drafts[thesis.id]);
                        const parsed = parseGradeInput(draft.gradeText);
                        const scale =
                            parsed.valid && parsed.value !== null
                                ? getDefenseGradeScale(parsed.value)
                                : null;

                        return (
                            <Card
                                key={thesis.id}
                                className={`border-0 shadow-sm ${
                                    dirty ? 'border border-warning' : ''
                                }`}
                            >
                                <Card.Body>
                                    <div className="d-flex align-items-start justify-content-between gap-2 mb-2">
                                        <div>
                                            <div className="fw-bold">
                                                {formatFullName(p)}
                                            </div>
                                            <div className="small text-muted">
                                                {p.groupName ?? 'Без групи'} ·{' '}
                                                {p.studentNumber}
                                            </div>
                                        </div>
                                        {scale ? (
                                            <Badge bg={scale.badgeBg}>
                                                {parsed.value}/100 · {scale.ects}
                                            </Badge>
                                        ) : (
                                            <Badge
                                                bg={
                                                    THESIS_STATUS_META[
                                                        draft.status
                                                    ].badgeBg
                                                }
                                            >
                                                {
                                                    THESIS_STATUS_META[
                                                        draft.status
                                                    ].label
                                                }
                                            </Badge>
                                        )}
                                    </div>

                                    <div className="small mb-2">
                                        <span className="text-muted">
                                            Керівник:{' '}
                                        </span>
                                        <span className="fw-semibold">
                                            {formatFullName(thesis.supervisor)}
                                        </span>
                                    </div>
                                    {thesis.titleUk && (
                                        <div className="small text-muted text-break mb-3">
                                            {thesis.titleUk}
                                        </div>
                                    )}

                                    {canEdit ? (
                                        <Row className="g-2">
                                            <Col xs={12}>
                                                <Form.Label className="small text-muted mb-1">
                                                    Статус захисту
                                                </Form.Label>
                                                <Form.Select
                                                    size="sm"
                                                    value={draft.status}
                                                    disabled={saving}
                                                    onChange={(e) =>
                                                        handleStatusChange(
                                                            p,
                                                            e.target
                                                                .value as EditableDefenseStatus,
                                                        )
                                                    }
                                                >
                                                    {!isEditableDefenseStatus(
                                                        draft.status,
                                                    ) && (
                                                        <option
                                                            value={draft.status}
                                                            disabled
                                                        >
                                                            {
                                                                THESIS_STATUS_META[
                                                                    draft.status
                                                                ].label
                                                            }
                                                        </option>
                                                    )}
                                                    {EDITABLE_STATUS_OPTIONS.map(
                                                        (opt) => (
                                                            <option
                                                                key={opt.value}
                                                                value={
                                                                    opt.value
                                                                }
                                                            >
                                                                {opt.label}
                                                            </option>
                                                        ),
                                                    )}
                                                </Form.Select>
                                            </Col>
                                            <Col xs={6}>
                                                <Form.Label className="small text-muted mb-1">
                                                    Оцінка (0–100)
                                                </Form.Label>
                                                <Form.Control
                                                    type="text"
                                                    inputMode="numeric"
                                                    size="sm"
                                                    value={draft.gradeText}
                                                    onChange={(e) =>
                                                        handleGradeChange(
                                                            p,
                                                            e.target.value,
                                                        )
                                                    }
                                                    placeholder="0–100"
                                                    disabled={saving}
                                                    isInvalid={!parsed.valid}
                                                />
                                            </Col>
                                            <Col xs={6}>
                                                <Form.Label className="small text-muted mb-1">
                                                    Дата захисту
                                                </Form.Label>
                                                <Form.Control
                                                    type="date"
                                                    size="sm"
                                                    value={draft.defendedDate}
                                                    disabled={
                                                        saving ||
                                                        draft.status !==
                                                            'defended'
                                                    }
                                                    onChange={(e) =>
                                                        handleDateChange(
                                                            p,
                                                            e.target.value,
                                                        )
                                                    }
                                                />
                                            </Col>
                                        </Row>
                                    ) : (
                                        <div className="small text-muted">
                                            Дата захисту:{' '}
                                            {formatDateTimeShort(
                                                thesis.defendedAt,
                                            )}
                                        </div>
                                    )}
                                </Card.Body>
                            </Card>
                        );
                    })}
                </div>
            )}

            {hasMore && (
                <div ref={sentinelRef} className="text-center pt-3">
                    <Button
                        size="sm"
                        variant="outline-secondary"
                        onClick={loadMore}
                    >
                        Показати ще {nextBatchSize} (залишилось {remainingCount}
                        )
                    </Button>
                </div>
            )}

            {withdrawnCount > 0 && (
                <div className="small text-muted mt-3">
                    <i className="bi bi-info-circle me-1" />
                    Роботи, зняті з участі ({withdrawnCount}), не включаються у
                    відомість оцінювання захисту.
                </div>
            )}
        </div>
    );
}
