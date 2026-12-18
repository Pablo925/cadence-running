import type {
  CalendarEvent,
  ParsedWorkoutSegment,
  RunSportSettings,
  WorkoutIntensityType,
  WorkoutStep,
} from '../types/training';
import { formatPaceFromSecs } from './formatters';

const DEFAULT_MAX_HR = 192;
const DEFAULT_LTHR = 174;

const HEIGHT_BY_INTENSITY: Record<WorkoutIntensityType, number> = {
  warmup: 35,
  rest: 25,
  cooldown: 32,
  easy: 48,
  tempo: 72,
  threshold: 92,
};

const COLOR_BY_INTENSITY: Record<WorkoutIntensityType, string> = {
  warmup: 'var(--zone-z1)',
  rest: 'var(--zone-z1)',
  cooldown: 'var(--zone-z1)',
  easy: 'var(--zone-z2)',
  tempo: 'var(--zone-z3)',
  threshold: 'var(--zone-z4)',
};

const LABEL_BY_INTENSITY: Record<WorkoutIntensityType, string> = {
  warmup: 'Échauffement',
  rest: 'Récup',
  cooldown: 'Retour au calme',
  easy: 'Endurance Z2',
  tempo: 'Tempo',
  threshold: 'Seuil',
};

function getMidPaceSecs(step: WorkoutStep): number | null {
  if (!step.pace || step.pace.units !== 'secs/km') {
    return null;
  }
  const { start, end } = step.pace;
  if (typeof start === 'number' && typeof end === 'number') {
    return (start + end) / 2;
  }
  if (typeof start === 'number') {
    return start;
  }
  if (typeof end === 'number') {
    return end;
  }
  return null;
}

function getMidHrPctMax(step: WorkoutStep, maxHr: number, lthr: number): number | null {
  if (!step.hr) {
    return null;
  }
  const { start, end, units } = step.hr;
  const mid =
    typeof start === 'number' && typeof end === 'number'
      ? (start + end) / 2
      : typeof start === 'number'
        ? start
        : typeof end === 'number'
          ? end
          : null;

  if (mid === null) {
    return null;
  }
  if (units === '%hr') {
    return mid;
  }
  if (units === '%lthr') {
    const bpm = (mid / 100) * lthr;
    return (bpm / maxHr) * 100;
  }
  return (mid / maxHr) * 100;
}

function classifyIntensity(
  step: WorkoutStep,
  maxHr: number,
  lthr: number
): WorkoutIntensityType {
  if (step.warmup || step.intensity === 'warmup') {
    return 'warmup';
  }
  if (step.cooldown || step.intensity === 'cooldown') {
    return 'cooldown';
  }
  if (step.intensity === 'rest' || step.intensity === 'recovery') {
    return 'rest';
  }

  const paceSecs = getMidPaceSecs(step);
  if (paceSecs !== null) {
    if (paceSecs < 340) {
      return 'threshold';
    }
    if (paceSecs < 370) {
      return 'tempo';
    }
    return 'easy';
  }

  const hrPct = getMidHrPctMax(step, maxHr, lthr);
  if (hrPct !== null) {
    if (hrPct >= 84) {
      return 'threshold';
    }
    if (hrPct >= 78) {
      return 'tempo';
    }
    return 'easy';
  }

  if (step.intensity === 'active') {
    return 'tempo';
  }
  return 'easy';
}

function formatPaceShort(secs: number): string {
  const total = Math.round(secs);
  const mins = Math.floor(total / 60);
  const rem = total % 60;
  return `${mins}:${String(rem).padStart(2, '0')}`;
}

function formatTargetText(step: WorkoutStep, maxHr: number, lthr: number): string {
  if (step.pace) {
    const { start, end, units } = step.pace;
    if (units === 'secs/km') {
      if (typeof start === 'number' && typeof end === 'number') {
        const fast = Math.min(start, end);
        const slow = Math.max(start, end);
        if (fast === slow) {
          return formatPaceFromSecs(fast);
        }
        return `${formatPaceShort(fast)}–${formatPaceShort(slow)} /km`;
      }
      if (typeof start === 'number') {
        return formatPaceFromSecs(start);
      }
      if (typeof end === 'number') {
        return formatPaceFromSecs(end);
      }
    }
  }

  if (step.hr) {
    const { start, end, units } = step.hr;
    const toBpm = (val: number): number => {
      if (units === '%hr') {
        return Math.round((val / 100) * maxHr);
      }
      if (units === '%lthr') {
        return Math.round((val / 100) * lthr);
      }
      return Math.round(val);
    };

    if (typeof start === 'number' && typeof end === 'number') {
      const low = Math.min(toBpm(start), toBpm(end));
      const high = Math.max(toBpm(start), toBpm(end));
      return low === high ? `${low} bpm` : `${low}–${high} bpm`;
    }
    if (typeof start === 'number') {
      return `${toBpm(start)} bpm`;
    }
    if (typeof end === 'number') {
      return `${toBpm(end)} bpm`;
    }
  }

  return '';
}

function estimateStepDuration(step: WorkoutStep): number {
  if (typeof step.duration === 'number' && step.duration > 0) {
    return Math.round(step.duration);
  }
  if (typeof step.distance === 'number' && step.distance > 0) {
    const midPace = getMidPaceSecs(step) ?? 360;
    return Math.max(30, Math.round((step.distance / 1000) * midPace));
  }
  return 180;
}

function estimateStepDistance(step: WorkoutStep, durationSecs: number): number {
  if (typeof step.distance === 'number' && step.distance > 0) {
    return Math.round(step.distance);
  }
  const midPace = getMidPaceSecs(step);
  if (midPace !== null && midPace > 0) {
    return Math.round((durationSecs / midPace) * 1000);
  }
  return 0;
}

export function parseWorkoutSegments(
  event: CalendarEvent,
  runSettings?: RunSportSettings | null
): ParsedWorkoutSegment[] {
  const steps = event.workout_doc?.steps;
  if (!steps || steps.length === 0) {
    return [];
  }

  const maxHr = runSettings?.max_hr || DEFAULT_MAX_HR;
  const lthr = runSettings?.lthr || DEFAULT_LTHR;
  const segments: ParsedWorkoutSegment[] = [];

  const flatten = (list: WorkoutStep[], prefix: string): void => {
    list.forEach((step, idx) => {
      if (step.steps && step.steps.length > 0) {
        const reps = typeof step.reps === 'number' && step.reps > 0 ? step.reps : 1;
        for (let r = 0; r < reps; r += 1) {
          flatten(step.steps, `${prefix}-${idx}-r${r + 1}`);
        }
        return;
      }

      const intensityType = classifyIntensity(step, maxHr, lthr);
      const durationSecs = estimateStepDuration(step);
      const distanceMeters = estimateStepDistance(step, durationSecs);
      const targetText = formatTargetText(step, maxHr, lthr);
      const label =
        step.text && step.text.trim() ? step.text.trim() : LABEL_BY_INTENSITY[intensityType];

      segments.push({
        id: `${String(event.id)}-${prefix}-${idx}`,
        label,
        durationSecs,
        distanceMeters,
        intensityType,
        heightPct: HEIGHT_BY_INTENSITY[intensityType],
        targetText,
        colorVar: COLOR_BY_INTENSITY[intensityType],
      });
    });
  };

  flatten(steps, 's');
  return segments;
}

interface ExerciseMatcher {
  id: string;
  match: (normalizedText: string) => number;
}

function findFirstMatchIndex(text: string, patterns: RegExp[]): number {
  let best = -1;
  for (const pattern of patterns) {
    const match = pattern.exec(text);
    if (match && (best === -1 || match.index < best)) {
      best = match.index;
    }
  }
  return best;
}

function normalizeForMatch(raw: string): string {
  return raw
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

const EXERCISE_MATCHERS: ExerciseMatcher[] = [
  {
    id: 'soleus-iso-bipodal',
    match: (text) => {
      const isoIdx = findFirstMatchIndex(text, [
        /isometri\w*\s+soleaire/,
        /soleaire\s+isometri/,
        /isometrique\s+bipodal/,
      ]);
      if (isoIdx !== -1) {
        return isoIdx;
      }
      if (/soleaire/.test(text) && /isometri/.test(text)) {
        return findFirstMatchIndex(text, [/soleaire/, /isometri/]);
      }
      return -1;
    },
  },
  {
    id: 'soleus-floor-hsr',
    match: (text) => {
      if (/soleaire/.test(text) && /isometri/.test(text) && !/unilateral/.test(text)) {
        return -1;
      }
      return findFirstMatchIndex(text, [/soleaire\s+unilateral/, /soleaire/]);
    },
  },
  {
    id: 'gastroc-step-horizontal',
    match: (text) => {
      const cleaned = text.replace(
        /(?:sans\s+[a-z]+\s+(?:le\s+)?|zero\s+(?:stress|charge)\s+(?:achille\/)?)\bmollet\b/g,
        (m) => ' '.repeat(m.length)
      );
      return findFirstMatchIndex(cleaned, [
        /mollet\s+unilateral/,
        /jambe\s+tendue\s+sur\s+step/,
        /gastroc/,
        /\bmollet\b/,
      ]);
    },
  },
  {
    id: 'short-foot-dome',
    match: (text) => findFirstMatchIndex(text, [/short\s*foot/, /dome\s+plantaire/]),
  },
  {
    id: 'ankle-eversion-band',
    match: (text) =>
      findFirstMatchIndex(text, [/eversion\s+(?:de\s+)?cheville/, /\bfibulaires\b/]),
  },
  {
    id: 'wall-hip-abduction',
    match: (text) =>
      findFirstMatchIndex(text, [
        /abduction\s+(?:de\s+)?hanche/,
        /abduction\s+moyen\s+fessier/,
        /talon\s+(?:droit\s+)?glissant\s+contre\s+un\s+mur/,
        /abduction.*mur/,
      ]),
  },
  {
    id: 'clamshell-band',
    match: (text) => findFirstMatchIndex(text, [/clamshell/, /coquillage/]),
  },
  {
    id: 'monster-walk-band',
    match: (text) => findFirstMatchIndex(text, [/monster\s*walk/, /marche\s+(?:laterale\s+)?elastique/]),
  },
  {
    id: 'single-leg-glute-bridge',
    match: (text) =>
      findFirstMatchIndex(text, [/pont\s+fessier/, /glute\s*bridge/, /hip\s*thrust\s*unilateral/]),
  },
  {
    id: 'single-leg-rdl',
    match: (text) =>
      findFirstMatchIndex(text, [/souleve\s+de\s+terre\s+unilateral/, /single[- ]leg\s*rdl/, /\brdl\b/]),
  },
  {
    id: 'hamstring-walkout',
    match: (text) =>
      findFirstMatchIndex(text, [/hamstring\s*walkout/, /walkout\s+ischio/, /marche\s+ischio/]),
  },
  {
    id: 'split-squat-hip-hinge',
    match: (text) =>
      findFirstMatchIndex(text, [/split\s*squat/, /fente\s+statique/, /\bfente\b/]),
  },
  {
    id: 'step-down-eccentric',
    match: (text) =>
      findFirstMatchIndex(text, [/step[- ]down/, /descente\s+excentrique\s+step/]),
  },
  {
    id: 'side-plank',
    match: (text) => findFirstMatchIndex(text, [/gainage\s+lateral/, /planche\s+laterale/, /side\s*plank/]),
  },
  {
    id: 'dead-bug',
    match: (text) => findFirstMatchIndex(text, [/dead\s*bug/, /insecte\s+mort/]),
  },
];

export function matchStrengthExercises(event: CalendarEvent): string[] {
  const combined = `${event.name ?? ''}\n${event.description ?? ''}`;
  const normalized = normalizeForMatch(combined);
  if (!normalized.trim()) {
    return [];
  }

  const hits: Array<{ id: string; index: number }> = [];
  for (const matcher of EXERCISE_MATCHERS) {
    const idx = matcher.match(normalized);
    if (idx !== -1) {
      hits.push({ id: matcher.id, index: idx });
    }
  }

  hits.sort((a, b) => a.index - b.index);
  return hits.map((h) => h.id);
}

export function extractObjectiveLine(description?: string | null): string {
  if (!description || !description.trim()) {
    return '';
  }

  const lines = description
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  const objectiveLine = lines.find((line) => /^objectif\s*:/i.test(line));
  if (objectiveLine) {
    return objectiveLine.replace(/^objectif\s*:\s*/i, '').trim();
  }

  for (const line of lines) {
    if (/^(warmup|main\s*set|cooldown|-|\*)/i.test(line)) {
      continue;
    }
    if (/^protocole\b/i.test(line) && line.endsWith(':')) {
      continue;
    }
    const clean = line.replace(/^regle\s*:\s*/i, '').trim();
    if (clean.length > 0) {
      return clean;
    }
  }

  return lines[0] ?? '';
}

export function estimateEventDistanceMeters(event: CalendarEvent): number {
  if (typeof event.distance === 'number' && event.distance > 0) {
    return event.distance;
  }
  const docDist = event.workout_doc?.distance;
  if (typeof docDist === 'number' && docDist > 0) {
    return docDist;
  }
  if (event.category === 'RACE_A' && /semi/i.test(event.name ?? '')) {
    return 21097;
  }
  const kmMatch = (event.name ?? '').match(/(\d+(?:[.,]\d+)?)\s*km\b/i);
  if (kmMatch) {
    const parsedKm = Number(kmMatch[1].replace(',', '.'));
    if (!Number.isNaN(parsedKm) && parsedKm > 0) {
      return Math.round(parsedKm * 1000);
    }
  }
  if (
    (!event.type || event.type === 'Run' || event.type === 'TrailRun' || event.type === 'VirtualRun') &&
    typeof event.moving_time === 'number' &&
    event.moving_time > 0
  ) {
    return Math.round((event.moving_time / 390) * 1000);
  }
  return 0;
}
