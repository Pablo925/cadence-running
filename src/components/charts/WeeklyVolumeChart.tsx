import { useMemo, useState } from 'react';
import type { Activity, CalendarEvent } from '../../types/training';
import { formatDateFr, formatDuration, getWeekStartIso } from '../../utils/formatters';
import { estimateEventDistanceMeters } from '../../utils/workoutParser';
import '../../styles/charts.css';

export interface WeeklyVolumeChartProps {
  activities: Activity[];
  events: CalendarEvent[];
  pastWeeks?: number;
  futureWeeks?: number;
}

interface WeekBucket {
  weekStart: string;
  shortLabel: string;
  actualKm: number;
  plannedKm: number;
  runCount: number;
  plannedCount: number;
  crossCount: number;
  crossSecs: number;
  raceName: string | null;
  isCurrent: boolean;
  isFuture: boolean;
}

const RUN_TYPES = new Set(['Run', 'TrailRun', 'VirtualRun']);
const VIEW_W = 640;
const VIEW_H = 220;
const PAD_LEFT = 38;
const PAD_RIGHT = 12;
const PLOT_TOP = 20;
const PLOT_BOTTOM = 186;
const AXIS_Y = 206;

function getLocalTodayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function shiftIsoDays(isoDate: string, deltaDays: number): string {
  const parts = isoDate.slice(0, 10).split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => Number.isNaN(n))) return isoDate;
  const dt = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2] + deltaDays));
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getTooltipAlign(xPct: number): 'align-left' | 'align-center' | 'align-right' {
  if (xPct < 35) return 'align-left';
  if (xPct > 65) return 'align-right';
  return 'align-center';
}

export function WeeklyVolumeChart({
  activities,
  events,
  pastWeeks = 8,
  futureWeeks = 4,
}: WeeklyVolumeChartProps) {
  const [activeIndex, setActiveIndex] = useState<number | null>(null);

  const { buckets, totalCrossCount, currentActualKm, currentPlannedKm } = useMemo(() => {
    const safePast = Math.max(0, pastWeeks);
    const safeFuture = Math.max(0, futureWeeks);
    const currentWeekStart = getWeekStartIso(getLocalTodayIso());

    const map = new Map<string, WeekBucket>();
    const orderedKeys: string[] = [];

    for (let offset = -safePast; offset <= safeFuture; offset++) {
      const ws = shiftIsoDays(currentWeekStart, offset * 7);
      orderedKeys.push(ws);
      map.set(ws, {
        weekStart: ws,
        shortLabel: formatDateFr(ws, 'short'),
        actualKm: 0,
        plannedKm: 0,
        runCount: 0,
        plannedCount: 0,
        crossCount: 0,
        crossSecs: 0,
        raceName: null,
        isCurrent: ws === currentWeekStart,
        isFuture: ws > currentWeekStart,
      });
    }

    let crossTotal = 0;

    for (const act of activities) {
      const ws = getWeekStartIso(act.start_date_local);
      const bucket = map.get(ws);
      if (!bucket) continue;

      if (RUN_TYPES.has(act.type)) {
        bucket.actualKm += (act.distance ?? 0) / 1000;
        bucket.runCount += 1;
      } else {
        bucket.crossCount += 1;
        bucket.crossSecs += act.moving_time ?? act.elapsed_time ?? 0;
        crossTotal += 1;
      }
    }

    for (const ev of events) {
      if (ev.category === 'NOTE' || ev.category === 'HOLIDAY') continue;
      const ws = getWeekStartIso(ev.start_date_local);
      const bucket = map.get(ws);
      if (!bucket) continue;

      if (ev.category === 'RACE_A' || ev.category === 'RACE_B') {
        bucket.raceName = ev.name;
      }

      const isRunEvent = !ev.type || RUN_TYPES.has(ev.type);
      if (!isRunEvent) continue;

      const distMeters = estimateEventDistanceMeters(ev);
      bucket.plannedKm += distMeters / 1000;
      bucket.plannedCount += 1;
    }

    const list = orderedKeys.map((k) => map.get(k)!);
    const current = map.get(currentWeekStart);

    return {
      buckets: list,
      totalCrossCount: crossTotal,
      currentActualKm: current?.actualKm ?? 0,
      currentPlannedKm: current?.plannedKm ?? 0,
    };
  }, [activities, events, pastWeeks, futureWeeks]);

  const hasAnyData = buckets.some(
    (b) => b.actualKm > 0 || b.plannedKm > 0 || b.crossCount > 0 || b.raceName != null
  );

  const geometry = useMemo(() => {
    const plotW = VIEW_W - PAD_LEFT - PAD_RIGHT;
    const plotH = PLOT_BOTTOM - PLOT_TOP;

    const maxVal = Math.max(
      10,
      ...buckets.map((b) => Math.max(b.actualKm, b.plannedKm))
    );
    const yMax = Math.ceil((maxVal * 1.14) / 10) * 10;

    const yForKm = (km: number): number => {
      return PLOT_BOTTOM - (km / Math.max(1, yMax)) * plotH;
    };

    const yTicks = [0, Math.round(yMax / 2), yMax];
    const colW = plotW / Math.max(1, buckets.length);
    const barW = Math.max(12, Math.min(30, colW * 0.66));

    return { plotW, plotH, yMax, yForKm, yTicks, colW, barW };
  }, [buckets]);

  if (!hasAnyData) {
    return (
      <div className="chart-empty" role="status">
        <span className="chart-empty-title">Aucun volume hebdomadaire enregistré</span>
        <span>Les kilomètres réalisés et planifiés par semaine ISO s&apos;afficheront ici.</span>
      </div>
    );
  }

  const clampedIndex = activeIndex != null && activeIndex < buckets.length ? activeIndex : null;
  const activeBucket = clampedIndex != null ? buckets[clampedIndex] : null;
  const activeX =
    clampedIndex != null ? PAD_LEFT + (clampedIndex + 0.5) * geometry.colW : 0;
  const activeXPct = (activeX / VIEW_W) * 100;

  return (
    <div className="chart-card-inner">
      <div className="chart-toolbar">
        <div className="chart-legend" aria-label="Légende du volume hebdomadaire">
          <span className="chart-legend-item">
            <span className="chart-swatch" style={{ background: 'var(--accent)' }} />
            Réalisé (km)
          </span>
          <span className="chart-legend-item">
            <span className="chart-swatch-outline" />
            Planifié (km)
          </span>
          {totalCrossCount > 0 && (
            <span className="chart-legend-item">
              <span
                className="chart-swatch"
                style={{ background: 'var(--zone-strength)', borderRadius: '999px' }}
              />
              Cross-training ({totalCrossCount})
            </span>
          )}
        </div>

        <div className="chart-kpis">
          <span className="chart-kpi-pill">
            Sem. en cours{' '}
            <strong>
              {currentActualKm.toFixed(1)}
              {currentPlannedKm > 0 ? ` / ${currentPlannedKm.toFixed(0)}` : ''} km
            </strong>
          </span>
        </div>
      </div>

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
          aria-label="Volume hebdomadaire course à pied réalisé et planifié"
        >
          {/* Horizontal Gridlines */}
          {geometry.yTicks.map((tick) => {
            const y = geometry.yForKm(tick);
            return (
              <g key={tick}>
                <line
                  x1={PAD_LEFT}
                  x2={VIEW_W - PAD_RIGHT}
                  y1={y}
                  y2={y}
                  className={tick === 0 ? 'chart-axis-line' : 'chart-grid-line'}
                />
                <text
                  x={PAD_LEFT - 6}
                  y={y + 4}
                  textAnchor="end"
                  fontSize="12"
                  className="chart-axis-text"
                >
                  {tick}
                </text>
              </g>
            );
          })}

          <text x={PAD_LEFT - 6} y={12} textAnchor="end" fontSize="11" className="chart-axis-text">
            km
          </text>

          {/* Week Columns */}
          {buckets.map((bucket, idx) => {
            const colLeft = PAD_LEFT + idx * geometry.colW;
            const cx = colLeft + geometry.colW / 2;
            const isActive = clampedIndex === idx;

            const plannedY = geometry.yForKm(bucket.plannedKm);
            const plannedH = Math.max(0, PLOT_BOTTOM - plannedY);

            const actualY = geometry.yForKm(bucket.actualKm);
            const actualH = Math.max(0, PLOT_BOTTOM - actualY);

            const hasBoth = bucket.actualKm > 0 && bucket.plannedKm > 0;
            const actualBarW = hasBoth ? geometry.barW * 0.72 : geometry.barW * 0.86;
            const plannedBarW = geometry.barW;

            const topLabelKm = Math.max(bucket.actualKm, bucket.plannedKm);
            const topLabelY = geometry.yForKm(topLabelKm) - 5;

            const showLabel =
              idx === 0 ||
              bucket.isCurrent ||
              idx === buckets.length - 1 ||
              idx % 2 === 0;

            return (
              <g key={bucket.weekStart}>
                {/* Current week or active hover backdrop */}
                {(bucket.isCurrent || isActive) && (
                  <rect
                    x={colLeft + 2}
                    y={PLOT_TOP - 4}
                    width={Math.max(4, geometry.colW - 4)}
                    height={geometry.plotH + 8}
                    rx={6}
                    fill={isActive ? 'var(--surface-2)' : 'var(--accent-soft)'}
                    fillOpacity={isActive ? 0.85 : 0.55}
                  />
                )}

                {/* Planned Bar */}
                {bucket.plannedKm > 0 && (
                  <rect
                    x={cx - plannedBarW / 2}
                    y={plannedY}
                    width={plannedBarW}
                    height={Math.max(2, plannedH)}
                    rx={4}
                    fill="var(--zone-strength-soft)"
                    stroke={bucket.isFuture ? 'var(--zone-strength)' : 'var(--border-strong)'}
                    strokeWidth="1.5"
                    strokeDasharray={bucket.isFuture ? '3 2' : undefined}
                  />
                )}

                {/* Actual Bar */}
                {bucket.actualKm > 0 && (
                  <rect
                    x={cx - actualBarW / 2}
                    y={actualY}
                    width={actualBarW}
                    height={Math.max(2, actualH)}
                    rx={4}
                    fill="var(--accent)"
                    fillOpacity={bucket.isCurrent ? 1 : 0.88}
                  />
                )}

                {/* Planned threshold line when actual exceeds planned */}
                {hasBoth && bucket.actualKm > bucket.plannedKm && (
                  <line
                    x1={cx - plannedBarW / 2 - 1}
                    x2={cx + plannedBarW / 2 + 1}
                    y1={plannedY}
                    y2={plannedY}
                    stroke="var(--text)"
                    strokeOpacity="0.45"
                    strokeWidth="1.5"
                    strokeDasharray="2 2"
                  />
                )}

                {/* Cross-training indicator dot */}
                {bucket.crossCount > 0 && (
                  <circle
                    cx={cx}
                    cy={PLOT_BOTTOM + 6}
                    r="2.6"
                    fill="var(--zone-strength)"
                  />
                )}

                {/* Race marker */}
                {bucket.raceName && (
                  <circle
                    cx={cx}
                    cy={PLOT_TOP - 8}
                    r="4"
                    fill="var(--zone-z5)"
                  />
                )}

                {/* Value above bar */}
                {topLabelKm >= 1 && (
                  <text
                    x={cx}
                    y={Math.max(12, topLabelY)}
                    textAnchor="middle"
                    fontSize="11"
                    fontWeight={bucket.isCurrent || isActive ? '700' : '500'}
                    fill={bucket.isCurrent ? 'var(--accent-text)' : 'var(--text-secondary)'}
                    className="chart-axis-text"
                  >
                    {Math.round(topLabelKm)}
                  </text>
                )}

                {/* X-axis week label */}
                {showLabel && (
                  <text
                    x={cx}
                    y={AXIS_Y}
                    textAnchor="middle"
                    fontSize="11"
                    fontWeight={bucket.isCurrent ? '700' : '500'}
                    fill={bucket.isCurrent ? 'var(--accent-text)' : 'var(--text-muted)'}
                    className="chart-axis-text"
                  >
                    {bucket.shortLabel}
                  </text>
                )}

                {/* Interactive Hit Box */}
                <rect
                  x={colLeft}
                  y={PLOT_TOP - 10}
                  width={geometry.colW}
                  height={PLOT_BOTTOM - PLOT_TOP + 22}
                  className="chart-hit-target"
                  tabIndex={0}
                  aria-label={`Semaine du ${formatDateFr(bucket.weekStart, 'medium')}: ${bucket.actualKm.toFixed(1)} km réalisés, ${bucket.plannedKm.toFixed(1)} km planifiés`}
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
              </g>
            );
          })}
        </svg>

        {activeBucket && (
          <div className={`chart-tooltip ${getTooltipAlign(activeXPct)}`} role="status">
            <div className="chart-tooltip-title">
              Sem. du {formatDateFr(activeBucket.weekStart, 'medium')}
              {activeBucket.isCurrent ? ' · En cours' : ''}
            </div>
            <div className="chart-tooltip-rows">
              <div className="chart-tooltip-row">
                <span>Réalisé</span>
                <span className="chart-tooltip-val" style={{ color: 'var(--accent)' }}>
                  {activeBucket.actualKm.toFixed(1)} km ({activeBucket.runCount} sortie
                  {activeBucket.runCount > 1 ? 's' : ''})
                </span>
              </div>
              <div className="chart-tooltip-row">
                <span>Planifié</span>
                <span className="chart-tooltip-val">
                  {activeBucket.plannedKm > 0
                    ? `${activeBucket.plannedKm.toFixed(1)} km (${activeBucket.plannedCount} séance${activeBucket.plannedCount > 1 ? 's' : ''})`
                    : '—'}
                </span>
              </div>
              {activeBucket.crossCount > 0 && (
                <div className="chart-tooltip-row">
                  <span>Cross-training</span>
                  <span className="chart-tooltip-val" style={{ color: 'var(--zone-strength)' }}>
                    {activeBucket.crossCount} séance{activeBucket.crossCount > 1 ? 's' : ''} (
                    {formatDuration(activeBucket.crossSecs)})
                  </span>
                </div>
              )}
            </div>
            {activeBucket.raceName && (
              <div className="chart-tooltip-note">Objectif : {activeBucket.raceName}</div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
