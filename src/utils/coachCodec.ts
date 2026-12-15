import type { CoachCheckinMeta, MorningStiffness } from '../types/training';

const CADENCE_TAG_REGEX = /\[CADENCE\b([^\]]*)\]/gi;

function parsePainValue(raw?: string): number | null {
  if (!raw || raw === '-' || raw.toLowerCase() === 'null') {
    return null;
  }
  const parsed = Number(raw.replace(',', '.'));
  if (!Number.isFinite(parsed)) {
    return null;
  }
  return Math.max(0, Math.min(10, Math.round(parsed * 10) / 10));
}

function parseStiffnessValue(raw?: string): MorningStiffness | null {
  if (!raw) {
    return null;
  }
  const normalized = raw
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

  if (normalized === 'ok' || normalized === 'ras' || normalized === 'aucune') {
    return 'ok';
  }
  if (normalized === 'mild' || normalized === 'leger' || normalized === 'legere' || normalized === 'modere') {
    return 'mild';
  }
  if (normalized === 'stiff' || normalized === 'raide' || normalized === 'fort' || normalized === 'forte') {
    return 'stiff';
  }
  return null;
}

export function parseCoachComments(comments?: string | null): CoachCheckinMeta {
  if (!comments || !comments.trim()) {
    return {
      achillesPain: null,
      itbPain: null,
      morningStiffness: null,
      freeNotes: '',
    };
  }

  let achillesPain: number | null = null;
  let itbPain: number | null = null;
  let morningStiffness: MorningStiffness | null = null;

  const matches = [...comments.matchAll(CADENCE_TAG_REGEX)];
  for (const match of matches) {
    const inner = match[1] ?? '';
    const tokens = inner.trim().split(/\s+/).filter(Boolean);
    for (const token of tokens) {
      const eqIdx = token.indexOf('=');
      if (eqIdx === -1) {
        continue;
      }
      const key = token.slice(0, eqIdx).trim().toLowerCase();
      const val = token.slice(eqIdx + 1).trim();

      if (key === 'achille' || key === 'achilles') {
        achillesPain = parsePainValue(val);
      } else if (key === 'itb' || key === 'tfl') {
        itbPain = parsePainValue(val);
      } else if (key === 'matin' || key === 'raideur' || key === 'stiffness') {
        morningStiffness = parseStiffnessValue(val);
      }
    }
  }

  const freeNotes = comments
    .replace(CADENCE_TAG_REGEX, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  return {
    achillesPain,
    itbPain,
    morningStiffness,
    freeNotes,
  };
}

export function serializeCoachComments(
  meta: Omit<CoachCheckinMeta, 'freeNotes'> & { freeNotes?: string | null },
  existingComments?: string | null
): string {
  const parts: string[] = [];

  if (meta.achillesPain !== null && Number.isFinite(meta.achillesPain)) {
    parts.push(`achille=${meta.achillesPain}`);
  }
  if (meta.itbPain !== null && Number.isFinite(meta.itbPain)) {
    parts.push(`itb=${meta.itbPain}`);
  }
  if (meta.morningStiffness !== null) {
    parts.push(`matin=${meta.morningStiffness}`);
  }

  const tag = parts.length > 0 ? `[CADENCE ${parts.join(' ')}]` : '';

  const body =
    meta.freeNotes !== undefined && meta.freeNotes !== null
      ? meta.freeNotes.trim()
      : parseCoachComments(existingComments).freeNotes;

  if (tag && body) {
    return `${tag}\n${body}`;
  }
  return tag || body;
}
