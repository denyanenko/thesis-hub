import { useId } from 'react';
import Badge from 'react-bootstrap/Badge';
import type { PublicSupervisorCriterionStat } from '../api/profile';
import { useMediaQuery } from '../hooks/useMediaQuery';

/** Брейкпоінт переходу діаграми в збільшений компактний режим для телефонів */
export const RADAR_COMPACT_QUERY = '(max-width: 639.98px)';

interface SupervisorRadarChartProps {
    criteria: PublicSupervisorCriterionStat[];
    activeCriterionId: number | null;
    onSelectCriterion: (criterionId: number | null) => void;
    reviewsCount: number;
}

const DESKTOP_LAYOUT = {
    width: 640,
    height: 480,
    cx: 320,
    cy: 240,
    maxRadius: 132,
    labelRadius: 156,
} as const;

const COMPACT_LAYOUT = {
    width: 360,
    height: 356,
    cx: 180,
    cy: 178,
    maxRadius: 116,
    labelRadius: 148,
} as const;

const MAX_SCORE = 5;
const GRID_LEVELS = [1, 2, 3, 4, 5] as const;

/**
 * Розбиває довгу українську назву критерію на 1–3 компактні рядки,
 * щоб підписи біля вершин багатокутника не обрізалися на краях SVG.
 */
function wrapLabel(text: string, maxCharsPerLine = 21, maxLines = 3): string[] {
    const words = text.trim().split(/\s+/).filter(Boolean);
    if (words.length === 0) return [''];

    const lines: string[] = [];
    let current = '';

    for (const word of words) {
        if (!current) {
            current = word;
            continue;
        }
        if (current.length + 1 + word.length <= maxCharsPerLine) {
            current = `${current} ${word}`;
        } else {
            lines.push(current);
            current = word;
        }
    }
    if (current) {
        lines.push(current);
    }

    if (lines.length <= maxLines) {
        return lines;
    }

    const clipped = lines.slice(0, maxLines);
    const last = clipped[maxLines - 1];
    clipped[maxLines - 1] =
        last.length >= maxCharsPerLine - 1
            ? `${last.slice(0, Math.max(1, maxCharsPerLine - 2))}…`
            : `${last}…`;
    return clipped;
}

function polarToCartesian(
    cx: number,
    cy: number,
    angle: number,
    radius: number,
): { x: number; y: number } {
    return {
        x: cx + radius * Math.cos(angle),
        y: cy + radius * Math.sin(angle),
    };
}

function buildPolygonPoints(points: Array<{ x: number; y: number }>): string {
    return points.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
}

export default function SupervisorRadarChart({
    criteria,
    activeCriterionId,
    onSelectCriterion,
    reviewsCount,
}: SupervisorRadarChartProps) {
    const gradientId = useId();
    const isCompact = useMediaQuery(RADAR_COMPACT_QUERY);
    const count = criteria.length;

    if (count < 3) {
        return (
            <div className="text-center text-muted py-5 px-3 small">
                <i className="bi bi-pentagon fs-2 d-block mb-2 opacity-50" />
                Для побудови пелюсткової діаграми потрібно щонайменше 3 активні критерії оцінювання.
            </div>
        );
    }

    const layout = isCompact ? COMPACT_LAYOUT : DESKTOP_LAYOUT;
    const hasAnyScore = criteria.some((c) => c.averageScore !== null);

    const axes = criteria.map((criterion, index) => {
        const angle = -Math.PI / 2 + (2 * Math.PI * index) / count;
        const cos = Math.cos(angle);
        const sin = Math.sin(angle);
        const outer = polarToCartesian(layout.cx, layout.cy, angle, layout.maxRadius);
        const clampedScore =
            criterion.averageScore !== null
                ? Math.max(0, Math.min(MAX_SCORE, criterion.averageScore))
                : 0;
        const valueRadius = (clampedScore / MAX_SCORE) * layout.maxRadius;
        const valuePoint = polarToCartesian(layout.cx, layout.cy, angle, valueRadius);
        const labelPoint = polarToCartesian(layout.cx, layout.cy, angle, layout.labelRadius);

        const textAnchor: 'start' | 'middle' | 'end' =
            Math.abs(cos) < 0.2 ? 'middle' : cos > 0 ? 'start' : 'end';

        return {
            criterion,
            index,
            angle,
            cos,
            sin,
            outer,
            valuePoint,
            labelPoint,
            textAnchor,
            lines: isCompact ? [] : wrapLabel(criterion.name, Math.abs(cos) < 0.2 ? 26 : 21),
        };
    });

    const dataPolygonPoints = buildPolygonPoints(axes.map((a) => a.valuePoint));
    const activeAxis =
        activeCriterionId !== null
            ? (axes.find((a) => a.criterion.id === activeCriterionId) ?? null)
            : null;

    return (
        <div
            className="radar-chart-container"
            onMouseLeave={() => {
                if (!isCompact) onSelectCriterion(null);
            }}
        >
            <svg
                viewBox={`0 0 ${layout.width} ${layout.height}`}
                className="radar-chart-svg"
                role="img"
                aria-label="Пелюсткова діаграма оцінок наукового керівника за критеріями від 1 до 5"
            >
                <defs>
                    <radialGradient id={gradientId} cx="50%" cy="50%" r="55%">
                        <stop offset="0%" stopColor="var(--bs-primary)" stopOpacity="0.16" />
                        <stop offset="100%" stopColor="var(--bs-primary)" stopOpacity="0.34" />
                    </radialGradient>
                </defs>

                {/* Концентричні багатокутники шкали 1–5 */}
                {[...GRID_LEVELS].reverse().map((level) => {
                    const radius = (level / MAX_SCORE) * layout.maxRadius;
                    const ringPoints = buildPolygonPoints(
                        axes.map((a) => polarToCartesian(layout.cx, layout.cy, a.angle, radius)),
                    );
                    const isOuter = level === MAX_SCORE;
                    return (
                        <polygon
                            key={level}
                            points={ringPoints}
                            fill={
                                level % 2 === 1
                                    ? 'rgba(var(--bs-primary-rgb), 0.035)'
                                    : 'var(--bs-body-bg)'
                            }
                            stroke="rgba(var(--bs-body-color-rgb), 0.16)"
                            strokeOpacity={isOuter ? 0.95 : 0.7}
                            strokeWidth={isOuter ? 1.4 : 1}
                        />
                    );
                })}

                {/* Промені-осі від центру до вершин */}
                {axes.map(({ criterion, outer }) => {
                    const isActive = activeCriterionId === criterion.id;
                    return (
                        <line
                            key={`axis-${criterion.id}`}
                            x1={layout.cx}
                            y1={layout.cy}
                            x2={outer.x}
                            y2={outer.y}
                            stroke={
                                isActive
                                    ? 'var(--bs-primary)'
                                    : 'rgba(var(--bs-body-color-rgb), 0.16)'
                            }
                            strokeWidth={isActive ? 1.8 : 1}
                            strokeDasharray={isActive ? undefined : '3 3'}
                        />
                    );
                })}

                {/* Числові позначки рівнів 1..5 вздовж верхньої осі */}
                {GRID_LEVELS.map((level) => {
                    const y = layout.cy - (level / MAX_SCORE) * layout.maxRadius;
                    return (
                        <text
                            key={`tick-${level}`}
                            x={layout.cx + (isCompact ? 7 : 6)}
                            y={y + (isCompact ? 4 : 3.5)}
                            fontSize={isCompact ? '11' : '10'}
                            fontWeight={level === 5 ? 600 : 500}
                            fill="var(--bs-secondary-color)"
                            style={{ pointerEvents: 'none', userSelect: 'none' }}
                        >
                            {level}
                        </text>
                    );
                })}

                {/* Заповнений багатокутник характеристик керівника */}
                {hasAnyScore && (
                    <polygon
                        points={dataPolygonPoints}
                        fill={`url(#${gradientId})`}
                        stroke="var(--bs-primary)"
                        strokeWidth={isCompact ? 2.8 : 2.5}
                        strokeLinejoin="round"
                        className="radar-data-polygon"
                    />
                )}

                {/* Вершини та інтерактивні точки на осях */}
                {axes.map(({ criterion, valuePoint }) => {
                    const isActive = activeCriterionId === criterion.id;
                    const hasScore = criterion.averageScore !== null;
                    return (
                        <g
                            key={`vertex-${criterion.id}`}
                            className="radar-interactive"
                            tabIndex={0}
                            role="button"
                            aria-label={`${criterion.name}: ${
                                criterion.averageScore !== null
                                    ? `${criterion.averageScore.toFixed(1)} з 5`
                                    : 'немає оцінок'
                            }`}
                            onMouseEnter={() => {
                                if (!isCompact) onSelectCriterion(criterion.id);
                            }}
                            onFocus={() => onSelectCriterion(criterion.id)}
                            onClick={() => onSelectCriterion(isActive ? null : criterion.id)}
                            onKeyDown={(e) => {
                                if (e.key === 'Enter' || e.key === ' ') {
                                    e.preventDefault();
                                    onSelectCriterion(isActive ? null : criterion.id);
                                }
                            }}
                        >
                            {isActive && hasScore && (
                                <circle
                                    cx={valuePoint.x}
                                    cy={valuePoint.y}
                                    r={isCompact ? 12 : 11}
                                    fill="var(--bs-primary)"
                                    fillOpacity={0.18}
                                />
                            )}
                            {hasScore && (
                                <circle
                                    cx={valuePoint.x}
                                    cy={valuePoint.y}
                                    r={isActive ? (isCompact ? 7 : 6.5) : isCompact ? 5.2 : 4.8}
                                    fill="var(--bs-primary)"
                                    stroke="var(--bs-body-bg)"
                                    strokeWidth={2.2}
                                />
                            )}
                            {/* Невидима збільшена зона кліку/наведення */}
                            <circle
                                cx={valuePoint.x}
                                cy={valuePoint.y}
                                r={isCompact ? 22 : 15}
                                fill="transparent"
                            />
                        </g>
                    );
                })}

                {/* Підписи вершин: великі нумеровані плашки на телефоні, повні назви на десктопі */}
                {isCompact
                    ? axes.map(({ criterion, index, labelPoint }) => {
                          const isActive = activeCriterionId === criterion.id;
                          const hasScore = criterion.averageScore !== null;
                          const pillW = 50;
                          const pillH = 36;

                          return (
                              <g
                                  key={`pill-${criterion.id}`}
                                  className="radar-interactive"
                                  onClick={() =>
                                      onSelectCriterion(isActive ? null : criterion.id)
                                  }
                              >
                                  <rect
                                      x={labelPoint.x - pillW / 2}
                                      y={labelPoint.y - pillH / 2}
                                      width={pillW}
                                      height={pillH}
                                      rx={10}
                                      fill={
                                          isActive
                                              ? 'var(--bs-primary)'
                                              : 'var(--bs-body-bg)'
                                      }
                                      stroke={
                                          isActive
                                              ? 'var(--bs-primary)'
                                              : 'rgba(var(--bs-body-color-rgb), 0.2)'
                                      }
                                      strokeWidth={1.2}
                                  />
                                  <text
                                      x={labelPoint.x}
                                      y={labelPoint.y - 3}
                                      textAnchor="middle"
                                      fontSize="11"
                                      fontWeight={700}
                                      fill={
                                          isActive
                                              ? '#ffffff'
                                              : 'var(--bs-secondary-color)'
                                      }
                                      style={{ userSelect: 'none' }}
                                  >
                                      #{index + 1}
                                  </text>
                                  <text
                                      x={labelPoint.x}
                                      y={labelPoint.y + 12}
                                      textAnchor="middle"
                                      fontSize="12.5"
                                      fontWeight={700}
                                      fill={
                                          isActive
                                              ? '#ffffff'
                                              : hasScore
                                                ? 'var(--bs-primary)'
                                                : 'var(--bs-secondary-color)'
                                      }
                                      style={{ userSelect: 'none' }}
                                  >
                                      {hasScore ? criterion.averageScore!.toFixed(1) : '—'}
                                  </text>
                              </g>
                          );
                      })
                    : axes.map(({ criterion, labelPoint, textAnchor, sin, lines }) => {
                          const isActive = activeCriterionId === criterion.id;
                          const lineHeight = 13.5;
                          const totalLines = lines.length + 1;

                          let firstLineY: number;
                          if (sin < -0.75) {
                              firstLineY = labelPoint.y - (totalLines - 1) * lineHeight - 2;
                          } else if (sin > 0.75) {
                              firstLineY = labelPoint.y + 11;
                          } else {
                              firstLineY =
                                  labelPoint.y - ((totalLines - 1) * lineHeight) / 2 + 4;
                          }

                          const scoreText =
                              criterion.averageScore !== null
                                  ? `${criterion.averageScore.toFixed(1)} / 5`
                                  : '— / 5';

                          return (
                              <g
                                  key={`label-${criterion.id}`}
                                  className="radar-interactive"
                                  onMouseEnter={() => onSelectCriterion(criterion.id)}
                                  onClick={() =>
                                      onSelectCriterion(isActive ? null : criterion.id)
                                  }
                              >
                                  <text
                                      x={labelPoint.x}
                                      y={firstLineY}
                                      textAnchor={textAnchor}
                                      fontSize="11.5"
                                      fontWeight={isActive ? 700 : 500}
                                      fill={
                                          isActive
                                              ? 'var(--bs-primary)'
                                              : 'var(--bs-body-color)'
                                      }
                                      style={{ userSelect: 'none' }}
                                  >
                                      {lines.map((line, i) => (
                                          <tspan
                                              key={i}
                                              x={labelPoint.x}
                                              dy={i === 0 ? 0 : lineHeight}
                                          >
                                              {line}
                                          </tspan>
                                      ))}
                                      <tspan
                                          x={labelPoint.x}
                                          dy={lineHeight + 1.5}
                                          fontSize="11"
                                          fontWeight={700}
                                          fill={
                                              criterion.averageScore !== null
                                                  ? 'var(--bs-primary)'
                                                  : 'var(--bs-secondary-color)'
                                          }
                                      >
                                          {scoreText}
                                      </tspan>
                                  </text>
                              </g>
                          );
                      })}

                {/* Підказка поверх порожньої сітки, якщо відгуків ще немає */}
                {(!hasAnyScore || reviewsCount === 0) && (
                    <g style={{ pointerEvents: 'none' }}>
                        <rect
                            x={layout.cx - (isCompact ? 108 : 114)}
                            y={layout.cy - 16}
                            width={isCompact ? 216 : 228}
                            height={32}
                            rx={16}
                            fill="var(--bs-body-bg)"
                            fillOpacity={0.92}
                            stroke="rgba(var(--bs-body-color-rgb), 0.18)"
                        />
                        <text
                            x={layout.cx}
                            y={layout.cy + 4}
                            textAnchor="middle"
                            fontSize={isCompact ? '12' : '11.5'}
                            fontWeight={600}
                            fill="var(--bs-secondary-color)"
                        >
                            Ще немає анонімних оцінок
                        </text>
                    </g>
                )}
            </svg>

            {/* На телефоні показуємо обраний критерій прямо під діаграмою */}
            {isCompact && (
                <div className="mt-2">
                    {activeAxis ? (
                        <div className="border border-primary-subtle bg-primary-subtle bg-opacity-10 rounded-3 px-3 py-2 small">
                            <div className="d-flex align-items-center justify-content-between gap-2 mb-1">
                                <span className="fw-semibold">
                                    <Badge bg="primary" className="me-2">
                                        #{activeAxis.index + 1}
                                    </Badge>
                                    {activeAxis.criterion.name}
                                </span>
                                <span className="fw-bold text-primary flex-shrink-0">
                                    {activeAxis.criterion.averageScore !== null
                                        ? `${activeAxis.criterion.averageScore.toFixed(2)} / 5`
                                        : '—'}
                                </span>
                            </div>
                            {activeAxis.criterion.description && (
                                <div className="text-muted lh-sm">
                                    {activeAxis.criterion.description}
                                </div>
                            )}
                        </div>
                    ) : (
                        <div className="text-center text-muted small">
                            Натисніть на вершину (#1–#{count}), щоб переглянути деталі критерію
                        </div>
                    )}
                </div>
            )}
        </div>
    );
}
