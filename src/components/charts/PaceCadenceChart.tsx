import { useMemo, useState } from 'react';
import type { Activity } from '../../types/training';
import {
  formatCadence,
  formatDateFr,
  formatDistanceKm,
  formatPaceFromSpeed,
} from '../../utils/formatters';
import '../../styles/charts.css';

export interface PaceCadenceChartProps {
  activities: Activity[];
  days?: number;
}

type ChartMode = 'pace' | 'cadence';

interface RunPoint {
  id: string;
  name: string;
  dateIso: string;
  distanceMeters: number | null;
  speedMs: number | null;
  paceSecsPerKm: number | null;
  gapMs: number | null;
  avgHr: number | null;
  cadenceSpm: number | null;
}

const RUN_TYPES = new Set(['Run', 'TrailRun', 'VirtualRun']);
const VIEW_W = 640;
const VIEW_H = 224;
const PAD_LEFT = 46;
const PAD_RIGHT = 14;
const PLOT_TOP = 16;
const PLOT_BOTTOM = 192;
const AXIS_Y = 212;

function shiftIsoDays(isoDate: string, deltaDays: number): string {
  const parts = isoDate.slice(0, 10).split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => Number.isNaN(n))) return isoDate;
  const dt = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2] + deltaDays));
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function formatPaceTick(secsPerKm: number): string {
  const total = Math.round(secsPerKm);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

function getHrColor(hr: number | null): string {
  if (hr == null || hr <= 0) return 'var(--text-muted)';
  if (hr <= 139) return 'var(--zone-z1)';
  if (hr <= 155) return 'var(--zone-z2)';
  if (hr <= 164) return 'var(--zone-z3)';
  if (hr <= 173) return 'var(--zone-z4)';
  return 'var(--zone-z5)';
}

function getTooltipAlign(xPct: number): 'align-left' | 'align-center' | 'align-right' {
  if (xPct < 35) return 'align-left';
  if (xPct > 65) return 'align-right';
  return 'align-center';
}

export function PaceCadenceChart({ activities, days = 90 }: PaceCadenceChartProps) {
  const [mode, setMode] = useState<ChartMode>('pace');
  const [activeIndex, setActiveIndex] = useState<number | null>(null);

  const runs = useMemo<RunPoint[]>(() => {
    const filtered = activities
      .filter((a) => RUN_TYPES.has(a.type))
      .slice()
      .sort((a, b) => a.start_date_local.localeCompare(b.start_date_local));

    if (filtered.length === 0) return [];

    const safeDays = Math.max(1, days);
    const latestDate = filtered[filtered.length - 1].start_date_local.slice(0, 10);
    const cutoffDate = shiftIsoDays(latestDate, -(safeDays - 1));

    return filtered
      .filter((a) => a.start_date_local.slice(0, 10) >= cutoffDate)
      .map((a) => {
        const validSpeed =
          a.average_speed != null && a.average_speed > 0.8 && a.average_speed <= 8.5
            ? a.average_speed
            : null;
        const cadence = formatCadence(a.average_cadence);

        return {
          id: a.id,
          name: a.name,
          dateIso: a.start_date_local,
          distanceMeters: a.distance ?? null,
          speedMs: validSpeed,
          paceSecsPerKm: validSpeed != null ? 1000 / validSpeed : null,
          gapMs: a.gap != null && a.gap > 0.8 && a.gap <= 8.5 ? a.gap : null,
          avgHr: a.average_heartrate ?? null,
          cadenceSpm: cadence != null && cadence > 100 ? cadence : null,
        };
      });
  }, [activities, days]);

  const points = useMemo(() => {
    return mode === 'pace'
      ? runs.filter((r) => r.paceSecsPerKm != null)
      : runs.filter((r) => r.cadenceSpm != null);
  }, [runs, mode]);

  const geometry = useMemo(() => {
    if (points.length === 0) return null;

    const plotW = VIEW_W - PAD_LEFT - PAD_RIGHT;
    const plotH = PLOT_BOTTOM - PLOT_TOP;

    const xForIndex = (idx: number): number => {
      if (points.length === 1) return PAD_LEFT + plotW / 2;
      return PAD_LEFT + (idx / (points.length - 1)) * plotW;
    };

    const stepW = points.length > 1 ? plotW / (points.length - 1) : plotW;
    const hitW = Math.max(14, stepW);

    const xTickIndices: number[] = [];
    if (points.length <= 4) {
      for (let i = 0; i < points.length; i++) xTickIndices.push(i);
    } else {
      const count = 4;
      for (let k = 0; k <= count; k++) {
        xTickIndices.push(Math.round((k / count) * (points.length - 1)));
      }
    }

    if (mode === 'pace') {
      const paces = points.map((p) => p.paceSecsPerKm!);
      const minPaceRaw = Math.min(...paces);
      const maxPaceRaw = Math.max(...paces);
      // Inverted Y: faster (smaller sec/km) at PLOT_TOP, slower (larger sec/km) at PLOT_BOTTOM
      const fastBound = Math.max(150, Math.floor((minPaceRaw - 10) / 15) * 15);
      const slowBound = Math.max(fastBound + 30, Math.ceil((maxPaceRaw + 10) / 15) * 15);

      const yForValue = (secsPerKm: number): number => {
        const ratio = (secsPerKm - fastBound) / Math.max(1, slowBound - fastBound);
        return PLOT_TOP + ratio * plotH;
      };

      const midPace = Math.round((fastBound + slowBound) / 2 / 5) * 5;
      const yTicks = [fastBound, midPace, slowBound];

      const polyline = points
        .map((p, i) => `${xForIndex(i).toFixed(1)},${yForValue(p.paceSecsPerKm!).toFixed(1)}`)
        .join(' ');

      return {
        xForIndex,
        yForValue,
        yTicks,
        xTickIndices,
        hitW,
        polyline,
        bandTopY: null as number | null,
        bandBottomY: null as number | null,
      };
    }

    // Cadence mode (always include 166–170 target band)
    const cadences = points.map((p) => p.cadenceSpm!);
    const minCad = Math.min(154, ...cadences);
    const maxCad = Math.max(176, ...cadences);
    const lowBound = Math.floor((minCad - 2) / 4) * 4;
    const highBound = Math.max(lowBound + 16, Math.ceil((maxCad + 2) / 4) * 4);

    const yForValue = (spm: number): number => {
      const ratio = (spm - lowBound) / Math.max(1, highBound - lowBound);
      return PLOT_BOTTOM - ratio * plotH;
    };

    const yTicks = [lowBound, 166, 170, highBound].filter(
      (v, idx, arr) => arr.indexOf(v) === idx
    );

    const polyline = points
      .map((p, i) => `${xForIndex(i).toFixed(1)},${yForValue(p.cadenceSpm!).toFixed(1)}`)
      .join(' ');

    return {
      xForIndex,
      yForValue,
      yTicks,
      xTickIndices,
      hitW,
      polyline,
      bandTopY: yForValue(170),
      bandBottomY: yForValue(166),
    };
  }, [points, mode]);

  const handleModeChange = (nextMode: ChartMode) => {
    setMode(nextMode);
    setActiveIndex(null);
  };

  const clampedIndex = activeIndex != null && activeIndex < points.length ? activeIndex : null;
  const activePoint = clampedIndex != null ? points[clampedIndex] : null;
  const activeX = clampedIndex != null && geometry ? geometry.xForIndex(clampedIndex) : 0;
  const activeXPct = (activeX / VIEW_W) * 100;

  return (
    <div className="chart-card-inner">
      <div className="chart-toolbar">
        <div className="segmented" role="tablist" aria-label="Mode d'affichage allure ou cadence">
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'pace'}
            className={`segmented-btn ${mode === 'pace' ? 'is-active' : ''}`}
            onClick={() => handleModeChange('pace')}
          >
            Allure &amp; FC
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'cadence'}
            className={`segmented-btn ${mode === 'cadence' ? 'is-active' : ''}`}
            onClick={() => handleModeChange('cadence')}
          >
            Cadence (spm)
          </button>
        </div>

        {mode === 'pace' ? (
          <div className="chart-legend" aria-label="Zones de fréquence cardiaque">
            <span className="chart-legend-item">
              <span className="chart-swatch" style={{ background: 'var(--zone-z1)', borderRadius: '999px' }} />
              Z1
            </span>
            <span className="chart-legend-item">
              <span className="chart-swatch" style={{ background: 'var(--zone-z2)', borderRadius: '999px' }} />
              Z2
            </span>
            <span className="chart-legend-item">
              <span className="chart-swatch" style={{ background: 'var(--zone-z3)', borderRadius: '999px' }} />
              Z3
            </span>
            <span className="chart-legend-item">
              <span className="chart-swatch" style={{ background: 'var(--zone-z4)', borderRadius: '999px' }} />
              Z4
            </span>
            <span className="chart-legend-item">
              <span className="chart-swatch" style={{ background: 'var(--zone-z5)', borderRadius: '999px' }} />
              Z5
            </span>
          </div>
        ) : (
          <div className="chart-legend" aria-label="Légende cadence">
            <span className="chart-legend-item">
              <span className="chart-swatch" style={{ background: 'var(--status-ok)' }} />
              Zone cible 166–170 spm
            </span>
          </div>
        )}
      </div>

      {points.length === 0 || !geometry ? (
        <div className="chart-empty" role="status">
          <span className="chart-empty-title">
            {mode === 'pace'
              ? 'Aucune sortie course sur la période'
              : 'Aucune donnée de cadence disponible'}
          </span>
          <span>
            {mode === 'pace'
              ? 'Les allures et fréquences cardiaques de vos prochaines sorties apparaîtront ici.'
              : 'Synchronisez une sortie avec capteur de cadence pour suivre la cible 166–170 spm.'}
          </span>
        </div>
      ) : (
        <div
          className="chart-stage"
          onPointerLeave={(e) => {
            if (e.pointerType === 'mouse') setActiveIndex(null);
          }}
          onClick={() => setActiveIndex(null)}
        >
          <svg
            className="chart-svg"
            viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
            role="img"
            aria-label={
              mode === 'pace'
                ? 'Évolution de l’allure et fréquence cardiaque moyenne'
                : 'Évolution de la cadence en pas par minute'
            }
          >
            {/* Cadence Target Band 166-170 spm */}
            {mode === 'cadence' && geometry.bandTopY != null && geometry.bandBottomY != null && (
              <g>
                <rect
                  x={PAD_LEFT}
                  y={geometry.bandTopY}
                  width={VIEW_W - PAD_LEFT - PAD_RIGHT}
                  height={Math.max(4, geometry.bandBottomY - geometry.bandTopY)}
                  fill="var(--status-ok-soft)"
                />
                <line
                  x1={PAD_LEFT}
                  x2={VIEW_W - PAD_RIGHT}
                  y1={geometry.bandTopY}
                  y2={geometry.bandTopY}
                  stroke="var(--status-ok)"
                  strokeOpacity="0.65"
                  strokeWidth="1"
                  strokeDasharray="4 3"
                />
                <line
                  x1={PAD_LEFT}
                  x2={VIEW_W - PAD_RIGHT}
                  y1={geometry.bandBottomY}
                  y2={geometry.bandBottomY}
                  stroke="var(--status-ok)"
                  strokeOpacity="0.65"
                  strokeWidth="1"
                  strokeDasharray="4 3"
                />
                <text
                  x={VIEW_W - PAD_RIGHT - 6}
                  y={geometry.bandTopY - 4}
                  textAnchor="end"
                  fontSize="11"
                  fontWeight="700"
                  fill="var(--status-ok)"
                >
                  Cible 166–170 spm
                </text>
              </g>
            )}

            {/* Y Gridlines */}
            {geometry.yTicks.map((tick) => {
              const y = geometry.yForValue(tick);
              return (
                <g key={tick}>
                  <line
                    x1={PAD_LEFT}
                    x2={VIEW_W - PAD_RIGHT}
                    y1={y}
                    y2={y}
                    className="chart-grid-line"
                  />
                  <text
                    x={PAD_LEFT - 6}
                    y={y + 4}
                    textAnchor="end"
                    fontSize="12"
                    className="chart-axis-text"
                  >
                    {mode === 'pace' ? formatPaceTick(tick) : tick}
                  </text>
                </g>
              );
            })}

            {/* Baseline */}
            <line
              x1={PAD_LEFT}
              x2={VIEW_W - PAD_RIGHT}
              y1={PLOT_BOTTOM}
              y2={PLOT_BOTTOM}
              className="chart-axis-line"
            />

            {/* Trend Polyline */}
            {points.length > 1 && (
              <polyline
                fill="none"
                stroke={mode === 'pace' ? 'var(--border-strong)' : 'var(--zone-strength)'}
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                points={geometry.polyline}
              />
            )}

            {/* Active Crosshair */}
            {clampedIndex != null && (
              <line
                x1={activeX}
                x2={activeX}
                y1={PLOT_TOP}
                y2={PLOT_BOTTOM}
                className="chart-crosshair"
              />
            )}

            {/* Data Dots */}
            {points.map((pt, idx) => {
              const cx = geometry.xForIndex(idx);
              const val = mode === 'pace' ? pt.paceSecsPerKm! : pt.cadenceSpm!;
              const cy = geometry.yForValue(val);
              const isActive = clampedIndex === idx;

              const dotColor =
                mode === 'pace'
                  ? getHrColor(pt.avgHr)
                  : pt.cadenceSpm! >= 166 && pt.cadenceSpm! <= 174
                    ? 'var(--status-ok)'
                    : pt.cadenceSpm! >= 162
                      ? 'var(--zone-strength)'
                      : 'var(--accent)';

              return (
                <circle
                  key={`dot-${pt.id}`}
                  cx={cx}
                  cy={cy}
                  r={isActive ? 6.2 : 4.3}
                  fill={dotColor}
                  stroke="var(--surface)"
                  strokeWidth={isActive ? 2.2 : 1.6}
                />
              );
            })}

            {/* X-axis Date Labels */}
            {geometry.xTickIndices.map((idx, pos) => {
              const pt = points[idx];
              if (!pt) return null;
              const x = geometry.xForIndex(idx);
              const anchor =
                pos === 0 ? 'start' : pos === geometry.xTickIndices.length - 1 ? 'end' : 'middle';
              return (
                <text
                  key={`x-${pt.id}`}
                  x={x}
                  y={AXIS_Y}
                  textAnchor={anchor}
                  fontSize="12"
                  className="chart-axis-text"
                >
                  {formatDateFr(pt.dateIso, 'short')}
                </text>
              );
            })}

            {/* Interactive Hit Targets */}
            {points.map((pt, idx) => {
              const cx = geometry.xForIndex(idx);
              return (
                <rect
                  key={`hit-${pt.id}`}
                  x={Math.max(0, cx - geometry.hitW / 2)}
                  y={PLOT_TOP - 4}
                  width={geometry.hitW}
                  height={PLOT_BOTTOM - PLOT_TOP + 10}
                  className="chart-hit-target"
                  tabIndex={0}
                  aria-label={`${pt.name}, ${formatDateFr(pt.dateIso, 'medium')}`}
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
              );
            })}
          </svg>

          {activePoint && (
            <div className={`chart-tooltip ${getTooltipAlign(activeXPct)}`} role="status">
              <div className="chart-tooltip-title">{activePoint.name}</div>
              <div className="chart-tooltip-subtitle">
                {formatDateFr(activePoint.dateIso, 'medium')}
                {activePoint.distanceMeters != null
                  ? ` · ${formatDistanceKm(activePoint.distanceMeters, 2)}`
                  : ''}
              </div>
              <div className="chart-tooltip-rows">
                <div className="chart-tooltip-row">
                  <span>Allure moy.</span>
                  <span className="chart-tooltip-val">
                    {formatPaceFromSpeed(activePoint.speedMs)}
                  </span>
                </div>
                {activePoint.gapMs != null && (
                  <div className="chart-tooltip-row">
                    <span>Allure GAP</span>
                    <span className="chart-tooltip-val">
                      {formatPaceFromSpeed(activePoint.gapMs)}
                    </span>
                  </div>
                )}
                {activePoint.avgHr != null && (
                  <div className="chart-tooltip-row">
                    <span>FC moyenne</span>
                    <span
                      className="chart-tooltip-val"
                      style={{ color: getHrColor(activePoint.avgHr) }}
                    >
                      {Math.round(activePoint.avgHr)} bpm
                    </span>
                  </div>
                )}
                {activePoint.cadenceSpm != null && (
                  <div className="chart-tooltip-row">
                    <span>Cadence</span>
                    <span
                      className="chart-tooltip-val"
                      style={{
                        color:
                          activePoint.cadenceSpm >= 166 && activePoint.cadenceSpm <= 174
                            ? 'var(--status-ok)'
                            : 'var(--text)',
                      }}
                    >
                      {activePoint.cadenceSpm} spm
                    </span>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
