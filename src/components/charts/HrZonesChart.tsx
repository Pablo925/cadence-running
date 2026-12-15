import { useMemo, useState } from 'react';
import type { RunSportSettings } from '../../types/training';
import { formatDuration } from '../../utils/formatters';
import '../../styles/charts.css';

export interface HrZonesChartProps {
  zoneTimes: number[];
  runSettings?: RunSportSettings | null;
  compact?: boolean;
}

interface HrZoneItem {
  id: string;
  shortLabel: string;
  fullLabel: string;
  boundsLabel: string;
  secs: number;
  pct: number;
  colorVar: string;
}

const ZONE_META = [
  { id: 'Z1', shortLabel: 'Z1', fullLabel: 'Z1 · Récup.', colorVar: 'var(--zone-z1)' },
  { id: 'Z2', shortLabel: 'Z2', fullLabel: 'Z2 · Endurance', colorVar: 'var(--zone-z2)' },
  { id: 'Z3', shortLabel: 'Z3', fullLabel: 'Z3 · Tempo', colorVar: 'var(--zone-z3)' },
  { id: 'Z4', shortLabel: 'Z4', fullLabel: 'Z4 · Seuil', colorVar: 'var(--zone-z4)' },
  { id: 'Z5', shortLabel: 'Z5', fullLabel: 'Z5 · VO2max', colorVar: 'var(--zone-z5)' },
] as const;

function getZoneBoundsLabels(hrZones?: number[]): string[] {
  if (!hrZones || hrZones.length < 4) {
    return ['', '', '', '', ''];
  }
  const [z1, z2, z3, z4] = hrZones;
  return [
    `≤${z1} bpm`,
    `${z1 + 1}–${z2} bpm`,
    `${z2 + 1}–${z3} bpm`,
    `${z3 + 1}–${z4} bpm`,
    `>${z4} bpm`,
  ];
}

export function HrZonesChart({
  zoneTimes,
  runSettings = null,
  compact = false,
}: HrZonesChartProps) {
  const [activeIndex, setActiveIndex] = useState<number | null>(null);

  const { zones, totalSecs } = useMemo(() => {
    const safeTimes = Array.isArray(zoneTimes) ? zoneTimes : [];
    const grouped = [
      Math.max(0, safeTimes[0] ?? 0),
      Math.max(0, safeTimes[1] ?? 0),
      Math.max(0, safeTimes[2] ?? 0),
      Math.max(0, safeTimes[3] ?? 0),
      safeTimes.slice(4).reduce((sum, val) => sum + Math.max(0, val ?? 0), 0),
    ];

    const total = grouped.reduce((sum, val) => sum + val, 0);
    const bounds = getZoneBoundsLabels(runSettings?.hr_zones);

    const items: HrZoneItem[] = ZONE_META.map((meta, idx) => {
      const secs = grouped[idx];
      const pct = total > 0 ? Math.round((secs / total) * 100) : 0;
      return {
        id: meta.id,
        shortLabel: meta.shortLabel,
        fullLabel: meta.fullLabel,
        boundsLabel: bounds[idx],
        secs,
        pct,
        colorVar: meta.colorVar,
      };
    });

    return { zones: items, totalSecs: total };
  }, [zoneTimes, runSettings]);

  if (totalSecs <= 0) {
    return (
      <div className="chart-empty" role="status">
        <span className="chart-empty-title">Zones cardiaques indisponibles</span>
        <span>Aucune répartition du temps par zone FC enregistrée pour cette sortie.</span>
      </div>
    );
  }

  const activeZone = activeIndex != null ? zones[activeIndex] ?? null : null;

  return (
    <div
      className="chart-card-inner"
      onPointerLeave={(e) => {
        if (e.pointerType === 'mouse') setActiveIndex(null);
      }}
      onClick={() => setActiveIndex(null)}
    >
      <div
        className={`hr-zones-list ${compact ? 'is-compact' : ''}`}
        role="list"
        aria-label="Répartition du temps dans les zones de fréquence cardiaque"
      >
        {zones.map((zone, idx) => {
          const isActive = activeIndex === idx;
          const barWidthPct = zone.secs > 0 ? Math.max(2, (zone.secs / totalSecs) * 100) : 0;

          return (
            <div
              key={zone.id}
              role="listitem"
              tabIndex={0}
              className={`hr-zone-row ${isActive ? 'is-active' : ''}`}
              aria-label={`${zone.fullLabel} ${zone.boundsLabel}: ${formatDuration(zone.secs)}, ${zone.pct} %`}
              onPointerEnter={(e) => {
                if (e.pointerType === 'mouse') setActiveIndex(idx);
              }}
              onFocus={() => setActiveIndex(idx)}
              onBlur={() => setActiveIndex(null)}
              onClick={(e) => {
                e.stopPropagation();
                setActiveIndex((prev) => (prev === idx ? null : idx));
              }}
            >
              <div className="hr-zone-meta">
                <span className="hr-zone-name">
                  <span
                    className="chart-swatch"
                    style={{ background: zone.colorVar, borderRadius: '3px' }}
                  />
                  {compact ? zone.shortLabel : zone.fullLabel}
                </span>
                {!compact && zone.boundsLabel && (
                  <span className="hr-zone-bounds">{zone.boundsLabel}</span>
                )}
              </div>

              <svg
                className="hr-zone-track-svg"
                viewBox="0 0 200 12"
                preserveAspectRatio="none"
                aria-hidden="true"
              >
                <rect
                  x="0"
                  y="1"
                  width="200"
                  height="10"
                  rx="5"
                  fill="var(--surface-2)"
                />
                {barWidthPct > 0 && (
                  <rect
                    x="0"
                    y="1"
                    width={(barWidthPct / 100) * 200}
                    height="10"
                    rx="5"
                    fill={zone.colorVar}
                    fillOpacity={activeIndex != null && !isActive ? 0.5 : 1}
                  />
                )}
              </svg>

              <div className="hr-zone-stats">
                <span className="hr-zone-time">
                  {zone.secs > 0 ? formatDuration(zone.secs) : '0 min'}
                </span>
                <span className="hr-zone-pct">{zone.pct} %</span>
              </div>
            </div>
          );
        })}
      </div>

      {!compact && activeZone && (
        <div className="notice-banner" role="status">
          <span
            className="chart-swatch"
            style={{ background: activeZone.colorVar, marginTop: '4px' }}
          />
          <div>
            <strong>{activeZone.fullLabel}</strong>
            {activeZone.boundsLabel ? ` (${activeZone.boundsLabel})` : ''} :{' '}
            <span style={{ fontFamily: 'var(--font-mono)', fontWeight: 700 }}>
              {activeZone.secs > 0 ? formatDuration(activeZone.secs) : '0 min'}
            </span>{' '}
            soit {activeZone.pct} % sur {formatDuration(totalSecs)} au total.
          </div>
        </div>
      )}
    </div>
  );
}
