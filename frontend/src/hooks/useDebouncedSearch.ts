import { useEffect, useRef, useState, useTransition } from 'react';

export interface UseDebouncedSearchOptions {
    delayMs?: number;
}

/**
 * Забезпечує миттєвий і плавний відгук поля пошуку без втрати символів чи пробілів:
 * - `inputValue` оновлюється синхронно на кожне натискання клавіші;
 * - `onCommit` (оновлення URL або серверного запиту) викликається з debounce
 *   та через `startTransition`, щоб не блокувати введення;
 * - відлуння власних комітів (`selfCommittedValues`) ніколи не перезаписує `inputValue`,
 *   тому швидкий набір і хвостові пробіли не зникають;
 * - зовнішні зміни `committedValue` («Скинути всі фільтри», «Назад/Вперед» у браузері)
 *   автоматично синхронізують поле.
 */
export function useDebouncedSearch(
    committedValue: string,
    onCommit: (nextValue: string) => void,
    options?: UseDebouncedSearchOptions,
) {
    const delayMs = options?.delayMs ?? 250;

    const [inputValue, setInputValue] = useState(committedValue);
    const [prevCommitted, setPrevCommitted] = useState(committedValue);
    const [selfCommittedValues, setSelfCommittedValues] = useState<string[]>([]);
    const [isTimerActive, setIsTimerActive] = useState(false);
    const [isTransitionPending, startTransition] = useTransition();

    if (committedValue !== prevCommitted) {
        setPrevCommitted(committedValue);
        const matchIdx = selfCommittedValues.indexOf(committedValue);
        if (matchIdx !== -1) {
            setSelfCommittedValues(selfCommittedValues.slice(matchIdx + 1));
        } else {
            setInputValue(committedValue);
            if (selfCommittedValues.length > 0) {
                setSelfCommittedValues([]);
            }
        }
    }

    const timerRef = useRef<number | null>(null);
    const lastSentRef = useRef(committedValue.trim());
    const onCommitRef = useRef(onCommit);

    useEffect(() => {
        if (selfCommittedValues.length === 0) {
            lastSentRef.current = committedValue.trim();
        }
    }, [committedValue, selfCommittedValues.length]);

    useEffect(() => {
        onCommitRef.current = onCommit;
    }, [onCommit]);

    useEffect(() => {
        return () => {
            if (timerRef.current !== null) {
                window.clearTimeout(timerRef.current);
            }
        };
    }, []);

    const dispatchCommit = (trimmed: string) => {
        if (trimmed === lastSentRef.current) {
            return;
        }
        lastSentRef.current = trimmed;
        setSelfCommittedValues((prev) => [...prev.slice(-4), trimmed]);
        startTransition(() => {
            onCommitRef.current(trimmed);
        });
    };

    const handleChange = (nextValue: string) => {
        setInputValue(nextValue);
        if (timerRef.current !== null) {
            window.clearTimeout(timerRef.current);
            timerRef.current = null;
        }
        const trimmed = nextValue.trim();
        if (trimmed === lastSentRef.current) {
            setIsTimerActive(false);
            return;
        }
        setIsTimerActive(true);
        timerRef.current = window.setTimeout(() => {
            timerRef.current = null;
            setIsTimerActive(false);
            dispatchCommit(trimmed);
        }, delayMs);
    };

    const commitNow = () => {
        if (timerRef.current !== null) {
            window.clearTimeout(timerRef.current);
            timerRef.current = null;
        }
        setIsTimerActive(false);
        dispatchCommit(inputValue.trim());
    };

    const handleClear = () => {
        if (timerRef.current !== null) {
            window.clearTimeout(timerRef.current);
            timerRef.current = null;
        }
        setIsTimerActive(false);
        setInputValue('');
        dispatchCommit('');
    };

    const isPending =
        isTimerActive ||
        isTransitionPending ||
        inputValue.trim() !== committedValue.trim();

    return {
        inputValue,
        isPending,
        handleChange,
        handleClear,
        commitNow,
    };
}
