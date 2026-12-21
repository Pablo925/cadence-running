import type { Activity, RunSportSettings } from '../types/training';
import { formatCadence, formatPaceFromSecs } from './formatters';

export const HALF_MARATHON_METERS = 21097.5;
const RUN_TYPES = new Set(['Run', 'TrailRun', 'VirtualRun']);
const RIEGEL_EXPONENT = 1.06;

export type RaceStrategy = 'even' | 'negative';
export type EstimateConfidence = 'low' | 'medium' | 'high';
export type CadenceStatus = 'below' | 'in_target' | 'above' | 'unknown';

export interface HalfMarathonEstimate {
  hasEstimate: boolean;
  lowSecs: number | null;
  midSecs: number | null;
  highSecs: number | null;
  confidence: EstimateConfidence;
  sourceSummary: string;
  lt2PaceSecs: number | null;
  recentRunsCount: number;
  sustainedRunsCount: number;
  weeklyKm4w: number | null;
  avgDecoupling: number | null;
}

export interface RaceSplit {
  id: string;
  label: string;
  distanceMeters: number;
  segmentMeters: number;
  segmentPaceSecs: number;
  segmentTimeSecs: number;
  cumulativeSecs: number;
  hrHint: string | null;
}

export interface CadenceStrideProjection {
  avgCadence30d: number | null;
  cadenceSamplesCount: number;
  effectiveCadence: number;
  isDefaultCadence: boolean;
  cadenceStatus: CadenceStatus;
  avgStride30d: number | null;
  requiredStrideM: number;
  strideDeltaCm: number | null;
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

function roundTo30Secs(secs: number): number {
  return Math.round(secs / 30) * 30;
}

export function formatRaceTime(totalSecs: number): string {
  if (!Number.isFinite(totalSecs) || totalSecs <= 0) return '—';
  const rounded = Math.round(totalSecs);
  const hours = Math.floor(rounded / 3600);
  const mins = Math.floor((rounded % 3600) / 60);
  const secs = rounded % 60;
  if (secs === 0) {
    return `${hours}h${String(mins).padStart(2, '0')}`;
  }
  return `${hours}h${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function formatSplitTime(totalSecs: number): string {
  if (!Number.isFinite(totalSecs) || totalSecs <= 0) return '—';
  const rounded = Math.round(totalSecs);
  const hours = Math.floor(rounded / 3600);
  const mins = Math.floor((rounded % 3600) / 60);
  const secs = rounded % 60;
  if (hours > 0) {
    return `${hours}h${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export function estimateHalfMarathonForm(
  activities: Activity[],
  runSettings: RunSportSettings | null,
  distanceMeters = HALF_MARATHON_METERS
): HalfMarathonEstimate {
  const safeDistance = distanceMeters > 0 ? distanceMeters : HALF_MARATHON_METERS;
  const distanceKm = safeDistance / 1000;

  const runs = activities
    .filter((a) => RUN_TYPES.has(a.type) && (a.distance ?? 0) > 0 && (a.moving_time ?? a.elapsed_time ?? 0) > 0)
    .slice()
    .sort((a, b) => a.start_date_local.localeCompare(b.start_date_local));

  const latestDate =
    runs.length > 0 ? runs[runs.length - 1].start_date_local.slice(0, 10) : null;
  const cutoff90 = latestDate ? shiftIsoDays(latestDate, -89) : null;
  const cutoff28 = latestDate ? shiftIsoDays(latestDate, -27) : null;

  const recentRuns90 = cutoff90
    ? runs.filter((a) => a.start_date_local.slice(0, 10) >= cutoff90)
    : [];
  const runs28 = cutoff28
    ? runs.filter((a) => a.start_date_local.slice(0, 10) >= cutoff28)
    : [];

  const totalMeters28 = runs28.reduce((sum, a) => sum + (a.distance ?? 0), 0);
  const weeklyKm4w = runs28.length > 0 ? totalMeters28 / 1000 / 4 : null;

  const decouplingVals = recentRuns90
    .map((a) => a.decoupling)
    .filter((v): v is number => v != null && Number.isFinite(v) && v >= -10 && v <= 40);
  const avgDecoupling =
    decouplingVals.length > 0
      ? decouplingVals.reduce((sum, v) => sum + v, 0) / decouplingVals.length
      : null;

  const lthr = runSettings?.lthr && runSettings.lthr > 100 ? runSettings.lthr : null;

  // 1. LT2-based estimate
  const rawThresholdPace = runSettings?.threshold_pace ?? null;
  const lt2PaceSecs =
    rawThresholdPace != null && rawThresholdPace > 0.8 && rawThresholdPace <= 8.5
      ? 1000 / rawThresholdPace
      : null;

  let lt2EstimateSecs: number | null = null;
  if (lt2PaceSecs !== null) {
    let enduranceFactor = 1.015;
    if (weeklyKm4w !== null) {
      if (weeklyKm4w >= 35) enduranceFactor -= 0.015;
      else if (weeklyKm4w < 25) enduranceFactor += 0.02;
    }
    if (avgDecoupling !== null) {
      if (avgDecoupling > 6) enduranceFactor += 0.015;
      else if (avgDecoupling <= 4) enduranceFactor -= 0.01;
    }
    enduranceFactor = Math.max(0.985, Math.min(1.05, enduranceFactor));
    lt2EstimateSecs = lt2PaceSecs * distanceKm * enduranceFactor;
  }

  // 2. Riegel projections from recent >= 5 km runs
  const eligibleRiegel = recentRuns90.filter((a) => {
    const dist = a.distance ?? 0;
    const secs = a.moving_time ?? a.elapsed_time ?? 0;
    if (dist < 5000 || secs <= 0) return false;
    const speed = dist / secs;
    return speed > 1.2 && speed <= 7.5;
  });

  const sustainedRuns = eligibleRiegel.filter((a) => {
    if (!lthr || a.average_heartrate == null) return false;
    return a.average_heartrate >= lthr * 0.82;
  });

  const riegelPool = sustainedRuns.length > 0 ? sustainedRuns : eligibleRiegel;
  const projections = riegelPool
    .map((a) => {
      const dist = a.distance ?? 0;
      const secs = a.moving_time ?? a.elapsed_time ?? 0;
      return secs * Math.pow(safeDistance / dist, RIEGEL_EXPONENT);
    })
    .filter((v) => Number.isFinite(v) && v >= 3600 && v <= 14400)
    .sort((a, b) => a - b);

  let riegelEstimateSecs: number | null = null;
  if (projections.length >= 2) {
    riegelEstimateSecs = (projections[0] + projections[1]) / 2;
  } else if (projections.length === 1) {
    riegelEstimateSecs = projections[0];
  }

  if (lt2EstimateSecs === null && riegelEstimateSecs === null) {
    return {
      hasEstimate: false,
      lowSecs: null,
      midSecs: null,
      highSecs: null,
      confidence: 'low',
      sourceSummary: 'En attente de sorties récentes (>= 5 km) ou d’un seuil calibré.',
      lt2PaceSecs: null,
      recentRunsCount: recentRuns90.length,
      sustainedRunsCount: sustainedRuns.length,
      weeklyKm4w,
      avgDecoupling,
    };
  }

  let midRaw: number;
  let halfSpread: number;
  const sources: string[] = [];

  if (lt2EstimateSecs !== null && riegelEstimateSecs !== null) {
    const weightLt2 = sustainedRuns.length >= 2 ? 0.5 : 0.65;
    midRaw = lt2EstimateSecs * weightLt2 + riegelEstimateSecs * (1 - weightLt2);
    const gap = Math.abs(lt2EstimateSecs - riegelEstimateSecs);
    halfSpread = Math.max(90, Math.min(210, gap * 0.45 + 60));
    sources.push(`Seuil LT2 ${formatPaceFromSecs(lt2PaceSecs)}`);
    sources.push(
      sustainedRuns.length > 0
        ? `${sustainedRuns.length} sortie${sustainedRuns.length > 1 ? 's' : ''} soutenue${sustainedRuns.length > 1 ? 's' : ''} (>= 5 km)`
        : `${eligibleRiegel.length} sortie${eligibleRiegel.length > 1 ? 's' : ''} récente${eligibleRiegel.length > 1 ? 's' : ''} (90 j)`
    );
  } else if (lt2EstimateSecs !== null) {
    midRaw = lt2EstimateSecs;
    halfSpread = 150;
    sources.push(`Seuil LT2 ${formatPaceFromSecs(lt2PaceSecs)}`);
  } else {
    midRaw = riegelEstimateSecs!;
    halfSpread = 180;
    sources.push(`${eligibleRiegel.length} sortie${eligibleRiegel.length > 1 ? 's' : ''} >= 5 km (projection Riegel)`);
  }

  const lowSecs = roundTo30Secs(Math.max(3600, midRaw - halfSpread));
  const highSecs = roundTo30Secs(Math.min(14400, midRaw + halfSpread));
  const midSecs = roundTo30Secs((lowSecs + highSecs) / 2);

  let confidence: EstimateConfidence = 'low';
  if (lt2EstimateSecs !== null && sustainedRuns.length >= 2 && recentRuns90.length >= 8) {
    confidence = 'high';
  } else if (
    (lt2EstimateSecs !== null && recentRuns90.length >= 3) ||
    projections.length >= 2
  ) {
    confidence = 'medium';
  }

  return {
    hasEstimate: true,
    lowSecs,
    midSecs,
    highSecs,
    confidence,
    sourceSummary: `Basé sur ${sources.join(' + ')}`,
    lt2PaceSecs,
    recentRunsCount: recentRuns90.length,
    sustainedRunsCount: sustainedRuns.length,
    weeklyKm4w,
    avgDecoupling,
  };
}

export function buildRaceSplits(
  targetSecs: number,
  strategy: RaceStrategy,
  distanceMeters = HALF_MARATHON_METERS,
  lthr?: number | null
): RaceSplit[] {
  const safeTarget = Math.max(3600, Math.round(targetSecs));
  const safeDistance = distanceMeters > 0 ? distanceMeters : HALF_MARATHON_METERS;
  const avgPaceSecs = safeTarget / (safeDistance / 1000);
  const validLthr = lthr != null && lthr > 100 ? lthr : null;

  const checkpoints: Array<{ id: string; label: string; meters: number; deltaPace: number; hrHint: string | null }> =
    safeDistance > 16000
      ? [
          {
            id: '5k',
            label: '5 km',
            meters: 5000,
            deltaPace: strategy === 'negative' ? 5 : 0,
            hrHint: validLthr ? `≤ ${Math.round(validLthr * 0.9)} bpm` : null,
          },
          {
            id: '10k',
            label: '10 km',
            meters: 10000,
            deltaPace: strategy === 'negative' ? 1 : 0,
            hrHint: validLthr ? `${Math.round(validLthr * 0.9)}–${Math.round(validLthr * 0.93)} bpm` : null,
          },
          {
            id: '15k',
            label: '15 km',
            meters: 15000,
            deltaPace: strategy === 'negative' ? -2 : 0,
            hrHint: validLthr ? `${Math.round(validLthr * 0.92)}–${Math.round(validLthr * 0.95)} bpm` : null,
          },
          {
            id: 'finish',
            label: `${(safeDistance / 1000).toFixed(1).replace('.', ',')} km`,
            meters: safeDistance,
            deltaPace: 0, // computed exactly to match targetSecs
            hrHint: validLthr ? `${Math.round(validLthr * 0.94)}–${Math.round(validLthr * 0.97)} bpm` : null,
          },
        ]
      : [
          {
            id: 'finish',
            label: `${(safeDistance / 1000).toFixed(1).replace('.', ',')} km`,
            meters: safeDistance,
            deltaPace: 0,
            hrHint: validLthr ? `≤ ${Math.round(validLthr * 0.95)} bpm` : null,
          },
        ];

  const splits: RaceSplit[] = [];
  let prevMeters = 0;
  let cumulativeSecs = 0;

  checkpoints.forEach((cp, idx) => {
    const isLast = idx === checkpoints.length - 1;
    const segmentMeters = Math.max(1, cp.meters - prevMeters);
    const segmentKm = segmentMeters / 1000;

    let segmentTimeSecs: number;
    let segmentPaceSecs: number;

    if (isLast) {
      segmentTimeSecs = Math.max(1, safeTarget - cumulativeSecs);
      segmentPaceSecs = segmentTimeSecs / segmentKm;
    } else {
      segmentPaceSecs = Math.max(180, avgPaceSecs + cp.deltaPace);
      segmentTimeSecs = Math.round(segmentPaceSecs * segmentKm);
    }

    cumulativeSecs += segmentTimeSecs;
    prevMeters = cp.meters;

    splits.push({
      id: cp.id,
      label: cp.label,
      distanceMeters: cp.meters,
      segmentMeters,
      segmentPaceSecs,
      segmentTimeSecs,
      cumulativeSecs: isLast ? safeTarget : cumulativeSecs,
      hrHint: cp.hrHint,
    });
  });

  return splits;
}

export function computeCadenceStrideProjection(
  activities: Activity[],
  targetSecs: number,
  distanceMeters = HALF_MARATHON_METERS
): CadenceStrideProjection {
  const safeTarget = Math.max(1, targetSecs);
  const safeDistance = distanceMeters > 0 ? distanceMeters : HALF_MARATHON_METERS;
  const targetSpeedMs = safeDistance / safeTarget;

  const runs = activities
    .filter((a) => RUN_TYPES.has(a.type))
    .slice()
    .sort((a, b) => a.start_date_local.localeCompare(b.start_date_local));

  const latestDate =
    runs.length > 0 ? runs[runs.length - 1].start_date_local.slice(0, 10) : null;
  const cutoff30 = latestDate ? shiftIsoDays(latestDate, -29) : null;

  const runs30 = cutoff30
    ? runs.filter((a) => a.start_date_local.slice(0, 10) >= cutoff30)
    : [];

  const cadences: number[] = [];
  const strides: number[] = [];

  for (const act of runs30) {
    const spm = formatCadence(act.average_cadence);
    if (spm !== null && spm >= 120 && spm <= 230) {
      cadences.push(spm);
    }
    if (act.average_stride != null && Number.isFinite(act.average_stride) && act.average_stride > 0.4 && act.average_stride < 2.5) {
      strides.push(act.average_stride);
    } else if (
      spm !== null &&
      spm >= 120 &&
      act.average_speed != null &&
      act.average_speed > 0.8 &&
      act.average_speed <= 8.5
    ) {
      strides.push(act.average_speed / (spm / 60));
    }
  }

  const avgCadence30d =
    cadences.length > 0
      ? Math.round(cadences.reduce((sum, v) => sum + v, 0) / cadences.length)
      : null;

  const avgStride30d =
    strides.length > 0
      ? strides.reduce((sum, v) => sum + v, 0) / strides.length
      : null;

  const isDefaultCadence = avgCadence30d === null;
  const effectiveCadence = avgCadence30d ?? 168;
  const requiredStrideM = targetSpeedMs / (effectiveCadence / 60);
  const strideDeltaCm =
    avgStride30d !== null ? Math.round((requiredStrideM - avgStride30d) * 100) : null;

  let cadenceStatus: CadenceStatus = 'unknown';
  if (avgCadence30d !== null) {
    if (avgCadence30d < 166) cadenceStatus = 'below';
    else if (avgCadence30d <= 170) cadenceStatus = 'in_target';
    else cadenceStatus = 'above';
  }

  return {
    avgCadence30d,
    cadenceSamplesCount: cadences.length,
    effectiveCadence,
    isDefaultCadence,
    cadenceStatus,
    avgStride30d,
    requiredStrideM,
    strideDeltaCm,
  };
}
