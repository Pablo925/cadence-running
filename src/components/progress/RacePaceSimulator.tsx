import { useMemo, useState } from 'react';
import { AlertTriangle, Footprints, Gauge, Sparkles, Timer } from 'lucide-react';
import type { Activity, CalendarEvent, RunSportSettings } from '../../types/training';
import { formatPaceFromSecs } from '../../utils/formatters';
import {
  buildRaceSplits,
  computeCadenceStrideProjection,
  estimateHalfMarathonForm,
  formatRaceTime,
  formatSplitTime,
  HALF_MARATHON_METERS,
  type RaceStrategy,
} from '../../utils/raceEstimator';

export interface RacePaceSimulatorProps {
  activities: Activity[];
  runSettings: RunSportSettings | null;
  raceEvent?: CalendarEvent | null;
  compact?: boolean;
}

const LS_RACE_TARGET_SECS = 'cadence_race_target_secs';
const MIN_TARGET_SECS = 95 * 60; // 1h35
const MAX_TARGET_SECS = 135 * 60; // 2h15
const DEFAULT_TARGET_SECS = 107 * 60; // 1h47

const PRESET_TARGETS = [
  { label: '1h46', secs: 106 * 60 },
  { label: '1h48 (RP)', secs: 108 * 60 },
  { label: '1h50', secs: 110 * 60 },
] as const;

const CONFIDENCE_META = {
  low: { label: 'Estimation préliminaire', badgeClass: 'badge' },
  medium: { label: 'Fiabilité moyenne', badgeClass: 'badge badge-warn' },
  high: { label: 'Calibré', badgeClass: 'badge badge-ok' },
} as const;

function readInitialTargetSecs(): number {
  try {
    const raw = window.localStorage.getItem(LS_RACE_TARGET_SECS);
    const parsed = raw ? Number(raw) : NaN;
    if (Number.isFinite(parsed) && parsed >= MIN_TARGET_SECS && parsed <= MAX_TARGET_SECS) {
      return Math.round(parsed / 60) * 60;
    }
  } catch {
    // Ignore storage errors
  }
  return DEFAULT_TARGET_SECS;
}

function writeTargetSecs(secs: number): void {
  try {
    window.localStorage.setItem(LS_RACE_TARGET_SECS, String(Math.round(secs)));
  } catch {
    // Ignore storage errors
  }
}

export function RacePaceSimulator({
  activities,
  runSettings,
  raceEvent = null,
  compact = false,
}: RacePaceSimulatorProps) {
  const [targetSecs, setTargetSecs] = useState<number>(readInitialTargetSecs);
  const [strategy, setStrategy] = useState<RaceStrategy>('negative');

  const distanceMeters =
    raceEvent?.distance && raceEvent.distance > 0
      ? raceEvent.distance
      : HALF_MARATHON_METERS;
  const distanceKm = distanceMeters / 1000;

  const estimate = useMemo(
    () => estimateHalfMarathonForm(activities, runSettings, distanceMeters),
    [activities, distanceMeters, runSettings]
  );

  const splits = useMemo(
    () => buildRaceSplits(targetSecs, strategy, distanceMeters, runSettings?.lthr),
    [distanceMeters, runSettings?.lthr, strategy, targetSecs]
  );

  const cadenceProj = useMemo(
    () => computeCadenceStrideProjection(activities, targetSecs, distanceMeters),
    [activities, distanceMeters, targetSecs]
  );

  const avgPaceSecs = targetSecs / distanceKm;
  const isAmbitious =
    estimate.hasEstimate &&
    estimate.lowSecs !== null &&
    targetSecs < estimate.lowSecs - 300;

  const handleSetTarget = (nextSecs: number) => {
    const clamped = Math.max(
      MIN_TARGET_SECS,
      Math.min(MAX_TARGET_SECS, Math.round(nextSecs / 60) * 60)
    );
    setTargetSecs(clamped);
    writeTargetSecs(clamped);
  };

  const confidenceMeta = CONFIDENCE_META[estimate.confidence];

  return (
    <div className={`race-sim ${compact ? 'is-compact' : ''}`}>
      {/* Block 1: Current Form Estimate */}
      <div className="race-sim-estimate-box">
        <div className="race-sim-estimate-head">
          <div>
            <div className="card-kicker" style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
              <Sparkles size={13} aria-hidden="true" />
              Temps atteignable estimé (forme actuelle)
            </div>
            {estimate.hasEstimate && estimate.lowSecs !== null && estimate.highSecs !== null ? (
              <div className="race-sim-estimate-range mono">
                {formatRaceTime(estimate.lowSecs)} – {formatRaceTime(estimate.highSecs)}
              </div>
            ) : (
              <div className="race-sim-estimate-empty">
                En attente de sorties pour estimer ta forme actuelle
              </div>
            )}
          </div>
          <span className={confidenceMeta.badgeClass}>
            {estimate.hasEstimate ? confidenceMeta.label : 'Données insuffisantes'}
          </span>
        </div>

        <p className="race-sim-estimate-note">
          {estimate.hasEstimate
            ? `${estimate.sourceSummary} — à affiner au fil des sorties longues et du Test J-14.`
            : 'Le simulateur d’allures et de passages ci-dessous reste disponible immédiatement.'}
        </p>

        {estimate.hasEstimate && estimate.midSecs !== null && (
          <div className="race-sim-estimate-meta">
            {estimate.weeklyKm4w !== null && (
              <span className="badge mono">
                Vol. 4 sem. : {estimate.weeklyKm4w.toFixed(1).replace('.', ',')} km/sem
              </span>
            )}
            {estimate.avgDecoupling !== null && (
              <span className="badge mono">
                Découplage moy. : {estimate.avgDecoupling.toFixed(1).replace('.', ',')} %
              </span>
            )}
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => handleSetTarget(estimate.midSecs!)}
            >
              Utiliser l&apos;estimation ({formatRaceTime(estimate.midSecs)})
            </button>
          </div>
        )}
      </div>

      {/* Block 2: Target Slider & Splits */}
      <div className="race-sim-controls-box">
        <div className="race-sim-target-row">
          <div>
            <label htmlFor={compact ? 'race-target-compact' : 'race-target-full'} className="field-label">
              Objectif simulé ({distanceKm.toFixed(1).replace('.', ',')} km)
            </label>
            <div className="race-sim-target-readout">
              <span className="race-sim-target-time mono">{formatRaceTime(targetSecs)}</span>
              <span className="race-sim-target-pace mono">
                <Gauge size={14} aria-hidden="true" />
                {formatPaceFromSecs(avgPaceSecs)}
              </span>
            </div>
          </div>

          <div className="segmented" role="group" aria-label="Stratégie d'allure">
            <button
              type="button"
              className={`segmented-btn ${strategy === 'even' ? 'is-active' : ''}`}
              aria-pressed={strategy === 'even'}
              onClick={() => setStrategy('even')}
            >
              Régulier
            </button>
            <button
              type="button"
              className={`segmented-btn ${strategy === 'negative' ? 'is-active' : ''}`}
              aria-pressed={strategy === 'negative'}
              onClick={() => setStrategy('negative')}
            >
              Negative split
            </button>
          </div>
        </div>

        <input
          id={compact ? 'race-target-compact' : 'race-target-full'}
          type="range"
          min={MIN_TARGET_SECS}
          max={MAX_TARGET_SECS}
          step={60}
          value={targetSecs}
          onChange={(e) => handleSetTarget(Number(e.target.value))}
          className="race-sim-slider"
          aria-valuetext={`${formatRaceTime(targetSecs)}, allure moyenne ${formatPaceFromSecs(avgPaceSecs)}`}
        />

        <div className="race-sim-presets-row">
          <span className="mono race-sim-slider-bound">1h35</span>
          <div className="chip-row">
            {PRESET_TARGETS.map((preset) => (
              <button
                key={preset.secs}
                type="button"
                className={`chip ${targetSecs === preset.secs ? 'is-active' : ''}`}
                onClick={() => handleSetTarget(preset.secs)}
              >
                {preset.label}
              </button>
            ))}
          </div>
          <span className="mono race-sim-slider-bound">2h15</span>
        </div>

        {isAmbitious && (
          <div className="notice-banner is-warn" role="status">
            <AlertTriangle size={16} style={{ flexShrink: 0, marginTop: 1 }} aria-hidden="true" />
            <span>
              Objectif ambitieux par rapport à ton estimation actuelle — à revalider au Test J-14 et
              selon la tolérance du tendon d&apos;Achille.
            </span>
          </div>
        )}

        <div className="race-sim-splits-grid" aria-label="Temps de passage prévus">
          {splits.map((split) => (
            <div key={split.id} className="race-sim-split-card">
              <div className="race-sim-split-head">
                <span className="race-sim-split-dist">{split.label}</span>
                <span className="race-sim-split-cumul mono">
                  <Timer size={12} aria-hidden="true" />
                  {formatSplitTime(split.cumulativeSecs)}
                </span>
              </div>
              <div className="race-sim-split-pace mono">
                {formatPaceFromSecs(split.segmentPaceSecs)}
              </div>
              {split.hrHint && (
                <div className="race-sim-split-hr mono">FC cible {split.hrHint}</div>
              )}
            </div>
          ))}
        </div>

        {strategy === 'negative' && splits.length > 1 && (
          <p className="race-sim-strategy-note">
            Départ prudent (+5 s/km sur 0–5 km) pour ménager le tendon d&apos;Achille avant
            d&apos;accélérer progressivement jusqu&apos;à l&apos;arrivée.
          </p>
        )}
      </div>

      {/* Block 3: 30d Cadence & Required Stride Length */}
      <div className="race-sim-cadence-box">
        <div className="race-sim-cadence-head">
          <span className="race-sim-cadence-title">
            <Footprints size={15} aria-hidden="true" />
            Cadence 30j &amp; Foulée requise
          </span>
          <span
            className={`badge ${
              cadenceProj.cadenceStatus === 'in_target'
                ? 'badge-ok'
                : cadenceProj.cadenceStatus === 'below'
                  ? 'badge-warn'
                  : ''
            }`}
          >
            {cadenceProj.isDefaultCadence
              ? 'Estimation 168 spm par défaut'
              : cadenceProj.cadenceStatus === 'in_target'
                ? 'Dans la cible (166–170)'
                : cadenceProj.cadenceStatus === 'below'
                  ? 'Sous la cible (166–170)'
                  : 'Au-dessus de 170 spm'}
          </span>
        </div>

        <div className="race-sim-cadence-grid">
          <div className="race-sim-cadence-stat">
            <span className="race-sim-cadence-label">
              {cadenceProj.isDefaultCadence ? 'Cadence de référence' : 'Cadence moy. 30j'}
            </span>
            <span className="race-sim-cadence-val mono">
              {cadenceProj.effectiveCadence} spm
            </span>
            <span className="race-sim-cadence-sub">
              {cadenceProj.isDefaultCadence
                ? 'Aucune mesure 30j (défaut)'
                : `${cadenceProj.cadenceSamplesCount} sortie${cadenceProj.cadenceSamplesCount > 1 ? 's' : ''} · cible 166–170 spm`}
            </span>
          </div>

          <div className="race-sim-cadence-stat">
            <span className="race-sim-cadence-label">Foulée requise à cette allure</span>
            <span className="race-sim-cadence-val mono">
              {cadenceProj.requiredStrideM.toFixed(2).replace('.', ',')} m
            </span>
            <span className="race-sim-cadence-sub mono">
              {cadenceProj.avgStride30d !== null
                ? `Moy. 30j : ${cadenceProj.avgStride30d.toFixed(2).replace('.', ',')} m (${
                    cadenceProj.strideDeltaCm != null && cadenceProj.strideDeltaCm > 0 ? '+' : ''
                  }${cadenceProj.strideDeltaCm ?? 0} cm)`
                : 'À comparer à ta foulée HRM-Pro'}
            </span>
          </div>
        </div>

        {cadenceProj.cadenceStatus === 'below' && (
          <p className="race-sim-strategy-note" style={{ color: 'var(--status-warn)' }}>
            Ta cadence moyenne 30j est sous 166 spm : augmenter légèrement la fréquence (vers
            166–170 spm) réduit l&apos;allongement de foulée et limite la charge sur le tendon
            d&apos;Achille droit.
          </p>
        )}
      </div>
    </div>
  );
}
