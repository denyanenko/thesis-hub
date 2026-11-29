import {
    memo,
    useEffect,
    useMemo,
    useRef,
    useState,
    type CSSProperties,
    type KeyboardEvent,
} from 'react';
import { createPortal } from 'react-dom';
import Form from 'react-bootstrap/Form';

export interface SelectOptionItem {
    value: string;
    label: string;
    searchText: string;
}

interface SearchableTargetSelectProps {
    id?: string;
    options: readonly SelectOptionItem[];
    optionLabels: ReadonlyMap<string, string>;
    value: string;
    placeholder: string;
    searchPlaceholder?: string;
    alwaysShowSearch?: boolean;
    size?: 'sm' | 'md';
    isInvalid?: boolean;
    isUnmatched?: boolean;
    allowClear?: boolean;
    clearLabel?: string;
    disabled?: boolean;
    className?: string;
    style?: CSSProperties;
    ariaLabel?: string;
    onChange: (nextValue: string) => void;
}

const MAX_RENDERED_OPTIONS = 80;
const SEARCH_THRESHOLD = 8;

interface DropdownCoords {
    top?: number;
    bottom?: number;
    left: number;
    width: number;
    maxListHeight: number;
}

function computeDropdownCoords(anchor: HTMLElement): DropdownCoords {
    const rect = anchor.getBoundingClientRect();
    const viewportW = window.innerWidth;
    const viewportH = window.innerHeight;
    const margin = 8;
    const desiredWidth = Math.min(
        Math.max(rect.width, 280),
        viewportW - margin * 2,
    );

    let left = rect.left;
    if (left + desiredWidth > viewportW - margin) {
        left = Math.max(margin, viewportW - margin - desiredWidth);
    }

    const spaceBelow = viewportH - rect.bottom - margin;
    const spaceAbove = rect.top - margin;
    const openUpward = spaceBelow < 220 && spaceAbove > spaceBelow;

    if (openUpward) {
        return {
            bottom: viewportH - rect.top + 4,
            left,
            width: desiredWidth,
            maxListHeight: Math.max(100, Math.min(260, spaceAbove - 56)),
        };
    }

    return {
        top: rect.bottom + 4,
        left,
        width: desiredWidth,
        maxListHeight: Math.max(100, Math.min(260, spaceBelow - 56)),
    };
}

/**
 * Легкий селектор для великих довідників (сотні груп / підрозділів).
 * У закритому стані рендерить лише одну кнопку — без сотень `<option>` у DOM,
 * а при відкритті показує портальне меню з миттєвим пошуком та клавіатурною навігацією.
 */
function SearchableTargetSelectComponent({
    id,
    options,
    optionLabels,
    value,
    placeholder,
    searchPlaceholder = 'Пошук за назвою…',
    alwaysShowSearch = false,
    size = 'sm',
    isInvalid = false,
    isUnmatched = false,
    allowClear = false,
    clearLabel,
    disabled = false,
    className,
    style,
    ariaLabel,
    onChange,
}: SearchableTargetSelectProps) {
    const [open, setOpen] = useState(false);
    const [query, setQuery] = useState('');
    const [activeIndex, setActiveIndex] = useState(0);
    const [coords, setCoords] = useState<DropdownCoords | null>(null);

    const triggerRef = useRef<HTMLButtonElement | null>(null);
    const menuRef = useRef<HTMLDivElement | null>(null);
    const listRef = useRef<HTMLDivElement | null>(null);
    const searchInputRef = useRef<HTMLInputElement | null>(null);
    const shouldScrollActiveRef = useRef(false);

    const showSearch = alwaysShowSearch || options.length > SEARCH_THRESHOLD;

    const filteredOptions = useMemo(() => {
        if (!open) return [];
        const normalized = query.trim().toLowerCase();
        if (!normalized) return options;
        const tokens = normalized.split(/\s+/).filter(Boolean);
        return options.filter((opt) =>
            tokens.every((token) => opt.searchText.includes(token)),
        );
    }, [open, options, query]);

    const visibleOptions = useMemo(
        () => filteredOptions.slice(0, MAX_RENDERED_OPTIONS),
        [filteredOptions],
    );

    const effectiveActiveIndex =
        visibleOptions.length === 0
            ? 0
            : Math.min(activeIndex, visibleOptions.length - 1);

    const openMenu = () => {
        if (disabled) return;
        if (triggerRef.current) {
            setCoords(computeDropdownCoords(triggerRef.current));
        }
        const selectedIdx = value
            ? options.findIndex((opt) => opt.value === value)
            : -1;
        const initialActive =
            selectedIdx >= 0 && selectedIdx < MAX_RENDERED_OPTIONS
                ? selectedIdx
                : 0;
        shouldScrollActiveRef.current = initialActive > 0;
        setQuery('');
        setActiveIndex(initialActive);
        setOpen(true);
    };

    const closeMenu = (restoreFocus: boolean) => {
        setOpen(false);
        setQuery('');
        if (restoreFocus) {
            triggerRef.current?.focus();
        }
    };

    const selectValue = (nextValue: string) => {
        onChange(nextValue);
        closeMenu(true);
    };

    useEffect(() => {
        if (!open) return;
        if (showSearch) {
            searchInputRef.current?.focus();
        } else {
            menuRef.current?.focus();
        }

        const handlePointerDown = (event: MouseEvent) => {
            const target = event.target as Node | null;
            if (
                triggerRef.current?.contains(target) ||
                menuRef.current?.contains(target)
            ) {
                return;
            }
            setOpen(false);
            setQuery('');
        };

        const handleScroll = (event: Event) => {
            const target = event.target as Node | null;
            if (target && menuRef.current?.contains(target)) {
                return;
            }
            setOpen(false);
            setQuery('');
        };

        const handleResize = () => {
            setOpen(false);
            setQuery('');
        };

        document.addEventListener('mousedown', handlePointerDown);
        window.addEventListener('scroll', handleScroll, true);
        window.addEventListener('resize', handleResize);
        return () => {
            document.removeEventListener('mousedown', handlePointerDown);
            window.removeEventListener('scroll', handleScroll, true);
            window.removeEventListener('resize', handleResize);
        };
    }, [open, showSearch]);

    // Прокручуємо саме контейнер списку (не сторінку), коли активний пункт змінено з клавіатури
    useEffect(() => {
        if (!open || !shouldScrollActiveRef.current) return;
        shouldScrollActiveRef.current = false;

        const container = listRef.current;
        const activeEl = container?.querySelector<HTMLElement>(
            `[data-option-index="${effectiveActiveIndex}"]`,
        );
        if (!container || !activeEl) return;

        const itemTop = activeEl.offsetTop;
        const itemBottom = itemTop + activeEl.offsetHeight;
        const viewTop = container.scrollTop;
        const viewBottom = viewTop + container.clientHeight;

        if (itemTop < viewTop) {
            container.scrollTop = itemTop;
        } else if (itemBottom > viewBottom) {
            container.scrollTop = itemBottom - container.clientHeight;
        }
    }, [open, effectiveActiveIndex]);

    const handleTriggerKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
        if (disabled) return;
        if (e.key === 'ArrowDown' || e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            if (open) {
                closeMenu(false);
            } else {
                openMenu();
            }
        } else if (e.key === 'Escape' && open) {
            e.preventDefault();
            closeMenu(false);
        }
    };

    const handleMenuKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
        if (e.key === 'Escape') {
            e.preventDefault();
            closeMenu(true);
            return;
        }
        if (e.key === 'ArrowDown') {
            e.preventDefault();
            if (visibleOptions.length > 0) {
                shouldScrollActiveRef.current = true;
                setActiveIndex((prev) => (prev + 1) % visibleOptions.length);
            }
            return;
        }
        if (e.key === 'ArrowUp') {
            e.preventDefault();
            if (visibleOptions.length > 0) {
                shouldScrollActiveRef.current = true;
                setActiveIndex(
                    (prev) =>
                        (prev - 1 + visibleOptions.length) %
                        visibleOptions.length,
                );
            }
            return;
        }
        if (e.key === 'Enter') {
            e.preventDefault();
            const picked = visibleOptions[effectiveActiveIndex];
            if (picked) {
                selectValue(picked.value);
            }
        }
    };

    const selectedLabel = value ? optionLabels.get(value) : undefined;
    const displayText = selectedLabel ?? placeholder;

    const triggerClasses = [
        'form-select',
        size === 'sm' ? 'form-select-sm' : '',
        isInvalid ? 'is-invalid' : '',
        'text-start',
        'text-truncate',
        'searchable-select-trigger',
        !selectedLabel ? (isUnmatched ? 'text-danger' : 'text-muted') : '',
        className ?? '',
    ]
        .filter(Boolean)
        .join(' ');

    return (
        <>
            <button
                ref={triggerRef}
                id={id}
                type="button"
                className={triggerClasses}
                style={style}
                disabled={disabled}
                title={displayText}
                aria-label={ariaLabel}
                aria-haspopup="listbox"
                aria-expanded={open}
                onClick={() => (open ? closeMenu(false) : openMenu())}
                onKeyDown={handleTriggerKeyDown}
            >
                {displayText}
            </button>

            {open &&
                coords &&
                createPortal(
                    <div
                        ref={menuRef}
                        tabIndex={-1}
                        className="searchable-select-menu shadow-sm border rounded bg-white"
                        style={{
                            position: 'fixed',
                            top:
                                coords.top !== undefined
                                    ? `${coords.top}px`
                                    : undefined,
                            bottom:
                                coords.bottom !== undefined
                                    ? `${coords.bottom}px`
                                    : undefined,
                            left: `${coords.left}px`,
                            width: `${coords.width}px`,
                        }}
                        onKeyDown={handleMenuKeyDown}
                    >
                        {showSearch && (
                            <div className="p-2 border-bottom bg-light">
                                <Form.Control
                                    ref={searchInputRef}
                                    size="sm"
                                    type="search"
                                    placeholder={searchPlaceholder}
                                    value={query}
                                    onChange={(e) => {
                                        shouldScrollActiveRef.current = true;
                                        setQuery(e.target.value);
                                        setActiveIndex(0);
                                    }}
                                />
                            </div>
                        )}

                        <div
                            ref={listRef}
                            role="listbox"
                            className="searchable-select-list py-1"
                            style={{ maxHeight: `${coords.maxListHeight}px` }}
                        >
                            {allowClear && !query.trim() && (
                                <button
                                    type="button"
                                    role="option"
                                    aria-selected={value === ''}
                                    className={`searchable-select-option small text-muted ${
                                        value === '' ? 'is-selected' : ''
                                    }`}
                                    onClick={() => selectValue('')}
                                >
                                    {clearLabel ?? placeholder}
                                </button>
                            )}

                            {visibleOptions.length === 0 ? (
                                <div className="px-3 py-2 small text-muted text-center">
                                    Нічого не знайдено
                                </div>
                            ) : (
                                visibleOptions.map((opt, idx) => {
                                    const isSelected = opt.value === value;
                                    const isActive =
                                        idx === effectiveActiveIndex;
                                    return (
                                        <button
                                            key={opt.value}
                                            type="button"
                                            role="option"
                                            data-option-index={idx}
                                            aria-selected={isSelected}
                                            className={`searchable-select-option small ${
                                                isSelected ? 'is-selected' : ''
                                            } ${isActive ? 'is-active' : ''}`}
                                            onMouseEnter={() =>
                                                setActiveIndex(idx)
                                            }
                                            onClick={() =>
                                                selectValue(opt.value)
                                            }
                                        >
                                            {opt.label}
                                        </button>
                                    );
                                })
                            )}

                            {filteredOptions.length > MAX_RENDERED_OPTIONS && (
                                <div className="px-3 py-1 small text-muted border-top bg-light">
                                    Показано перші {MAX_RENDERED_OPTIONS} із{' '}
                                    {filteredOptions.length} — уточніть пошук
                                </div>
                            )}
                        </div>
                    </div>,
                    document.body,
                )}
        </>
    );
}

const SearchableTargetSelect = memo(SearchableTargetSelectComponent);
export default SearchableTargetSelect;
