import type { Activity, CalendarEvent } from '../types/training';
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

function normalizeText(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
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

  // Check long runs BEFORE quality keywords so "Sortie Longue Progressif Doux Sous-Seuil" stays 'long'
  if (
    nameNorm.includes('sortie longue') ||
    nameNorm.includes('sortie moyenne') ||
    nameNorm.includes('sortie douce') ||
    nameNorm.includes('long run') ||
    distMeters >= 10000
  ) {
    return 'long';
  }

  if (
    nameNorm.includes('tempo') ||
    nameNorm.includes('seuil') ||
    nameNorm.includes('fractionn') ||
    nameNorm.includes('vma') ||
    nameNorm.includes('cote') ||
    nameNorm.includes('allure semi') ||
    nameNorm.includes('test allure') ||
    nameNorm.includes('specifique') ||
    nameNorm.includes('fartlek') ||
    /\b[2-9]x\d/.test(nameNorm)
  ) {
    return 'quality';
  }

  return 'easy';
}

export function classifyActivity(activity: Activity): SessionKind {
  if (isStrengthActivity(activity)) {
    return 'strength';
  }
  if (isRunType(activity.type)) {
    const nameNorm = normalizeText(activity.name);
    if (nameNorm.includes('sortie longue') || (activity.distance ?? 0) >= 10000) {
      return 'long';
    }
    if (
      nameNorm.includes('tempo') ||
      nameNorm.includes('seuil') ||
      nameNorm.includes('fractionn') ||
      nameNorm.includes('vma') ||
      nameNorm.includes('test')
    ) {
      return 'quality';
    }
    return 'easy';
  }
  return 'holiday';
}

export function cleanEventDisplayName(event: CalendarEvent): string {
  if (isStrengthNoteEvent(event)) {
    return event.name.replace(/^\[RENFO FAIT\]\s*/i, '').trim() || 'Renforcement';
  }
  return event.name;
}
