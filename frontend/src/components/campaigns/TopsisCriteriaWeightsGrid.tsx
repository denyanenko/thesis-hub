import { useId, useRef } from 'react';
import Badge from 'react-bootstrap/Badge';
import Button from 'react-bootstrap/Button';
import ButtonGroup from 'react-bootstrap/ButtonGroup';
import Col from 'react-bootstrap/Col';
import Form from 'react-bootstrap/Form';
import Row from 'react-bootstrap/Row';
import type { CampaignAnalyticsCriterion } from '../../api/campaigns';
import type { TopsisDirection } from '../../utils/topsis';

const SLIDER_SEGMENTS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] as const;

export interface TopsisSegmentedSliderProps {
    value: number;
    onChange: (value: number) => void;
    ariaLabel: string;
    muted?: boolean;
}

/**
 * Сегментований повзунок 0–10 із 10 заповнюваними поділками ліворуч від повзунка.
 */
export function TopsisSegmentedSlider({
    value,
    onChange,
    ariaLabel,
    muted = false,
}: TopsisSegmentedSliderProps) {
    const isZero = value <= 0;

    return (
        <div
            className={`topsis-slider${isZero ? ' is-zero' : ''}${muted ? ' is-muted' : ''}`}
        >
            <div className="topsis-slider-track" aria-hidden="true">
                {SLIDER_SEGMENTS.map((step) => (
                    <span
                        key={step}
                        className={`topsis-slider-seg${step <= value ? ' is-filled' : ''}`}
                    />
                ))}
            </div>
            <input
                type="range"
                className="topsis-slider-input"
                min={0}
                max={10}
                step={1}
                value={value}
                onChange={(e) => onChange(Number(e.target.value))}
                aria-label={ariaLabel}
                aria-valuemin={0}
                aria-valuemax={10}
                aria-valuenow={value}
            />
        </div>
    );
}

interface TopsisCriteriaWeightsGridProps {
    criteriaList: CampaignAnalyticsCriterion[];
    weights: Record<string, number>;
    directions: Record<string, TopsisDirection>;
    noDataCriterionKeys: Set<string>;
    onWeightChange: (criterionKey: string, weight: number) => void;
    onDirectionChange: (criterionKey: string, direction: TopsisDirection) => void;
    ariaLabelSuffix?: string;
}

/**
 * Компактна триколонкова (на десктопі) сітка сегментованих повзунків ваг об’єктивних критеріїв TOPSIS
 * із перемикачем швидкого ввімкнення/вимкнення кожного критерію.
 */
export default function TopsisCriteriaWeightsGrid({
    criteriaList,
    weights,
    directions,
    noDataCriterionKeys,
    onWeightChange,
    onDirectionChange,
    ariaLabelSuffix = '',
}: TopsisCriteriaWeightsGridProps) {
    const idPrefix = useId();
    const lastPositiveWeightsRef = useRef<Record<string, number>>({});
    const hasAnyNoData = criteriaList.some((c) => noDataCriterionKeys.has(c.key));

    const handleSliderChange = (criterionKey: string, currentWeight: number, nextWeight: number) => {
        if (nextWeight > 0) {
            lastPositiveWeightsRef.current[criterionKey] = nextWeight;
        } else if (currentWeight > 0) {
            lastPositiveWeightsRef.current[criterionKey] = currentWeight;
        }
        onWeightChange(criterionKey, nextWeight);
    };

    const handleToggleCriterion = (
        criterionKey: string,
        currentWeight: number,
        enabled: boolean,
    ) => {
        if (!enabled) {
            if (currentWeight > 0) {
                lastPositiveWeightsRef.current[criterionKey] = currentWeight;
            }
            onWeightChange(criterionKey, 0);
        } else {
            const restored = lastPositiveWeightsRef.current[criterionKey] ?? 5;
            onWeightChange(criterionKey, restored > 0 ? restored : 5);
        }
    };

    return (
        <>
            <Row className="g-2">
                {criteriaList.map((c) => {
                    const weight = weights[c.key] ?? 5;
                    const isEnabled = weight > 0;
                    const dir = directions[c.key] ?? c.direction;
                    const hasNoData = noDataCriterionKeys.has(c.key);
                    const isMuted = !isEnabled || hasNoData;
                    const switchId = `${idPrefix}-crit-${c.key}`;

                    return (
                        <Col key={c.key} xl={4} md={6}>
                            <div
                                className={`topsis-weight-card h-100${isMuted ? ' topsis-weight-card-muted' : ''}`}
                            >
                                <div className="topsis-weight-header">
                                    <div className="topsis-weight-title-wrap">
                                        <Form.Check
                                            type="switch"
                                            id={switchId}
                                            className="topsis-weight-switch"
                                            checked={isEnabled}
                                            onChange={(e) =>
                                                handleToggleCriterion(
                                                    c.key,
                                                    weight,
                                                    e.target.checked,
                                                )
                                            }
                                            aria-label={`${isEnabled ? 'Вимкнути' : 'Увімкнути'} критерій ${c.name}${ariaLabelSuffix}`}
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
                                            {c.name}
                                            {hasNoData && (
                                                <span
                                                    className="text-warning-emphasis ms-1"
                                                    title="Поки що немає статистики в пулі — критерій виключено з розрахунку"
                                                >
                                                    <i
                                                        className="bi bi-exclamation-circle"
                                                        aria-label="Немає статистики в пулі"
                                                    />
                                                </span>
                                            )}
                                        </label>
                                    </div>

                                    <div className="topsis-weight-meta">
                                        <ButtonGroup size="sm">
                                            <Button
                                                type="button"
                                                className="topsis-dir-btn"
                                                variant={
                                                    dir === 'max'
                                                        ? 'primary'
                                                        : 'outline-secondary'
                                                }
                                                onClick={() => onDirectionChange(c.key, 'max')}
                                                title="Чим більше значення, тим краще"
                                            >
                                                ↑
                                            </Button>
                                            <Button
                                                type="button"
                                                className="topsis-dir-btn"
                                                variant={
                                                    dir === 'min'
                                                        ? 'primary'
                                                        : 'outline-secondary'
                                                }
                                                onClick={() => onDirectionChange(c.key, 'min')}
                                                title="Чим менше значення, тим краще"
                                            >
                                                ↓
                                            </Button>
                                        </ButtonGroup>
                                        <Badge
                                            bg={
                                                !isEnabled || hasNoData
                                                    ? 'secondary'
                                                    : 'primary'
                                            }
                                            className="topsis-weight-badge"
                                            title={`Вага: ${weight} з 10`}
                                        >
                                            {weight}
                                        </Badge>
                                    </div>
                                </div>

                                <TopsisSegmentedSlider
                                    value={weight}
                                    onChange={(next) => handleSliderChange(c.key, weight, next)}
                                    ariaLabel={`Вага критерію ${c.name}${ariaLabelSuffix}`}
                                    muted={hasNoData}
                                />
                            </div>
                        </Col>
                    );
                })}
            </Row>

            {hasAnyNoData && (
                <div className="small text-muted mt-2">
                    <i className="bi bi-exclamation-circle text-warning-emphasis me-1" />
                    Критерії з позначкою наразі не мають статистики в пулі й не враховуються в
                    розрахунку.
                </div>
            )}
        </>
    );
}
