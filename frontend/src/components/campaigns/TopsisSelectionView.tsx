import { useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import Alert from 'react-bootstrap/Alert';
import Badge from 'react-bootstrap/Badge';
import Button from 'react-bootstrap/Button';
import ButtonGroup from 'react-bootstrap/ButtonGroup';
import Card from 'react-bootstrap/Card';
import Col from 'react-bootstrap/Col';
import Collapse from 'react-bootstrap/Collapse';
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
    type CampaignSupervisorAnalyticsItem,
    type CampaignSupervisorItem,
} from '../../api/campaigns';
import { ApiError } from '../../api/client';
import { useProgressiveList } from '../../hooks/useProgressiveList';
import {
    calculateTopsis,
    type TopsisDirection,
    type TopsisResult,
} from '../../utils/topsis';
import SearchInput from '../SearchInput';
import { formatFullName } from './campaignLabels';
import TopsisCriteriaWeightsGrid, { TopsisSegmentedSlider } from './TopsisCriteriaWeightsGrid';

type Stage1RankingMode = 'criteria' | 'reviews';

interface SubjectiveCriterion {
    id: string;
    name: string;
    direction: TopsisDirection;
    weight: number;
}

interface PersistedSelectionState {
    rankingMode?: Stage1RankingMode;
    weights: Record<string, number>;
    directions: Record<string, TopsisDirection>;
    usePoolAverageForMissing: boolean;
    manualMissingValues: Record<string, string>;
    onlyAvailable: boolean;
    shortlistIds: number[];
    includeObjectiveInPhase2?: boolean;
    compareWeights?: Record<string, number> | null;
    compareDirections?: Record<string, TopsisDirection> | null;
    phase2Calculated?: boolean;
    subjectiveCriteria: SubjectiveCriterion[];
    /** Ключ `${supervisorUserId}::${criterionId}` -> рядок числа (1..5) */
    subjectiveScores: Record<string, string>;
}

interface ActiveRequestEntry {
    status: 'pending' | 'queued';
    priority: number;
}

interface Phase2Snapshot {
    result: TopsisResult<number>;
    objImputedBySup: Map<number, number>;
    signature: string;
    usedObjective: boolean;
    activeObjectiveCount: number;
    activeSubjectiveCount: number;
}

interface RankedCardEntry {
    id: number;
    rank: number | null;
    starRating: number | null;
    ratingDecimals?: 1 | 2;
    ratingTooltip?: string;
    imputedCount: number;
}

interface TopsisSelectionViewProps {
    campaignId: number;
    supervisors: CampaignSupervisorItem[];
    maxActiveRequests: number;
    activeRequestBySupervisorId: Map<number, ActiveRequestEntry>;
    nextPriority: number;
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

function detectMatchingPreset(
    weights: Record<string, number>,
    directions: Record<string, TopsisDirection>,
    criteria: CampaignAnalyticsCriterion[],
): PresetId | null {
    if (criteria.length === 0) return 'balanced';
    const hasDefaultDirections = criteria.every(
        (c) => (directions[c.key] ?? c.direction) === c.direction,
    );
    if (!hasDefaultDirections) return null;

    for (const preset of PRESETS) {
        const expected = computePresetWeights(preset.id, criteria);
        const matches = criteria.every((c) => (weights[c.key] ?? 5) === expected[c.key]);
        if (matches) return preset.id;
    }
    return null;
}

function runPhase2Calculation(params: {
    shortlistedSupervisors: CampaignSupervisorItem[];
    criteriaList: CampaignAnalyticsCriterion[];
    includeObjectiveInPhase2: boolean;
    compareWeights: Record<string, number>;
    compareDirections: Record<string, TopsisDirection>;
    subjectiveCriteria: SubjectiveCriterion[];
    subjectiveScores: Record<string, string>;
    analyticsBySupervisorId: Map<number, CampaignSupervisorAnalyticsItem>;
    manualMissingValues: Record<string, string>;
    usePoolAverageForMissing: boolean;
    phase1PoolAverages: Record<string, number | null>;
    signature: string;
}): Phase2Snapshot {
    const {
        shortlistedSupervisors,
        criteriaList,
        includeObjectiveInPhase2,
        compareWeights,
        compareDirections,
        subjectiveCriteria,
        subjectiveScores,
        analyticsBySupervisorId,
        manualMissingValues,
        usePoolAverageForMissing,
        phase1PoolAverages,
        signature,
    } = params;

    const objectiveInputs = includeObjectiveInPhase2
        ? criteriaList.map((c) => ({
              id: c.key,
              direction: compareDirections[c.key] ?? c.direction,
              weight: compareWeights[c.key] ?? 5,
          }))
        : [];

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

        const objValues = includeObjectiveInPhase2
            ? criteriaList.map((c) => {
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
                      const poolAvg = phase1PoolAverages[c.key];
                      if (poolAvg !== null && poolAvg !== undefined) {
                          if ((compareWeights[c.key] ?? 5) > 0) {
                              preImputedCount += 1;
                          }
                          return poolAvg;
                      }
                  }
                  return null;
              })
            : [];

        objImputedBySup.set(sup.userId, preImputedCount);

        const subValues = subjectiveCriteria.map(
            (sc) => parseBoundedNumber(subjectiveScores[`${sup.userId}::${sc.id}`], 1, 5).value,
        );

        return { id: sup.userId, values: [...objValues, ...subValues] };
    });

    const result = calculateTopsis(altInputs, allInputs, {
        missingValueStrategy: usePoolAverageForMissing ? 'pool_average' : 'zero',
    });

    const activeObjectiveCount = result.activeCriteriaIds.filter(
        (id) => !id.startsWith('sub_'),
    ).length;
    const activeSubjectiveCount = result.activeCriteriaIds.filter((id) =>
        id.startsWith('sub_'),
    ).length;

    return {
        result,
        objImputedBySup,
        signature,
        usedObjective: includeObjectiveInPhase2,
        activeObjectiveCount,
        activeSubjectiveCount,
    };
}

function StarRatingDisplay({
    rating,
    decimals = 1,
    tooltip,
}: {
    rating: number;
    decimals?: 1 | 2;
    tooltip?: string;
}) {
    const fullStars = Math.floor(rating);
    const hasHalf = rating - fullStars >= 0.3 && rating - fullStars < 0.8;
    const adjustedFull = rating - fullStars >= 0.8 ? fullStars + 1 : fullStars;
    const formatted = rating.toFixed(decimals);

    return (
        <span
            className="d-inline-flex align-items-center gap-1"
            title={tooltip ?? `Рейтинг відповідності: ${formatted} з 5`}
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
            <span className="fw-bold ms-1">{formatted}</span>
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
    activeRequestBySupervisorId,
    nextPriority,
    limitReached,
    onRequestSupervisor,
    analytics,
    initialSavedState,
}: TopsisSelectionWorkspaceProps) {
    const queryClient = useQueryClient();

    const [viewMode, setViewMode] = useState<'list' | 'compare'>('list');
    const [rankingMode, setRankingMode] = useState<Stage1RankingMode>(() =>
        initialSavedState?.rankingMode === 'reviews' ? 'reviews' : 'criteria',
    );
    const [showRankingSettings, setShowRankingSettings] = useState(false);
    const [searchQuery, setSearchQuery] = useState('');

    // Параметри Етапу 1 (загальний рейтинг пулу)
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

    // Параметри Етапу 2 (порівняння обраних)
    const [shortlistIds, setShortlistIds] = useState<number[]>(() =>
        Array.isArray(initialSavedState?.shortlistIds)
            ? initialSavedState.shortlistIds.filter((id): id is number => typeof id === 'number')
            : [],
    );
    const [includeObjectiveInPhase2, setIncludeObjectiveInPhase2] = useState<boolean>(() =>
        typeof initialSavedState?.includeObjectiveInPhase2 === 'boolean'
            ? initialSavedState.includeObjectiveInPhase2
            : true,
    );
    const [compareWeights, setCompareWeights] = useState<Record<string, number> | null>(() =>
        initialSavedState?.compareWeights &&
        typeof initialSavedState.compareWeights === 'object'
            ? initialSavedState.compareWeights
            : null,
    );
    const [compareDirections, setCompareDirections] = useState<
        Record<string, TopsisDirection> | null
    >(() =>
        initialSavedState?.compareDirections &&
        typeof initialSavedState.compareDirections === 'object'
            ? initialSavedState.compareDirections
            : null,
    );
    const [showCompareObjectiveWeights, setShowCompareObjectiveWeights] = useState(false);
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

    const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
    const [savingSession, setSavingSession] = useState(false);
    const [saveMessage, setSaveMessage] = useState<string | null>(null);
    const [saveError, setSaveError] = useState<string | null>(null);

    const nextSubIdRef = useRef(getNextSubjectiveId(initialSavedState?.subjectiveCriteria));
    const lastPositiveSubWeightsRef = useRef<Record<string, number>>({});
    const settingsPanelRef = useRef<HTMLDivElement | null>(null);
    const phase2ResultsRef = useRef<HTMLDivElement | null>(null);

    const criteriaList = analytics.criteria;

    const activePreset = useMemo(
        () => detectMatchingPreset(weights, directions, criteriaList),
        [weights, directions, criteriaList],
    );

    const activePresetLabel = useMemo(() => {
        const found = PRESETS.find((p) => p.id === activePreset);
        return found ? found.label : 'Власний';
    }, [activePreset]);

    const hasCustomRankingConfig =
        activePreset !== 'balanced' ||
        !usePoolAverageForMissing ||
        Object.values(manualMissingValues).some((v) => v.trim() !== '');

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

    const phase1EntryBySupervisorId = useMemo(
        () => new Map(phase1Result.ranked.map((entry) => [entry.id, entry])),
        [phase1Result.ranked],
    );

    // Єдиний список Етапу 1: або за критеріями (TOPSIS), або за середньою оцінкою відгуків (як у публічному профілі)
    const phase1DisplayList = useMemo<RankedCardEntry[]>(() => {
        if (rankingMode === 'criteria') {
            return phase1Result.ranked.map((entry) => ({
                id: entry.id,
                rank: entry.rank,
                starRating: entry.starRating,
                ratingDecimals: 1,
                ratingTooltip: `Рейтинг відповідності обраним критеріям: ${entry.starRating.toFixed(1)} з 5`,
                imputedCount: entry.imputedCount,
            }));
        }

        const sorted = [...candidateSupervisors].sort((a, b) => {
            const statsA = analyticsBySupervisorId.get(a.userId);
            const statsB = analyticsBySupervisorId.get(b.userId);
            const scoreA = statsA?.overallReviewScore ?? null;
            const scoreB = statsB?.overallReviewScore ?? null;
            if (scoreA !== null && scoreB === null) return -1;
            if (scoreA === null && scoreB !== null) return 1;
            if (scoreA !== null && scoreB !== null && scoreA !== scoreB) {
                return scoreB - scoreA;
            }
            const revA = statsA?.reviewsCount ?? 0;
            const revB = statsB?.reviewsCount ?? 0;
            if (revA !== revB) return revB - revA;
            return formatFullName(a).localeCompare(formatFullName(b), 'uk');
        });

        return sorted.map((sup) => {
            const overallScore = analyticsBySupervisorId.get(sup.userId)?.overallReviewScore ?? null;
            return {
                id: sup.userId,
                rank: null,
                starRating: overallScore,
                ratingDecimals: 2,
                ratingTooltip:
                    overallScore !== null
                        ? `Середня оцінка студентів за відгуками: ${overallScore.toFixed(2)} з 5`
                        : undefined,
                imputedCount: 0,
            };
        });
    }, [rankingMode, phase1Result.ranked, candidateSupervisors, analyticsBySupervisorId]);

    // Текстовий пошук застосовується після формування списку, щоб зберігалися позиції й рейтинг
    const filteredRanked = useMemo(() => {
        const needle = searchQuery.trim().toLocaleLowerCase('uk');
        if (!needle) return phase1DisplayList;
        return phase1DisplayList.filter((entry) => {
            const s = supervisorById.get(entry.id);
            if (!s) return false;
            const hay = [
                s.lastName,
                s.firstName,
                s.patronymic,
                s.academicDegree,
                s.academicTitle,
                s.position,
                s.researchInterests,
                s.department?.name,
                s.department?.shortName,
                s.note,
            ]
                .filter(Boolean)
                .join(' ')
                .toLocaleLowerCase('uk');
            return hay.includes(needle);
        });
    }, [phase1DisplayList, searchQuery, supervisorById]);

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

    // Ефективні ваги та напрями об’єктивних критеріїв для Етапу 2 (успадковуються з Етапу 1, доки користувач не змінить їх окремо)
    const effectiveCompareWeights = compareWeights ?? weights;
    const effectiveCompareDirections = compareDirections ?? directions;
    const hasDetachedCompareObjective =
        compareWeights !== null || compareDirections !== null;

    const comparePreset = useMemo(
        () =>
            detectMatchingPreset(
                effectiveCompareWeights,
                effectiveCompareDirections,
                criteriaList,
            ),
        [effectiveCompareWeights, effectiveCompareDirections, criteriaList],
    );

    const comparePresetLabel = useMemo(() => {
        const found = PRESETS.find((p) => p.id === comparePreset);
        return found ? found.label : 'Власний';
    }, [comparePreset]);

    const activeObjectiveCountForCompare = useMemo(() => {
        if (!includeObjectiveInPhase2) return 0;
        return criteriaList.filter((c) => {
            if ((effectiveCompareWeights[c.key] ?? 5) <= 0) return false;
            return !noDataCriterionKeys.has(c.key);
        }).length;
    }, [includeObjectiveInPhase2, criteriaList, effectiveCompareWeights, noDataCriterionKeys]);

    const activeSubjectiveWithDataCount = useMemo(() => {
        return subjectiveCriteria.filter((sc) => {
            if (sc.weight <= 0) return false;
            return shortlistedSupervisors.some(
                (sup) =>
                    parseBoundedNumber(subjectiveScores[`${sup.userId}::${sc.id}`], 1, 5).value !==
                    null,
            );
        }).length;
    }, [subjectiveCriteria, shortlistedSupervisors, subjectiveScores]);

    const hasInvalidSubjectiveScore = useMemo(() => {
        for (const sup of shortlistedSupervisors) {
            for (const sc of subjectiveCriteria) {
                const { isInvalid } = parseBoundedNumber(
                    subjectiveScores[`${sup.userId}::${sc.id}`],
                    1,
                    5,
                );
                if (isInvalid) return true;
            }
        }
        return false;
    }, [shortlistedSupervisors, subjectiveCriteria, subjectiveScores]);

    const canCalculatePhase2 =
        shortlistedSupervisors.length >= 2 &&
        !hasInvalidSubjectiveScore &&
        (activeObjectiveCountForCompare > 0 || activeSubjectiveWithDataCount > 0);

    // Детермінований підпис усіх вхідних даних Етапу 2 для виявлення неактуальності розрахунку
    const currentPhase2Signature = useMemo(() => {
        const shortlistIdsNorm = shortlistedSupervisors.map((s) => s.userId);
        const objPart = includeObjectiveInPhase2
            ? criteriaList.map((c) => [
                  c.key,
                  effectiveCompareWeights[c.key] ?? 5,
                  effectiveCompareDirections[c.key] ?? c.direction,
                  shortlistIdsNorm.map((id) => manualMissingValues[`${id}::${c.key}`] ?? ''),
              ])
            : null;
        const subPart = subjectiveCriteria.map((sc) => [
            sc.id,
            sc.direction,
            sc.weight,
            shortlistIdsNorm.map((id) => subjectiveScores[`${id}::${sc.id}`] ?? ''),
        ]);
        return JSON.stringify({
            shortlistIdsNorm,
            includeObjectiveInPhase2,
            usePoolAverageForMissing,
            objPart,
            subPart,
        });
    }, [
        shortlistedSupervisors,
        includeObjectiveInPhase2,
        criteriaList,
        effectiveCompareWeights,
        effectiveCompareDirections,
        manualMissingValues,
        usePoolAverageForMissing,
        subjectiveCriteria,
        subjectiveScores,
    ]);

    // Етап 2 НЕ розраховується автоматично при переході — лише за явним натисканням кнопки
    // (або відновлюється, якщо користувач раніше вже виконав і зберіг розрахунок)
    const [phase2Snapshot, setPhase2Snapshot] = useState<Phase2Snapshot | null>(() => {
        if (
            initialSavedState?.phase2Calculated === true &&
            shortlistedSupervisors.length >= 2 &&
            canCalculatePhase2
        ) {
            return runPhase2Calculation({
                shortlistedSupervisors,
                criteriaList,
                includeObjectiveInPhase2,
                compareWeights: effectiveCompareWeights,
                compareDirections: effectiveCompareDirections,
                subjectiveCriteria,
                subjectiveScores,
                analyticsBySupervisorId,
                manualMissingValues,
                usePoolAverageForMissing,
                phase1PoolAverages: phase1Result.poolAverages,
                signature: currentPhase2Signature,
            });
        }
        return null;
    });

    const isPhase2Stale =
        phase2Snapshot !== null && phase2Snapshot.signature !== currentPhase2Signature;

    const {
        visibleItems: visibleRanked,
        hasMore: hasMoreRanked,
        remainingCount: remainingRankedCount,
        nextBatchSize: nextRankedBatch,
        loadMore: loadMoreRanked,
        sentinelRef: rankedSentinelRef,
    } = useProgressiveList(filteredRanked, {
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

    const topThreeAllInShortlist =
        phase1DisplayList.length >= 2 &&
        phase1DisplayList.slice(0, 3).every((r) => shortlistSet.has(r.id));

    const applyPreset = (presetId: PresetId) => {
        setWeights(computePresetWeights(presetId, criteriaList));
        setDirections(buildDefaultDirections(criteriaList));
        setHasUnsavedChanges(true);
    };

    const resetToBalanced = () => {
        setWeights(computePresetWeights('balanced', criteriaList));
        setDirections(buildDefaultDirections(criteriaList));
        setUsePoolAverageForMissing(true);
        setManualMissingValues({});
        setHasUnsavedChanges(true);
    };

    const applyComparePreset = (presetId: PresetId) => {
        setCompareWeights(computePresetWeights(presetId, criteriaList));
        setCompareDirections(buildDefaultDirections(criteriaList));
        setHasUnsavedChanges(true);
    };

    const resetCompareObjectiveToPhase1 = () => {
        setCompareWeights(null);
        setCompareDirections(null);
        setHasUnsavedChanges(true);
    };

    const toggleShortlist = (userId: number) => {
        setShortlistIds((prev) => {
            const next = prev.includes(userId)
                ? prev.filter((id) => id !== userId)
                : [...prev, userId];
            if (next.length < 2) {
                setPhase2Snapshot(null);
            }
            return next;
        });
        setHasUnsavedChanges(true);
    };

    const addTopThreeToShortlist = () => {
        const topIds = phase1DisplayList.slice(0, 3).map((r) => r.id);
        setShortlistIds((prev) => Array.from(new Set([...prev, ...topIds])));
        setHasUnsavedChanges(true);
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
        setHasUnsavedChanges(true);
    };

    const removeSubjectiveCriterion = (id: string) => {
        delete lastPositiveSubWeightsRef.current[id];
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
        setHasUnsavedChanges(true);
    };

    const updateSubjectiveWeight = (id: string, currentWeight: number, nextWeight: number) => {
        if (nextWeight > 0) {
            lastPositiveSubWeightsRef.current[id] = nextWeight;
        } else if (currentWeight > 0) {
            lastPositiveSubWeightsRef.current[id] = currentWeight;
        }
        setSubjectiveCriteria((prev) =>
            prev.map((item) => (item.id === id ? { ...item, weight: nextWeight } : item)),
        );
        setHasUnsavedChanges(true);
    };

    const toggleSubjectiveCriterion = (id: string, currentWeight: number, enabled: boolean) => {
        if (!enabled) {
            if (currentWeight > 0) {
                lastPositiveSubWeightsRef.current[id] = currentWeight;
            }
            updateSubjectiveWeight(id, currentWeight, 0);
        } else {
            const restored = lastPositiveSubWeightsRef.current[id] ?? 5;
            updateSubjectiveWeight(id, currentWeight, restored > 0 ? restored : 5);
        }
    };

    const handleCalculatePhase2 = () => {
        if (!canCalculatePhase2) return;
        const snapshot = runPhase2Calculation({
            shortlistedSupervisors,
            criteriaList,
            includeObjectiveInPhase2,
            compareWeights: effectiveCompareWeights,
            compareDirections: effectiveCompareDirections,
            subjectiveCriteria,
            subjectiveScores,
            analyticsBySupervisorId,
            manualMissingValues,
            usePoolAverageForMissing,
            phase1PoolAverages: phase1Result.poolAverages,
            signature: currentPhase2Signature,
        });
        setPhase2Snapshot(snapshot);
        setHasUnsavedChanges(true);
        window.setTimeout(() => {
            phase2ResultsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }, 60);
    };

    const openMissingSettings = () => {
        setRankingMode('criteria');
        setShowRankingSettings(true);
        setShowMissingEditor(true);
        window.setTimeout(() => {
            settingsPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }, 50);
    };

    const handleSaveSession = async () => {
        setSaveError(null);
        setSaveMessage(null);
        setSavingSession(true);
        try {
            const state: PersistedSelectionState = {
                rankingMode,
                weights,
                directions,
                usePoolAverageForMissing,
                manualMissingValues,
                onlyAvailable,
                shortlistIds,
                includeObjectiveInPhase2,
                compareWeights,
                compareDirections,
                phase2Calculated: phase2Snapshot !== null && !isPhase2Stale,
                subjectiveCriteria,
                subjectiveScores,
            };
            const saved = await saveSelectionSession(
                campaignId,
                state as unknown as Record<string, unknown>,
            );
            queryClient.setQueryData(campaignSelectionSessionKey(campaignId), saved);
            setHasUnsavedChanges(false);
            setSaveMessage('Налаштування ранжування та список порівняння збережено.');
        } catch (err) {
            setSaveError(
                err instanceof ApiError
                    ? err.message
                    : 'Не вдалося зберегти налаштування підбору.',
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

    const renderRankedCard = (entry: RankedCardEntry, showShortlistToggle: boolean) => {
        const sup = supervisorById.get(entry.id);
        if (!sup) return null;
        const supStats = analyticsBySupervisorId.get(entry.id);
        const isFull = sup.remainingSlots !== null && sup.remainingSlots <= 0;
        const activeReq = activeRequestBySupervisorId.get(sup.userId);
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
        const rankBadgeText =
            entry.rank === 1 || (entry.rank !== null && entry.rank > 3) ? 'dark' : undefined;

        const c3 = supStats?.metrics['C3'] ?? null;
        const c4 = supStats?.metrics['C4'] ?? null;

        return (
            <Card key={sup.userId} className="border-0 shadow-sm">
                <Card.Body className="p-3 p-md-4">
                    <div className="d-flex flex-column flex-md-row justify-content-between gap-3">
                        <div className="flex-grow-1">
                            <div className="d-flex flex-wrap align-items-center gap-2 mb-1">
                                {entry.rank !== null && (
                                    <Badge
                                        bg={rankBadgeBg}
                                        text={rankBadgeText}
                                        className="fs-6 px-2 py-1"
                                    >
                                        #{entry.rank}
                                    </Badge>
                                )}
                                <h6 className="fw-bold mb-0 fs-5">
                                    <Link
                                        to={`/users/${sup.userId}`}
                                        className="entity-link"
                                    >
                                        {formatFullName(sup)}
                                    </Link>
                                </h6>
                                <div className="ms-md-2">
                                    {entry.starRating !== null ? (
                                        <StarRatingDisplay
                                            rating={entry.starRating}
                                            decimals={entry.ratingDecimals}
                                            tooltip={entry.ratingTooltip}
                                        />
                                    ) : (
                                        <span className="small text-muted">
                                            <i className="bi bi-star me-1" />
                                            Відгуків ще немає
                                        </span>
                                    )}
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
                                    {sup.isExternal && (
                                        <Badge
                                            bg="info-subtle"
                                            text="info"
                                            className="ms-2 fw-normal"
                                        >
                                            Зовнішній
                                        </Badge>
                                    )}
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
                                <div className="small text-muted mb-1">
                                    <i className="bi bi-bookmark-star me-1 text-primary" />
                                    {sup.note}
                                </div>
                            )}

                            <div className="small text-muted mt-1">
                                <i className="bi bi-envelope me-1" />
                                {sup.email}
                            </div>

                            {entry.imputedCount > 0 && (
                                <div className="small text-muted mt-2">
                                    <i className="bi bi-info-circle me-1" />
                                    Для {entry.imputedCount} критеріїв без статистики використано{' '}
                                    {usePoolAverageForMissing ? 'середнє по пулу' : 'значення 0'}
                                    {showShortlistToggle && (
                                        <>
                                            {' · '}
                                            <button
                                                type="button"
                                                className="btn btn-link btn-sm p-0 align-baseline text-decoration-none"
                                                onClick={openMissingSettings}
                                            >
                                                налаштувати
                                            </button>
                                        </>
                                    )}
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
                                        {inShortlist ? 'У порівнянні' : 'До порівняння'}
                                    </Button>
                                )}

                                {activeReq ? (
                                    activeReq.status === 'pending' ? (
                                        <Badge
                                            bg="primary-subtle"
                                            text="primary"
                                            className="py-2 px-2"
                                        >
                                            <i className="bi bi-hourglass-split me-1" />
                                            На розгляді (#1)
                                        </Badge>
                                    ) : (
                                        <Badge bg="info" text="dark" className="py-2 px-2">
                                            <i className="bi bi-clock-history me-1" />
                                            У черзі (#{activeReq.priority})
                                        </Badge>
                                    )
                                ) : (
                                    <Button
                                        size="sm"
                                        variant={disableApply ? 'outline-secondary' : 'primary'}
                                        disabled={disableApply}
                                        title={
                                            isFull
                                                ? 'У цього керівника немає вільних місць'
                                                : limitReached
                                                  ? `Досягнуто ліміт черги заявок (${maxActiveRequests})`
                                                  : nextPriority > 1
                                                    ? `Буде додано до резервної черги з пріоритетом #${nextPriority}`
                                                    : undefined
                                        }
                                        onClick={() => onRequestSupervisor(sup)}
                                    >
                                        <i
                                            className={`bi ${nextPriority > 1 ? 'bi-clock-history' : 'bi-send'} me-1`}
                                        />
                                        {nextPriority > 1
                                            ? `В чергу (#${nextPriority})`
                                            : 'Подати заявку'}
                                    </Button>
                                )}
                            </div>
                        </div>
                    </div>
                </Card.Body>
            </Card>
        );
    };

    const visiblePhase2Ranked = useMemo(() => {
        if (!phase2Snapshot) return [];
        return phase2Snapshot.result.ranked.filter((entry) => supervisorById.has(entry.id));
    }, [phase2Snapshot, supervisorById]);

    return (
        <div className="d-flex flex-column gap-3">
            {/* Єдина верхня панель вибору керівників */}
            <Card className="border-0 shadow-sm">
                <Card.Body className="p-3">
                    <div className="d-flex flex-column flex-lg-row align-items-lg-center justify-content-between gap-2">
                        <Nav
                            variant="pills"
                            activeKey={viewMode}
                            onSelect={(k) => {
                                if (k === 'list' || k === 'compare') setViewMode(k);
                            }}
                        >
                            <Nav.Item>
                                <Nav.Link eventKey="list" className="py-2 px-3">
                                    <i className="bi bi-people me-2" />
                                    Наукові керівники
                                    <Badge
                                        bg={viewMode === 'list' ? 'light' : 'secondary'}
                                        text={viewMode === 'list' ? 'dark' : undefined}
                                        className="ms-2"
                                    >
                                        {filteredRanked.length}
                                    </Badge>
                                </Nav.Link>
                            </Nav.Item>
                            <Nav.Item>
                                <Nav.Link eventKey="compare" className="py-2 px-3">
                                    <i className="bi bi-bookmarks me-2" />
                                    Порівняння обраних
                                    <Badge
                                        bg={viewMode === 'compare' ? 'light' : 'secondary'}
                                        text={viewMode === 'compare' ? 'dark' : undefined}
                                        className="ms-2"
                                    >
                                        {shortlistedSupervisors.length}
                                    </Badge>
                                </Nav.Link>
                            </Nav.Item>
                        </Nav>

                        <div className="d-flex flex-wrap align-items-center gap-2">
                            {viewMode === 'list' && (
                                <>
                                    <ButtonGroup size="sm" aria-label="Режим рейтингу керівників">
                                        <Button
                                            variant={
                                                rankingMode === 'criteria'
                                                    ? 'primary'
                                                    : 'outline-secondary'
                                            }
                                            onClick={() => {
                                                if (rankingMode !== 'criteria') {
                                                    setRankingMode('criteria');
                                                    setHasUnsavedChanges(true);
                                                }
                                            }}
                                            title="Індивідуальне ранжування за вашими пріоритетами та критеріями"
                                        >
                                            <i className="bi bi-sliders me-1" />
                                            За критеріями
                                        </Button>
                                        <Button
                                            variant={
                                                rankingMode === 'reviews'
                                                    ? 'primary'
                                                    : 'outline-secondary'
                                            }
                                            onClick={() => {
                                                if (rankingMode !== 'reviews') {
                                                    setRankingMode('reviews');
                                                    setShowRankingSettings(false);
                                                    setHasUnsavedChanges(true);
                                                }
                                            }}
                                            title="Середня оцінка студентів за відгуками — така сама, як у публічному профілі"
                                        >
                                            <i className="bi bi-star me-1" />
                                            За відгуками
                                        </Button>
                                    </ButtonGroup>

                                    {rankingMode === 'criteria' && (
                                        <Button
                                            size="sm"
                                            variant={
                                                showRankingSettings ? 'primary' : 'outline-primary'
                                            }
                                            onClick={() => setShowRankingSettings((prev) => !prev)}
                                            aria-expanded={showRankingSettings}
                                            aria-controls="ranking-settings-panel"
                                        >
                                            <i className="bi bi-gear me-1" />
                                            Налаштувати
                                            <span className="d-none d-sm-inline ms-1">
                                                ({activePresetLabel})
                                            </span>
                                            <i
                                                className={`bi ${showRankingSettings ? 'bi-chevron-up' : 'bi-chevron-down'} ms-1`}
                                            />
                                        </Button>
                                    )}
                                </>
                            )}

                            {(hasUnsavedChanges ||
                                (showRankingSettings && rankingMode === 'criteria') ||
                                viewMode === 'compare') && (
                                <Button
                                    size="sm"
                                    variant={hasUnsavedChanges ? 'success' : 'outline-secondary'}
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
                                            Зберегти
                                        </>
                                    )}
                                </Button>
                            )}
                        </div>
                    </div>

                    {viewMode === 'list' && (
                        <div className="d-flex flex-column flex-md-row align-items-md-center justify-content-between gap-2 mt-3 pt-3 border-top">
                            <div className="d-flex flex-column flex-sm-row align-items-sm-center gap-2 flex-grow-1">
                                <div style={{ maxWidth: '340px', width: '100%' }}>
                                    <SearchInput
                                        size="sm"
                                        value={searchQuery}
                                        onCommit={setSearchQuery}
                                        placeholder="Пошук: ПІБ, кафедра, напрям…"
                                        ariaLabel="Пошук наукових керівників"
                                    />
                                </div>
                                <Form.Check
                                    type="switch"
                                    id="topsis-only-available"
                                    label="Лише з вільними місцями"
                                    checked={onlyAvailable}
                                    onChange={(e) => {
                                        setOnlyAvailable(e.target.checked);
                                        setHasUnsavedChanges(true);
                                    }}
                                    className="small mb-0 text-nowrap"
                                />
                            </div>

                            {phase1DisplayList.length >= 2 && (
                                <div className="d-flex flex-wrap align-items-center gap-2">
                                    {!topThreeAllInShortlist && (
                                        <Button
                                            size="sm"
                                            variant="outline-secondary"
                                            onClick={addTopThreeToShortlist}
                                        >
                                            <i className="bi bi-bookmark-plus me-1" />
                                            Додати топ-3 до порівняння
                                        </Button>
                                    )}
                                    {shortlistedSupervisors.length >= 2 && (
                                        <Button
                                            size="sm"
                                            variant="primary"
                                            onClick={() => setViewMode('compare')}
                                        >
                                            Порівняти обраних ({shortlistedSupervisors.length}) →
                                        </Button>
                                    )}
                                </div>
                            )}
                        </div>
                    )}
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

            {viewMode === 'list' ? (
                <>
                    {/* Розкривна панель налаштування ранжування */}
                    <Collapse in={showRankingSettings && rankingMode === 'criteria'}>
                        <div id="ranking-settings-panel" ref={settingsPanelRef}>
                            <Card className="border-0 shadow-sm">
                                <Card.Header className="bg-white py-2 px-3 d-flex flex-wrap align-items-center justify-content-between gap-2">
                                    <div>
                                        <h5 className="mb-0 fw-bold fs-6">
                                            Налаштування ранжування
                                        </h5>
                                        <div className="small text-muted">
                                            Оберіть готовий шаблон або змініть важливість кожного
                                            критерію (0 — не враховувати, 10 — найвищий пріоритет).
                                            Порядок у списку оновлюється миттєво.
                                        </div>
                                    </div>
                                    <div className="d-flex flex-wrap align-items-center gap-2">
                                        {hasCustomRankingConfig && (
                                            <Button
                                                size="sm"
                                                variant="outline-secondary"
                                                onClick={resetToBalanced}
                                            >
                                                <i className="bi bi-arrow-counterclockwise me-1" />
                                                Скинути до збалансованого
                                            </Button>
                                        )}
                                        <Button
                                            size="sm"
                                            variant="outline-secondary"
                                            onClick={() => setShowRankingSettings(false)}
                                        >
                                            Згорнути
                                        </Button>
                                    </div>
                                </Card.Header>
                                <Card.Body className="p-3">
                                    <div className="d-flex flex-wrap gap-2 mb-2">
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

                                    <TopsisCriteriaWeightsGrid
                                        criteriaList={criteriaList}
                                        weights={weights}
                                        directions={directions}
                                        noDataCriterionKeys={noDataCriterionKeys}
                                        onWeightChange={(key, nextWeight) => {
                                            setWeights((prev) => ({
                                                ...prev,
                                                [key]: nextWeight,
                                            }));
                                            setHasUnsavedChanges(true);
                                        }}
                                        onDirectionChange={(key, nextDir) => {
                                            setDirections((prev) => ({
                                                ...prev,
                                                [key]: nextDir,
                                            }));
                                            setHasUnsavedChanges(true);
                                        }}
                                    />

                                    {missingCells.length > 0 && (
                                        <div className="mt-3 pt-2 border-top">
                                            <div className="d-flex flex-column flex-md-row align-items-md-center justify-content-between gap-2">
                                                <div>
                                                    <div className="fw-semibold small mb-1">
                                                        <i className="bi bi-question-circle me-2 text-warning-emphasis" />
                                                        Неповна статистика у частини керівників (
                                                        {missingCells.length} пропусків)
                                                    </div>
                                                    <div className="small text-muted">
                                                        Оберіть, як враховувати відсутні оцінки:
                                                        підставити середнє по пулу чи ввести власні
                                                        значення.
                                                    </div>
                                                </div>
                                                <div className="d-flex flex-wrap align-items-center gap-3">
                                                    <Form.Check
                                                        type="checkbox"
                                                        id="use-pool-avg-checkbox"
                                                        label="Підставляти середнє по пулу"
                                                        checked={usePoolAverageForMissing}
                                                        onChange={(e) => {
                                                            setUsePoolAverageForMissing(
                                                                e.target.checked,
                                                            );
                                                            setHasUnsavedChanges(true);
                                                        }}
                                                        className="small fw-semibold mb-0"
                                                    />
                                                    <Button
                                                        size="sm"
                                                        variant="outline-secondary"
                                                        onClick={() =>
                                                            setShowMissingEditor((prev) => !prev)
                                                        }
                                                    >
                                                        {showMissingEditor
                                                            ? 'Сховати ручне введення'
                                                            : 'Заповнити вручну'}
                                                    </Button>
                                                </div>
                                            </div>

                                            {showMissingEditor && (
                                                <div className="mt-3 pt-3 border-top">
                                                    <Table
                                                        size="sm"
                                                        responsive
                                                        className="mb-0 align-middle"
                                                    >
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
                                                                ({
                                                                    supervisor,
                                                                    criterion,
                                                                    cellKey,
                                                                }) => {
                                                                    const poolAvg =
                                                                        phase1Result.poolAverages[
                                                                            criterion.key
                                                                        ];
                                                                    const bounds =
                                                                        getCriterionBounds(
                                                                            criterion,
                                                                        );
                                                                    const rawInput =
                                                                        manualMissingValues[
                                                                            cellKey
                                                                        ] ?? '';
                                                                    const { isInvalid } =
                                                                        parseBoundedNumber(
                                                                            rawInput,
                                                                            bounds.min,
                                                                            bounds.max,
                                                                        );
                                                                    return (
                                                                        <tr key={cellKey}>
                                                                            <td className="small fw-medium">
                                                                                <Link
                                                                                    to={`/users/${supervisor.userId}`}
                                                                                    className="entity-link"
                                                                                >
                                                                                    {formatFullName(
                                                                                        supervisor,
                                                                                    )}
                                                                                </Link>
                                                                            </td>
                                                                            <td className="small">
                                                                                {criterion.name}
                                                                            </td>
                                                                            <td className="small text-muted">
                                                                                {poolAvg !== null &&
                                                                                poolAvg !==
                                                                                    undefined
                                                                                    ? formatMetricValue(
                                                                                          Math.round(
                                                                                              poolAvg *
                                                                                                  100,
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
                                                                                    step={
                                                                                        bounds.step
                                                                                    }
                                                                                    isInvalid={
                                                                                        isInvalid
                                                                                    }
                                                                                    title={
                                                                                        bounds.hint
                                                                                    }
                                                                                    value={rawInput}
                                                                                    onChange={(
                                                                                        e,
                                                                                    ) => {
                                                                                        setManualMissingValues(
                                                                                            (
                                                                                                prev,
                                                                                            ) => ({
                                                                                                ...prev,
                                                                                                [cellKey]:
                                                                                                    e
                                                                                                        .target
                                                                                                        .value,
                                                                                            }),
                                                                                        );
                                                                                        setHasUnsavedChanges(
                                                                                            true,
                                                                                        );
                                                                                    }}
                                                                                    placeholder={
                                                                                        usePoolAverageForMissing &&
                                                                                        poolAvg !==
                                                                                            null &&
                                                                                        poolAvg !==
                                                                                            undefined
                                                                                            ? `Авто (${(Math.round(poolAvg * 10) / 10).toString()})`
                                                                                            : '0'
                                                                                    }
                                                                                />
                                                                                {isInvalid && (
                                                                                    <div className="invalid-feedback d-block small">
                                                                                        {
                                                                                            bounds.hint
                                                                                        }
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
                                                                Показати ще {nextMissingCellsBatch}{' '}
                                                                з {remainingMissingCellsCount}{' '}
                                                                пропусків
                                                            </Button>
                                                        </div>
                                                    )}
                                                </div>
                                            )}
                                        </div>
                                    )}
                                </Card.Body>
                            </Card>
                        </div>
                    </Collapse>

                    {rankingMode === 'criteria' &&
                        noDataCriteriaNames.length > 0 &&
                        phase1Result.noActiveCriteria && (
                            <Alert
                                variant="warning"
                                className="mb-0 d-flex flex-wrap align-items-center justify-content-between gap-2"
                            >
                                <span>
                                    Жоден з обраних критеріїв не має ваги &gt; 0 або даних для
                                    порівняння. Увімкніть хоча б один критерій із доступною
                                    статистикою.
                                </span>
                                {!showRankingSettings && (
                                    <Button
                                        size="sm"
                                        variant="outline-dark"
                                        onClick={() => setShowRankingSettings(true)}
                                    >
                                        Відкрити налаштування
                                    </Button>
                                )}
                            </Alert>
                        )}

                    {filteredRanked.length === 0 ? (
                        <Card className="border-0 shadow-sm">
                            <Card.Body className="text-center py-5 text-muted">
                                <i className="bi bi-people fs-1 d-block mb-2 opacity-50" />
                                <div className="mb-2">
                                    За обраними фільтрами наукових керівників не знайдено.
                                </div>
                                {(searchQuery.trim() !== '' || onlyAvailable) && (
                                    <Button
                                        size="sm"
                                        variant="outline-secondary"
                                        onClick={() => {
                                            setSearchQuery('');
                                            if (onlyAvailable) {
                                                setOnlyAvailable(false);
                                                setHasUnsavedChanges(true);
                                            }
                                        }}
                                    >
                                        Скинути фільтри
                                    </Button>
                                )}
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
                                    Додайте щонайменше 2 керівників до порівняння
                                </h5>
                                <p className="text-muted small mb-3">
                                    Тут ви зможете порівняти обраних кандидатів між собою: вирішити,
                                    чи враховувати зібрану статистику, скоригувати ваги критеріїв,
                                    додати власні оцінки та розрахувати оновлений рейтинг.
                                </p>
                                <div className="d-flex justify-content-center gap-2 flex-wrap">
                                    <Button
                                        variant="outline-primary"
                                        onClick={() => setViewMode('list')}
                                    >
                                        ← До списку керівників
                                    </Button>
                                    {phase1DisplayList.length >= 2 && (
                                        <Button variant="primary" onClick={addTopThreeToShortlist}>
                                            <i className="bi bi-bookmark-plus me-1" />
                                            Додати топ-3 із рейтингу
                                        </Button>
                                    )}
                                </div>
                            </Card.Body>
                        </Card>
                    ) : (
                        <>
                            {/* 1. Список обраних кандидатів (без автоматичного перерахунку зірок) */}
                            <Card className="border-0 shadow-sm">
                                <Card.Header className="bg-white py-3 px-3 px-md-4 d-flex flex-wrap align-items-center justify-content-between gap-2">
                                    <div>
                                        <h5 className="mb-0 fw-bold fs-6">
                                            Обрані кандидати ({shortlistedSupervisors.length})
                                        </h5>
                                        <div className="small text-muted">
                                            Нижче вказано початковий рейтинг кожного кандидата в
                                            загальному списку. Нові оцінки для цієї групи буде
                                            розраховано лише після натискання «Розрахувати рейтинг».
                                        </div>
                                    </div>
                                    <Button
                                        size="sm"
                                        variant="outline-secondary"
                                        onClick={() => setViewMode('list')}
                                    >
                                        ← Змінити склад
                                    </Button>
                                </Card.Header>
                                <Card.Body className="p-3 p-md-4">
                                    <div className="d-flex flex-wrap gap-2">
                                        {shortlistedSupervisors.map((sup) => {
                                            const p1 = phase1EntryBySupervisorId.get(sup.userId);
                                            const reviewScore =
                                                analyticsBySupervisorId.get(sup.userId)
                                                    ?.overallReviewScore ?? null;
                                            const isFull =
                                                sup.remainingSlots !== null &&
                                                sup.remainingSlots <= 0;
                                            return (
                                                <div
                                                    key={sup.userId}
                                                    className="border rounded-3 px-3 py-2 bg-light d-flex align-items-center gap-2"
                                                >
                                                    <div>
                                                        <div className="fw-semibold small">
                                                            <Link
                                                                to={`/users/${sup.userId}`}
                                                                className="entity-link"
                                                            >
                                                                {formatFullName(sup)}
                                                            </Link>
                                                        </div>
                                                        <div className="small text-muted d-flex flex-wrap align-items-center gap-2">
                                                            {sup.department && (
                                                                <span>
                                                                    {sup.department.shortName ||
                                                                        sup.department.name}
                                                                </span>
                                                            )}
                                                            {rankingMode === 'criteria' ? (
                                                                p1 && (
                                                                    <span>
                                                                        · Загальний рейтинг:{' '}
                                                                        <strong className="text-body">
                                                                            ★{' '}
                                                                            {p1.starRating.toFixed(
                                                                                1,
                                                                            )}
                                                                        </strong>
                                                                    </span>
                                                                )
                                                            ) : reviewScore !== null ? (
                                                                <span>
                                                                    · Оцінка студентів:{' '}
                                                                    <strong className="text-body">
                                                                        ★ {reviewScore.toFixed(2)}
                                                                    </strong>
                                                                </span>
                                                            ) : (
                                                                <span>· Відгуків ще немає</span>
                                                            )}
                                                            {isFull && (
                                                                <Badge bg="secondary">
                                                                    Місць немає
                                                                </Badge>
                                                            )}
                                                        </div>
                                                    </div>
                                                    <Button
                                                        size="sm"
                                                        variant="link"
                                                        className="text-muted p-0 ms-1"
                                                        onClick={() => toggleShortlist(sup.userId)}
                                                        title="Прибрати з порівняння"
                                                        aria-label={`Прибрати ${formatFullName(sup)} з порівняння`}
                                                    >
                                                        <i className="bi bi-x-lg" />
                                                    </Button>
                                                </div>
                                            );
                                        })}
                                    </div>
                                </Card.Body>
                            </Card>

                            {/* 2. Налаштування параметрів Етапу 2 */}
                            <Card className="border-0 shadow-sm">
                                <Card.Header className="bg-white py-3 px-3 px-md-4">
                                    <h5 className="mb-0 fw-bold fs-6">
                                        Налаштування порівняння обраних
                                    </h5>
                                    <div className="small text-muted">
                                        Оберіть, чи враховувати об’єктивну статистику, за потреби
                                        переналаштуйте ваги, додайте власні критерії з оцінками та
                                        натисніть «Розрахувати рейтинг обраних».
                                    </div>
                                </Card.Header>
                                <Card.Body className="p-3 p-md-4">
                                    {/* Крок 1: Об’єктивні критерії */}
                                    <div className="border rounded-3 p-3 mb-3 bg-light bg-opacity-50">
                                        <div className="d-flex flex-column flex-md-row align-items-md-center justify-content-between gap-2">
                                            <div>
                                                <Form.Check
                                                    type="switch"
                                                    id="phase2-include-objective"
                                                    label="Враховувати зібрані об’єктивні критерії (статистика та відгуки)"
                                                    checked={includeObjectiveInPhase2}
                                                    onChange={(e) => {
                                                        setIncludeObjectiveInPhase2(
                                                            e.target.checked,
                                                        );
                                                        setHasUnsavedChanges(true);
                                                    }}
                                                    className="fw-semibold"
                                                />
                                                <div className="small text-muted mt-1">
                                                    {includeObjectiveInPhase2
                                                        ? `Профіль ваг для порівняння: ${comparePresetLabel} · активних критеріїв: ${activeObjectiveCountForCompare}. Зміна ваг тут не впливає на загальний список.`
                                                        : 'Зібрану статистику вимкнено — рейтинг обраних буде розраховано виключно за вашими власними критеріями нижче.'}
                                                </div>
                                            </div>
                                            {includeObjectiveInPhase2 && (
                                                <div className="d-flex flex-wrap align-items-center gap-2 flex-shrink-0">
                                                    {hasDetachedCompareObjective && (
                                                        <Button
                                                            size="sm"
                                                            variant="outline-secondary"
                                                            onClick={resetCompareObjectiveToPhase1}
                                                        >
                                                            <i className="bi bi-arrow-counterclockwise me-1" />
                                                            Як у загальному списку
                                                        </Button>
                                                    )}
                                                    <Button
                                                        size="sm"
                                                        variant={
                                                            showCompareObjectiveWeights
                                                                ? 'primary'
                                                                : 'outline-primary'
                                                        }
                                                        onClick={() =>
                                                            setShowCompareObjectiveWeights(
                                                                (prev) => !prev,
                                                            )
                                                        }
                                                        aria-expanded={showCompareObjectiveWeights}
                                                        aria-controls="phase2-objective-weights-panel"
                                                    >
                                                        <i className="bi bi-sliders me-1" />
                                                        Налаштувати ваги
                                                        <i
                                                            className={`bi ${showCompareObjectiveWeights ? 'bi-chevron-up' : 'bi-chevron-down'} ms-2`}
                                                        />
                                                    </Button>
                                                </div>
                                            )}
                                        </div>

                                        {includeObjectiveInPhase2 && (
                                            <Collapse in={showCompareObjectiveWeights}>
                                                <div
                                                    id="phase2-objective-weights-panel"
                                                    className="mt-2 pt-2 border-top"
                                                >
                                                    <div className="d-flex flex-wrap gap-2 mb-2">
                                                        {PRESETS.map((preset) => (
                                                            <Button
                                                                key={preset.id}
                                                                size="sm"
                                                                variant={
                                                                    comparePreset === preset.id
                                                                        ? 'primary'
                                                                        : 'outline-secondary'
                                                                }
                                                                onClick={() =>
                                                                    applyComparePreset(preset.id)
                                                                }
                                                                title={preset.hint}
                                                            >
                                                                <i
                                                                    className={`bi ${preset.icon} me-1`}
                                                                />
                                                                {preset.label}
                                                            </Button>
                                                        ))}
                                                    </div>

                                                    <TopsisCriteriaWeightsGrid
                                                        criteriaList={criteriaList}
                                                        weights={effectiveCompareWeights}
                                                        directions={effectiveCompareDirections}
                                                        noDataCriterionKeys={noDataCriterionKeys}
                                                        ariaLabelSuffix=" для порівняння"
                                                        onWeightChange={(key, nextVal) => {
                                                            setCompareWeights((prev) => ({
                                                                ...(prev ?? weights),
                                                                [key]: nextVal,
                                                            }));
                                                            setHasUnsavedChanges(true);
                                                        }}
                                                        onDirectionChange={(key, nextDir) => {
                                                            setCompareDirections((prev) => ({
                                                                ...(prev ?? directions),
                                                                [key]: nextDir,
                                                            }));
                                                            setHasUnsavedChanges(true);
                                                        }}
                                                    />
                                                </div>
                                            </Collapse>
                                        )}
                                    </div>

                                    {/* Крок 2: Власні критерії та оцінки */}
                                    <div>
                                        <div className="fw-semibold mb-1">
                                            Власні критерії порівняння
                                        </div>
                                        <div className="small text-muted mb-3">
                                            Додайте особисті фактори, задайте їхню вагу (0–10) та
                                            оцініть кожного обраного керівника за шкалою від 1 до 5.
                                        </div>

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
                                                        addSubjectiveCriterion(
                                                            sug.name,
                                                            sug.direction,
                                                        )
                                                    }
                                                >
                                                    <i className="bi bi-plus-lg me-1" />
                                                    {sug.name}
                                                </Button>
                                            ))}
                                        </div>

                                        <Row className="g-2 align-items-end mb-3">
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
                                                    <option value="max">
                                                        Чим вище, тим краще
                                                    </option>
                                                    <option value="min">
                                                        Чим нижче, тим краще
                                                    </option>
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
                                                    {subjectiveCriteria.map((sc) => {
                                                        const isEnabled = sc.weight > 0;
                                                        const switchId = `sub-crit-switch-${sc.id}`;
                                                        return (
                                                            <Col
                                                                key={sc.id}
                                                                xl={
                                                                    subjectiveCriteria.length <= 2
                                                                        ? 6
                                                                        : 4
                                                                }
                                                                md={6}
                                                            >
                                                                <div
                                                                    className={`topsis-weight-card h-100${!isEnabled ? ' topsis-weight-card-muted' : ''}`}
                                                                >
                                                                    <div className="topsis-weight-header">
                                                                        <div className="topsis-weight-title-wrap">
                                                                            <Form.Check
                                                                                type="switch"
                                                                                id={switchId}
                                                                                className="topsis-weight-switch"
                                                                                checked={isEnabled}
                                                                                onChange={(e) =>
                                                                                    toggleSubjectiveCriterion(
                                                                                        sc.id,
                                                                                        sc.weight,
                                                                                        e.target
                                                                                            .checked,
                                                                                    )
                                                                                }
                                                                                aria-label={`${isEnabled ? 'Вимкнути' : 'Увімкнути'} власний критерій ${sc.name}`}
                                                                                title={
                                                                                    isEnabled
                                                                                        ? 'Вимкнути критерій (вага 0)'
                                                                                        : 'Увімкнути критерій'
                                                                                }
                                                                            />
                                                                            <label
                                                                                htmlFor={switchId}
                                                                                className="topsis-weight-label"
                                                                            >
                                                                                {sc.name}{' '}
                                                                                <span className="text-muted fw-normal">
                                                                                    (
                                                                                    {sc.direction ===
                                                                                    'max'
                                                                                        ? '↑'
                                                                                        : '↓'}
                                                                                    )
                                                                                </span>
                                                                            </label>
                                                                        </div>
                                                                        <div className="topsis-weight-meta">
                                                                            <Badge
                                                                                bg={
                                                                                    !isEnabled
                                                                                        ? 'secondary'
                                                                                        : 'primary'
                                                                                }
                                                                                className="topsis-weight-badge"
                                                                                title={`Вага: ${sc.weight} з 10`}
                                                                            >
                                                                                {sc.weight}
                                                                            </Badge>
                                                                            <Button
                                                                                size="sm"
                                                                                variant="link"
                                                                                className="text-danger p-0 lh-1"
                                                                                onClick={() =>
                                                                                    removeSubjectiveCriterion(
                                                                                        sc.id,
                                                                                    )
                                                                                }
                                                                                title="Видалити критерій"
                                                                                aria-label={`Видалити критерій ${sc.name}`}
                                                                            >
                                                                                <i className="bi bi-trash" />
                                                                            </Button>
                                                                        </div>
                                                                    </div>

                                                                    <TopsisSegmentedSlider
                                                                        value={sc.weight}
                                                                        onChange={(nextWeight) =>
                                                                            updateSubjectiveWeight(
                                                                                sc.id,
                                                                                sc.weight,
                                                                                nextWeight,
                                                                            )
                                                                        }
                                                                        ariaLabel={`Вага власного критерію ${sc.name}`}
                                                                    />
                                                                </div>
                                                            </Col>
                                                        );
                                                    })}
                                                </Row>

                                                <div className="table-responsive">
                                                    <Table
                                                        bordered
                                                        size="sm"
                                                        className="mb-0 align-middle"
                                                    >
                                                        <thead className="table-light">
                                                            <tr>
                                                                <th>Кандидат</th>
                                                                {subjectiveCriteria.map((sc) => (
                                                                    <th
                                                                        key={sc.id}
                                                                        className="text-center"
                                                                        style={{ minWidth: '140px' }}
                                                                    >
                                                                        {sc.name} (1–5)
                                                                    </th>
                                                                ))}
                                                            </tr>
                                                        </thead>
                                                        <tbody>
                                                            {shortlistedSupervisors.map((sup) => (
                                                                <tr key={sup.userId}>
                                                                    <td className="fw-semibold small">
                                                                        <Link
                                                                            to={`/users/${sup.userId}`}
                                                                            className="entity-link"
                                                                        >
                                                                            {formatFullName(sup)}
                                                                        </Link>
                                                                    </td>
                                                                    {subjectiveCriteria.map(
                                                                        (sc) => {
                                                                            const key = `${sup.userId}::${sc.id}`;
                                                                            const rawInput =
                                                                                subjectiveScores[
                                                                                    key
                                                                                ] ?? '';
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
                                                                                        step={0.5}
                                                                                        isInvalid={
                                                                                            isInvalid
                                                                                        }
                                                                                        title="Допустимі значення: від 1 до 5"
                                                                                        value={
                                                                                            rawInput
                                                                                        }
                                                                                        onChange={(
                                                                                            e,
                                                                                        ) => {
                                                                                            setSubjectiveScores(
                                                                                                (
                                                                                                    prev,
                                                                                                ) => ({
                                                                                                    ...prev,
                                                                                                    [key]: e
                                                                                                        .target
                                                                                                        .value,
                                                                                                }),
                                                                                            );
                                                                                            setHasUnsavedChanges(
                                                                                                true,
                                                                                            );
                                                                                        }}
                                                                                        placeholder="1–5"
                                                                                    />
                                                                                    {isInvalid && (
                                                                                        <div className="invalid-feedback d-block small">
                                                                                            Від 1 до
                                                                                            5
                                                                                        </div>
                                                                                    )}
                                                                                </td>
                                                                            );
                                                                        },
                                                                    )}
                                                                </tr>
                                                            ))}
                                                        </tbody>
                                                    </Table>
                                                </div>
                                            </div>
                                        )}
                                    </div>
                                </Card.Body>
                                <Card.Footer className="bg-white py-3 px-3 px-md-4 d-flex flex-column flex-md-row align-items-md-center justify-content-between gap-2">
                                    <div className="small">
                                        {hasInvalidSubjectiveScore ? (
                                            <span className="text-danger">
                                                <i className="bi bi-exclamation-circle me-1" />
                                                Виправте некоректні оцінки в таблиці (допустимі
                                                значення — від 1 до 5).
                                            </span>
                                        ) : !canCalculatePhase2 ? (
                                            <span className="text-warning-emphasis">
                                                <i className="bi bi-exclamation-triangle me-1" />
                                                Увімкніть об’єктивні критерії або додайте власний
                                                критерій із вагою &gt; 0 та введіть хоча б одну
                                                оцінку в таблиці.
                                            </span>
                                        ) : (
                                            <span className="text-muted">
                                                До розрахунку увійде:{' '}
                                                {includeObjectiveInPhase2
                                                    ? `об’єктивні критерії (${activeObjectiveCountForCompare})`
                                                    : 'без об’єктивної статистики'}
                                                {activeSubjectiveWithDataCount > 0
                                                    ? ` + власні критерії (${activeSubjectiveWithDataCount})`
                                                    : ''}
                                                .
                                            </span>
                                        )}
                                    </div>
                                    <Button
                                        variant={
                                            phase2Snapshot !== null && isPhase2Stale
                                                ? 'warning'
                                                : 'primary'
                                        }
                                        disabled={!canCalculatePhase2}
                                        onClick={handleCalculatePhase2}
                                        className="flex-shrink-0"
                                    >
                                        <i
                                            className={`bi ${phase2Snapshot === null ? 'bi-calculator' : 'bi-arrow-repeat'} me-2`}
                                        />
                                        {phase2Snapshot === null
                                            ? 'Розрахувати рейтинг обраних'
                                            : 'Перерахувати рейтинг обраних'}
                                    </Button>
                                </Card.Footer>
                            </Card>

                            {/* 3. Результат розрахунку (відображається ТІЛЬКИ після натискання кнопки) */}
                            {phase2Snapshot !== null && (
                                <div ref={phase2ResultsRef} className="d-flex flex-column gap-3">
                                    {isPhase2Stale && (
                                        <Alert
                                            variant="warning"
                                            className="mb-0 d-flex flex-wrap align-items-center justify-content-between gap-2"
                                        >
                                            <span className="small">
                                                <i className="bi bi-exclamation-triangle me-2" />
                                                Критерії, ваги або склад обраних змінилися. Нижче
                                                показано попередній результат — натисніть
                                                «Перерахувати», щоб оновити зірки та позиції.
                                            </span>
                                            <Button
                                                size="sm"
                                                variant="outline-dark"
                                                disabled={!canCalculatePhase2}
                                                onClick={handleCalculatePhase2}
                                            >
                                                Перерахувати зараз
                                            </Button>
                                        </Alert>
                                    )}

                                    <div>
                                        <h5 className="fw-bold mb-1">
                                            Підсумковий рейтинг обраних (
                                            {visiblePhase2Ranked.length})
                                        </h5>
                                        <div className="small text-muted">
                                            Нові позиції та зірки розраховано спеціально серед цих{' '}
                                            {visiblePhase2Ranked.length} кандидатів (
                                            {phase2Snapshot.usedObjective &&
                                            phase2Snapshot.activeObjectiveCount > 0
                                                ? `об’єктивні критерії: ${phase2Snapshot.activeObjectiveCount}`
                                                : 'без об’єктивних критеріїв'}
                                            {phase2Snapshot.activeSubjectiveCount > 0
                                                ? `, власні критерії: ${phase2Snapshot.activeSubjectiveCount}`
                                                : ''}
                                            ).
                                        </div>
                                    </div>

                                    <div className="d-flex flex-column gap-3">
                                        {visiblePhase2Ranked.map((entry) =>
                                            renderRankedCard(
                                                {
                                                    id: entry.id,
                                                    rank: entry.rank,
                                                    starRating: entry.starRating,
                                                    ratingDecimals: 1,
                                                    ratingTooltip: `Рейтинг серед обраних кандидатів: ${entry.starRating.toFixed(1)} з 5`,
                                                    imputedCount:
                                                        (phase2Snapshot.objImputedBySup.get(
                                                            entry.id,
                                                        ) ?? 0) + entry.imputedCount,
                                                },
                                                false,
                                            ),
                                        )}
                                    </div>
                                </div>
                            )}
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
                    <div>Завантаження списку наукових керівників…</div>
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
