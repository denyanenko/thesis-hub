import { memo, useRef } from 'react';
import Form from 'react-bootstrap/Form';
import InputGroup from 'react-bootstrap/InputGroup';
import Spinner from 'react-bootstrap/Spinner';
import { useDebouncedSearch } from '../hooks/useDebouncedSearch';

export interface SearchInputProps {
    /** Поточне зафіксоване значення пошуку (з URL або стану сторінки) */
    value: string;
    /** Викликається після debounce, при натисканні Enter або очищенні */
    onCommit: (nextValue: string) => void;
    /** Зовнішній стан завантаження (напр., серверний isFetching) */
    isLoading?: boolean;
    /** Затримка debounce у мс (типово 250 мс) */
    delayMs?: number;
    /** Розмір InputGroup (sm / lg або стандартний) */
    size?: 'sm' | 'lg';
    placeholder?: string;
    ariaLabel?: string;
}

/**
 * Ізольоване поле пошуку з власним станом введення:
 * - кожне натискання клавіші перемальовує лише цей компонент, а не всю таблицю сторінки;
 * - фіксована обгортка іконки/спіннера та накладена кнопка очищення повністю
 *   виключають будь-який зсув геометрії поля (0 px layout shift);
 * - використовує `type="text"`, щоб уникнути дублювання системного хрестика браузера.
 */
const SearchInput = memo(function SearchInput({
    value,
    onCommit,
    isLoading = false,
    delayMs = 250,
    size,
    placeholder = 'Пошук…',
    ariaLabel = 'Пошук',
}: SearchInputProps) {
    const inputRef = useRef<HTMLInputElement | null>(null);

    const { inputValue, isPending, handleChange, handleClear, commitNow } =
        useDebouncedSearch(value, onCommit, { delayMs });

    const showSpinner = isPending || isLoading;

    return (
        <InputGroup size={size} className="search-input-group">
            <InputGroup.Text>
                <span className="search-addon-icon">
                    {showSpinner ? (
                        <Spinner
                            animation="border"
                            size="sm"
                            aria-label="Пошук…"
                        />
                    ) : (
                        <i className="bi bi-search" />
                    )}
                </span>
            </InputGroup.Text>
            <Form.Control
                ref={inputRef}
                type="text"
                autoComplete="off"
                spellCheck={false}
                className="search-input-control"
                placeholder={placeholder}
                aria-label={ariaLabel}
                value={inputValue}
                onChange={(e) => handleChange(e.target.value)}
                onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                        commitNow();
                    } else if (e.key === 'Escape' && inputValue) {
                        e.preventDefault();
                        handleClear();
                    }
                }}
            />
            {inputValue && (
                <button
                    type="button"
                    className="search-clear-btn"
                    onClick={() => {
                        handleClear();
                        inputRef.current?.focus();
                    }}
                    aria-label="Очистити пошук"
                    title="Очистити пошук"
                >
                    <i className="bi bi-x-lg" />
                </button>
            )}
        </InputGroup>
    );
});

export default SearchInput;
