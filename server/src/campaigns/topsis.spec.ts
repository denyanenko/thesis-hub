import { describe, expect, it } from 'vitest';
import { calculateTopsis, closenessToStars } from './topsis.js';

describe('calculateTopsis', () => {
  it('ranks alternatives accurately for mixed max/min criteria without mutating inputs', () => {
    const alternatives = [
      { id: 1, values: [10, 4.0, 2] },
      { id: 2, values: [30, 4.8, 1] },
      { id: 3, values: [20, 3.5, 5] },
    ];
    const snapshot = JSON.stringify(alternatives);

    const result = calculateTopsis(alternatives, [
      { id: 'C1', direction: 'max', weight: 5 },
      { id: 'C2', direction: 'max', weight: 5 },
      { id: 'C3', direction: 'min', weight: 5 },
    ]);

    expect(JSON.stringify(alternatives)).toBe(snapshot);
    expect(result.noActiveCriteria).toBe(false);
    expect(result.ranked[0].id).toBe(2);
    expect(result.ranked[0].rank).toBe(1);
    expect(result.ranked[0].closeness).toBeCloseTo(1, 6);
    expect(result.ranked[0].starRating).toBe(5);
    expect(result.ranked[2].id).toBe(3);
  });

  it('safely handles all-zero columns without NaN or Infinity', () => {
    const result = calculateTopsis(
      [
        { id: 'a', values: [0, 5] },
        { id: 'b', values: [0, 3] },
      ],
      [
        { id: 'C1', direction: 'max', weight: 5 },
        { id: 'C2', direction: 'max', weight: 5 },
      ],
    );

    expect(result.ranked[0].id).toBe('a');
    expect(Number.isFinite(result.ranked[0].closeness)).toBe(true);
    expect(Number.isFinite(result.ranked[1].closeness)).toBe(true);
  });

  it('handles identical alternatives without divide-by-zero in D* + D-', () => {
    const result = calculateTopsis(
      [
        { id: 1, values: [15, 4.5] },
        { id: 2, values: [15, 4.5] },
      ],
      [
        { id: 'C1', direction: 'max', weight: 5 },
        { id: 'C2', direction: 'max', weight: 5 },
      ],
    );

    expect(result.ranked).toHaveLength(2);
    expect(result.ranked[0].rank).toBe(1);
    expect(result.ranked[1].rank).toBe(1);
    expect(result.ranked[0].closeness).toBe(0.5);
    expect(result.ranked[0].starRating).toBe(3);
  });

  it('handles single alternative cleanly', () => {
    const result = calculateTopsis(
      [{ id: 42, values: [12, 4.7] }],
      [
        { id: 'C1', direction: 'max', weight: 5 },
        { id: 'C2', direction: 'max', weight: 5 },
      ],
    );

    expect(result.ranked).toHaveLength(1);
    expect(result.ranked[0].rank).toBe(1);
    expect(result.ranked[0].closeness).toBe(1);
    expect(result.ranked[0].starRating).toBe(5);
  });

  it('excludes criteria with zero weight or all-null data', () => {
    const result = calculateTopsis(
      [
        { id: 1, values: [10, null, 4] },
        { id: 2, values: [20, null, 2] },
      ],
      [
        { id: 'C1', direction: 'max', weight: 5 },
        { id: 'C2', direction: 'max', weight: 5 },
        { id: 'C3', direction: 'max', weight: 0 },
      ],
    );

    expect(result.activeCriteriaIds).toEqual(['C1']);
    expect(result.excludedCriteria).toEqual([
      { id: 'C2', reason: 'no_data' },
      { id: 'C3', reason: 'zero_weight' },
    ]);
    expect(result.ranked[0].id).toBe(2);
  });

  it('supports both pool_average and zero missing-value strategies', () => {
    const alts = [
      { id: 1, values: [10, 5] },
      { id: 2, values: [10, 3] },
      { id: 3, values: [10, null] },
    ];
    const crit = [
      { id: 'C1', direction: 'max' as const, weight: 5 },
      { id: 'C2', direction: 'max' as const, weight: 5 },
    ];

    const avgRes = calculateTopsis(alts, crit, {
      missingValueStrategy: 'pool_average',
    });
    expect(avgRes.poolAverages['C2']).toBe(4);
    expect(avgRes.ranked.map((r) => r.id)).toEqual([1, 3, 2]);
    expect(avgRes.ranked.find((r) => r.id === 3)?.imputedCount).toBe(1);

    const zeroRes = calculateTopsis(alts, crit, {
      missingValueStrategy: 'zero',
    });
    expect(zeroRes.ranked.map((r) => r.id)).toEqual([1, 2, 3]);
  });

  it('returns neutral ranking when all weights are zero', () => {
    const result = calculateTopsis(
      [
        { id: 1, values: [10] },
        { id: 2, values: [20] },
      ],
      [{ id: 'C1', direction: 'max', weight: 0 }],
    );

    expect(result.noActiveCriteria).toBe(true);
    expect(result.ranked.every((r) => r.rank === 1 && r.closeness === 0.5)).toBe(
      true,
    );
  });

  it('maps closeness [0..1] to starRating [1..5]', () => {
    expect(closenessToStars(0)).toBe(1);
    expect(closenessToStars(0.5)).toBe(3);
    expect(closenessToStars(1)).toBe(5);
  });
});
