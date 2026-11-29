import { useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import Alert from 'react-bootstrap/Alert';
import Badge from 'react-bootstrap/Badge';
import Button from 'react-bootstrap/Button';
import ButtonGroup from 'react-bootstrap/ButtonGroup';
import Card from 'react-bootstrap/Card';
import Col from 'react-bootstrap/Col';
import Form from 'react-bootstrap/Form';
import Nav from 'react-bootstrap/Nav';
import Row from 'react-bootstrap/Row';
import Spinner from 'react-bootstrap/Spinner';
import Table from 'react-bootstrap/Table';
import {
    campaignAnalyticsKey,
    campaignSelectionSessionKey,
    fetchCampaignAnalytics,
    fetchSelectionSession,
    saveSelectionSession,
    type CampaignAnalyticsCriterion,
    type CampaignAnalyticsResponse,
    type CampaignSupervisorItem,
} from '../../api/campaigns';
import { ApiError } from '../../api/client';
import { useProgressiveList } from '../../hooks/useProgressiveList';
import { calculateTopsis, type TopsisDirection } from '../../utils/topsis';
import { formatFullName } from './campaignLabels';

interface SubjectiveCriterion {
    id: string;
    name: string;
    direction: TopsisDirection;
    weight: number;
}

interface PersistedSelectionState {
    weights: Record<string, number>;
    directions: Record<string, TopsisDirection>;
    usePoolAverageForMissing: boolean;
    manualMissingValues: Record<string, string>;
    onlyAvailable: boolean;
    shortlistIds: number[];
    subjectiveCriteria: SubjectiveCriterion[];
    /** Ключ `${supervisorUserId}::${criterionId}` -> рядок числа (1..5) */
    subjectiveScores: Record<string, string>;
}

interface TopsisSelectionViewProps {
    campaignId: number;
    supervisors: CampaignSupervisorItem[];
    maxActiveRequests: number;
    pendingSupervisorIds: Set<number>;
    limitReached: boolean;
    onRequestSupervisor: (sup: CampaignSupervisorItem) => void;
}

type PresetId = 'balanced' | 'research' | 'communication' | 'results';

const PRESETS: Array<{ id: PresetId; label: string; icon: string; hint: string }> = [
    {
        id: 'balanced',
        label: 'Збалансований',
        icon: 'bi-sliders',
        hint: 'Рівна вага (5) для всіх критеріїв',
    },
    {
        id: 'research',
        label: 'Науковий фокус',
        icon: 'bi-journal-richtext',
        hint: 'Акцент на публікаціях, досвіді та науковій підтримці',
    },
    {
        id: 'communication',
        label: 'Комфортна комунікація',
        icon: 'bi-chat-dots',
        hint: 'Акцент на доступності, оперативності та конструктивному зворотному зв’язку',
    },
    {
        id: 'results',
        label: 'Орієнтація на результат',
        icon: 'bi-trophy',
        hint: 'Акцент на балах захистів, дотриманні дедлайнів та чіткості вимог',
    },
];

const QUICK_SUBJECTIVE_SUGGESTIONS: Array<{ name: string; direction: TopsisDirection }> = [
    { name: 'Відповідність моїй темі', direction: 'max' },
    { name: 'Особисте враження після консультації', direction: 'max' },
    { name: 'Гнучкість графіку консультацій', direction: 'max' },
    { name: 'Складність вимог (бажано помірна)', direction: 'min' },
];

interface NumericBounds {
    min: number;
    max?: number;
    step: number;
    hint: string;
}

function getCriterionBounds(criterion: CampaignAnalyticsCriterion): NumericBounds {
    if (criterion.category === 'review') {
        return { min: 1, max: 5, step: 0.1, hint: 'Допустимі значення: від 1 до 5' };
    }
    if (criterion.key === 'C3' || criterion.key === 'C4') {
        return { min: 0, max: 100, step: 1, hint: 'Допустимі значення: від 0 до 100' };
    }
    return { min: 0, step: 1, hint: 'Допустимі значення: не менше 0' };
}

function parseBoundedNumber(
    raw: string | undefined,
    min: number,
    max?: number,
): { value: number | null; isInvalid: boolean } {
    const trimmed = (raw ?? '').trim();
    if (trimmed === '') {
        return { value: null, isInvalid: false };
    }
    const parsed = Number(trimmed.replace(',', '.'));
    if (!Number.isFinite(parsed) || parsed < min || (max !== undefined && parsed > max)) {
        return { value: null, isInvalid: true };
    }
    return { value: parsed, isInvalid: false };
}

function getNextSubjectiveId(criteria: SubjectiveCriterion[] | undefined): number {
    let maxNum = 0;
    for (const item of criteria ?? []) {
        const match = /^c_(\d+)$/.exec(item.id);
        if (match) {
            const num = Number(match[1]);
            if (num > maxNum) maxNum = num;
        }
    }
    return maxNum + 1;
}

function computePresetWeights(
    preset: PresetId,
    criteria: CampaignAnalyticsCriterion[],
): Record<string, number> {
    const out: Record<string, number> = {};
    for (const c of criteria) {
        if (preset === 'balanced') {
            out[c.key] = 5;
            continue;
        }
        const code = c.code.toUpperCase();
        if (preset === 'research') {
            if (code === 'C1') out[c.key] = 10;
            else if (code === 'C2' || code === 'C11') out[c.key] = 9;
            else if (code === 'C7') out[c.key] = 7;
            else out[c.key] = 4;
        } else if (preset === 'communication') {
            if (code === 'C5' || code === 'C6') out[c.key] = 10;
            else if (code === 'C9' || code === 'C10') out[c.key] = 9;
            else if (code === 'C8') out[c.key] = 8;
            else if (code === 'C1') out[c.key] = 3;
            else if (code === 'C2') out[c.key] = 4;
            else out[c.key] = 5;
        } else {
            if (code === 'C3' || code === 'C4') out[c.key] = 10;
            else if (code === 'C7' || code === 'C8') out[c.key] = 8;
            else if (code === 'C2') out[c.key] = 7;
            else out[c.key] = 5;
        }
    }
    return out;
}

function buildDefaultDirections(
    criteria: CampaignAnalyticsCriterion[],
): Record<string, TopsisDirection> {
    const out: Record<string, TopsisDirection> = {};
    for (const c of criteria) {
        out[c.key] = c.direction;
    }
    return out;
}

function StarRatingDisplay({ rating }: { rating: number }) {
    const fullStars = Math.floor(rating);
    const hasHalf = rating - fullStars >= 0.3 && rating - fullStars < 0.8;
    const adjustedFull = rating - fullStars >= 0.8 ? fullStars + 1 : fullStars;

    return (
        <span
            className="d-inline-flex align-items-center gap-1"
            title={`Рейтинг відповідності: ${rating.toFixed(1)} з 5`}
        >
            <span className="text-warning" aria-hidden="true">
                {[1, 2, 3, 4, 5].map((idx) => {
                    if (idx <= adjustedFull) {
                        return <i key={idx} className="bi bi-star-fill" />;
                    }
                    if (idx === adjustedFull + 1 && hasHalf) {
                        return <i key={idx} className="bi bi-star-half" />;
                    }
                    return <i key={idx} className="bi bi-star" />;
                })}
            </span>
            <span className="fw-bold ms-1">{rating.toFixed(1)}</span>
        </span>
    );
}

function formatMetricValue(val: number | null, unit: string): string {
    if (val === null || !Number.isFinite(val)) return 'Немає даних';
    return unit ? `${val} ${unit}` : String(val);
}

interface TopsisSelectionWorkspaceProps extends TopsisSelectionViewProps {
    analytics: CampaignAnalyticsResponse;
    initialSavedState: Partial<PersistedSelectionState> | null;
}

function TopsisSelectionWorkspace({
    campaignId,
    supervisors,
    maxActiveRequests,
    pendingSupervisorIds,
    limitReached,
    onRequestSupervisor,
    analytics,
    initialSavedState,
}: TopsisSelectionWorkspaceProps) {
    const queryClient = useQueryClient();

    const [phase, setPhase] = useState<'phase1' | 'phase2'>('phase1');
    const [activePreset, setActivePreset] = useState<PresetId | null>(() =>
        initialSavedState ? null : 'balanced',
    );
    const [weights, setWeights] = useState<Record<string, number>>(() => ({
        ...computePresetWeights('balanced', analytics.criteria),
        ...(initialSavedState?.weights ?? {}),
    }));
    const [directions, setDirections] = useState<Record<string, TopsisDirection>>(() => ({
        ...buildDefaultDirections(analytics.criteria),
        ...(initialSavedState?.directions ?? {}),
    }));
    const [usePoolAverageForMissing, setUsePoolAverageForMissing] = useState<boolean>(() =>
        typeof initialSavedState?.usePoolAverageForMissing === 'boolean'
            ? initialSavedState.usePoolAverageForMissing
            : true,
    );
    const [manualMissingValues, setManualMissingValues] = useState<Record<string, string>>(() =>
        initialSavedState?.manualMissingValues &&
        typeof initialSavedState.manualMissingValues === 'object'
            ? initialSavedState.manualMissingValues
            : {},
    );
    const [showMissingEditor, setShowMissingEditor] = useState(false);
    const [onlyAvailable, setOnlyAvailable] = useState<boolean>(() =>
        typeof initialSavedState?.onlyAvailable === 'boolean'
            ? initialSavedState.onlyAvailable
            : false,
    );

    const [shortlistIds, setShortlistIds] = useState<number[]>(() =>
        Array.isArray(initialSavedState?.shortlistIds)
            ? initialSavedState.shortlistIds.filter((id): id is number => typeof id === 'number')
            : [],
    );
    const [subjectiveCriteria, setSubjectiveCriteria] = useState<SubjectiveCriterion[]>(() =>
        Array.isArray(initialSavedState?.subjectiveCriteria)
            ? initialSavedState.subjectiveCriteria
            : [],
    );
    const [subjectiveScores, setSubjectiveScores] = useState<Record<string, string>>(() =>
        initialSavedState?.subjectiveScores &&
        typeof initialSavedState.subjectiveScores === 'object'
            ? initialSavedState.subjectiveScores
            : {},
    );
    const [newCritName, setNewCritName] = useState('');
    const [newCritDirection, setNewCritDirection] = useState<TopsisDirection>('max');

    const [savingSession, setSavingSession] = useState(false);
    const [saveMessage, setSaveMessage] = useState<string | null>(null);
    const [saveError, setSaveError] = useState<string | null>(null);

    const nextSubIdRef = useRef(getNextSubjectiveId(initialSavedState?.subjectiveCriteria));

    const supervisorById = useMemo(
        () => new Map(supervisors.map((s) => [s.userId, s])),
        [supervisors],
    );

    const analyticsBySupervisorId = useMemo(
        () => new Map(analytics.supervisors.map((s) => [s.userId, s])),
        [analytics],
    );

    const shortlistSet = useMemo(() => new Set(shortlistIds), [shortlistIds]);

    const candidateSupervisors = useMemo(() => {
        return supervisors.filter((s) => {
            if (!onlyAvailable) return true;
            return s.remainingSlots === null || s.remainingSlots > 0;
        });
    }, [supervisors, onlyAvailable]);

    const criteriaList = analytics.criteria;

    // Виявляємо всі пропуски (null) у поточному пулі кандидатів для активних критеріїв (weight > 0)
    const missingCells = useMemo(() => {
        const list: Array<{
            supervisor: CampaignSupervisorItem;
            criterion: CampaignAnalyticsCriterion;
            cellKey: string;
        }> = [];

        for (const sup of candidateSupervisors) {
            const supStats = analyticsBySupervisorId.get(sup.userId);
            for (const c of criteriaList) {
                const w = weights[c.key] ?? 5;
                if (w <= 0) continue;
                const raw = supStats?.metrics[c.key] ?? null;
                if (raw === null) {
                    list.push({
                        supervisor: sup,
                        criterion: c,
                        cellKey: `${sup.userId}::${c.key}`,
                    });
                }
            }
        }
        return list;
    }, [candidateSupervisors, analyticsBySupervisorId, criteriaList, weights]);

    // Розрахунок Фази 1 (TOPSIS по C_об)
    const phase1Result = useMemo(() => {
        const critInputs = criteriaList.map((c) => ({
            id: c.key,
            direction: directions[c.key] ?? c.direction,
            weight: weights[c.key] ?? 5,
        }));

        const altInputs = candidateSupervisors.map((sup) => {
            const supStats = analyticsBySupervisorId.get(sup.userId);
            const values = criteriaList.map((c) => {
                const raw = supStats?.metrics[c.key] ?? null;
                if (raw !== null) return raw;
                const bounds = getCriterionBounds(c);
                return parseBoundedNumber(
                    manualMissingValues[`${sup.userId}::${c.key}`],
                    bounds.min,
                    bounds.max,
                ).value;
            });
            return { id: sup.userId, values };
        });

        return calculateTopsis(altInputs, critInputs, {
            missingValueStrategy: usePoolAverageForMissing ? 'pool_average' : 'zero',
        });
    }, [
        criteriaList,
        directions,
        weights,
        candidateSupervisors,
        analyticsBySupervisorId,
        manualMissingValues,
        usePoolAverageForMissing,
    ]);

    const noDataCriterionKeys = useMemo(
        () =>
            new Set(
                phase1Result.excludedCriteria
                    .filter((ex) => ex.reason === 'no_data')
                    .map((ex) => ex.id),
            ),
        [phase1Result.excludedCriteria],
    );

    const shortlistedSupervisors = useMemo(
        () =>
            shortlistIds
                .map((id) => supervisorById.get(id))
                .filter((s): s is CampaignSupervisorItem => Boolean(s)),
        [shortlistIds, supervisorById],
    );

    // Розрахунок Фази 2 (TOPSIS по C_об ∪ C_суб на множині фіналістів A^ф).
    // Для об’єктивних критеріїв при увімкненій опції «середнє по пулу» використовуємо середнє
    // повного пулу кампанії з Фази 1, а не середнє 2–3 фіналістів (інакше пропуск копіює бал конкурента).
    const phase2Data = useMemo(() => {
        const objectiveInputs = criteriaList.map((c) => ({
            id: c.key,
            direction: directions[c.key] ?? c.direction,
            weight: weights[c.key] ?? 5,
        }));
        const subjectiveInputs = subjectiveCriteria.map((sc) => ({
            id: `sub_${sc.id}`,
            direction: sc.direction,
            weight: sc.weight,
        }));

        const allInputs = [...objectiveInputs, ...subjectiveInputs];
        const objImputedBySup = new Map<number, number>();

        const altInputs = shortlistedSupervisors.map((sup) => {
            const supStats = analyticsBySupervisorId.get(sup.userId);
            let preImputedCount = 0;

            const objValues = criteriaList.map((c) => {
                const raw = supStats?.metrics[c.key] ?? null;
                if (raw !== null) return raw;

                const bounds = getCriterionBounds(c);
                const manualVal = parseBoundedNumber(
                    manualMissingValues[`${sup.userId}::${c.key}`],
                    bounds.min,
                    bounds.max,
                ).value;
                if (manualVal !== null) return manualVal;

                if (usePoolAverageForMissing) {
                    const poolAvg = phase1Result.poolAverages[c.key];
                    if (poolAvg !== null && poolAvg !== undefined) {
                        if ((weights[c.key] ?? 5) > 0) {
                            preImputedCount += 1;
                        }
                        return poolAvg;
                    }
                }
                return null;
            });

            objImputedBySup.set(sup.userId, preImputedCount);

            const subValues = subjectiveCriteria.map(
                (sc) => parseBoundedNumber(subjectiveScores[`${sup.userId}::${sc.id}`], 1, 5).value,
            );

            return { id: sup.userId, values: [...objValues, ...subValues] };
        });

        const result = calculateTopsis(altInputs, allInputs, {
            missingValueStrategy: usePoolAverageForMissing ? 'pool_average' : 'zero',
        });

        return { result, objImputedBySup };
    }, [
        criteriaList,
        directions,
        weights,
        subjectiveCriteria,
        shortlistedSupervisors,
        analyticsBySupervisorId,
        manualMissingValues,
        subjectiveScores,
        usePoolAverageForMissing,
        phase1Result.poolAverages,
    ]);

    const {
        visibleItems: visibleRanked,
        hasMore: hasMoreRanked,
        remainingCount: remainingRankedCount,
        nextBatchSize: nextRankedBatch,
        loadMore: loadMoreRanked,
        sentinelRef: rankedSentinelRef,
    } = useProgressiveList(phase1Result.ranked, {
        initialCount: 24,
        step: 24,
    });

    const {
        visibleItems: visibleMissingCells,
        hasMore: hasMoreMissingCells,
        remainingCount: remainingMissingCellsCount,
        nextBatchSize: nextMissingCellsBatch,
        loadMore: loadMoreMissingCells,
        sentinelRef: missingCellsSentinelRef,
    } = useProgressiveList(missingCells, {
        initialCount: 30,
        step: 30,
    });

    const applyPreset = (presetId: PresetId) => {
        setActivePreset(presetId);
        setWeights(computePresetWeights(presetId, criteriaList));
    };

    const toggleShortlist = (userId: number) => {
        setShortlistIds((prev) =>
            prev.includes(userId) ? prev.filter((id) => id !== userId) : [...prev, userId],
        );
    };

    const addTopThreeToShortlist = () => {
        const topIds = phase1Result.ranked.slice(0, 3).map((r) => r.id);
        setShortlistIds((prev) => Array.from(new Set([...prev, ...topIds])));
    };

    const addSubjectiveCriterion = (name: string, direction: TopsisDirection) => {
        const trimmed = name.trim();
        if (!trimmed) return;
        const id = `c_${nextSubIdRef.current}`;
        nextSubIdRef.current += 1;
        setSubjectiveCriteria((prev) => [
            ...prev,
            { id, name: trimmed, direction, weight: 5 },
        ]);
        setNewCritName('');
    };

    const removeSubjectiveCriterion = (id: string) => {
        setSubjectiveCriteria((prev) => prev.filter((c) => c.id !== id));
        const suffix = `::${id}`;
        setSubjectiveScores((prev) => {
            const next: Record<string, string> = {};
            for (const [k, v] of Object.entries(prev)) {
                if (!k.endsWith(suffix)) {
                    next[k] = v;
                }
            }
            return next;
        });
    };

    const handleSaveSession = async () => {
        setSaveError(null);
        setSaveMessage(null);
        setSavingSession(true);
        try {
            const state: PersistedSelectionState = {
                weights,
                directions,
                usePoolAverageForMissing,
                manualMissingValues,
                onlyAvailable,
                shortlistIds,
                subjectiveCriteria,
                subjectiveScores,
            };
            const saved = await saveSelectionSession(
                campaignId,
                state as unknown as Record<string, unknown>,
            );
            queryClient.setQueryData(campaignSelectionSessionKey(campaignId), saved);
            setSaveMessage('Налаштування підбору та шортлист збережено.');
        } catch (err) {
            setSaveError(
                err instanceof ApiError
                    ? err.message
                    : 'Не вдалося зберегти сесію підбору.',
            );
        } finally {
            setSavingSession(false);
        }
    };

    const noDataCriteriaNames = useMemo(
        () =>
            criteriaList
                .filter((c) => noDataCriterionKeys.has(c.key))
                .map((c) => c.name),
        [criteriaList, noDataCriterionKeys],
    );

    const renderRankedCard = (
        entry: { id: number; rank: number; starRating: number; imputedCount: number },
        showShortlistToggle: boolean,
    ) => {
        const sup = supervisorById.get(entry.id);
        if (!sup) return null;
        const supStats = analyticsBySupervisorId.get(entry.id);
        const isFull = sup.remainingSlots !== null && sup.remainingSlots <= 0;
        const alreadyRequested = pendingSupervisorIds.has(sup.userId);
        const inShortlist = shortlistSet.has(sup.userId);
        const disableApply = isFull || limitReached;

        const rankBadgeBg =
            entry.rank === 1
                ? 'warning'
                : entry.rank === 2
                  ? 'secondary'
                  : entry.rank === 3
                    ? 'info'
                    : 'light';
        const rankBadgeText = entry.rank === 1 || entry.rank > 3 ? 'dark' : undefined;

        const c3 = supStats?.metrics['C3'] ?? null;
        const c4 = supStats?.metrics['C4'] ?? null;

        return (
            <Card key={sup.userId} className="border-0 shadow-sm">
                <Card.Body className="p-3 p-md-4">
                    <div className="d-flex flex-column flex-md-row justify-content-between gap-3">
                        <div className="flex-grow-1">
                            <div className="d-flex flex-wrap align-items-center gap-2 mb-1">
                                <Badge
                                    bg={rankBadgeBg}
                                    text={rankBadgeText}
                                    className="fs-6 px-2 py-1"
                                >
                                    #{entry.rank}
                                </Badge>
                                <h6 className="fw-bold mb-0 fs-5">{formatFullName(sup)}</h6>
                                <div className="ms-md-2">
                                    <StarRatingDisplay rating={entry.starRating} />
                                </div>
                            </div>

                            {(sup.position || sup.academicDegree || sup.academicTitle) && (
                                <div className="small text-muted mb-1">
                                    {[sup.position, sup.academicDegree, sup.academicTitle]
                                        .filter(Boolean)
                                        .join(' · ')}
                                </div>
                            )}

                            {sup.department && (
                                <div className="small text-muted mb-2">
                                    <i className="bi bi-building me-1" />
                                    {sup.department.shortName
                                        ? `${sup.department.shortName} — `
                                        : ''}
                                    {sup.department.name}
                                </div>
                            )}

                            <div className="d-flex flex-wrap gap-2 small mb-2">
                                <Badge bg="light" text="dark" className="border fw-normal">
                                    Публікації: <strong>{sup.publicationsCount}</strong>
                                </Badge>
                                <Badge bg="light" text="dark" className="border fw-normal">
                                    Досвід керівництва:{' '}
                                    <strong>
                                        {sup.priorSupervisedCount +
                                            (supStats?.historicalDefendedCount ?? 0)}
                                    </strong>
                                </Badge>
                                {c3 !== null && (
                                    <Badge bg="light" text="dark" className="border fw-normal">
                                        Сер. бал захистів: <strong>{c3}</strong>
                                    </Badge>
                                )}
                                {c4 !== null && (
                                    <Badge bg="light" text="dark" className="border fw-normal">
                                        Дедлайни: <strong>{c4}%</strong>
                                    </Badge>
                                )}
                                <Badge bg="light" text="dark" className="border fw-normal">
                                    Анонімних відгуків:{' '}
                                    <strong>{supStats?.reviewsCount ?? 0}</strong>
                                </Badge>
                            </div>

                            {sup.researchInterests && (
                                <div className="small text-body-secondary mb-1">
                                    <i className="bi bi-lightbulb me-1 text-warning" />
                                    {sup.researchInterests}
                                </div>
                            )}

                            {sup.note && (
                                <div className="small text-muted">
                                    <i className="bi bi-bookmark-star me-1 text-primary" />
                                    {sup.note}
                                </div>
                            )}

                            {entry.imputedCount > 0 && (
                                <div className="small text-muted mt-2">
                                    <i className="bi bi-info-circle me-1" />
                                    Для {entry.imputedCount} критеріїв без статистики використано{' '}
                                    {usePoolAverageForMissing
                                        ? 'середнє по пулу'
                                        : 'значення 0 (можна задати вручну вище)'}
                                    .
                                </div>
                            )}
                        </div>

                        <div className="d-flex flex-row flex-md-column align-items-center align-items-md-end justify-content-between gap-2 flex-shrink-0">
                            <div>
                                {sup.effectiveQuota === null ? (
                                    <Badge bg="success-subtle" text="success">
                                        Без ліміту
                                    </Badge>
                                ) : isFull ? (
                                    <Badge bg="secondary">Місць немає</Badge>
                                ) : (
                                    <Badge bg="primary-subtle" text="primary">
                                        Вільно {sup.remainingSlots} з {sup.effectiveQuota}
                                    </Badge>
                                )}
                            </div>

                            <div className="d-flex flex-wrap gap-2 justify-content-end">
                                {showShortlistToggle && (
                                    <Button
                                        size="sm"
                                        variant={inShortlist ? 'warning' : 'outline-secondary'}
                                        onClick={() => toggleShortlist(sup.userId)}
                                    >
                                        <i
                                            className={`bi ${inShortlist ? 'bi-bookmark-check-fill' : 'bi-bookmark-plus'} me-1`}
                                        />
                                        {inShortlist ? 'У шортлисті' : 'До шортлиста'}
                                    </Button>
                                )}

                                {alreadyRequested ? (
                                    <Badge bg="primary-subtle" text="primary" className="py-2 px-2">
                                        <i className="bi bi-hourglass-split me-1" />
                                        Заявку надіслано
                                    </Badge>
                                ) : (
                                    <Button
                                        size="sm"
                                        variant={disableApply ? 'outline-secondary' : 'primary'}
                                        disabled={disableApply}
                                        title={
                                            isFull
                                                ? 'У цього керівника немає вільних місць'
                                                : limitReached
                                                  ? `Досягнуто ліміт активних заявок (${maxActiveRequests})`
                                                  : undefined
                                        }
                                        onClick={() => onRequestSupervisor(sup)}
                                    >
                                        <i className="bi bi-send me-1" />
                                        Подати заявку
                                    </Button>
                                )}
                            </div>
                        </div>
                    </div>
                </Card.Body>
            </Card>
        );
    };

    return (
        <div className="d-flex flex-column gap-4">
            <Card className="border-0 shadow-sm">
                <Card.Body className="d-flex flex-column flex-md-row align-items-md-center justify-content-between gap-3">
                    <Nav
                        variant="pills"
                        activeKey={phase}
                        onSelect={(k) => {
                            if (k === 'phase1' || k === 'phase2') setPhase(k);
                        }}
                    >
                        <Nav.Item>
                            <Nav.Link eventKey="phase1">
                                <i className="bi bi-1-circle me-2" />
                                Фаза 1: Попередній відбір
                            </Nav.Link>
                        </Nav.Item>
                        <Nav.Item>
                            <Nav.Link eventKey="phase2">
                                <i className="bi bi-2-circle me-2" />
                                Фаза 2: Фінальне порівняння
                                <Badge
                                    bg={phase === 'phase2' ? 'light' : 'primary'}
                                    text={phase === 'phase2' ? 'dark' : undefined}
                                    className="ms-2"
                                >
                                    {shortlistedSupervisors.length}
                                </Badge>
                            </Nav.Link>
                        </Nav.Item>
                    </Nav>

                    <div className="d-flex flex-wrap align-items-center gap-2">
                        <Button
                            size="sm"
                            variant="outline-primary"
                            disabled={savingSession}
                            onClick={handleSaveSession}
                        >
                            {savingSession ? (
                                <>
                                    <Spinner size="sm" className="me-1" />
                                    Збереження…
                                </>
                            ) : (
                                <>
                                    <i className="bi bi-cloud-check me-1" />
                                    Зберегти налаштування
                                </>
                            )}
                        </Button>
                    </div>
                </Card.Body>
            </Card>

            {saveError && (
                <Alert
                    variant="danger"
                    dismissible
                    onClose={() => setSaveError(null)}
                    className="mb-0"
                >
                    {saveError}
                </Alert>
            )}
            {saveMessage && (
                <Alert
                    variant="success"
                    dismissible
                    onClose={() => setSaveMessage(null)}
                    className="mb-0"
                >
                    <i className="bi bi-check-circle-fill me-2" />
                    {saveMessage}
                </Alert>
            )}

            {phase === 'phase1' ? (
                <>
                    <Card className="border-0 shadow-sm">
                        <Card.Header className="bg-white py-3 d-flex flex-wrap align-items-center justify-content-between gap-2">
                            <div>
                                <h5 className="mb-0 fw-bold fs-6">
                                    Пріоритети критеріїв оцінювання
                                </h5>
                                <div className="small text-muted">
                                    Оберіть готовий профіль або налаштуйте важливість кожного
                                    критерію (0 — ігнорувати, 10 — найвищий пріоритет).
                                </div>
                            </div>
                            <Form.Check
                                type="switch"
                                id="topsis-only-available"
                                label="Лише з вільними місцями"
                                checked={onlyAvailable}
                                onChange={(e) => setOnlyAvailable(e.target.checked)}
                                className="small mb-0"
                            />
                        </Card.Header>
                        <Card.Body>
                            <div className="d-flex flex-wrap gap-2 mb-4">
                                {PRESETS.map((preset) => (
                                    <Button
                                        key={preset.id}
                                        size="sm"
                                        variant={
                                            activePreset === preset.id
                                                ? 'primary'
                                                : 'outline-secondary'
                                        }
                                        onClick={() => applyPreset(preset.id)}
                                        title={preset.hint}
                                    >
                                        <i className={`bi ${preset.icon} me-1`} />
                                        {preset.label}
                                    </Button>
                                ))}
                            </div>

                            <Row className="g-3">
                                {criteriaList.map((c) => {
                                    const weight = weights[c.key] ?? 5;
                                    const dir = directions[c.key] ?? c.direction;
                                    const hasNoData = noDataCriterionKeys.has(c.key);
                                    return (
                                        <Col key={c.key} md={6}>
                                            <div
                                                className={`border rounded-3 p-3 h-100 ${weight === 0 || hasNoData ? 'bg-light text-muted' : ''}`}
                                            >
                                                <div className="d-flex align-items-start justify-content-between gap-2 mb-1">
                                                    <div className="fw-semibold small">{c.name}</div>
                                                    <div className="d-flex align-items-center gap-1 flex-shrink-0">
                                                        <ButtonGroup size="sm">
                                                            <Button
                                                                type="button"
                                                                variant={
                                                                    dir === 'max'
                                                                        ? 'primary'
                                                                        : 'outline-secondary'
                                                                }
                                                                onClick={() => {
                                                                    setActivePreset(null);
                                                                    setDirections((prev) => ({
                                                                        ...prev,
                                                                        [c.key]: 'max',
                                                                    }));
                                                                }}
                                                                title="Чим більше значення, тим краще"
                                                            >
                                                                ↑
                                                            </Button>
                                                            <Button
                                                                type="button"
                                                                variant={
                                                                    dir === 'min'
                                                                        ? 'primary'
                                                                        : 'outline-secondary'
                                                                }
                                                                onClick={() => {
                                                                    setActivePreset(null);
                                                                    setDirections((prev) => ({
                                                                        ...prev,
                                                                        [c.key]: 'min',
                                                                    }));
                                                                }}
                                                                title="Чим менше значення, тим краще"
                                                            >
                                                                ↓
                                                            </Button>
                                                        </ButtonGroup>
                                                        <Badge
                                                            bg={weight === 0 ? 'secondary' : 'primary'}
                                                            style={{ minWidth: '30px' }}
                                                        >
                                                            {weight}
                                                        </Badge>
                                                    </div>
                                                </div>

                                                <Form.Range
                                                    min={0}
                                                    max={10}
                                                    step={1}
                                                    value={weight}
                                                    onChange={(e) => {
                                                        setActivePreset(null);
                                                        setWeights((prev) => ({
                                                            ...prev,
                                                            [c.key]: Number(e.target.value),
                                                        }));
                                                    }}
                                                    aria-label={`Вага критерію ${c.name}`}
                                                />

                                                {hasNoData && (
                                                    <div className="small text-warning-emphasis">
                                                        <i className="bi bi-exclamation-circle me-1" />
                                                        Поки що немає статистики в пулі — критерій
                                                        виключено з розрахунку.
                                                    </div>
                                                )}
                                            </div>
                                        </Col>
                                    );
                                })}
                            </Row>
                        </Card.Body>
                    </Card>

                    {missingCells.length > 0 && (
                        <Card className="border-warning-subtle border shadow-sm">
                            <Card.Body>
                                <div className="d-flex flex-column flex-md-row align-items-md-center justify-content-between gap-2">
                                    <div>
                                        <div className="fw-bold small text-warning-emphasis mb-1">
                                            <i className="bi bi-question-circle me-2" />
                                            У частини керівників ще немає повної статистики (
                                            {missingCells.length} пропусків)
                                        </div>
                                        <div className="small text-muted">
                                            Ви самі вирішуєте, як враховувати пропущені оцінки:
                                            підставити середнє по пулу чи ввести власні значення.
                                        </div>
                                    </div>
                                    <div className="d-flex flex-wrap align-items-center gap-3">
                                        <Form.Check
                                            type="checkbox"
                                            id="use-pool-avg-checkbox"
                                            label="Підставляти середнє по пулу"
                                            checked={usePoolAverageForMissing}
                                            onChange={(e) =>
                                                setUsePoolAverageForMissing(e.target.checked)
                                            }
                                            className="small fw-semibold mb-0"
                                        />
                                        <Button
                                            size="sm"
                                            variant="outline-secondary"
                                            onClick={() => setShowMissingEditor((prev) => !prev)}
                                        >
                                            {showMissingEditor
                                                ? 'Сховати ручне введення'
                                                : 'Заповнити вручну'}
                                        </Button>
                                    </div>
                                </div>

                                {showMissingEditor && (
                                    <div className="mt-3 pt-3 border-top">
                                        <Table size="sm" responsive className="mb-0 align-middle">
                                            <thead className="table-light">
                                                <tr>
                                                    <th>Керівник</th>
                                                    <th>Критерій</th>
                                                    <th>Середнє по пулу</th>
                                                    <th style={{ width: '170px' }}>
                                                        Ваше значення
                                                    </th>
                                                </tr>
                                            </thead>
                                            <tbody>
                                                {visibleMissingCells.map(
                                                    ({ supervisor, criterion, cellKey }) => {
                                                        const poolAvg =
                                                            phase1Result.poolAverages[
                                                                criterion.key
                                                            ];
                                                        const bounds =
                                                            getCriterionBounds(criterion);
                                                        const rawInput =
                                                            manualMissingValues[cellKey] ?? '';
                                                        const { isInvalid } = parseBoundedNumber(
                                                            rawInput,
                                                            bounds.min,
                                                            bounds.max,
                                                        );
                                                        return (
                                                            <tr key={cellKey}>
                                                                <td className="small fw-medium">
                                                                    {formatFullName(supervisor)}
                                                                </td>
                                                                <td className="small">
                                                                    {criterion.name}
                                                                </td>
                                                                <td className="small text-muted">
                                                                    {poolAvg !== null &&
                                                                    poolAvg !== undefined
                                                                        ? formatMetricValue(
                                                                              Math.round(
                                                                                  poolAvg * 100,
                                                                              ) / 100,
                                                                              criterion.unit,
                                                                          )
                                                                        : 'Немає в пулі'}
                                                                </td>
                                                                <td>
                                                                    <Form.Control
                                                                        size="sm"
                                                                        type="number"
                                                                        min={bounds.min}
                                                                        max={bounds.max}
                                                                        step={bounds.step}
                                                                        isInvalid={isInvalid}
                                                                        title={bounds.hint}
                                                                        value={rawInput}
                                                                        onChange={(e) =>
                                                                            setManualMissingValues(
                                                                                (prev) => ({
                                                                                    ...prev,
                                                                                    [cellKey]:
                                                                                        e.target
                                                                                            .value,
                                                                                }),
                                                                            )
                                                                        }
                                                                        placeholder={
                                                                            usePoolAverageForMissing &&
                                                                            poolAvg !== null &&
                                                                            poolAvg !== undefined
                                                                                ? `Авто (${(Math.round(poolAvg * 10) / 10).toString()})`
                                                                                : '0'
                                                                        }
                                                                    />
                                                                    {isInvalid && (
                                                                        <div className="invalid-feedback d-block small">
                                                                            {bounds.hint}
                                                                        </div>
                                                                    )}
                                                                </td>
                                                            </tr>
                                                        );
                                                    },
                                                )}
                                            </tbody>
                                        </Table>
                                        {hasMoreMissingCells && (
                                            <div className="text-center mt-2">
                                                <div ref={missingCellsSentinelRef} />
                                                <Button
                                                    size="sm"
                                                    variant="outline-secondary"
                                                    onClick={loadMoreMissingCells}
                                                >
                                                    Показати ще {nextMissingCellsBatch} з{' '}
                                                    {remainingMissingCellsCount} пропусків
                                                </Button>
                                            </div>
                                        )}
                                    </div>
                                )}
                            </Card.Body>
                        </Card>
                    )}

                    {noDataCriteriaNames.length > 0 && phase1Result.noActiveCriteria && (
                        <Alert variant="warning" className="mb-0">
                            Жоден з обраних критеріїв не має ваги &gt; 0 або даних для порівняння.
                            Увімкніть хоча б один критерій із доступною статистикою.
                        </Alert>
                    )}

                    <div className="d-flex flex-wrap align-items-center justify-content-between gap-2">
                        <h5 className="fw-bold mb-0">
                            Рекомендований рейтинг керівників ({phase1Result.ranked.length})
                        </h5>
                        {phase1Result.ranked.length >= 2 && (
                            <div className="d-flex flex-wrap gap-2">
                                <Button
                                    size="sm"
                                    variant="outline-warning"
                                    onClick={addTopThreeToShortlist}
                                >
                                    <i className="bi bi-stars me-1" />
                                    Додати топ-3 до шортлиста
                                </Button>
                                {shortlistedSupervisors.length >= 2 && (
                                    <Button
                                        size="sm"
                                        variant="primary"
                                        onClick={() => setPhase('phase2')}
                                    >
                                        Перейти до Фази 2 ({shortlistedSupervisors.length}) →
                                    </Button>
                                )}
                            </div>
                        )}
                    </div>

                    {phase1Result.ranked.length === 0 ? (
                        <Card className="border-0 shadow-sm">
                            <Card.Body className="text-center py-5 text-muted">
                                Немає наукових керівників, що відповідають фільтру.
                            </Card.Body>
                        </Card>
                    ) : (
                        <>
                            <div className="d-flex flex-column gap-3">
                                {visibleRanked.map((entry) => renderRankedCard(entry, true))}
                            </div>
                            {hasMoreRanked && (
                                <div className="text-center">
                                    <div ref={rankedSentinelRef} />
                                    <Button
                                        size="sm"
                                        variant="outline-secondary"
                                        onClick={loadMoreRanked}
                                    >
                                        Показати ще {nextRankedBatch} (залишилось{' '}
                                        {remainingRankedCount})
                                    </Button>
                                </div>
                            )}
                        </>
                    )}
                </>
            ) : (
                <>
                    {shortlistedSupervisors.length < 2 ? (
                        <Card className="border-0 shadow-sm">
                            <Card.Body className="text-center py-5">
                                <i className="bi bi-bookmarks fs-1 text-secondary d-block mb-3" />
                                <h5 className="fw-bold mb-2">
                                    Оберіть щонайменше 2 керівників до шортлиста
                                </h5>
                                <p className="text-muted small mb-3">
                                    На Фазі 2 ви зможете порівняти фіналістів між собою за власними
                                    суб’єктивними критеріями (відповідність темі, враження від
                                    консультації тощо) у поєднанні з об’єктивною статистикою.
                                </p>
                                <div className="d-flex justify-content-center gap-2 flex-wrap">
                                    <Button
                                        variant="outline-primary"
                                        onClick={() => setPhase('phase1')}
                                    >
                                        ← Повернутися до Фази 1
                                    </Button>
                                    {phase1Result.ranked.length >= 2 && (
                                        <Button variant="primary" onClick={addTopThreeToShortlist}>
                                            <i className="bi bi-stars me-1" />
                                            Додати топ-3 з Фази 1
                                        </Button>
                                    )}
                                </div>
                            </Card.Body>
                        </Card>
                    ) : (
                        <>
                            <Card className="border-0 shadow-sm">
                                <Card.Header className="bg-white py-3 d-flex flex-wrap align-items-center justify-content-between gap-2">
                                    <div>
                                        <h5 className="mb-0 fw-bold fs-6">
                                            Власні (суб’єктивні) критерії порівняння
                                        </h5>
                                        <div className="small text-muted">
                                            Додайте особисті фактори й оцініть кожного фіналіста за
                                            шкалою від 1 до 5.
                                        </div>
                                    </div>
                                    <Button
                                        size="sm"
                                        variant="outline-secondary"
                                        onClick={() => setPhase('phase1')}
                                    >
                                        Змінити шортлист ({shortlistedSupervisors.length})
                                    </Button>
                                </Card.Header>
                                <Card.Body>
                                    <div className="d-flex flex-wrap gap-2 mb-3">
                                        {QUICK_SUBJECTIVE_SUGGESTIONS.filter(
                                            (sug) =>
                                                !subjectiveCriteria.some(
                                                    (sc) => sc.name === sug.name,
                                                ),
                                        ).map((sug) => (
                                            <Button
                                                key={sug.name}
                                                size="sm"
                                                variant="outline-primary"
                                                onClick={() =>
                                                    addSubjectiveCriterion(sug.name, sug.direction)
                                                }
                                            >
                                                <i className="bi bi-plus-lg me-1" />
                                                {sug.name}
                                            </Button>
                                        ))}
                                    </div>

                                    <Row className="g-2 align-items-end mb-4">
                                        <Col md={6}>
                                            <Form.Label
                                                htmlFor="new-sub-crit-name"
                                                className="small mb-1"
                                            >
                                                Додати власний критерій
                                            </Form.Label>
                                            <Form.Control
                                                id="new-sub-crit-name"
                                                size="sm"
                                                type="text"
                                                maxLength={120}
                                                value={newCritName}
                                                onChange={(e) => setNewCritName(e.target.value)}
                                                placeholder="Напр.: Досвід керівника з моїм стеком технологій"
                                            />
                                        </Col>
                                        <Col md={3}>
                                            <Form.Label
                                                htmlFor="new-sub-crit-dir"
                                                className="small mb-1"
                                            >
                                                Напрям
                                            </Form.Label>
                                            <Form.Select
                                                id="new-sub-crit-dir"
                                                size="sm"
                                                value={newCritDirection}
                                                onChange={(e) =>
                                                    setNewCritDirection(
                                                        e.target.value as TopsisDirection,
                                                    )
                                                }
                                            >
                                                <option value="max">Чим вище, тим краще</option>
                                                <option value="min">Чим нижче, тим краще</option>
                                            </Form.Select>
                                        </Col>
                                        <Col md={3}>
                                            <Button
                                                size="sm"
                                                variant="primary"
                                                className="w-100"
                                                disabled={!newCritName.trim()}
                                                onClick={() =>
                                                    addSubjectiveCriterion(
                                                        newCritName,
                                                        newCritDirection,
                                                    )
                                                }
                                            >
                                                <i className="bi bi-plus-circle me-1" />
                                                Додати
                                            </Button>
                                        </Col>
                                    </Row>

                                    {subjectiveCriteria.length > 0 && (
                                        <div className="d-flex flex-column gap-3">
                                            <Row className="g-2">
                                                {subjectiveCriteria.map((sc) => (
                                                    <Col key={sc.id} md={6}>
                                                        <div className="border rounded-3 p-2 px-3">
                                                            <div className="d-flex align-items-center justify-content-between gap-2 mb-1">
                                                                <span className="small fw-semibold">
                                                                    {sc.name}{' '}
                                                                    <span className="text-muted">
                                                                        (
                                                                        {sc.direction === 'max'
                                                                            ? '↑'
                                                                            : '↓'}
                                                                        )
                                                                    </span>
                                                                </span>
                                                                <div className="d-flex align-items-center gap-2">
                                                                    <Badge bg="primary">
                                                                        Вага: {sc.weight}
                                                                    </Badge>
                                                                    <Button
                                                                        size="sm"
                                                                        variant="link"
                                                                        className="text-danger p-0"
                                                                        onClick={() =>
                                                                            removeSubjectiveCriterion(
                                                                                sc.id,
                                                                            )
                                                                        }
                                                                        title="Видалити критерій"
                                                                    >
                                                                        <i className="bi bi-trash" />
                                                                    </Button>
                                                                </div>
                                                            </div>
                                                            <Form.Range
                                                                min={0}
                                                                max={10}
                                                                step={1}
                                                                value={sc.weight}
                                                                onChange={(e) => {
                                                                    const nextWeight = Number(
                                                                        e.target.value,
                                                                    );
                                                                    setSubjectiveCriteria((prev) =>
                                                                        prev.map((item) =>
                                                                            item.id === sc.id
                                                                                ? {
                                                                                      ...item,
                                                                                      weight: nextWeight,
                                                                                  }
                                                                                : item,
                                                                        ),
                                                                    );
                                                                }}
                                                            />
                                                        </div>
                                                    </Col>
                                                ))}
                                            </Row>

                                            <div className="table-responsive">
                                                <Table
                                                    bordered
                                                    size="sm"
                                                    className="mb-0 align-middle"
                                                >
                                                    <thead className="table-light">
                                                        <tr>
                                                            <th>Фіналіст</th>
                                                            {subjectiveCriteria.map((sc) => (
                                                                <th
                                                                    key={sc.id}
                                                                    className="text-center"
                                                                    style={{ minWidth: '140px' }}
                                                                >
                                                                    {sc.name} (1–5)
                                                                </th>
                                                            ))}
                                                            <th style={{ width: '48px' }} />
                                                        </tr>
                                                    </thead>
                                                    <tbody>
                                                        {shortlistedSupervisors.map((sup) => (
                                                            <tr key={sup.userId}>
                                                                <td className="fw-semibold small">
                                                                    {formatFullName(sup)}
                                                                </td>
                                                                {subjectiveCriteria.map((sc) => {
                                                                    const key = `${sup.userId}::${sc.id}`;
                                                                    const rawInput =
                                                                        subjectiveScores[key] ?? '';
                                                                    const { isInvalid } =
                                                                        parseBoundedNumber(
                                                                            rawInput,
                                                                            1,
                                                                            5,
                                                                        );
                                                                    return (
                                                                        <td key={sc.id}>
                                                                            <Form.Control
                                                                                size="sm"
                                                                                type="number"
                                                                                min={1}
                                                                                max={5}
                                                                                step={1}
                                                                                isInvalid={
                                                                                    isInvalid
                                                                                }
                                                                                title="Допустимі значення: від 1 до 5"
                                                                                value={rawInput}
                                                                                onChange={(e) =>
                                                                                    setSubjectiveScores(
                                                                                        (prev) => ({
                                                                                            ...prev,
                                                                                            [key]: e
                                                                                                .target
                                                                                                .value,
                                                                                        }),
                                                                                    )
                                                                                }
                                                                                placeholder="1–5"
                                                                            />
                                                                            {isInvalid && (
                                                                                <div className="invalid-feedback d-block small">
                                                                                    Від 1 до 5
                                                                                </div>
                                                                            )}
                                                                        </td>
                                                                    );
                                                                })}
                                                                <td className="text-center">
                                                                    <Button
                                                                        size="sm"
                                                                        variant="link"
                                                                        className="text-muted p-0"
                                                                        onClick={() =>
                                                                            toggleShortlist(
                                                                                sup.userId,
                                                                            )
                                                                        }
                                                                        title="Прибрати з шортлиста"
                                                                    >
                                                                        <i className="bi bi-x-lg" />
                                                                    </Button>
                                                                </td>
                                                            </tr>
                                                        ))}
                                                    </tbody>
                                                </Table>
                                            </div>
                                        </div>
                                    )}
                                </Card.Body>
                            </Card>

                            <h5 className="fw-bold mb-0">
                                Фінальний рейтинг шортлиста ({phase2Data.result.ranked.length})
                            </h5>
                            <div className="d-flex flex-column gap-3">
                                {phase2Data.result.ranked.map((entry) =>
                                    renderRankedCard(
                                        {
                                            ...entry,
                                            imputedCount:
                                                (phase2Data.objImputedBySup.get(entry.id) ?? 0) +
                                                entry.imputedCount,
                                        },
                                        false,
                                    ),
                                )}
                            </div>
                        </>
                    )}
                </>
            )}
        </div>
    );
}

export default function TopsisSelectionView(props: TopsisSelectionViewProps) {
    const {
        data: analytics,
        isPending: analyticsPending,
        isError: analyticsError,
    } = useQuery({
        queryKey: campaignAnalyticsKey(props.campaignId),
        queryFn: () => fetchCampaignAnalytics(props.campaignId),
    });

    const { data: sessionData, isPending: sessionPending } = useQuery({
        queryKey: campaignSelectionSessionKey(props.campaignId),
        queryFn: () => fetchSelectionSession(props.campaignId),
    });

    if (analyticsPending || sessionPending) {
        return (
            <Card className="border-0 shadow-sm">
                <Card.Body className="text-center py-5 text-muted">
                    <Spinner className="mb-2" />
                    <div>Завантаження показників керівників…</div>
                </Card.Body>
            </Card>
        );
    }

    if (analyticsError || !analytics) {
        return (
            <Alert variant="danger">
                Не вдалося завантажити аналітичні показники керівників для цієї кампанії.
            </Alert>
        );
    }

    const savedState =
        sessionData?.state && typeof sessionData.state === 'object'
            ? (sessionData.state as Partial<PersistedSelectionState>)
            : null;

    return (
        <TopsisSelectionWorkspace
            key={props.campaignId}
            {...props}
            analytics={analytics}
            initialSavedState={savedState}
        />
    );
}
