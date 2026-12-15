export function formatPaceFromSecs(secsPerKm?: number | null): string {
  if (secsPerKm == null || !Number.isFinite(secsPerKm) || secsPerKm <= 0) {
    return '—';
  }
  const total = Math.round(secsPerKm);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}:${String(secs).padStart(2, '0')} /km`;
}

export function formatPaceFromSpeed(speedMs?: number | null): string {
  if (speedMs == null || !Number.isFinite(speedMs) || speedMs <= 0) {
    return '—';
  }
  const secs = Math.round(1000 / speedMs);
  return formatPaceFromSecs(secs);
}

export function formatCadence(rawCadence?: number | null): number | null {
  if (rawCadence == null || !Number.isFinite(rawCadence) || rawCadence <= 0) {
    return null;
  }
  if (rawCadence < 120) {
    return Math.round(rawCadence * 2);
  }
  return Math.round(rawCadence);
}

export function formatCadenceLabel(rawCadence?: number | null): string {
  const spm = formatCadence(rawCadence);
  return spm === null ? '—' : `${spm} spm`;
}

export function formatDuration(secs?: number | null): string {
  if (secs == null || !Number.isFinite(secs) || secs <= 0) {
    return '—';
  }
  const total = Math.round(secs);
  if (total < 60) {
    return `${total} s`;
  }
  if (total < 600) {
    const mins = Math.floor(total / 60);
    const rem = total % 60;
    return rem > 0 ? `${mins} min ${String(rem).padStart(2, '0')}` : `${mins} min`;
  }
  if (total < 3600) {
    return `${Math.round(total / 60)} min`;
  }
  const hours = Math.floor(total / 3600);
  const mins = Math.round((total % 3600) / 60);
  if (mins === 60) {
    return `${hours + 1}h 00`;
  }
  if (mins === 0) {
    return `${hours}h`;
  }
  return `${hours}h ${String(mins).padStart(2, '0')}`;
}

export function formatDistanceKm(meters?: number | null, decimals = 1): string {
  if (meters == null || !Number.isFinite(meters) || meters < 0) {
    return '—';
  }
  const km = meters / 1000;
  return `${km.toFixed(decimals).replace('.', ',')} km`;
}

export function formatSleepHours(secs?: number | null): string {
  if (secs == null || !Number.isFinite(secs) || secs <= 0) {
    return '—';
  }
  const totalMins = Math.round(secs / 60);
  const hours = Math.floor(totalMins / 60);
  const mins = totalMins % 60;
  return `${hours}h ${String(mins).padStart(2, '0')}`;
}

function parseIsoDateParts(dateStr: string): { year: number; month: number; day: number } | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(dateStr.trim());
  if (!match) {
    return null;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (!Number.isFinite(year) || !Number.isFinite(month) || !Number.isFinite(day)) {
    return null;
  }
  return { year, month, day };
}

export function formatDateFr(
  dateStr: string,
  style: 'short' | 'medium' | 'long' | 'weekday' = 'medium'
): string {
  if (!dateStr) {
    return '—';
  }
  const parts = parseIsoDateParts(dateStr);
  const dateObj = parts
    ? new Date(Date.UTC(parts.year, parts.month - 1, parts.day, 12, 0, 0))
    : new Date(dateStr);

  if (Number.isNaN(dateObj.getTime())) {
    return dateStr;
  }

  const timeZone = parts ? 'UTC' : 'Europe/Paris';

  if (style === 'short') {
    return new Intl.DateTimeFormat('fr-FR', {
      day: 'numeric',
      month: 'short',
      timeZone,
    }).format(dateObj);
  }

  if (style === 'long') {
    return new Intl.DateTimeFormat('fr-FR', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
      timeZone,
    }).format(dateObj);
  }

  if (style === 'weekday') {
    const raw = new Intl.DateTimeFormat('fr-FR', {
      weekday: 'short',
      timeZone,
    })
      .format(dateObj)
      .replace(/\.$/, '');
    return raw.charAt(0).toUpperCase() + raw.slice(1);
  }

  return new Intl.DateTimeFormat('fr-FR', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    timeZone,
  }).format(dateObj);
}

export function toLocalDateIso(date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function daysBetween(fromIso: string, toIso: string): number {
  const fromParts = parseIsoDateParts(fromIso);
  const toParts = parseIsoDateParts(toIso);
  if (!fromParts || !toParts) {
    return 0;
  }
  const fromMs = Date.UTC(fromParts.year, fromParts.month - 1, fromParts.day);
  const toMs = Date.UTC(toParts.year, toParts.month - 1, toParts.day);
  return Math.round((toMs - fromMs) / 86_400_000);
}

export function getWeekStartIso(dateStr: string): string {
  const parts = parseIsoDateParts(dateStr);
  if (!parts) {
    return dateStr.slice(0, 10);
  }
  const dateObj = new Date(Date.UTC(parts.year, parts.month - 1, parts.day));
  const dayOfWeek = dateObj.getUTCDay(); // 0 = Sun, 1 = Mon, ...
  const diff = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
  dateObj.setUTCDate(dateObj.getUTCDate() + diff);
  const y = dateObj.getUTCFullYear();
  const m = String(dateObj.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dateObj.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getTsb(ctl?: number | null, atl?: number | null): number | null {
  if (ctl == null || atl == null || !Number.isFinite(ctl) || !Number.isFinite(atl)) {
    return null;
  }
  return Math.round((ctl - atl) * 10) / 10;
}
