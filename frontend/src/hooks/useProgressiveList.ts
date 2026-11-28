import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

export interface UseProgressiveListOptions {
    initialCount?: number;
    step?: number;
    rootMargin?: string;
}

/**
 * Поступове розгортання великого клієнтського списку при прокручуванні вниз
 * (`IntersectionObserver` + запасна функція `loadMore`).
 * Автоматично скидає кількість видимих елементів до початкової порції,
 * щойно змінюється масив `items` (після фільтрації або пошуку).
 */
export function useProgressiveList<T>(
    items: readonly T[],
    options?: UseProgressiveListOptions,
) {
    const initialCount = options?.initialCount ?? 50;
    const step = options?.step ?? 50;
    const rootMargin = options?.rootMargin ?? '400px 0px';

    const [state, setState] = useState<{
        source: readonly T[];
        count: number;
    }>(() => ({
        source: items,
        count: initialCount,
    }));

    const effectiveCount = state.source === items ? state.count : initialCount;
    const hasMore = effectiveCount < items.length;

    const visibleItems = useMemo(
        () => (hasMore ? items.slice(0, effectiveCount) : items),
        [items, effectiveCount, hasMore],
    );

    const loadMore = useCallback(() => {
        setState((prev) => {
            const current = prev.source === items ? prev.count : initialCount;
            const next = Math.min(items.length, current + step);
            if (prev.source === items && prev.count === next) return prev;
            return { source: items, count: next };
        });
    }, [items, initialCount, step]);

    const sentinelRef = useRef<HTMLDivElement | null>(null);

    useEffect(() => {
        const sentinel = sentinelRef.current;
        if (!sentinel || !hasMore) return;

        const observer = new IntersectionObserver(
            (entries) => {
                if (entries[0]?.isIntersecting) {
                    loadMore();
                }
            },
            { rootMargin },
        );

        observer.observe(sentinel);
        return () => observer.disconnect();
    }, [hasMore, loadMore, rootMargin]);

    return {
        visibleItems,
        hasMore,
        remainingCount: Math.max(0, items.length - visibleItems.length),
        nextBatchSize: Math.min(step, Math.max(0, items.length - visibleItems.length)),
        loadMore,
        sentinelRef,
    };
}
