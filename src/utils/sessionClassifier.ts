import type { Activity, CalendarEvent, WorkoutStep } from '../types/training';
import {
  isRunType,
  isStrengthActivity,
  isStrengthEvent,
  isStrengthNoteEvent,
} from './sessionMatching';
import { estimateEventDistanceMeters } from './workoutParser';

export type SessionKind =
  | 'easy'
  | 'quality'
  | 'long'
  | 'strength'
  | 'race'
  | 'holiday'
  | 'note';

export interface SessionKindMeta {
  kind: SessionKind;
  label: string;
  shortLabel: string;
  colorVar: string;
  softVar: string;
}

export const SESSION_KIND_META: Record<SessionKind, SessionKindMeta> = {
  easy: {
    kind: 'easy',
    label: 'Footing Z2',
    shortLabel: 'Footing',
    colorVar: 'var(--session-easy)',
    softVar: 'var(--session-easy-soft)',
  },
  quality: {
    kind: 'quality',
    label: 'Tempo / Seuil',
    shortLabel: 'Tempo · Seuil',
    colorVar: 'var(--session-quality)',
    softVar: 'var(--session-quality-soft)',
  },
  long: {
    kind: 'long',
    label: 'Sortie longue',
    shortLabel: 'Sortie longue',
    colorVar: 'var(--session-long)',
    softVar: 'var(--session-long-soft)',
  },
  strength: {
    kind: 'strength',
    label: 'Renforcement',
    shortLabel: 'Renfo',
    colorVar: 'var(--session-strength)',
    softVar: 'var(--session-strength-soft)',
  },
  race: {
    kind: 'race',
    label: 'Course',
    shortLabel: 'Course',
    colorVar: 'var(--session-race)',
    softVar: 'var(--session-race-soft)',
  },
  holiday: {
    kind: 'holiday',
    label: 'Repère / Ski',
    shortLabel: 'Ski',
    colorVar: 'var(--session-holiday)',
    softVar: 'var(--session-holiday-soft)',
  },
  note: {
    kind: 'note',
    label: 'Note coach',
    shortLabel: 'Note',
    colorVar: 'var(--session-note)',
    softVar: 'var(--session-note-soft)',
  },
};

export const TRAINING_LEGEND_KINDS: SessionKind[] = [
  'easy',
  'quality',
  'long',
  'strength',
  'race',
];

const LONG_RUN_FALLBACK_METERS = 11000;
const LONG_RUN_FALLBACK_SECS = 4200;
const LONG_RUN_DOMINANT_METERS = 13000;
const LONG_RUN_DOMINANT_SECS = 4800;
const LONG_RUN_EMBEDDED_ACTIVE_MAX_RATIO = 0.35;

function normalizeText(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

function isExplicitLongRunTitle(nameNorm: string): boolean {
  return (
    nameNorm.includes('sortie longue') ||
    nameNorm.includes('sortie moyenne') ||
    nameNorm.includes('sortie douce') ||
    nameNorm.includes('sortie endurance') ||
    nameNorm.includes('sortie aerobie') ||
    nameNorm.includes('sortie test') ||
    /\bsortie\s+spe(?:cifique)?\b/.test(nameNorm) ||
    nameNorm.includes('sortie progressi') ||
    nameNorm.includes('sortie allure') ||
    nameNorm.includes('sortie bloc') ||
    nameNorm.includes('sortie dominicale') ||
    nameNorm.includes('sortie week-end') ||
    nameNorm.includes('sortie weekend') ||
    nameNorm.includes('sortie prepa') ||
    /\bsortie\b.*\bdont\b/.test(nameNorm) ||
    nameNorm.includes('long run') ||
    nameNorm.includes('long progression') ||
    nameNorm.includes('long slow distance') ||
    /\bsl\b/.test(nameNorm) ||
    /\blsd\b/.test(nameNorm)
  );
}

function isQualityRunTitle(nameNorm: string): boolean {
  return (
    nameNorm.includes('tempo') ||
    nameNorm.includes('seuil') ||
    nameNorm.includes('threshold') ||
    nameNorm.includes('fractionn') ||
    nameNorm.includes('interval') ||
    nameNorm.includes('vma') ||
    nameNorm.includes('vo2') ||
    /\bcotes?\b/.test(nameNorm) ||
    /\bhills?\b/.test(nameNorm) ||
    nameNorm.includes('allure semi') ||
    nameNorm.includes('allure marathon') ||
    nameNorm.includes('allure 10') ||
    nameNorm.includes('allure 5') ||
    nameNorm.includes('allure course') ||
    nameNorm.includes('allure spe') ||
    /\bas(?:5|10|21|42)\b/.test(nameNorm) ||
    nameNorm.includes('race pace') ||
    nameNorm.includes('test allure') ||
    nameNorm.includes('test vma') ||
    nameNorm.includes('test chrono') ||
    nameNorm.includes('specifique') ||
    nameNorm.includes('specific') ||
    nameNorm.includes('fartlek') ||
    nameNorm.includes('progressif') ||
    nameNorm.includes('progression') ||
    nameNorm.includes('pyramide') ||
    nameNorm.includes('pyramid') ||
    nameNorm.includes('neuromusculaire') ||
    nameNorm.includes('vitesse') ||
    nameNorm.includes('speed') ||
    nameNorm.includes('lactate') ||
    /\b(piste|track)\b/.test(nameNorm) ||
    /\b\d+\s*x\s*\d/.test(nameNorm)
  );
}

function isExplicitEasyRunTitle(nameNorm: string): boolean {
  return (
    nameNorm.includes('footing') ||
    nameNorm.includes('recup') ||
    nameNorm.includes('recovery') ||
    nameNorm.includes('deblocage') ||
    /\beasy\b/.test(nameNorm) ||
    nameNorm.includes('endurance z2') ||
    nameNorm.includes('endurance fondamentale')
  );
}

function sumActiveStepVolume(steps: WorkoutStep[]): {
  durationSecs: number;
  distanceMeters: number;
} {
  let durationSecs = 0;
  let distanceMeters = 0;
  for (const step of steps) {
    if (
      step.warmup ||
      step.cooldown ||
      step.intensity === 'warmup' ||
      step.intensity === 'cooldown' ||
      step.intensity === 'rest' ||
      step.intensity === 'recovery'
    ) {
      continue;
    }
    if (Array.isArray(step.steps) && step.steps.length > 0) {
      const sub = sumActiveStepVolume(step.steps);
      const reps = step.reps ?? 1;
      durationSecs += sub.durationSecs * reps;
      distanceMeters += sub.distanceMeters * reps;
    } else {
      durationSecs += step.duration ?? 0;
      distanceMeters += step.distance ?? 0;
    }
  }
  return { durationSecs, distanceMeters };
}

function hasRepeatedActiveBlock(steps: WorkoutStep[]): boolean {
  for (const step of steps) {
    if (!Array.isArray(step.steps) || step.steps.length === 0) continue;
    const reps = step.reps ?? 1;
    if (reps >= 2) {
      const inner = sumActiveStepVolume(step.steps);
      if (inner.durationSecs * reps >= 360 || inner.distanceMeters * reps >= 1500) {
        return true;
      }
    }
    if (hasRepeatedActiveBlock(step.steps)) {
      return true;
    }
  }
  return false;
}

function hasStructuredQualityWorkout(event: CalendarEvent): boolean {
  const steps = event.workout_doc?.steps;
  if (Array.isArray(steps) && hasRepeatedActiveBlock(steps)) {
    return true;
  }
  return event.icu_intensity != null && event.icu_intensity >= 82;
}

function hasEmbeddedBlockTitle(nameNorm: string): boolean {
  return (
    /\bdont\b/.test(nameNorm) ||
    /\bavec\s+(?:\d+\s*(?:min|m|km)|bloc|finish|final)/.test(nameNorm) ||
    /\bw\/\s*\d/.test(nameNorm)
  );
}

function isLongRunWithEmbeddedQuality(
  event: CalendarEvent,
  nameNorm: string,
  distMeters: number,
  durationSecs: number,
  isExplicitEasy: boolean
): boolean {
  if (distMeters >= LONG_RUN_DOMINANT_METERS || durationSecs >= LONG_RUN_DOMINANT_SECS) {
    return true;
  }
  if (isExplicitEasy) {
    return false;
  }
  if (distMeters < LONG_RUN_FALLBACK_METERS && durationSecs < LONG_RUN_FALLBACK_SECS) {
    return false;
  }
  const steps = event.workout_doc?.steps;
  if (Array.isArray(steps) && steps.length > 0) {
    if (hasRepeatedActiveBlock(steps)) {
      return false;
    }
    if (durationSecs > 0) {
      const active = sumActiveStepVolume(steps);
      if (
        active.durationSecs > 0 &&
        active.durationSecs / durationSecs <= LONG_RUN_EMBEDDED_ACTIVE_MAX_RATIO
      ) {
        return true;
      }
    }
  }
  return hasEmbeddedBlockTitle(nameNorm);
}

export function classifyCalendarEvent(event: CalendarEvent): SessionKind {
  if (event.category === 'RACE_A' || event.category === 'RACE_B') {
    return 'race';
  }
  if (event.category === 'HOLIDAY') {
    return 'holiday';
  }
  if (event.category === 'NOTE') {
    return isStrengthNoteEvent(event) ? 'strength' : 'note';
  }
  if (isStrengthEvent(event)) {
    return 'strength';
  }

  const nameNorm = normalizeText(event.name);
  const distMeters = estimateEventDistanceMeters(event);
  const durationSecs = event.moving_time ?? event.workout_doc?.duration ?? 0;
  const isExplicitEasy = isExplicitEasyRunTitle(nameNorm);

  // Check long runs BEFORE quality keywords so "Sortie Longue Progressif Doux Sous-Seuil" stays 'long'
  if (isExplicitLongRunTitle(nameNorm)) {
    return 'long';
  }

  if (
    isLongRunWithEmbeddedQuality(
      event,
      nameNorm,
      distMeters,
      durationSecs,
      isExplicitEasy
    )
  ) {
    return 'long';
  }

  // Quality keywords take priority over distance so Tempo/Seuil >= 10 km stays 'quality'
  if (isQualityRunTitle(nameNorm)) {
    return 'quality';
  }

  if (!isExplicitEasy && hasStructuredQualityWorkout(event)) {
    return 'quality';
  }

  if (
    !isExplicitEasy &&
    (distMeters >= LONG_RUN_FALLBACK_METERS || durationSecs >= LONG_RUN_FALLBACK_SECS)
  ) {
    return 'long';
  }

  return 'easy';
}

export function classifyActivity(activity: Activity): SessionKind {
  if (isStrengthActivity(activity)) {
    return 'strength';
  }
  if (isRunType(activity.type)) {
    const nameNorm = normalizeText(activity.name);
    const distMeters = activity.distance ?? 0;
    const durationSecs = activity.moving_time ?? 0;
    const isExplicitEasy = isExplicitEasyRunTitle(nameNorm);

    if (isExplicitLongRunTitle(nameNorm)) {
      return 'long';
    }
    if (distMeters >= LONG_RUN_DOMINANT_METERS || durationSecs >= LONG_RUN_DOMINANT_SECS) {
      return 'long';
    }
    if (
      !isExplicitEasy &&
      (distMeters >= LONG_RUN_FALLBACK_METERS || durationSecs >= LONG_RUN_FALLBACK_SECS) &&
      hasEmbeddedBlockTitle(nameNorm)
    ) {
      return 'long';
    }
    if (isQualityRunTitle(nameNorm)) {
      return 'quality';
    }
    if (
      !isExplicitEasy &&
      (distMeters >= LONG_RUN_FALLBACK_METERS || durationSecs >= LONG_RUN_FALLBACK_SECS)
    ) {
      return 'long';
    }
    return 'easy';
  }
  return 'holiday';
}

export function cleanEventDisplayName(event: CalendarEvent): string {
  let raw = event.name ?? '';
  if (isStrengthEvent(event) || isStrengthNoteEvent(event)) {
    raw = raw.replace(/^\[RENFO FAIT\]\s*/i, '');
    raw = raw.replace(/^Renfo\s+Maison\s+/i, '');
  }
  // Remove trailing redundant metric parentheses like "(11.2 km)", "(22 min)", "(1h15)"
  raw = raw.replace(/\s*\(\s*\d+(?:[.,]\d+)?\s*(?:km|min|m|h(?:\s*\d+)?)\s*\)\s*$/i, '');
  // Normalize tight middot spacing (e.g. "S2-3·Sortie" -> "S2-3 · Sortie")
  raw = raw.replace(/\s*·\s*/g, ' · ').replace(/\s{2,}/g, ' ').trim();
  if (!raw) {
    return isStrengthNoteEvent(event) ? 'Renforcement' : event.name;
  }
  return raw;
}

export function cleanCoachNoteTitle(title: string): string {
  return (
    title
      .replace(/^\[COACH\]\s*/i, '')
      .replace(/^(?:Bilan|Note)\s+Coach\s*[—–\-:]\s*/i, '')
      .replace(/\s*·\s*/g, ' · ')
      .trim() || title
  );
}

export function compactGuidedKicker(title: string): string {
  const cleaned = title
    .replace(/^\[RENFO FAIT\]\s*/i, '')
    .replace(/^Renfo\s+Maison\s+/i, '')
    .replace(/\s*\(\s*\d+(?:[.,]\d+)?\s*(?:min|h(?:\s*\d+)?)\s*\)\s*$/i, '')
    .trim();
  const shortPart = cleaned.split(/\s*[—–]\s*/)[0]?.trim() || cleaned;
  if (shortPart.length <= 24) {
    return `${shortPart} · Renfo guidé`;
  }
  return 'Renfo guidé';
}
