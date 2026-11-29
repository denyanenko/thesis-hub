export type TopsisDirection = 'max' | 'min';

export type MissingValueStrategy = 'pool_average' | 'zero';

export interface TopsisCriterionInput {
  id: string;
  direction: TopsisDirection;
  weight: number;
}

export interface TopsisAlternativeInput<Id extends string | number = number> {
  id: Id;
  /** Значення за критеріями в тому самому порядку, що й `criteria`. `null` — пропуск даних. */
  values: (number | null)[];
}

export interface TopsisOptions {
  /** Стратегія обробки пропусків (`null`), якщо користувач не задав власне значення. */
  missingValueStrategy?: MissingValueStrategy;
}

export interface TopsisExcludedCriterion {
  id: string;
  reason: 'zero_weight' | 'no_data';
}

export interface TopsisRankedAlternative<Id extends string | number = number> {
  id: Id;
  rank: number;
  /** Інтегральний показник близькості до ідеальної точки C_i* ∈ [0, 1]. */
  closeness: number;
  /** Зручне представлення у зірочках від 1.0 до 5.0 для інтерфейсу користувача. */
  starRating: number;
  /** Відстань до ідеальної точки D_i*. */
  distanceToIdeal: number;
  /** Відстань до антиідеальної точки D_i^-. */
  distanceToAntiIdeal: number;
  /** Кількість критеріїв, де для цієї альтернативи спрацювала підстановка пропуску. */
  imputedCount: number;
}

export interface TopsisResult<Id extends string | number = number> {
  ranked: TopsisRankedAlternative<Id>[];
  activeCriteriaIds: string[];
  excludedCriteria: TopsisExcludedCriterion[];
  normalizedWeights: Record<string, number>;
  poolAverages: Record<string, number | null>;
  /** Якщо жоден критерій не активний (усі ваги 0 або немає даних), ранжування нейтральне. */
  noActiveCriteria: boolean;
}

const EPSILON = 1e-12;
const TIE_SCALE = 1e9;

export function closenessToStars(closeness: number): number {
  const clamped = Math.max(0, Math.min(1, Number.isFinite(closeness) ? closeness : 0.5));
  return Math.round((1 + clamped * 4) * 10) / 10;
}

/**
 * Класичний метод багатокритеріального ранжування TOPSIS (формули 4.1–4.9).
 * Чиста функція без мутації вхідних даних і без зовнішніх математичних залежностей.
 * Безпечно обробляє нульові ваги, нульові стовпці, єдиного кандидата, однакові альтернативи
 * та пропущені значення (null).
 */
export function calculateTopsis<Id extends string | number = number>(
  alternatives: ReadonlyArray<TopsisAlternativeInput<Id>>,
  criteria: ReadonlyArray<TopsisCriterionInput>,
  options: TopsisOptions = {},
): TopsisResult<Id> {
  const strategy: MissingValueStrategy = options.missingValueStrategy ?? 'pool_average';

  if (alternatives.length === 0) {
    return {
      ranked: [],
      activeCriteriaIds: [],
      excludedCriteria: criteria.map((c) => ({
        id: c.id,
        reason: c.weight > 0 ? 'no_data' : 'zero_weight',
      })),
      normalizedWeights: {},
      poolAverages: {},
      noActiveCriteria: true,
    };
  }

  const poolAverages: Record<string, number | null> = {};
  const activeIndices: number[] = [];
  const excludedCriteria: TopsisExcludedCriterion[] = [];

  for (let j = 0; j < criteria.length; j += 1) {
    const criterion = criteria[j];
    const finiteValues: number[] = [];
    for (let i = 0; i < alternatives.length; i += 1) {
      const val = alternatives[i].values[j];
      if (typeof val === 'number' && Number.isFinite(val)) {
        finiteValues.push(val);
      }
    }

    const avg =
      finiteValues.length > 0
        ? finiteValues.reduce((sum, v) => sum + v, 0) / finiteValues.length
        : null;
    poolAverages[criterion.id] = avg;

    const validWeight =
      typeof criterion.weight === 'number' &&
      Number.isFinite(criterion.weight) &&
      criterion.weight > 0;

    if (!validWeight) {
      excludedCriteria.push({ id: criterion.id, reason: 'zero_weight' });
      continue;
    }

    if (finiteValues.length === 0) {
      excludedCriteria.push({ id: criterion.id, reason: 'no_data' });
      continue;
    }

    activeIndices.push(j);
  }

  if (activeIndices.length === 0) {
    const neutralCloseness = alternatives.length === 1 ? 1 : 0.5;
    return {
      ranked: alternatives.map((alt) => ({
        id: alt.id,
        rank: 1,
        closeness: neutralCloseness,
        starRating: closenessToStars(neutralCloseness),
        distanceToIdeal: 0,
        distanceToAntiIdeal: 0,
        imputedCount: 0,
      })),
      activeCriteriaIds: [],
      excludedCriteria,
      normalizedWeights: {},
      poolAverages,
      noActiveCriteria: true,
    };
  }

  const activeCriteriaIds = activeIndices.map((j) => criteria[j].id);

  // Нормалізація ваг w'_j = w_j / sum(w_k) (формула 4.3)
  const weightSum = activeIndices.reduce((sum, j) => sum + criteria[j].weight, 0);
  const wPrime: number[] = activeIndices.map((j) => criteria[j].weight / weightSum);
  const normalizedWeights: Record<string, number> = {};
  for (let k = 0; k < activeIndices.length; k += 1) {
    normalizedWeights[activeCriteriaIds[k]] = wPrime[k];
  }

  // Побудова робочої матриці X із обробкою пропусків (без мутації вхідних даних)
  const n = alternatives.length;
  const m = activeIndices.length;
  const matrix: number[][] = Array.from({ length: n }, () => new Array<number>(m));
  const imputedCounts: number[] = new Array<number>(n).fill(0);

  for (let i = 0; i < n; i += 1) {
    for (let k = 0; k < m; k += 1) {
      const origCol = activeIndices[k];
      const raw = alternatives[i].values[origCol];
      if (typeof raw === 'number' && Number.isFinite(raw)) {
        matrix[i][k] = raw;
      } else {
        imputedCounts[i] += 1;
        const avg = poolAverages[criteria[origCol].id];
        matrix[i][k] = strategy === 'pool_average' && avg !== null ? avg : 0;
      }
    }
  }

  // Векторна нормалізація r_ij = x_ij / sqrt(sum(x_ij^2)) (формула 4.2) + захист від ділення на 0
  const weighted: number[][] = Array.from({ length: n }, () => new Array<number>(m));

  for (let k = 0; k < m; k += 1) {
    let sumSq = 0;
    for (let i = 0; i < n; i += 1) {
      sumSq += matrix[i][k] * matrix[i][k];
    }
    const norm = Math.sqrt(sumSq);

    for (let i = 0; i < n; i += 1) {
      const normalized = norm > EPSILON ? matrix[i][k] / norm : 0;
      // Зважена нормалізована матриця v_ij = w'_j * r_ij (формула 4.4)
      weighted[i][k] = normalized * wPrime[k];
    }
  }

  // Ідеальна (PIS) та антиідеальна (NIS) точки (формули 4.5–4.6)
  const ideal: number[] = new Array<number>(m);
  const antiIdeal: number[] = new Array<number>(m);

  for (let k = 0; k < m; k += 1) {
    const dir = criteria[activeIndices[k]].direction;
    let colMax = weighted[0][k];
    let colMin = weighted[0][k];
    for (let i = 1; i < n; i += 1) {
      if (weighted[i][k] > colMax) colMax = weighted[i][k];
      if (weighted[i][k] < colMin) colMin = weighted[i][k];
    }
    if (dir === 'max') {
      ideal[k] = colMax;
      antiIdeal[k] = colMin;
    } else {
      ideal[k] = colMin;
      antiIdeal[k] = colMax;
    }
  }

  // Евклідові відстані D_i*, D_i^- та відносна близькість C_i* (формули 4.7–4.9)
  const scored = alternatives.map((alt, i) => {
    let sumSqIdeal = 0;
    let sumSqAnti = 0;
    for (let k = 0; k < m; k += 1) {
      const diffIdeal = weighted[i][k] - ideal[k];
      const diffAnti = weighted[i][k] - antiIdeal[k];
      sumSqIdeal += diffIdeal * diffIdeal;
      sumSqAnti += diffAnti * diffAnti;
    }

    const dIdeal = Math.sqrt(sumSqIdeal);
    const dAnti = Math.sqrt(sumSqAnti);
    const denom = dIdeal + dAnti;

    let closeness: number;
    if (denom <= EPSILON) {
      // Усі альтернативи ідентичні за активними критеріями або кандидат один
      closeness = n === 1 ? 1 : 0.5;
    } else {
      closeness = Math.max(0, Math.min(1, dAnti / denom));
    }

    return {
      id: alt.id,
      originalIndex: i,
      closeness,
      closenessKey: Math.round(closeness * TIE_SCALE),
      starRating: closenessToStars(closeness),
      distanceToIdeal: dIdeal,
      distanceToAntiIdeal: dAnti,
      imputedCount: imputedCounts[i],
    };
  });

  // Суворо транзитивне сортування за квантованим C_i* зі стабільним порядком при рівності
  scored.sort((a, b) => {
    if (b.closenessKey !== a.closenessKey) {
      return b.closenessKey - a.closenessKey;
    }
    return a.originalIndex - b.originalIndex;
  });

  // Присвоєння рангів із урахуванням однакових значень (ties)
  const ranked: TopsisRankedAlternative<Id>[] = [];
  for (let idx = 0; idx < scored.length; idx += 1) {
    const item = scored[idx];
    const rank =
      idx > 0 && scored[idx - 1].closenessKey === item.closenessKey
        ? ranked[idx - 1].rank
        : idx + 1;
    ranked.push({
      id: item.id,
      rank,
      closeness: item.closeness,
      starRating: item.starRating,
      distanceToIdeal: item.distanceToIdeal,
      distanceToAntiIdeal: item.distanceToAntiIdeal,
      imputedCount: item.imputedCount,
    });
  }

  return {
    ranked,
    activeCriteriaIds,
    excludedCriteria,
    normalizedWeights,
    poolAverages,
    noActiveCriteria: false,
  };
}
