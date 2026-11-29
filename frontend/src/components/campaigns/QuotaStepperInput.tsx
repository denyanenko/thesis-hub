import type { KeyboardEvent } from 'react';
import Form from 'react-bootstrap/Form';

interface QuotaStepperInputProps {
    id?: string;
    value: string;
    onChange: (nextValue: string) => void;
    defaultQuota: number | null;
    min?: number;
    max?: number;
    placeholder?: string;
    disabled?: boolean;
}

export default function QuotaStepperInput({
    id,
    value,
    onChange,
    defaultQuota,
    min = 0,
    max = 200,
    placeholder,
    disabled = false,
}: QuotaStepperInputProps) {
    const trimmed = value.trim();
    const parsed = trimmed === '' ? null : Number(trimmed);
    const hasValidNumber = parsed !== null && Number.isFinite(parsed);
    const currentEffective = hasValidNumber ? parsed : defaultQuota;

    const canDecrease =
        currentEffective === null ? true : currentEffective > min;
    const canIncrease =
        currentEffective === null ? true : currentEffective < max;

    const handleStep = (delta: 1 | -1) => {
        if (disabled) return;

        let next: number;
        if (hasValidNumber) {
            next = Math.trunc(parsed) + delta;
        } else if (defaultQuota !== null) {
            next = defaultQuota + delta;
        } else {
            next = delta > 0 ? min + 1 : min;
        }

        const clamped = Math.min(max, Math.max(min, next));
        onChange(String(clamped));
    };

    const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
        if (e.key === 'ArrowUp') {
            e.preventDefault();
            handleStep(1);
        } else if (e.key === 'ArrowDown') {
            e.preventDefault();
            handleStep(-1);
        }
    };

    return (
        <div className="quota-stepper-group">
            <Form.Control
                id={id}
                type="number"
                className="quota-stepper-input"
                min={min}
                max={max}
                value={value}
                onChange={(e) => onChange(e.target.value)}
                onKeyDown={handleKeyDown}
                placeholder={placeholder}
                disabled={disabled}
            />
            <div className="quota-stepper-arrows">
                <button
                    type="button"
                    tabIndex={-1}
                    className="quota-stepper-arrow-btn"
                    onClick={() => handleStep(1)}
                    disabled={disabled || !canIncrease}
                    aria-label="Збільшити квоту"
                    title="Збільшити квоту"
                >
                    <i className="bi bi-chevron-up" />
                </button>
                <button
                    type="button"
                    tabIndex={-1}
                    className="quota-stepper-arrow-btn"
                    onClick={() => handleStep(-1)}
                    disabled={disabled || !canDecrease}
                    aria-label="Зменшити квоту"
                    title="Зменшити квоту"
                >
                    <i className="bi bi-chevron-down" />
                </button>
            </div>
        </div>
    );
}
