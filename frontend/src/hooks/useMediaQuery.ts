import { useSyncExternalStore } from 'react';

/**
 * Підписується на CSS media query через `useSyncExternalStore`
 * без зайвого початкового ререндеру.
 */
export function useMediaQuery(query: string): boolean {
    return useSyncExternalStore(
        (onStoreChange) => {
            if (typeof window === 'undefined' || !window.matchMedia) {
                return () => {};
            }
            const mql = window.matchMedia(query);
            mql.addEventListener('change', onStoreChange);
            return () => mql.removeEventListener('change', onStoreChange);
        },
        () =>
            typeof window !== 'undefined' && window.matchMedia
                ? window.matchMedia(query).matches
                : true,
        () => true,
    );
}

/** Відповідає Bootstrap-брейкпоінту `lg` (≥ 992px). */
export function useIsDesktop(): boolean {
    return useMediaQuery('(min-width: 992px)');
}
