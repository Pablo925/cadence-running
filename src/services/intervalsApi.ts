import type {
  Activity,
  ActivityMessage,
  AthleteProfile,
  CalendarEvent,
  RunSportSettings,
  WellnessEntry,
} from '../types/training';

const BASE_URL = 'https://intervals.icu/api/v1';

const DEFAULT_RUN_SETTINGS: RunSportSettings = {
  types: ['Run', 'VirtualRun', 'TrailRun'],
  lthr: 174,
  max_hr: 192,
  hr_zones: [139, 155, 164, 173, 178, 183, 192],
  hr_zone_names: [
    'Recovery',
    'Aerobic',
    'Tempo',
    'SubThreshold',
    'SuperThreshold',
    'Aerobic Capacity',
    'Anaerobic',
  ],
  threshold_pace: 3.144654,
  pace_units: 'MINS_KM',
  pace_zones: [77.5, 87.7, 94.3, 100.0, 103.4, 111.5, 999.0],
  pace_zone_names: ['Zone 1', 'Zone 2', 'Zone 3', 'Zone 4', 'Zone 5a', 'Zone 5b', 'Zone 5c'],
};

interface RawAthleteResponse extends AthleteProfile {
  sportSettings?: Array<Partial<RunSportSettings>>;
}

interface RawProfileLookup {
  id?: string;
  athlete?: { id?: string };
}

function buildAuthHeader(apiKey: string): string {
  return `Basic ${btoa(`API_KEY:${apiKey.trim()}`)}`;
}

async function requestJson<T>(
  apiKey: string,
  path: string,
  init: RequestInit = {}
): Promise<T> {
  const cleanKey = apiKey.trim();
  if (!cleanKey) {
    throw new Error('Clé API Intervals.icu manquante.');
  }

  const headers = new Headers(init.headers);
  headers.set('Authorization', buildAuthHeader(cleanKey));
  headers.set('Accept', 'application/json');
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  let response: Response;
  try {
    response = await fetch(`${BASE_URL}${path}`, {
      ...init,
      headers,
    });
  } catch {
    throw new Error(
      'Impossible de contacter Intervals.icu (vérifie ta connexion réseau).'
    );
  }

  if (!response.ok) {
    if (response.status === 401 || response.status === 403) {
      throw new Error('Clé API Intervals.icu invalide ou non autorisée (401).');
    }
    if (response.status === 404) {
      throw new Error('Ressource Intervals.icu introuvable (404).');
    }
    if (response.status === 429) {
      throw new Error('Limite de requêtes Intervals.icu atteinte. Réessaie dans un instant.');
    }
    if (response.status >= 500) {
      throw new Error(`Serveur Intervals.icu indisponible (${response.status}).`);
    }
    let detail = '';
    try {
      const errJson = (await response.json()) as { error?: string; message?: string };
      detail = errJson.error || errJson.message || '';
    } catch {
      // Ignore parse errors
    }
    throw new Error(
      detail
        ? `Erreur Intervals.icu (${response.status}) : ${detail}`
        : `Erreur Intervals.icu (${response.status}).`
    );
  }

  if (response.status === 204) {
    return undefined as T;
  }

  return (await response.json()) as T;
}

function extractRunSettings(raw: RawAthleteResponse): RunSportSettings {
  const list = raw.sportSettings ?? [];
  const runEntry =
    list.find((s) => Array.isArray(s.types) && s.types.includes('Run')) ?? list[0];

  if (!runEntry) {
    return DEFAULT_RUN_SETTINGS;
  }

  return {
    types: runEntry.types ?? DEFAULT_RUN_SETTINGS.types,
    lthr: runEntry.lthr ?? DEFAULT_RUN_SETTINGS.lthr,
    max_hr: runEntry.max_hr ?? DEFAULT_RUN_SETTINGS.max_hr,
    hr_zones: runEntry.hr_zones ?? DEFAULT_RUN_SETTINGS.hr_zones,
    hr_zone_names: runEntry.hr_zone_names ?? DEFAULT_RUN_SETTINGS.hr_zone_names,
    threshold_pace: runEntry.threshold_pace ?? DEFAULT_RUN_SETTINGS.threshold_pace,
    pace_units: runEntry.pace_units ?? DEFAULT_RUN_SETTINGS.pace_units,
    pace_zones: runEntry.pace_zones ?? DEFAULT_RUN_SETTINGS.pace_zones,
    pace_zone_names: runEntry.pace_zone_names ?? DEFAULT_RUN_SETTINGS.pace_zone_names,
  };
}

function toAthleteProfile(raw: RawAthleteResponse): AthleteProfile {
  return {
    id: raw.id,
    name: raw.name,
    city: raw.city ?? null,
    state: raw.state ?? null,
    country: raw.country ?? null,
    timezone: raw.timezone ?? null,
    sex: raw.sex ?? null,
    icu_resting_hr: raw.icu_resting_hr ?? null,
    icu_weight: raw.icu_weight ?? null,
    icu_date_of_birth: raw.icu_date_of_birth ?? null,
  };
}

export async function verifyAndFetchProfile(apiKey: string): Promise<AthleteProfile> {
  const lookup = await requestJson<RawProfileLookup>(apiKey, '/athlete/0/profile');
  const athleteId = lookup.id || lookup.athlete?.id;
  if (!athleteId) {
    throw new Error('Profil Intervals.icu introuvable dans la réponse.');
  }
  const full = await requestJson<RawAthleteResponse>(
    apiKey,
    `/athlete/${encodeURIComponent(athleteId)}`
  );
  return toAthleteProfile(full);
}

function shiftDateIso(daysOffset: number): string {
  const dt = new Date();
  dt.setDate(dt.getDate() + daysOffset);
  const year = dt.getFullYear();
  const month = String(dt.getMonth() + 1).padStart(2, '0');
  const day = String(dt.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export async function fetchAllIntervalsData(
  apiKey: string,
  athleteId: string
): Promise<{
  athlete: AthleteProfile;
  runSettings: RunSportSettings;
  events: CalendarEvent[];
  activities: Activity[];
  wellness: WellnessEntry[];
}> {
  const encId = encodeURIComponent(athleteId);
  const eventsOldest = shiftDateIso(-45);
  const eventsNewest = shiftDateIso(180);
  const activitiesOldest = shiftDateIso(-185);
  const wellnessOldest = shiftDateIso(-120);
  const recentNewest = shiftDateIso(2);

  const [rawAthlete, events, activities, wellness] = await Promise.all([
    requestJson<RawAthleteResponse>(apiKey, `/athlete/${encId}`),
    requestJson<CalendarEvent[]>(
      apiKey,
      `/athlete/${encId}/events?oldest=${eventsOldest}&newest=${eventsNewest}`
    ),
    requestJson<Activity[]>(
      apiKey,
      `/athlete/${encId}/activities?oldest=${activitiesOldest}&newest=${recentNewest}`
    ),
    requestJson<WellnessEntry[]>(
      apiKey,
      `/athlete/${encId}/wellness?oldest=${wellnessOldest}&newest=${recentNewest}`
    ),
  ]);

  return {
    athlete: toAthleteProfile(rawAthlete),
    runSettings: extractRunSettings(rawAthlete),
    events,
    activities,
    wellness,
  };
}

export async function saveWellnessEntry(
  apiKey: string,
  athleteId: string,
  dateIso: string,
  patch: Partial<WellnessEntry>
): Promise<WellnessEntry> {
  const sanitizedPatch: Partial<WellnessEntry> = { ...patch };
  if (sanitizedPatch.injury != null) {
    // Legacy offline check-ins queued with injury: 0 would keep failing with HTTP 422.
    sanitizedPatch.injury = Math.min(4, Math.max(1, Math.round(sanitizedPatch.injury)));
  }
  return requestJson<WellnessEntry>(
    apiKey,
    `/athlete/${encodeURIComponent(athleteId)}/wellness/${encodeURIComponent(dateIso)}`,
    {
      method: 'PUT',
      body: JSON.stringify({
        id: dateIso,
        ...sanitizedPatch,
      }),
    }
  );
}

export async function saveActivityFeedback(
  apiKey: string,
  activityId: string,
  patch: { feel?: number | null; icu_rpe?: number | null; description?: string | null }
): Promise<Activity> {
  return requestJson<Activity>(
    apiKey,
    `/activity/${encodeURIComponent(activityId)}`,
    {
      method: 'PUT',
      body: JSON.stringify(patch),
    }
  );
}

export async function fetchActivityMessages(
  apiKey: string,
  activityId: string
): Promise<ActivityMessage[]> {
  return requestJson<ActivityMessage[]>(
    apiKey,
    `/activity/${encodeURIComponent(activityId)}/messages`
  );
}

export async function postActivityMessage(
  apiKey: string,
  activityId: string,
  content: string
): Promise<ActivityMessage> {
  return requestJson<ActivityMessage>(
    apiKey,
    `/activity/${encodeURIComponent(activityId)}/messages`,
    {
      method: 'POST',
      body: JSON.stringify({ content }),
    }
  );
}

export async function createCalendarNote(
  apiKey: string,
  athleteId: string,
  dateIso: string,
  name: string,
  description: string
): Promise<CalendarEvent> {
  return requestJson<CalendarEvent>(
    apiKey,
    `/athlete/${encodeURIComponent(athleteId)}/events`,
    {
      method: 'POST',
      body: JSON.stringify({
        category: 'NOTE',
        start_date_local: `${dateIso}T08:00:00`,
        name,
        description,
      }),
    }
  );
}

export async function logStrengthSessionToIntervals(
  apiKey: string,
  athleteId: string,
  dateIso: string,
  name: string,
  durationMin: number,
  description: string
): Promise<CalendarEvent> {
  const formattedName = name.startsWith('[RENFO FAIT]') ? name : `[RENFO FAIT] ${name}`;
  return requestJson<CalendarEvent>(
    apiKey,
    `/athlete/${encodeURIComponent(athleteId)}/events`,
    {
      method: 'POST',
      body: JSON.stringify({
        category: 'NOTE',
        start_date_local: `${dateIso}T18:30:00`,
        name: formattedName,
        moving_time: Math.max(60, Math.round(durationMin * 60)),
        description,
      }),
    }
  );
}
