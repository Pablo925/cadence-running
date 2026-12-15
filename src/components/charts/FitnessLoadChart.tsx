import { useMemo, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import type { WellnessEntry } from '../../types/training';
import { formatDateFr, formatDuration, getTsb, toLocalDateIso } from '../../utils/formatters';
import {
  analyzeReadiness,
  formatSignedDelta,
  formatSignedTsb,
} from '../../utils/readinessHelper';
import '../../styles/charts.css';

export interface FitnessLoadChartProps {
  wellness: WellnessEntry[];
  days?: number;
}

interface FitnessPoint {
  id: string;
  ctl: number | null;
  atl: number | null;
  tsb: number | null;
  rampRate: number | null;
  sleepSecs: number | null;
}

const VIEW_W = 640;
const VIEW_H = 248;
const PAD_LEFT = 36;
const PAD_RIGHT = 14;
const LOAD_TOP = 14;
const LOAD_BOTTOM = 132;
const TSB_TOP = 160;
const TSB_BOTTOM = 220;
const AXIS_Y = 239;

function shiftIsoDays(isoDate: string, deltaDays: number): string {
  const parts = isoDate.slice(0, 10).split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => Number.isNaN(n))) return isoDate;
  const dt = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2] + deltaDays));
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function buildSmoothPath(coords: Array<{ x: number; y: number } | null>): string {
  const segments: Array<Array<{ x: number; y: number }>> = [];
  let current: Array<{ x: number; y: number }> = [];

  for (const pt of coords) {
    if (pt) {
      current.push(pt);
    } else if (current.length > 0) {
      segments.push(current);
      current = [];
    }
  }
  if (current.length > 0) segments.push(current);

  const dParts: string[] = [];
  for (const seg of segments) {
    if (seg.length === 0) continue;
    if (seg.length === 1) {
      dParts.push(`M ${seg[0].x.toFixed(1)} ${seg[0].y.toFixed(1)}`);
      continue;
    }
    dParts.push(`M ${seg[0].x.toFixed(1)} ${seg[0].y.toFixed(1)}`);
    for (let i = 0; i < seg.length - 1; i++) {
      const p0 = seg[Math.max(0, i - 1)];
      const p1 = seg[i];
      const p2 = seg[i + 1];
      const p3 = seg[Math.min(seg.length - 1, i + 2)];

      const cp1x = p1.x + (p2.x - p0.x) / 6;
      const cp1y = p1.y + (p2.y - p0.y) / 6;
      const cp2x = p2.x - (p3.x - p1.x) / 6;
      const cp2y = p2.y - (p3.y - p1.y) / 6;

      dParts.push(
        `C ${cp1x.toFixed(1)} ${cp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${cp2y.toFixed(1)}, ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`
      );
    }
  }
  return dParts.join(' ');
}

function getTooltipAlign(xPct: number): 'align-left' | 'align-center' | 'align-right' {
  if (xPct < 35) return 'align-left';
  if (xPct > 65) return 'align-right';
  return 'align-center';
}

export function FitnessLoadChart({ wellness, days = 60 }: FitnessLoadChartProps) {
  const [activeIndex, setActiveIndex] = useState<number | null>(null);

  const { series, ctlDelta14d } = useMemo(() => {
    const todayIso = toLocalDateIso();
    const allValid = wellness
      .filter((w) => w.ctl != null || w.atl != null)
      .slice()
      .sort((a, b) => a.id.localeCompare(b.id));

    if (allValid.length === 0) {
      return { series: [] as FitnessPoint[], ctlDelta14d: null as number | null };
    }

    const upToToday = allValid.filter((w) => w.id <= todayIso);
    const valid = upToToday.length > 0 ? upToToday : allValid;

    const latestValid = valid[valid.length - 1];
    const latestId = latestValid.id;

    let delta14: number | null = null;
    if (latestValid.ctl != null) {
      const target14dIso = shiftIsoDays(latestId, -14);
      const refCandidates = valid.filter((w) => w.id <= target14dIso && w.ctl != null);
      const refEntry = refCandidates.length > 0 ? refCandidates[refCandidates.length - 1] : null;
      if (refEntry && refEntry.ctl != null) {
        delta14 = Math.round(latestValid.ctl - refEntry.ctl);
      }
    }

    const safeDays = Math.max(1, days);
    const cutoffId = shiftIsoDays(latestId, -(safeDays - 1));

    const pts: FitnessPoint[] = valid
      .filter((w) => w.id >= cutoffId)
      .map((w) => ({
        id: w.id,
        ctl: w.ctl ?? null,
        atl: w.atl ?? null,
        tsb: getTsb(w.ctl, w.atl),
        rampRate: w.rampRate ?? null,
        sleepSecs: w.sleepSecs ?? null,
      }));

    return { series: pts, ctlDelta14d: delta14 };
  }, [wellness, days]);

  const geometry = useMemo(() => {
    if (series.length === 0) return null;

    const plotW = VIEW_W - PAD_LEFT - PAD_RIGHT;
    const loadH = LOAD_BOTTOM - LOAD_TOP;
    const tsbH = TSB_BOTTOM - TSB_TOP;

    const loadValues: number[] = [];
    const tsbValues: number[] = [];
    for (const pt of series) {
      if (pt.ctl != null) loadValues.push(pt.ctl);
      if (pt.atl != null) loadValues.push(pt.atl);
      if (pt.tsb != null) tsbValues.push(pt.tsb);
    }

    const rawLoadMax = loadValues.length > 0 ? Math.max(...loadValues) : 40;
    const loadMax = Math.max(20, Math.ceil((rawLoadMax * 1.1) / 10) * 10);
    const loadMin = 0;

    const rawTsbMax = tsbValues.length > 0 ? Math.max(10, ...tsbValues) : 10;
    const rawTsbMin = tsbValues.length > 0 ? Math.min(-18, ...tsbValues) : -20;
    const tsbMax = Math.ceil(rawTsbMax / 5) * 5;
    const tsbMin = Math.floor(rawTsbMin / 5) * 5;
    const tsbSpan = Math.max(10, tsbMax - tsbMin);

    const xForIndex = (idx: number): number => {
      if (series.length === 1) return PAD_LEFT + plotW / 2;
      return PAD_LEFT + (idx / (series.length - 1)) * plotW;
    };

    const yForLoad = (val: number): number => {
      const ratio = (val - loadMin) / Math.max(1, loadMax - loadMin);
      return LOAD_BOTTOM - ratio * loadH;
    };

    const yForTsb = (val: number): number => {
      const ratio = (tsbMax - val) / tsbSpan;
      return TSB_TOP + ratio * tsbH;
    };

    const yZero = yForTsb(0);
    const yFreshLine = tsbMax >= 5 ? yForTsb(5) : null;
    const yWarnLine = tsbMin <= -15 ? yForTsb(-15) : null;

    const ctlCoords = series.map((pt, idx) =>
      pt.ctl != null ? { x: xForIndex(idx), y: yForLoad(pt.ctl) } : null
    );
    const atlCoords = series.map((pt, idx) =>
      pt.atl != null ? { x: xForIndex(idx), y: yForLoad(pt.atl) } : null
    );

    const ctlPath = buildSmoothPath(ctlCoords);
    const atlPath = buildSmoothPath(atlCoords);

    let ctlAreaPath = '';
    const firstCtlIdx = ctlCoords.findIndex((c) => c !== null);
    let lastCtlIdx = -1;
    for (let i = ctlCoords.length - 1; i >= 0; i--) {
      if (ctlCoords[i] !== null) {
        lastCtlIdx = i;
        break;
      }
    }
    if (
      firstCtlIdx >= 0 &&
      lastCtlIdx > firstCtlIdx &&
      ctlCoords.slice(firstCtlIdx, lastCtlIdx + 1).every(Boolean)
    ) {
      const firstPt = ctlCoords[firstCtlIdx]!;
      const lastPt = ctlCoords[lastCtlIdx]!;
      ctlAreaPath = `${ctlPath} L ${lastPt.x.toFixed(1)} ${LOAD_BOTTOM} L ${firstPt.x.toFixed(1)} ${LOAD_BOTTOM} Z`;
    }

    const loadTicks = [0, Math.round(loadMax / 2), loadMax];

    const xTickIndices: number[] = [];
    if (series.length <= 4) {
      for (let i = 0; i < series.length; i++) xTickIndices.push(i);
    } else {
      const count = 4;
      for (let k = 0; k <= count; k++) {
        xTickIndices.push(Math.round((k / count) * (series.length - 1)));
      }
    }

    const stepW = series.length > 1 ? plotW / (series.length - 1) : plotW;
    const tsbBarW = Math.max(2.5, Math.min(12, stepW * 0.62));
    const hitW = Math.max(10, stepW);

    return {
      plotW,
      loadTicks,
      xTickIndices,
      xForIndex,
      yForLoad,
      yForTsb,
      yZero,
      yFreshLine,
      yWarnLine,
      ctlCoords,
      atlCoords,
      ctlPath,
      atlPath,
      ctlAreaPath,
      tsbBarW,
      hitW,
    };
  }, [series]);

  if (series.length === 0 || !geometry) {
    return (
      <div className="chart-empty" role="status">
        <span className="chart-empty-title">Aucune donnée de forme disponible</span>
        <span>
          Les indicateurs de condition physique, fatigue et fraîcheur apparaîtront dès réception du
          suivi Wellness.
        </span>
      </div>
    );
  }

  const latest = series[series.length - 1];
  const analysis = analyzeReadiness(latest.ctl, latest.atl, latest.rampRate);

  const clampedIndex = activeIndex != null && activeIndex < series.length ? activeIndex : null;
  const activePoint = clampedIndex != null ? series[clampedIndex] : null;
  const activeAnalysis = activePoint
    ? analyzeReadiness(activePoint.ctl, activePoint.atl, activePoint.rampRate)
    : null;
  const activeX = clampedIndex != null ? geometry.xForIndex(clampedIndex) : 0;
  const activeXPct = (activeX / VIEW_W) * 100;

  return (
    <div className="chart-card-inner">
      {/* 1. En-tête diagnostic clair */}
      <div className="readiness-header">
        <div className="readiness-header-top">
          <h3 className="readiness-headline">{analysis.headline}</h3>
          <span className={analysis.badgeClass}>{analysis.shortLabel}</span>
        </div>
        <p className="readiness-advice">{analysis.advice}</p>
      </div>

      {/* 2. 3 cartes synthétiques lisibles en langage humain */}
      <div className="readiness-metrics-grid">
        <div className="readiness-metric-card">
          <div className="readiness-metric-head">
            <span className="readiness-metric-title">Condition physique</span>
            <span className="readiness-metric-sub">socle 6 sem. · CTL</span>
          </div>
          <div className="readiness-metric-val-row">
            <span className="readiness-metric-val" style={{ color: 'var(--zone-z2)' }}>
              {latest.ctl != null ? Math.round(latest.ctl) : '—'}
            </span>
            <span className="readiness-metric-meta mono">
              {ctlDelta14d != null ? `${formatSignedDelta(ctlDelta14d)} sur 14 j.` : 'Base 6 sem.'}
            </span>
          </div>
          <span className="readiness-metric-explain">Ce que tu as construit</span>
        </div>

        <div className="readiness-metric-card">
          <div className="readiness-metric-head">
            <span className="readiness-metric-title">Fatigue récente</span>
            <span className="readiness-metric-sub">charge 7 j. · ATL</span>
          </div>
          <div className="readiness-metric-val-row">
            <span className="readiness-metric-val" style={{ color: 'var(--accent)' }}>
              {latest.atl != null ? Math.round(latest.atl) : '—'}
            </span>
            <span className="readiness-metric-meta">{analysis.rampSummary}</span>
          </div>
          <span className="readiness-metric-explain">Effort des derniers jours</span>
        </div>

        <div className="readiness-metric-card">
          <div className="readiness-metric-head">
            <span className="readiness-metric-title">Fraîcheur du jour</span>
            <span className="readiness-metric-sub">Condition − Fatigue · TSB</span>
          </div>
          <div className="readiness-metric-val-row">
            <span className="readiness-metric-val" style={{ color: analysis.colorVar }}>
              {formatSignedTsb(analysis.tsb, 1)}
            </span>
            <span className={analysis.badgeClass}>{analysis.shortLabel}</span>
          </div>
          <span className="readiness-metric-explain">
            {analysis.tsb != null && analysis.tsb >= 5
              ? 'Réserve positive disponible'
              : analysis.tsb != null && analysis.tsb >= -15
                ? 'Charge absorbée'
                : 'Besoin de récupération'}
          </span>
        </div>
      </div>

      {/* 3. Jauge horizontale 5 zones de fraîcheur */}
      <div className="readiness-gauge-card" aria-label="Jauge des 5 zones de fraîcheur">
        <div className="readiness-gauge-top">
          <span className="readiness-gauge-title">Jauge de fraîcheur</span>
          <span className="readiness-race-target-tag">Cible course : +5 à +15</span>
        </div>

        <div className="readiness-gauge-track-wrap">
          <div className="readiness-gauge-bar" role="presentation">
            <div className="readiness-gauge-seg is-overload" title="Surcharge (< -15)" />
            <div className="readiness-gauge-seg is-productive" title="Productif (-15 à -5)" />
            <div className="readiness-gauge-seg is-balanced" title="Équilibre (-5 à +5)" />
            <div className="readiness-gauge-seg is-fresh" title="Frais (+5 à +20)" />
            <div className="readiness-gauge-seg is-detraining" title="Repos (> +20)" />
          </div>
          <div
            className="readiness-gauge-target-bracket"
            title="Fenêtre cible jour de course : +5 à +15"
            aria-hidden="true"
          />
          {analysis.hasData && (
            <div
              className="readiness-gauge-cursor"
              style={{ left: `${analysis.gaugePct}%` }}
              title={`Fraîcheur actuelle : ${formatSignedTsb(analysis.tsb, 1)} (${analysis.shortLabel})`}
              aria-label={`Position actuelle : ${analysis.shortLabel} (${formatSignedTsb(analysis.tsb, 1)})`}
            />
          )}
        </div>

        <div className="readiness-gauge-labels">
          <span className="readiness-gauge-label-item">
            <span className="type-dot" style={{ background: 'var(--status-alert)' }} />
            <strong>Surcharge</strong> &lt; -15
          </span>
          <span className="readiness-gauge-label-item">
            <span className="type-dot" style={{ background: 'var(--zone-strength)' }} />
            <strong>Productif</strong> -15..-5
          </span>
          <span className="readiness-gauge-label-item">
            <span className="type-dot" style={{ background: 'var(--zone-z2)' }} />
            <strong>Équilibre</strong> -5..+5
          </span>
          <span className="readiness-gauge-label-item">
            <span
              className="type-dot"
              style={{ background: 'color-mix(in srgb, var(--status-ok) 72%, #84cc16)' }}
            />
            <strong>Frais</strong> +5..+20
          </span>
          <span className="readiness-gauge-label-item">
            <span className="type-dot" style={{ background: 'var(--status-warn)' }} />
            <strong>Repos</strong> &gt; +20
          </span>
        </div>
      </div>

      {/* 4. Graphe SVG clarifié */}
      <div className="readiness-chart-head">
        <span className="readiness-chart-subtitle">
          Évolution sur les {days} derniers jours
        </span>
        <div className="chart-legend" aria-label="Légende du graphique">
          <span className="chart-legend-item">
            <span className="chart-swatch-line" style={{ background: 'var(--zone-z2)' }} />
            Condition physique
          </span>
          <span className="chart-legend-item">
            <span className="chart-swatch-line" style={{ background: 'var(--accent)' }} />
            Fatigue récente
          </span>
          <span className="chart-legend-item">
            <span className="chart-swatch" style={{ background: 'var(--status-ok)' }} />
            Fraîcheur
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
          aria-label={`Évolution de la condition physique, fatigue récente et fraîcheur sur ${days} jours`}
        >
          <defs>
            <linearGradient id="fitnessCtlFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--zone-z2)" stopOpacity="0.20" />
              <stop offset="100%" stopColor="var(--zone-z2)" stopOpacity="0.01" />
            </linearGradient>
          </defs>

          {/* Upper Load Gridlines */}
          {geometry.loadTicks.map((tick) => {
            const y = geometry.yForLoad(tick);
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

          {/* Condition (CTL) Area & Curve */}
          {geometry.ctlAreaPath && <path d={geometry.ctlAreaPath} fill="url(#fitnessCtlFill)" />}
          {geometry.ctlPath && (
            <path
              d={geometry.ctlPath}
              fill="none"
              stroke="var(--zone-z2)"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          )}

          {/* Fatigue (ATL) Curve */}
          {geometry.atlPath && (
            <path
              d={geometry.atlPath}
              fill="none"
              stroke="var(--accent)"
              strokeWidth="2.1"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          )}

          {/* Lower Freshness (TSB) Sub-band */}
          <text x={PAD_LEFT} y={TSB_TOP - 8} fontSize="11" className="chart-sub-label">
            Fraîcheur (TSB)
          </text>

          {geometry.yFreshLine != null && (
            <g>
              <line
                x1={PAD_LEFT}
                x2={VIEW_W - PAD_RIGHT}
                y1={geometry.yFreshLine}
                y2={geometry.yFreshLine}
                stroke="var(--status-ok)"
                strokeOpacity="0.45"
                strokeWidth="1"
                strokeDasharray="3 3"
              />
              <text
                x={VIEW_W - PAD_RIGHT - 2}
                y={geometry.yFreshLine - 4}
                textAnchor="end"
                fontSize="10"
                fill="var(--status-ok)"
                className="chart-axis-text"
              >
                Frais (+5)
              </text>
            </g>
          )}

          <line
            x1={PAD_LEFT}
            x2={VIEW_W - PAD_RIGHT}
            y1={geometry.yZero}
            y2={geometry.yZero}
            className="chart-axis-line"
          />
          <text
            x={PAD_LEFT - 6}
            y={geometry.yZero + 4}
            textAnchor="end"
            fontSize="11"
            className="chart-axis-text"
          >
            0
          </text>

          {geometry.yWarnLine != null && (
            <g>
              <line
                x1={PAD_LEFT}
                x2={VIEW_W - PAD_RIGHT}
                y1={geometry.yWarnLine}
                y2={geometry.yWarnLine}
                stroke="var(--status-alert)"
                strokeOpacity="0.4"
                strokeWidth="1"
                strokeDasharray="3 3"
              />
              <text
                x={PAD_LEFT - 6}
                y={geometry.yWarnLine + 4}
                textAnchor="end"
                fontSize="11"
                fill="var(--status-alert)"
                className="chart-axis-text"
              >
                -15
              </text>
              <text
                x={VIEW_W - PAD_RIGHT - 2}
                y={geometry.yWarnLine + 11}
                textAnchor="end"
                fontSize="10"
                fill="var(--status-alert)"
                className="chart-axis-text"
              >
                Seuil fatigue (-15)
              </text>
            </g>
          )}

          {/* Freshness Bars */}
          {series.map((pt, idx) => {
            if (pt.tsb == null) return null;
            const cx = geometry.xForIndex(idx);
            const yVal = geometry.yForTsb(pt.tsb);
            const barTop = Math.min(geometry.yZero, yVal);
            const barH = Math.max(2, Math.abs(yVal - geometry.yZero));
            const ptAnalysis = analyzeReadiness(pt.ctl, pt.atl, pt.rampRate);
            const isActive = clampedIndex === idx;

            return (
              <rect
                key={`tsb-${pt.id}`}
                x={cx - geometry.tsbBarW / 2}
                y={barTop}
                width={geometry.tsbBarW}
                height={barH}
                rx={1.5}
                fill={ptAnalysis.colorVar}
                fillOpacity={isActive ? 1 : 0.8}
              />
            );
          })}

          {/* X-axis Date Labels */}
          {geometry.xTickIndices.map((idx, pos) => {
            const pt = series[idx];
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
                {formatDateFr(pt.id, 'short')}
              </text>
            );
          })}

          {/* Active Crosshair & Dots */}
          {clampedIndex != null && activePoint && (
            <g pointerEvents="none">
              <line
                x1={activeX}
                x2={activeX}
                y1={LOAD_TOP}
                y2={TSB_BOTTOM}
                className="chart-crosshair"
              />
              {geometry.ctlCoords[clampedIndex] && (
                <circle
                  cx={geometry.ctlCoords[clampedIndex]!.x}
                  cy={geometry.ctlCoords[clampedIndex]!.y}
                  r="4.5"
                  fill="var(--zone-z2)"
                  stroke="var(--surface)"
                  strokeWidth="2"
                />
              )}
              {geometry.atlCoords[clampedIndex] && (
                <circle
                  cx={geometry.atlCoords[clampedIndex]!.x}
                  cy={geometry.atlCoords[clampedIndex]!.y}
                  r="4.5"
                  fill="var(--accent)"
                  stroke="var(--surface)"
                  strokeWidth="2"
                />
              )}
            </g>
          )}

          {/* Interactive Hit Targets */}
          {series.map((pt, idx) => {
            const cx = geometry.xForIndex(idx);
            const ptAnalysis = analyzeReadiness(pt.ctl, pt.atl, pt.rampRate);
            return (
              <rect
                key={`hit-${pt.id}`}
                x={Math.max(0, cx - geometry.hitW / 2)}
                y={LOAD_TOP - 4}
                width={geometry.hitW}
                height={TSB_BOTTOM - LOAD_TOP + 10}
                className="chart-hit-target"
                tabIndex={0}
                aria-label={`${formatDateFr(pt.id, 'medium')} · ${ptAnalysis.headline} · Condition ${pt.ctl != null ? Math.round(pt.ctl) : '—'}, Fatigue ${pt.atl != null ? Math.round(pt.atl) : '—'}, Fraîcheur ${formatSignedTsb(pt.tsb, 1)}`}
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

        {activePoint && activeAnalysis && (
          <div className={`chart-tooltip ${getTooltipAlign(activeXPct)}`} role="status">
            <div className="chart-tooltip-title">
              {formatDateFr(activePoint.id, 'short')} · {activeAnalysis.headline}
            </div>
            <div className="chart-tooltip-subtitle">
              Condition {activePoint.ctl != null ? Math.round(activePoint.ctl) : '—'}, Fatigue{' '}
              {activePoint.atl != null ? Math.round(activePoint.atl) : '—'} → Fraîcheur{' '}
              <strong style={{ color: activeAnalysis.colorVar }}>
                {formatSignedTsb(activePoint.tsb, 1)}
              </strong>
            </div>
            {activePoint.sleepSecs != null && activePoint.sleepSecs > 0 && (
              <div className="chart-tooltip-rows">
                <div className="chart-tooltip-row">
                  <span>Sommeil</span>
                  <span className="chart-tooltip-val">{formatDuration(activePoint.sleepSecs)}</span>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* 5. Panneau dépliable sobre */}
      <details className="readiness-guide">
        <summary className="readiness-guide-summary">
          <span>Comment lire ces indicateurs ?</span>
          <ChevronDown size={15} className="readiness-guide-chevron" aria-hidden="true" />
        </summary>
        <div className="readiness-guide-list">
          <div className="readiness-guide-item">
            <span className="type-dot" style={{ background: 'var(--zone-z2)', marginTop: 6 }} />
            <span>
              <strong>Condition physique (CTL)</strong> : ton socle d&apos;endurance bâti sur 6
              semaines. Plus elle monte régulièrement, plus ton corps encaisse les sorties.
            </span>
          </div>
          <div className="readiness-guide-item">
            <span className="type-dot" style={{ background: 'var(--accent)', marginTop: 6 }} />
            <span>
              <strong>Fatigue récente (ATL)</strong> : l&apos;effort accumulé sur les 7 derniers
              jours. Elle monte vite après une grosse semaine et redescend avec le repos.
            </span>
          </div>
          <div className="readiness-guide-item">
            <span className="type-dot" style={{ background: 'var(--status-ok)', marginTop: 6 }} />
            <span>
              <strong>Fraîcheur (TSB = Condition − Fatigue)</strong> : positif (+5 à +20), tu as
              les jambes légères pour courir vite ; sous -15, lève le pied pour récupérer.
            </span>
          </div>
        </div>
      </details>
    </div>
  );
}
