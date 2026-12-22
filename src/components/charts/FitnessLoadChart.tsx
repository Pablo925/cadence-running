import { useId, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent, PointerEvent } from 'react';
import { ChevronDown, X } from 'lucide-react';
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

interface Coord {
  x: number;
  y: number;
}

interface DragState {
  pointerId: number;
  startX: number;
  startY: number;
  locked: boolean;
}

const VIEW_W = 440;
const VIEW_H = 310;
const PAD_LEFT = 32;
const PAD_RIGHT = 48;
const LOAD_TOP = 16;
const LOAD_BOTTOM = 136;
const TSB_TOP = 172;
const TSB_BOTTOM = 274;
const AXIS_Y = 298;

function shiftIsoDays(isoDate: string, deltaDays: number): string {
  const parts = isoDate.slice(0, 10).split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => Number.isNaN(n))) return isoDate;
  const dt = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2] + deltaDays));
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function computeRollingAverage(
  values: Array<number | null>,
  windowSize = 3
): Array<number | null> {
  return values.map((val, idx) => {
    if (val == null || !Number.isFinite(val)) return null;
    const from = Math.max(0, idx - windowSize + 1);
    let sum = 0;
    let count = 0;
    for (let k = from; k <= idx; k++) {
      const candidate = values[k];
      if (candidate != null && Number.isFinite(candidate)) {
        sum += candidate;
        count += 1;
      }
    }
    return count > 0 ? sum / count : null;
  });
}

function splitSegments(coords: Array<Coord | null>): Coord[][] {
  const segments: Coord[][] = [];
  let current: Coord[] = [];

  for (const pt of coords) {
    if (pt) {
      current.push(pt);
    } else if (current.length > 0) {
      segments.push(current);
      current = [];
    }
  }
  if (current.length > 0) segments.push(current);
  return segments;
}

function buildSegmentSmoothD(seg: Coord[]): string {
  if (seg.length === 0) return '';
  if (seg.length === 1) {
    return `M ${seg[0].x.toFixed(1)} ${seg[0].y.toFixed(1)}`;
  }
  const parts: string[] = [`M ${seg[0].x.toFixed(1)} ${seg[0].y.toFixed(1)}`];
  for (let i = 0; i < seg.length - 1; i++) {
    const p0 = seg[Math.max(0, i - 1)];
    const p1 = seg[i];
    const p2 = seg[i + 1];
    const p3 = seg[Math.min(seg.length - 1, i + 2)];

    const cp1x = p1.x + (p2.x - p0.x) / 6;
    const cp1y = p1.y + (p2.y - p0.y) / 6;
    const cp2x = p2.x - (p3.x - p1.x) / 6;
    const cp2y = p2.y - (p3.y - p1.y) / 6;

    parts.push(
      `C ${cp1x.toFixed(1)} ${cp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${cp2y.toFixed(1)}, ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`
    );
  }
  return parts.join(' ');
}

function buildSmoothPath(coords: Array<Coord | null>): string {
  return splitSegments(coords).map(buildSegmentSmoothD).filter(Boolean).join(' ');
}

function buildAreaPath(coords: Array<Coord | null>, baselineY: number): string {
  const parts: string[] = [];
  for (const seg of splitSegments(coords)) {
    if (seg.length < 2) continue;
    const lineD = buildSegmentSmoothD(seg);
    const first = seg[0];
    const last = seg[seg.length - 1];
    parts.push(
      `${lineD} L ${last.x.toFixed(1)} ${baselineY.toFixed(1)} L ${first.x.toFixed(1)} ${baselineY.toFixed(1)} Z`
    );
  }
  return parts.join(' ');
}

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function separatePairY(
  yA: number,
  yB: number,
  minY: number,
  maxY: number,
  minGap = 21
): [number, number] {
  let a = clamp(yA, minY, maxY);
  let b = clamp(yB, minY, maxY);
  const diff = a - b;
  if (Math.abs(diff) < minGap) {
    const mid = (a + b) / 2;
    const half = minGap / 2;
    if (diff <= 0) {
      a = mid - half;
      b = mid + half;
    } else {
      a = mid + half;
      b = mid - half;
    }
    if (a < minY) {
      const shift = minY - a;
      a += shift;
      b = Math.min(maxY, b + shift);
    }
    if (b < minY) {
      const shift = minY - b;
      b += shift;
      a = Math.min(maxY, a + shift);
    }
    if (a > maxY) {
      const shift = a - maxY;
      a -= shift;
      b = Math.max(minY, b - shift);
    }
    if (b > maxY) {
      const shift = b - maxY;
      b -= shift;
      a = Math.max(minY, a - shift);
    }
  }
  return [a, b];
}

function getLastValidCoord(coords: Array<Coord | null>): Coord | null {
  for (let i = coords.length - 1; i >= 0; i--) {
    if (coords[i] != null) return coords[i];
  }
  return null;
}

export function FitnessLoadChart({ wellness, days = 60 }: FitnessLoadChartProps) {
  const svgId = useId().replace(/:/g, '');
  const svgRef = useRef<SVGSVGElement | null>(null);
  const dragRef = useRef<DragState | null>(null);

  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  const [smoothAtlOverride, setSmoothAtlOverride] = useState<{
    days: number;
    value: boolean;
  } | null>(null);

  const smoothAtl =
    smoothAtlOverride && smoothAtlOverride.days === days
      ? smoothAtlOverride.value
      : days >= 90;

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

  const displayedAtlValues = useMemo(() => {
    const raw = series.map((pt) => pt.atl);
    return smoothAtl ? computeRollingAverage(raw, 3) : raw;
  }, [series, smoothAtl]);

  const geometry = useMemo(() => {
    if (series.length === 0) return null;

    const plotW = VIEW_W - PAD_LEFT - PAD_RIGHT;
    const loadH = LOAD_BOTTOM - LOAD_TOP;
    const tsbH = TSB_BOTTOM - TSB_TOP;

    const loadValues: number[] = [];
    const tsbValues: number[] = [];
    for (let i = 0; i < series.length; i++) {
      const pt = series[i];
      if (pt.ctl != null) loadValues.push(pt.ctl);
      if (pt.atl != null) loadValues.push(pt.atl);
      const dispAtl = displayedAtlValues[i];
      if (dispAtl != null) loadValues.push(dispAtl);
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

    const yZero = clamp(yForTsb(0), TSB_TOP, TSB_BOTTOM);
    const yFreshLine = tsbMax >= 5 && tsbMin <= 5 ? yForTsb(5) : null;
    const yWarnLine = tsbMin <= -15 && tsbMax >= -15 ? yForTsb(-15) : null;

    const prodTop = clamp(yForTsb(-5), TSB_TOP, TSB_BOTTOM);
    const prodBottom = clamp(yForTsb(-15), TSB_TOP, TSB_BOTTOM);

    const ctlCoords: Array<Coord | null> = series.map((pt, idx) =>
      pt.ctl != null ? { x: xForIndex(idx), y: yForLoad(pt.ctl) } : null
    );
    const atlCoords: Array<Coord | null> = displayedAtlValues.map((val, idx) =>
      val != null ? { x: xForIndex(idx), y: yForLoad(val) } : null
    );
    const tsbCoords: Array<Coord | null> = series.map((pt, idx) =>
      pt.tsb != null ? { x: xForIndex(idx), y: yForTsb(pt.tsb) } : null
    );

    const ctlPath = buildSmoothPath(ctlCoords);
    const atlPath = buildSmoothPath(atlCoords);
    const ctlAreaPath = buildAreaPath(ctlCoords, LOAD_BOTTOM);
    const tsbPath = buildSmoothPath(tsbCoords);
    const tsbAreaPath = buildAreaPath(tsbCoords, yZero);

    const loadTicks = [0, Math.round(loadMax / 2), loadMax];

    const xTickIndices: number[] = [];
    if (series.length <= 4) {
      for (let i = 0; i < series.length; i++) xTickIndices.push(i);
    } else {
      const count = 3;
      for (let k = 0; k <= count; k++) {
        xTickIndices.push(Math.round((k / count) * (series.length - 1)));
      }
    }

    const lastCtlCoord = getLastValidCoord(ctlCoords);
    const lastAtlCoord = getLastValidCoord(atlCoords);
    const lastTsbCoord = getLastValidCoord(tsbCoords);

    let atlBadgeY: number | null = null;
    let ctlBadgeY: number | null = null;
    if (lastAtlCoord && lastCtlCoord) {
      [atlBadgeY, ctlBadgeY] = separatePairY(
        lastAtlCoord.y,
        lastCtlCoord.y,
        LOAD_TOP + 10,
        LOAD_BOTTOM - 10,
        21
      );
    } else if (lastAtlCoord) {
      atlBadgeY = clamp(lastAtlCoord.y, LOAD_TOP + 10, LOAD_BOTTOM - 10);
    } else if (lastCtlCoord) {
      ctlBadgeY = clamp(lastCtlCoord.y, LOAD_TOP + 10, LOAD_BOTTOM - 10);
    }

    const tsbBadgeY = lastTsbCoord
      ? clamp(lastTsbCoord.y, TSB_TOP + 10, TSB_BOTTOM - 10)
      : null;

    return {
      plotW,
      loadTicks,
      xTickIndices,
      xForIndex,
      yZero,
      yFreshLine,
      yWarnLine,
      prodTop,
      prodBottom,
      ctlCoords,
      atlCoords,
      tsbCoords,
      ctlPath,
      atlPath,
      ctlAreaPath,
      tsbPath,
      tsbAreaPath,
      atlBadgeY,
      ctlBadgeY,
      tsbBadgeY,
    };
  }, [series, displayedAtlValues]);

  if (series.length === 0 || !geometry) {
    return (
      <div className="chart-empty" role="status">
        <span className="chart-empty-title">Aucune donnée Wellness.</span>
      </div>
    );
  }

  const latestIdx = series.length - 1;
  const latest = series[latestIdx];
  const latestAnalysis = analyzeReadiness(latest.ctl, latest.atl, latest.rampRate);

  const clampedIndex = activeIndex != null && activeIndex < series.length ? activeIndex : null;
  const shownIdx = clampedIndex ?? latestIdx;
  const shownPoint = series[shownIdx];
  const shownAnalysis = analyzeReadiness(shownPoint.ctl, shownPoint.atl, shownPoint.rampRate);
  const isInspectingPast = clampedIndex != null;

  const activeX = clampedIndex != null ? geometry.xForIndex(clampedIndex) : 0;

  const idxFromClientX = (clientX: number): number => {
    const svg = svgRef.current;
    if (!svg) return latestIdx;
    const rect = svg.getBoundingClientRect();
    if (rect.width <= 0) return latestIdx;
    const relX = ((clientX - rect.left) / rect.width) * VIEW_W;
    const ratio = clamp((relX - PAD_LEFT) / Math.max(1, geometry.plotW), 0, 1);
    return Math.round(ratio * (series.length - 1));
  };

  const handlePointerDown = (e: PointerEvent<SVGSVGElement>) => {
    if (e.pointerType === 'mouse') {
      if (e.button !== 0) return;
      setActiveIndex(idxFromClientX(e.clientX));
      return;
    }

    dragRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      locked: false,
    };
  };

  const handlePointerMove = (e: PointerEvent<SVGSVGElement>) => {
    if (e.pointerType === 'mouse') {
      setActiveIndex(idxFromClientX(e.clientX));
      return;
    }

    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;

    const dx = Math.abs(e.clientX - drag.startX);
    const dy = Math.abs(e.clientY - drag.startY);

    if (!drag.locked) {
      if (dx > 6 && dx > dy) {
        drag.locked = true;
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          // Ignore if browser refuses capture
        }
      } else {
        return;
      }
    }

    setActiveIndex(idxFromClientX(e.clientX));
  };

  const handlePointerUp = (e: PointerEvent<SVGSVGElement>) => {
    if (e.pointerType === 'mouse') return;
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;

    if (!drag.locked) {
      const dist = Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY);
      if (dist <= 8) {
        const idx = idxFromClientX(e.clientX);
        setActiveIndex((prev) => (prev === idx ? null : idx));
      }
    } else {
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // Ignore if not captured
      }
    }
    dragRef.current = null;
  };

  const handlePointerCancel = () => {
    dragRef.current = null;
  };

  const handlePointerLeave = (e: PointerEvent<SVGSVGElement>) => {
    if (e.pointerType === 'mouse') {
      setActiveIndex(null);
    }
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (series.length === 0) return;
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      setActiveIndex((prev) => Math.max(0, (prev ?? latestIdx) - 1));
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      setActiveIndex((prev) => Math.min(latestIdx, (prev ?? latestIdx) + 1));
    } else if (e.key === 'Home') {
      e.preventDefault();
      setActiveIndex(0);
    } else if (e.key === 'End') {
      e.preventDefault();
      setActiveIndex(latestIdx);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      setActiveIndex(null);
    }
  };

  const pillX = VIEW_W - PAD_RIGHT + 5;
  const ctlFillId = `${svgId}-ctl-fill`;
  const tsbPosId = `${svgId}-tsb-pos`;
  const tsbMidId = `${svgId}-tsb-mid`;
  const tsbAlertId = `${svgId}-tsb-alert`;

  const midClipBottom = geometry.yWarnLine ?? TSB_BOTTOM;

  return (
    <div className="chart-card-inner">
      {/* 1. En-tête diagnostic clair */}
      <div className="readiness-header">
        <div className="readiness-header-top">
          <h3 className="readiness-headline">{latestAnalysis.headline}</h3>
          <span className={latestAnalysis.badgeClass}>{latestAnalysis.shortLabel}</span>
        </div>
        <p className="readiness-advice">{latestAnalysis.advice}</p>
      </div>

      {/* 2. 3 cartes synthétiques compactes (3 colonnes même sur mobile) */}
      <div className="readiness-metrics-grid">
        <div className="readiness-metric-card">
          <div className="readiness-metric-head">
            <span className="readiness-metric-title">Condition</span>
            <span className="readiness-metric-sub">CTL</span>
          </div>
          <div className="readiness-metric-val-row">
            <span className="readiness-metric-val" style={{ color: 'var(--zone-z2)' }}>
              {shownPoint.ctl != null ? Math.round(shownPoint.ctl) : '—'}
            </span>
            {!isInspectingPast && ctlDelta14d != null && (
              <span className="readiness-metric-meta mono">
                {formatSignedDelta(ctlDelta14d)} (14j)
              </span>
            )}
          </div>
        </div>

        <div className="readiness-metric-card">
          <div className="readiness-metric-head">
            <span className="readiness-metric-title">Fatigue</span>
            <span className="readiness-metric-sub">ATL</span>
          </div>
          <div className="readiness-metric-val-row">
            <span className="readiness-metric-val" style={{ color: 'var(--accent)' }}>
              {shownPoint.atl != null ? Math.round(shownPoint.atl) : '—'}
            </span>
            {!isInspectingPast && (
              <span className="readiness-metric-meta">{latestAnalysis.rampSummary}</span>
            )}
          </div>
        </div>

        <div className="readiness-metric-card">
          <div className="readiness-metric-head">
            <span className="readiness-metric-title">Fraîcheur</span>
            <span className="readiness-metric-sub">TSB</span>
          </div>
          <div className="readiness-metric-val-row">
            <span className="readiness-metric-val" style={{ color: shownAnalysis.colorVar }}>
              {formatSignedTsb(shownAnalysis.tsb, 1)}
            </span>
          </div>
        </div>
      </div>

      {/* 3. Jauge horizontale 5 zones compacte & épurée */}
      <div className="readiness-gauge-card" aria-label="Jauge des 5 zones de fraîcheur">
        <div className="readiness-gauge-track-wrap">
          <span className="readiness-gauge-target-label">Cible course +5..+15</span>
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
          {shownAnalysis.hasData && (
            <div
              className="readiness-gauge-cursor"
              style={{ left: `${shownAnalysis.gaugePct}%` }}
              title={`Fraîcheur : ${formatSignedTsb(shownAnalysis.tsb, 1)} (${shownAnalysis.shortLabel})`}
              aria-label={`Position : ${shownAnalysis.shortLabel} (${formatSignedTsb(shownAnalysis.tsb, 1)})`}
            />
          )}
        </div>

        <div className="readiness-gauge-scale mono" aria-hidden="true">
          <span className="readiness-gauge-tick" style={{ left: '20%' }}>
            -15
          </span>
          <span className="readiness-gauge-tick" style={{ left: '40%' }}>
            -5
          </span>
          <span className="readiness-gauge-tick" style={{ left: '60%' }}>
            +5
          </span>
          <span className="readiness-gauge-tick" style={{ left: '90%' }}>
            +20
          </span>
        </div>
      </div>

      {/* 4. En-tête graphe + toggle lissage ATL */}
      <div className="readiness-chart-head">
        <div className="chart-legend" aria-label="Légende du graphique">
          <span className="chart-legend-item">
            <span className="chart-swatch-line" style={{ background: 'var(--zone-z2)' }} />
            Condition
          </span>
          <span className="chart-legend-item">
            <span className="chart-swatch-line" style={{ background: 'var(--accent)' }} />
            Fatigue
          </span>
        </div>

        <button
          type="button"
          className={`readiness-smooth-toggle ${smoothAtl ? 'is-active' : ''}`}
          aria-pressed={smoothAtl}
          onClick={() => setSmoothAtlOverride({ days, value: !smoothAtl })}
        >
          {smoothAtl ? '✓ ATL lissée (3 j)' : 'Lisser ATL (3 j)'}
        </button>
      </div>

      {/* 5. Bandeau de lecture live (remplace le tooltip flottant) */}
      <div
        className={`readiness-readout-bar ${isInspectingPast ? 'is-scrubbing' : ''}`}
        role="status"
        aria-live="polite"
      >
        <div className="readiness-readout-left">
          <span className="readiness-readout-date">
            {isInspectingPast ? formatDateFr(shownPoint.id, 'short') : 'Aujourd’hui'}
          </span>
          <span
            className="readiness-readout-status"
            style={{
              background: shownAnalysis.softColorVar,
              color: shownAnalysis.colorVar,
            }}
          >
            {shownAnalysis.shortLabel}
          </span>
        </div>

        <div className="readiness-readout-right">
          <div className="readiness-readout-metrics mono">
            <span style={{ color: 'var(--zone-z2)' }}>
              CTL {shownPoint.ctl != null ? Math.round(shownPoint.ctl) : '—'}
            </span>
            <span style={{ color: 'var(--accent)' }}>
              ATL {shownPoint.atl != null ? Math.round(shownPoint.atl) : '—'}
            </span>
            <span style={{ color: shownAnalysis.colorVar }}>
              TSB {formatSignedTsb(shownPoint.tsb, 1)}
            </span>
            {shownPoint.sleepSecs != null && shownPoint.sleepSecs > 0 && (
              <span className="readiness-readout-sleep">
                {formatDuration(shownPoint.sleepSecs)}
              </span>
            )}
          </div>

          {isInspectingPast && (
            <button
              type="button"
              className="readiness-readout-reset"
              onClick={() => setActiveIndex(null)}
              aria-label="Revenir à aujourd'hui"
            >
              <X size={13} aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      {/* 6. Graphe SVG double panneau synchronisé (Charge + Fraîcheur) */}
      <div
        className="chart-stage readiness-chart-stage"
        tabIndex={0}
        role="slider"
        aria-label={`Évolution de la condition physique, fatigue et fraîcheur sur ${days} jours`}
        aria-valuemin={0}
        aria-valuemax={latestIdx}
        aria-valuenow={shownIdx}
        aria-valuetext={`${formatDateFr(shownPoint.id, 'medium')} · ${shownAnalysis.shortLabel} · CTL ${shownPoint.ctl != null ? Math.round(shownPoint.ctl) : '—'}, ATL ${shownPoint.atl != null ? Math.round(shownPoint.atl) : '—'}, TSB ${formatSignedTsb(shownPoint.tsb, 1)}`}
        onKeyDown={handleKeyDown}
      >
        <svg
          ref={svgRef}
          className="chart-svg chart-svg-scrub"
          viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
          role="img"
          aria-hidden="true"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerCancel}
          onPointerLeave={handlePointerLeave}
        >
          <defs>
            <linearGradient id={ctlFillId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--zone-z2)" stopOpacity="0.18" />
              <stop offset="100%" stopColor="var(--zone-z2)" stopOpacity="0.01" />
            </linearGradient>

            <clipPath id={tsbPosId}>
              <rect
                x={PAD_LEFT}
                y={TSB_TOP}
                width={geometry.plotW}
                height={Math.max(0, geometry.yZero - TSB_TOP)}
              />
            </clipPath>

            <clipPath id={tsbMidId}>
              <rect
                x={PAD_LEFT}
                y={geometry.yZero}
                width={geometry.plotW}
                height={Math.max(0, midClipBottom - geometry.yZero)}
              />
            </clipPath>

            {geometry.yWarnLine != null && (
              <clipPath id={tsbAlertId}>
                <rect
                  x={PAD_LEFT}
                  y={geometry.yWarnLine}
                  width={geometry.plotW}
                  height={Math.max(0, TSB_BOTTOM - geometry.yWarnLine)}
                />
              </clipPath>
            )}
          </defs>

          {/* Upper Load Panel: Gridlines & Y ticks */}
          {geometry.loadTicks.map((tick) => {
            const ratio = tick / Math.max(1, geometry.loadTicks[geometry.loadTicks.length - 1]);
            const y = LOAD_BOTTOM - ratio * (LOAD_BOTTOM - LOAD_TOP);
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
                  fontSize="11"
                  className="chart-axis-text"
                >
                  {tick}
                </text>
              </g>
            );
          })}

          {/* Condition (CTL) Area & Curve */}
          {geometry.ctlAreaPath && <path d={geometry.ctlAreaPath} fill={`url(#${ctlFillId})`} />}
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
              strokeWidth="1.9"
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeOpacity="0.94"
            />
          )}

          {/* End-of-line value pills (Charge) */}
          {geometry.atlBadgeY != null && latest.atl != null && (
            <g pointerEvents="none">
              <rect
                x={pillX}
                y={geometry.atlBadgeY - 9.5}
                width={38}
                height={19}
                rx={6}
                fill="var(--accent-soft)"
              />
              <text
                x={pillX + 19}
                y={geometry.atlBadgeY + 4}
                textAnchor="middle"
                fontSize="11"
                fontWeight="700"
                fill="var(--accent)"
                className="chart-pill-text"
              >
                {Math.round(latest.atl)}
              </text>
            </g>
          )}

          {geometry.ctlBadgeY != null && latest.ctl != null && (
            <g pointerEvents="none">
              <rect
                x={pillX}
                y={geometry.ctlBadgeY - 9.5}
                width={38}
                height={19}
                rx={6}
                fill="var(--status-ok-soft)"
              />
              <text
                x={pillX + 19}
                y={geometry.ctlBadgeY + 4}
                textAnchor="middle"
                fontSize="11"
                fontWeight="700"
                fill="var(--zone-z2)"
                className="chart-pill-text"
              >
                {Math.round(latest.ctl)}
              </text>
            </g>
          )}

          {/* Lower Freshness Panel — concise title "Fraîcheur" */}
          <text x={PAD_LEFT} y={TSB_TOP - 12} fontSize="11" className="chart-sub-label">
            Fraîcheur
          </text>

          {/* Subtle horizontal zone background strips */}
          {geometry.yFreshLine != null && geometry.yFreshLine > TSB_TOP && (
            <rect
              x={PAD_LEFT}
              y={TSB_TOP}
              width={geometry.plotW}
              height={geometry.yFreshLine - TSB_TOP}
              fill="var(--status-ok)"
              fillOpacity="0.08"
            />
          )}

          {geometry.prodBottom > geometry.prodTop && (
            <rect
              x={PAD_LEFT}
              y={geometry.prodTop}
              width={geometry.plotW}
              height={geometry.prodBottom - geometry.prodTop}
              fill="var(--zone-strength)"
              fillOpacity="0.08"
            />
          )}

          {geometry.yWarnLine != null && geometry.yWarnLine < TSB_BOTTOM && (
            <rect
              x={PAD_LEFT}
              y={geometry.yWarnLine}
              width={geometry.plotW}
              height={TSB_BOTTOM - geometry.yWarnLine}
              fill="var(--status-alert)"
              fillOpacity="0.09"
            />
          )}

          {/* Freshness reference lines & left Y ticks */}
          {geometry.yFreshLine != null && (
            <g>
              <line
                x1={PAD_LEFT}
                x2={VIEW_W - PAD_RIGHT}
                y1={geometry.yFreshLine}
                y2={geometry.yFreshLine}
                stroke="var(--status-ok)"
                strokeOpacity="0.4"
                strokeWidth="1"
                strokeDasharray="3 3"
              />
              <text
                x={PAD_LEFT - 6}
                y={geometry.yFreshLine + 4}
                textAnchor="end"
                fontSize="11"
                fill="var(--status-ok)"
                className="chart-axis-text"
              >
                +5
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
                strokeOpacity="0.42"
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
            </g>
          )}

          {/* Continuous 3-zone clipped TSB area & line */}
          {geometry.tsbAreaPath && (
            <>
              <path
                d={geometry.tsbAreaPath}
                fill="var(--status-ok)"
                fillOpacity="0.26"
                clipPath={`url(#${tsbPosId})`}
              />
              <path
                d={geometry.tsbAreaPath}
                fill="var(--zone-strength)"
                fillOpacity="0.26"
                clipPath={`url(#${tsbMidId})`}
              />
              {geometry.yWarnLine != null && (
                <path
                  d={geometry.tsbAreaPath}
                  fill="var(--status-alert)"
                  fillOpacity="0.30"
                  clipPath={`url(#${tsbAlertId})`}
                />
              )}
            </>
          )}

          {geometry.tsbPath && (
            <>
              <path
                d={geometry.tsbPath}
                fill="none"
                stroke="var(--status-ok)"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
                clipPath={`url(#${tsbPosId})`}
              />
              <path
                d={geometry.tsbPath}
                fill="none"
                stroke="var(--zone-strength)"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
                clipPath={`url(#${tsbMidId})`}
              />
              {geometry.yWarnLine != null && (
                <path
                  d={geometry.tsbPath}
                  fill="none"
                  stroke="var(--status-alert)"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  clipPath={`url(#${tsbAlertId})`}
                />
              )}
            </>
          )}

          {/* End-of-line value pill (Fraîcheur) */}
          {geometry.tsbBadgeY != null && latest.tsb != null && (
            <g pointerEvents="none">
              <rect
                x={pillX}
                y={geometry.tsbBadgeY - 9.5}
                width={40}
                height={19}
                rx={6}
                fill={latestAnalysis.softColorVar}
              />
              <text
                x={pillX + 20}
                y={geometry.tsbBadgeY + 4}
                textAnchor="middle"
                fontSize="10.5"
                fontWeight="700"
                fill={latestAnalysis.colorVar}
                className="chart-pill-text"
              >
                {formatSignedTsb(latest.tsb, 1)}
              </text>
            </g>
          )}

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
                fontSize="11"
                className="chart-axis-text"
              >
                {formatDateFr(pt.id, 'short')}
              </text>
            );
          })}

          {/* Active Crosshair & Dots */}
          {clampedIndex != null && (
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
              {geometry.tsbCoords[clampedIndex] && (
                <circle
                  cx={geometry.tsbCoords[clampedIndex]!.x}
                  cy={geometry.tsbCoords[clampedIndex]!.y}
                  r="4.5"
                  fill={shownAnalysis.colorVar}
                  stroke="var(--surface)"
                  strokeWidth="2"
                />
              )}
            </g>
          )}
        </svg>
      </div>

      {/* 7. Panneau dépliable sobre */}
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
              <strong>Fraîcheur (TSB = Condition − Fatigue)</strong> :{' '}
              <strong style={{ color: 'var(--status-ok)' }}>vert</strong> dès que tu es équilibré
              ou frais (+5 à +20 cible course),{' '}
              <strong style={{ color: 'var(--zone-strength)' }}>bleu</strong> en phase productive
              (-15 à -5) et{' '}
              <strong style={{ color: 'var(--status-alert)' }}>rouge</strong> en surcharge (sous
              -15).
            </span>
          </div>
        </div>
      </details>
    </div>
  );
}
