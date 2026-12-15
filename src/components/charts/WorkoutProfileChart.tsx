import { useMemo, useState } from 'react';
import type { ParsedWorkoutSegment } from '../../types/training';
import { formatDistanceKm, formatDuration } from '../../utils/formatters';
import '../../styles/charts.css';

export interface WorkoutProfileChartProps {
  segments: ParsedWorkoutSegment[];
  compact?: boolean;
  height?: number;
}

interface LayoutBlock {
  segment: ParsedWorkoutSegment;
  x: number;
  y: number;
  width: number;
  height: number;
  fill: string;
}

const VIEW_W = 600;

function resolveColorVar(colorVar: string): string {
  if (!colorVar) return 'var(--zone-z2)';
  const trimmed = colorVar.trim();
  if (
    trimmed.startsWith('var(') ||
    trimmed.startsWith('#') ||
    trimmed.startsWith('rgb') ||
    trimmed.startsWith('hsl')
  ) {
    return trimmed;
  }
  return trimmed.startsWith('--') ? `var(${trimmed})` : `var(--${trimmed})`;
}

function buildTopRoundedRectPath(
  x: number,
  y: number,
  w: number,
  h: number,
  radius: number
): string {
  const r = Math.max(0, Math.min(radius, w / 2, h));
  const right = x + w;
  const bottom = y + h;
  return [
    `M ${x.toFixed(1)} ${bottom.toFixed(1)}`,
    `L ${x.toFixed(1)} ${(y + r).toFixed(1)}`,
    `Q ${x.toFixed(1)} ${y.toFixed(1)} ${(x + r).toFixed(1)} ${y.toFixed(1)}`,
    `L ${(right - r).toFixed(1)} ${y.toFixed(1)}`,
    `Q ${right.toFixed(1)} ${y.toFixed(1)} ${right.toFixed(1)} ${(y + r).toFixed(1)}`,
    `L ${right.toFixed(1)} ${bottom.toFixed(1)}`,
    'Z',
  ].join(' ');
}

function computeBlockWidths(
  weights: number[],
  availW: number,
  minW: number
): number[] {
  const n = weights.length;
  if (n === 0) return [];
  if (n * minW >= availW) {
    return weights.map(() => availW / n);
  }

  const locked = new Array<boolean>(n).fill(false);
  const widths = new Array<number>(n).fill(0);

  for (let pass = 0; pass < 4; pass++) {
    let lockedSum = 0;
    let openWeightSum = 0;
    for (let i = 0; i < n; i++) {
      if (locked[i]) {
        lockedSum += widths[i];
      } else {
        openWeightSum += weights[i];
      }
    }
    const remainingW = Math.max(0, availW - lockedSum);
    let newlyLocked = false;

    for (let i = 0; i < n; i++) {
      if (locked[i]) continue;
      const w = openWeightSum > 0 ? (weights[i] / openWeightSum) * remainingW : remainingW / n;
      if (w < minW) {
        widths[i] = minW;
        locked[i] = true;
        newlyLocked = true;
      } else {
        widths[i] = w;
      }
    }
    if (!newlyLocked) break;
  }

  const sum = widths.reduce((a, b) => a + b, 0);
  if (sum > 0 && Math.abs(sum - availW) > 0.5) {
    const scale = availW / sum;
    return widths.map((w) => w * scale);
  }
  return widths;
}

function getTooltipAlign(xPct: number): 'align-left' | 'align-center' | 'align-right' {
  if (xPct < 35) return 'align-left';
  if (xPct > 65) return 'align-right';
  return 'align-center';
}

export function WorkoutProfileChart({
  segments,
  compact = false,
  height,
}: WorkoutProfileChartProps) {
  const [activeIndex, setActiveIndex] = useState<number | null>(null);

  const svgHeight = height ?? (compact ? 58 : 134);

  const { blocks, totalDurationSecs, totalDistanceMeters, baselineY } = useMemo(() => {
    if (!segments || segments.length === 0) {
      return {
        blocks: [] as LayoutBlock[],
        totalDurationSecs: 0,
        totalDistanceMeters: 0,
        baselineY: svgHeight,
      };
    }

    const padX = compact ? 2 : 6;
    const padTop = compact ? 4 : 12;
    const padBottom = compact ? 4 : 22;
    const plotW = VIEW_W - padX * 2;
    const plotH = Math.max(24, svgHeight - padTop - padBottom);
    const baseY = padTop + plotH;

    const gap = segments.length > 24 ? 1.5 : compact ? 2 : 3;
    const totalGaps = Math.max(0, segments.length - 1) * gap;
    const availW = Math.max(40, plotW - totalGaps);
    const minBlockW = compact ? 8 : 14;

    const weights = segments.map((s) =>
      s.durationSecs > 0 ? s.durationSecs : s.distanceMeters > 0 ? s.distanceMeters : 60
    );
    const widths = computeBlockWidths(weights, availW, minBlockW);

    let cursorX = padX;
    let sumDur = 0;
    let sumDist = 0;

    const computed: LayoutBlock[] = segments.map((seg, idx) => {
      const w = widths[idx];
      const clampedPct = Math.max(16, Math.min(100, seg.heightPct));
      const h = (clampedPct / 100) * plotH;
      const y = baseY - h;
      const block: LayoutBlock = {
        segment: seg,
        x: cursorX,
        y,
        width: w,
        height: h,
        fill: resolveColorVar(seg.colorVar),
      };
      cursorX += w + gap;
      sumDur += Math.max(0, seg.durationSecs);
      sumDist += Math.max(0, seg.distanceMeters);
      return block;
    });

    return {
      blocks: computed,
      totalDurationSecs: sumDur,
      totalDistanceMeters: sumDist,
      baselineY: baseY,
    };
  }, [segments, compact, svgHeight]);

  if (!segments || segments.length === 0) {
    if (compact) return null;
    return (
      <div className="chart-empty" role="status">
        <span className="chart-empty-title">Profil de séance indisponible</span>
        <span>Aucun bloc structuré détecté pour cette séance.</span>
      </div>
    );
  }

  const clampedIndex =
    !compact && activeIndex != null && activeIndex < blocks.length ? activeIndex : null;
  const activeBlock = clampedIndex != null ? blocks[clampedIndex] : null;
  const activeXPct = activeBlock
    ? ((activeBlock.x + activeBlock.width / 2) / VIEW_W) * 100
    : 50;

  return (
    <div
      className="workout-profile-wrap"
      onPointerLeave={(e) => {
        if (!compact && e.pointerType === 'mouse') setActiveIndex(null);
      }}
      onClick={() => {
        if (!compact) setActiveIndex(null);
      }}
    >
      <svg
        className="chart-svg"
        viewBox={`0 0 ${VIEW_W} ${svgHeight}`}
        role="img"
        aria-label={`Profil d'entraînement structuré en ${blocks.length} blocs`}
      >
        {/* Baseline */}
        <line
          x1={compact ? 2 : 6}
          x2={VIEW_W - (compact ? 2 : 6)}
          y1={baselineY}
          y2={baselineY}
          className="chart-axis-line"
        />

        {/* Workout Segment Blocks */}
        {blocks.map((block, idx) => {
          const isActive = clampedIndex === idx;
          const isDimmed = clampedIndex != null && !isActive;
          const path = buildTopRoundedRectPath(
            block.x,
            block.y,
            block.width,
            block.height,
            compact ? 2.5 : 4
          );

          return (
            <g key={block.segment.id || `seg-${idx}`}>
              <path
                d={path}
                fill={block.fill}
                fillOpacity={isActive ? 1 : isDimmed ? 0.45 : 0.88}
                stroke={isActive ? 'var(--text)' : 'none'}
                strokeWidth={isActive ? 1.5 : 0}
                className={`workout-block ${isActive ? 'is-active' : ''} ${isDimmed ? 'is-dimmed' : ''}`}
              />
              {!compact && (
                <rect
                  x={block.x}
                  y={0}
                  width={Math.max(block.width, 8)}
                  height={baselineY + 4}
                  className="chart-hit-target"
                  tabIndex={0}
                  aria-label={`${block.segment.label}: ${formatDuration(block.segment.durationSecs)}${block.segment.targetText ? `, ${block.segment.targetText}` : ''}`}
                  onPointerEnter={(e) => {
                    if (e.pointerType === 'mouse') setActiveIndex(idx);
                  }}
                  onFocus={() => setActiveIndex(idx)}
                  onBlur={() => setActiveIndex(null)}
                  onClick={(e) => {
                    e.stopPropagation();
                    setActiveIndex((prev) => (prev === idx ? null : idx));
                  }}
                />
              )}
            </g>
          );
        })}

        {/* Non-compact Footer Summary Ticks */}
        {!compact && (
          <g>
            <text
              x={6}
              y={svgHeight - 4}
              textAnchor="start"
              fontSize="11"
              className="chart-axis-text"
            >
              0:00
            </text>
            <text
              x={VIEW_W - 6}
              y={svgHeight - 4}
              textAnchor="end"
              fontSize="11"
              className="chart-axis-text"
            >
              {totalDurationSecs > 0 ? formatDuration(totalDurationSecs) : ''}
              {totalDurationSecs > 0 && totalDistanceMeters > 0 ? ' · ' : ''}
              {totalDistanceMeters > 0 ? formatDistanceKm(totalDistanceMeters, 1) : ''}
            </text>
          </g>
        )}
      </svg>

      {!compact && activeBlock && (
        <div className={`chart-tooltip ${getTooltipAlign(activeXPct)}`} role="status">
          <div className="chart-tooltip-title">{activeBlock.segment.label}</div>
          <div className="chart-tooltip-rows">
            {activeBlock.segment.durationSecs > 0 && (
              <div className="chart-tooltip-row">
                <span>Durée</span>
                <span className="chart-tooltip-val">
                  {formatDuration(activeBlock.segment.durationSecs)}
                </span>
              </div>
            )}
            {activeBlock.segment.distanceMeters > 0 && (
              <div className="chart-tooltip-row">
                <span>Distance</span>
                <span className="chart-tooltip-val">
                  {formatDistanceKm(activeBlock.segment.distanceMeters, 2)}
                </span>
              </div>
            )}
            {activeBlock.segment.targetText && (
              <div className="chart-tooltip-row">
                <span>Cible</span>
                <span className="chart-tooltip-val" style={{ color: activeBlock.fill }}>
                  {activeBlock.segment.targetText}
                </span>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
