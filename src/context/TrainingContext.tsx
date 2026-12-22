import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import type {
  Activity,
  ActivityMessage,
  AthleteProfile,
  CalendarEvent,
  CheckinPayload,
  CompletedStrengthLog,
  RunSportSettings,
  SnapshotPayload,
  SyncMode,
  ThemeMode,
  TrainingContextValue,
  WellnessEntry,
} from '../types/training';
import {
  createCalendarNote,
  fetchActivityMessages,
  fetchAllIntervalsData,
  logStrengthSessionToIntervals,
  postActivityMessage,
  saveActivityFeedback,
  saveWellnessEntry,
  verifyAndFetchProfile,
} from '../services/intervalsApi';
import { serializeCoachComments } from '../utils/coachCodec';

const LS_API_KEY = 'cadence_intervals_key';
const LS_CACHED_DATA = 'cadence_cached_data';
const LS_LOCAL_WELLNESS = 'cadence_local_wellness';
const LS_LOCAL_NOTES = 'cadence_local_notes';
const LS_LOCAL_STRENGTH_LOGS = 'cadence_local_strength_logs';
const LS_LOCAL_ACT_FEEDBACK = 'cadence_local_act_feedback';
const LS_LOCAL_ACT_MESSAGES = 'cadence_local_act_messages';
const LS_THEME = 'cadence_theme';
const THEME_COLORS: Record<ThemeMode, string> = {
  light: '#F7F6F2',
  dark: '#07080A',
};

interface LocalWellnessPatch extends Partial<WellnessEntry> {
  _pending?: boolean;
}

interface LocalNoteEvent extends CalendarEvent {
  _pending?: boolean;
}

interface LocalActivityFeedbackPatch {
  feel?: number | null;
  icu_rpe?: number | null;
  description?: string | null;
  _pending?: boolean;
}

interface BaseTrainingData {
  fetchedAt: string | null;
  athlete: AthleteProfile | null;
  runSettings: RunSportSettings | null;
  events: CalendarEvent[];
  activities: Activity[];
  wellness: WellnessEntry[];
}

const EMPTY_BASE: BaseTrainingData = {
  fetchedAt: null,
  athlete: null,
  runSettings: null,
  events: [],
  activities: [],
  wellness: [],
};

function readJsonStorage<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) {
      return fallback;
    }
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeJsonStorage(key: string, value: unknown): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota errors
  }
}

function readInitialTheme(): ThemeMode {
  try {
    const stored = window.localStorage.getItem(LS_THEME);
    if (stored === 'dark' || stored === 'light') {
      return stored;
    }
  } catch {
    // Ignore storage errors
  }
  return 'light';
}

function toErrorMessage(err: unknown): string {
  if (err instanceof Error) {
    return err.message;
  }
  return 'Erreur inconnue lors de la synchronisation.';
}

async function fetchSnapshotFile(): Promise<SnapshotPayload> {
  const embedded = (window as Window & { __CADENCE_SNAPSHOT__?: SnapshotPayload })
    .__CADENCE_SNAPSHOT__;
  if (embedded) {
    return embedded;
  }
  const isLocalHost =
    window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1';
  if (import.meta.env.PROD && !isLocalHost) {
    throw new Error('Aucun snapshot public embarqué.');
  }
  const response = await fetch('./snapshot.json', { cache: 'no-cache' });
  if (!response.ok) {
    throw new Error(`Impossible de charger snapshot.json (${response.status}).`);
  }
  return (await response.json()) as SnapshotPayload;
}

const TrainingContext = createContext<TrainingContextValue | null>(null);

export function TrainingProvider({ children }: { children: ReactNode }) {
  const [theme, setTheme] = useState<ThemeMode>(readInitialTheme);
  const [loading, setLoading] = useState<boolean>(true);
  const [baseData, setBaseData] = useState<BaseTrainingData>(EMPTY_BASE);
  const [apiKey, setApiKey] = useState<string | null>(() => {
    try {
      const stored = window.localStorage.getItem(LS_API_KEY);
      return stored && stored.trim() ? stored.trim() : null;
    } catch {
      return null;
    }
  });
  const [syncMode, setSyncMode] = useState<SyncMode>(() => {
    try {
      const stored = window.localStorage.getItem(LS_API_KEY);
      return stored && stored.trim() ? 'live' : 'snapshot';
    } catch {
      return 'snapshot';
    }
  });
  const [isSyncing, setIsSyncing] = useState<boolean>(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [lastFlushMessage, setLastFlushMessage] = useState<string | null>(null);

  const [localWellness, setLocalWellness] = useState<Record<string, LocalWellnessPatch>>(() =>
    readJsonStorage<Record<string, LocalWellnessPatch>>(LS_LOCAL_WELLNESS, {})
  );
  const [localNotes, setLocalNotes] = useState<LocalNoteEvent[]>(() =>
    readJsonStorage<LocalNoteEvent[]>(LS_LOCAL_NOTES, [])
  );
  const [completedStrengthLogs, setCompletedStrengthLogs] = useState<CompletedStrengthLog[]>(() =>
    readJsonStorage<CompletedStrengthLog[]>(LS_LOCAL_STRENGTH_LOGS, [])
  );
  const [localActFeedback, setLocalActFeedback] = useState<
    Record<string, LocalActivityFeedbackPatch>
  >(() => readJsonStorage<Record<string, LocalActivityFeedbackPatch>>(LS_LOCAL_ACT_FEEDBACK, {}));
  const [localActMessages, setLocalActMessages] = useState<Record<string, ActivityMessage[]>>(() =>
    readJsonStorage<Record<string, ActivityMessage[]>>(LS_LOCAL_ACT_MESSAGES, {})
  );

  const localWellnessRef = useRef(localWellness);
  const localNotesRef = useRef(localNotes);
  const completedStrengthLogsRef = useRef(completedStrengthLogs);
  const localActFeedbackRef = useRef(localActFeedback);
  const localActMessagesRef = useRef(localActMessages);
  const syncInFlightRef = useRef(false);
  const flushTimerRef = useRef<number | null>(null);

  useEffect(() => {
    localWellnessRef.current = localWellness;
  }, [localWellness]);
  useEffect(() => {
    localNotesRef.current = localNotes;
  }, [localNotes]);
  useEffect(() => {
    completedStrengthLogsRef.current = completedStrengthLogs;
  }, [completedStrengthLogs]);
  useEffect(() => {
    localActFeedbackRef.current = localActFeedback;
  }, [localActFeedback]);
  useEffect(() => {
    localActMessagesRef.current = localActMessages;
  }, [localActMessages]);

  useEffect(() => {
    return () => {
      if (flushTimerRef.current != null) {
        window.clearTimeout(flushTimerRef.current);
      }
    };
  }, []);

  const clearSyncError = useCallback(() => setSyncError(null), []);
  const clearFlushMessage = useCallback(() => {
    if (flushTimerRef.current != null) {
      window.clearTimeout(flushTimerRef.current);
      flushTimerRef.current = null;
    }
    setLastFlushMessage(null);
  }, []);

  const showTransientFlushMessage = useCallback((message: string) => {
    if (flushTimerRef.current != null) {
      window.clearTimeout(flushTimerRef.current);
    }
    setLastFlushMessage(message);
    flushTimerRef.current = window.setTimeout(() => {
      flushTimerRef.current = null;
      setLastFlushMessage(null);
    }, 3500);
  }, []);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    document.documentElement.style.colorScheme = theme;

    let themeColorMeta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
    if (!themeColorMeta) {
      themeColorMeta = document.createElement('meta');
      themeColorMeta.name = 'theme-color';
      document.head.appendChild(themeColorMeta);
    }
    themeColorMeta.setAttribute('content', THEME_COLORS[theme]);

    const appleBarMeta = document.querySelector<HTMLMetaElement>(
      'meta[name="apple-mobile-web-app-status-bar-style"]'
    );
    if (appleBarMeta) {
      appleBarMeta.setAttribute('content', theme === 'dark' ? 'black-translucent' : 'default');
    }

    try {
      window.localStorage.setItem(LS_THEME, theme);
    } catch {
      // Ignore storage errors
    }
  }, [theme]);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'light' ? 'dark' : 'light'));
  }, []);

  const flushPendingChanges = useCallback(
    async (
      activeKey: string,
      athleteId: string
    ): Promise<{ flushedCount: number; failedCount: number; lastError: string | null }> => {
      let flushedCount = 0;
      let failedCount = 0;
      let lastError: string | null = null;

      // 1. Pending wellness check-ins
      const wellnessEntries = Object.entries(localWellnessRef.current).filter(
        ([, patch]) => patch._pending
      );
      for (const [dateIso, patch] of wellnessEntries) {
        try {
          const { _pending: _ignored, ...cleanPatch } = patch;
          await saveWellnessEntry(activeKey, athleteId, dateIso, cleanPatch);
          flushedCount += 1;
          setLocalWellness((prev) => {
            const { [dateIso]: _removed, ...rest } = prev;
            localWellnessRef.current = rest;
            writeJsonStorage(LS_LOCAL_WELLNESS, rest);
            return rest;
          });
        } catch (err) {
          failedCount += 1;
          lastError = toErrorMessage(err);
        }
      }

      // 2. Pending activity feedback
      const feedbackEntries = Object.entries(localActFeedbackRef.current).filter(
        ([, patch]) => patch._pending
      );
      for (const [activityId, patch] of feedbackEntries) {
        try {
          const { _pending: _ignored, ...cleanPatch } = patch;
          await saveActivityFeedback(activeKey, activityId, cleanPatch);
          flushedCount += 1;
          setLocalActFeedback((prev) => {
            const { [activityId]: _removed, ...rest } = prev;
            localActFeedbackRef.current = rest;
            writeJsonStorage(LS_LOCAL_ACT_FEEDBACK, rest);
            return rest;
          });
        } catch (err) {
          failedCount += 1;
          lastError = toErrorMessage(err);
        }
      }

      // 3. Pending coach notes
      const pendingNotes = localNotesRef.current.filter((n) => n._pending);
      for (const note of pendingNotes) {
        try {
          const dateIso = note.start_date_local.slice(0, 10);
          await createCalendarNote(
            activeKey,
            athleteId,
            dateIso,
            note.name,
            note.description ?? ''
          );
          flushedCount += 1;
          setLocalNotes((prev) => {
            const next = prev.filter((item) => String(item.id) !== String(note.id));
            localNotesRef.current = next;
            writeJsonStorage(LS_LOCAL_NOTES, next);
            return next;
          });
        } catch (err) {
          failedCount += 1;
          lastError = toErrorMessage(err);
        }
      }

      // 4. Unsynced completed strength logs
      const pendingStrength = completedStrengthLogsRef.current.filter(
        (log) => !log.syncedToIntervals
      );
      for (const log of pendingStrength) {
        try {
          const summaryLines = [
            `Séance renfo complétée : ${log.routineName} (${log.durationMin} min)`,
            log.exerciseIds.length > 0 ? `Exercices : ${log.exerciseIds.join(', ')}` : '',
            log.painScore != null ? `Douleur ressentie : ${log.painScore}/10` : '',
            log.notes ? `Notes : ${log.notes}` : '',
          ]
            .filter(Boolean)
            .join('\n');
          await logStrengthSessionToIntervals(
            activeKey,
            athleteId,
            log.date,
            log.routineName,
            log.durationMin,
            summaryLines
          );
          flushedCount += 1;
          setCompletedStrengthLogs((prev) => {
            const next = prev.map((item) =>
              item.id === log.id ? { ...item, syncedToIntervals: true } : item
            );
            completedStrengthLogsRef.current = next;
            writeJsonStorage(LS_LOCAL_STRENGTH_LOGS, next);
            return next;
          });
        } catch (err) {
          failedCount += 1;
          lastError = toErrorMessage(err);
        }
      }

      // 5. Pending activity messages (local-*)
      const msgEntries = Object.entries(localActMessagesRef.current);
      for (const [activityId, list] of msgEntries) {
        const locals = list.filter((m) => String(m.id).startsWith('local-'));
        for (const localMsg of locals) {
          try {
            await postActivityMessage(activeKey, activityId, localMsg.content);
            flushedCount += 1;
            setLocalActMessages((prev) => {
              const currentList = prev[activityId] ?? [];
              const filtered = currentList.filter(
                (item) => String(item.id) !== String(localMsg.id)
              );
              const next = { ...prev };
              if (filtered.length > 0) {
                next[activityId] = filtered;
              } else {
                delete next[activityId];
              }
              localActMessagesRef.current = next;
              writeJsonStorage(LS_LOCAL_ACT_MESSAGES, next);
              return next;
            });
          } catch (err) {
            failedCount += 1;
            lastError = toErrorMessage(err);
          }
        }
      }

      return { flushedCount, failedCount, lastError };
    },
    []
  );

  const runLiveSync = useCallback(
    async (activeKey: string, knownAthleteId?: string | null): Promise<boolean> => {
      if (syncInFlightRef.current) {
        return false;
      }
      syncInFlightRef.current = true;
      setIsSyncing(true);
      setSyncError(null);
      try {
        let athleteId = knownAthleteId ?? null;
        if (!athleteId) {
          const profile = await verifyAndFetchProfile(activeKey);
          athleteId = profile.id;
        }
        const flushResult = await flushPendingChanges(activeKey, athleteId);
        const live = await fetchAllIntervalsData(activeKey, athleteId);
        const nowIso = new Date().toISOString();
        const payload: SnapshotPayload = {
          fetchedAt: nowIso,
          athlete: live.athlete,
          runSettings: live.runSettings,
          events: live.events,
          activities: live.activities,
          wellness: live.wellness,
        };
        writeJsonStorage(LS_CACHED_DATA, payload);
        setBaseData(payload);
        setSyncMode('live');
        setLastSyncedAt(nowIso);

        if (flushResult.failedCount > 0) {
          setSyncError(
            `${flushResult.failedCount} modification(s) non envoyée(s)${
              flushResult.lastError ? ` (${flushResult.lastError})` : ''
            }.`
          );
        } else if (flushResult.flushedCount > 0) {
          showTransientFlushMessage(
            `${flushResult.flushedCount} élément${flushResult.flushedCount > 1 ? 's' : ''} synchronisé${flushResult.flushedCount > 1 ? 's' : ''} avec Intervals.icu.`
          );
        }
        return true;
      } catch (err) {
        setSyncError(toErrorMessage(err));
        return false;
      } finally {
        syncInFlightRef.current = false;
        setIsSyncing(false);
      }
    },
    [flushPendingChanges, showTransientFlushMessage]
  );

  useEffect(() => {
    let cancelled = false;

    const bootstrap = async (): Promise<void> => {
      const cached = readJsonStorage<SnapshotPayload | null>(LS_CACHED_DATA, null);
      let initialAthleteId: string | null = null;

      if (apiKey && cached && cached.athlete) {
        initialAthleteId = cached.athlete.id;
        if (!cancelled) {
          setBaseData(cached);
          setLastSyncedAt(cached.fetchedAt ?? null);
          setLoading(false);
        }
      } else {
        try {
          const snapshot = await fetchSnapshotFile();
          initialAthleteId = snapshot.athlete?.id ?? null;
          if (!cancelled) {
            setBaseData(snapshot);
          }
        } catch {
          if (!cancelled) {
            setBaseData(EMPTY_BASE);
          }
        } finally {
          if (!cancelled) {
            setLoading(false);
          }
        }
      }

      if (apiKey && !cancelled) {
        await runLiveSync(apiKey, initialAthleteId);
      }
    };

    void bootstrap();

    return () => {
      cancelled = true;
    };
  }, [apiKey, runLiveSync]);

  const wellness = useMemo<WellnessEntry[]>(() => {
    const byId = new Map<string, WellnessEntry>();
    for (const entry of baseData.wellness) {
      byId.set(entry.id, entry);
    }
    for (const [dateIso, patch] of Object.entries(localWellness)) {
      const { _pending: _ignored, ...cleanPatch } = patch;
      const existing = byId.get(dateIso);
      byId.set(dateIso, existing ? { ...existing, ...cleanPatch } : { id: dateIso, ...cleanPatch });
    }
    return [...byId.values()].sort((a, b) => a.id.localeCompare(b.id));
  }, [baseData.wellness, localWellness]);

  const events = useMemo<CalendarEvent[]>(() => {
    const seenIds = new Set<string>(baseData.events.map((e) => String(e.id)));
    const combined: CalendarEvent[] = [...baseData.events];
    for (const note of localNotes) {
      if (!seenIds.has(String(note.id))) {
        const { _pending: _ignored, ...cleanNote } = note;
        combined.push(cleanNote);
        seenIds.add(String(note.id));
      }
    }
    return combined.sort((a, b) => a.start_date_local.localeCompare(b.start_date_local));
  }, [baseData.events, localNotes]);

  const activities = useMemo<Activity[]>(() => {
    return baseData.activities.map((act) => {
      const patch = localActFeedback[act.id];
      if (!patch) {
        return act;
      }
      const { _pending: _ignored, ...cleanPatch } = patch;
      return { ...act, ...cleanPatch };
    });
  }, [baseData.activities, localActFeedback]);

  const pendingLocalCount = useMemo<number>(() => {
    let count = 0;
    count += Object.values(localWellness).filter((w) => w._pending).length;
    count += localNotes.filter((n) => n._pending).length;
    count += completedStrengthLogs.filter((log) => !log.syncedToIntervals).length;
    count += Object.values(localActFeedback).filter((f) => f._pending).length;
    for (const list of Object.values(localActMessages)) {
      count += list.filter((m) => String(m.id).startsWith('local-')).length;
    }
    return count;
  }, [localWellness, localNotes, completedStrengthLogs, localActFeedback, localActMessages]);

  const hasPendingLocalChanges = pendingLocalCount > 0;

  useEffect(() => {
    const handleOnline = () => {
      if (apiKey && pendingLocalCount > 0) {
        void runLiveSync(apiKey, baseData.athlete?.id);
      }
    };
    window.addEventListener('online', handleOnline);
    return () => {
      window.removeEventListener('online', handleOnline);
    };
  }, [apiKey, baseData.athlete?.id, pendingLocalCount, runLiveSync]);

  const connectApiKey = useCallback(
    async (rawKey: string): Promise<{ ok: boolean; error?: string }> => {
      const clean = rawKey.trim();
      if (!clean) {
        return { ok: false, error: 'Saisis une clé API Intervals.icu valide.' };
      }
      if (syncInFlightRef.current) {
        return { ok: false, error: 'Une synchronisation est déjà en cours.' };
      }
      syncInFlightRef.current = true;
      setIsSyncing(true);
      setSyncError(null);
      try {
        const profile = await verifyAndFetchProfile(clean);
        const flushResult = await flushPendingChanges(clean, profile.id);
        const live = await fetchAllIntervalsData(clean, profile.id);
        const nowIso = new Date().toISOString();
        const payload: SnapshotPayload = {
          fetchedAt: nowIso,
          athlete: live.athlete,
          runSettings: live.runSettings,
          events: live.events,
          activities: live.activities,
          wellness: live.wellness,
        };
        try {
          window.localStorage.setItem(LS_API_KEY, clean);
        } catch {
          // Ignore storage errors
        }
        writeJsonStorage(LS_CACHED_DATA, payload);
        setApiKey(clean);
        setBaseData(payload);
        setSyncMode('live');
        setLastSyncedAt(nowIso);
        if (flushResult.failedCount > 0) {
          setSyncError(
            `${flushResult.failedCount} modification(s) locale(s) n'ont pas pu être envoyées.`
          );
        } else if (flushResult.flushedCount > 0) {
          showTransientFlushMessage(
            `${flushResult.flushedCount} élément${flushResult.flushedCount > 1 ? 's' : ''} synchronisé${flushResult.flushedCount > 1 ? 's' : ''} avec Intervals.icu.`
          );
        }
        return { ok: true };
      } catch (err) {
        const message = toErrorMessage(err);
        setSyncError(message);
        return { ok: false, error: message };
      } finally {
        syncInFlightRef.current = false;
        setIsSyncing(false);
      }
    },
    [flushPendingChanges, showTransientFlushMessage]
  );

  const disconnectApiKey = useCallback(() => {
    try {
      window.localStorage.removeItem(LS_API_KEY);
      window.localStorage.removeItem(LS_CACHED_DATA);
    } catch {
      // Ignore storage errors
    }
    setApiKey(null);
    setSyncMode('snapshot');
    setSyncError(null);
    setLastSyncedAt(null);
    void fetchSnapshotFile()
      .then((snapshot) => {
        setBaseData(snapshot);
      })
      .catch(() => {
        setBaseData(EMPTY_BASE);
      });
  }, []);

  const refreshData = useCallback(async (): Promise<void> => {
    if (apiKey) {
      await runLiveSync(apiKey, baseData.athlete?.id);
      return;
    }
    setIsSyncing(true);
    setSyncError(null);
    try {
      const snapshot = await fetchSnapshotFile();
      setBaseData(snapshot);
      setLastSyncedAt(snapshot.fetchedAt ?? null);
    } catch (err) {
      setSyncError(toErrorMessage(err));
    } finally {
      setIsSyncing(false);
    }
  }, [apiKey, baseData.athlete?.id, runLiveSync]);

  const submitCheckin = useCallback(
    async (
      payload: CheckinPayload
    ): Promise<{ ok: boolean; synced: boolean; error?: string }> => {
      const existing = wellness.find((w) => w.id === payload.dateIso);
      const serializedComments = serializeCoachComments(
        {
          achillesPain: payload.achillesPain,
          itbPain: payload.itbPain,
          morningStiffness: payload.morningStiffness,
          freeNotes: payload.freeNotes,
        },
        existing?.comments
      );

      const maxPain = Math.max(payload.achillesPain ?? -1, payload.itbPain ?? -1);
      const patch: Partial<WellnessEntry> = {
        fatigue: payload.fatigue,
        soreness: payload.soreness,
        mood: payload.mood,
        stress: payload.stress,
        sleepQuality: payload.sleepQuality,
        comments: serializedComments,
        ...(maxPain >= 0
          ? {
              // Intervals.icu accepts injury values in [1..4] (0 triggers HTTP 422).
              injury: maxPain <= 1 ? 1 : maxPain <= 3 ? 2 : maxPain <= 5 ? 3 : 4,
            }
          : {}),
      };

      const saveLocal = (pending: boolean): void => {
        setLocalWellness((prev) => {
          const next = {
            ...prev,
            [payload.dateIso]: { ...patch, _pending: pending },
          };
          writeJsonStorage(LS_LOCAL_WELLNESS, next);
          return next;
        });
      };

      saveLocal(true);

      if (syncMode === 'live' && apiKey && baseData.athlete?.id) {
        try {
          const updated = await saveWellnessEntry(apiKey, baseData.athlete.id, payload.dateIso, patch);
          setBaseData((prev) => {
            const exists = prev.wellness.some((w) => w.id === updated.id);
            const nextWellness = exists
              ? prev.wellness.map((w) => (w.id === updated.id ? { ...w, ...updated } : w))
              : [...prev.wellness, updated];
            return { ...prev, wellness: nextWellness };
          });
          setLocalWellness((prev) => {
            const { [payload.dateIso]: _removed, ...rest } = prev;
            writeJsonStorage(LS_LOCAL_WELLNESS, rest);
            return rest;
          });
          return { ok: true, synced: true };
        } catch (err) {
          const error = toErrorMessage(err);
          saveLocal(true);
          return { ok: true, synced: false, error };
        }
      }

      return { ok: true, synced: false };
    },
    [apiKey, baseData.athlete?.id, syncMode, wellness]
  );

  const submitActivityFeedback = useCallback(
    async (
      activityId: string,
      patch: { feel?: number | null; icu_rpe?: number | null; description?: string | null }
    ): Promise<{ ok: boolean; synced: boolean; error?: string }> => {
      const saveLocal = (pending: boolean): void => {
        setLocalActFeedback((prev) => {
          const next = {
            ...prev,
            [activityId]: { ...prev[activityId], ...patch, _pending: pending },
          };
          writeJsonStorage(LS_LOCAL_ACT_FEEDBACK, next);
          return next;
        });
      };

      saveLocal(true);

      if (syncMode === 'live' && apiKey) {
        try {
          const updated = await saveActivityFeedback(apiKey, activityId, patch);
          setBaseData((prev) => ({
            ...prev,
            activities: prev.activities.map((act) =>
              act.id === activityId ? { ...act, ...updated } : act
            ),
          }));
          setLocalActFeedback((prev) => {
            const { [activityId]: _removed, ...rest } = prev;
            writeJsonStorage(LS_LOCAL_ACT_FEEDBACK, rest);
            return rest;
          });
          return { ok: true, synced: true };
        } catch (err) {
          const error = toErrorMessage(err);
          saveLocal(true);
          return { ok: true, synced: false, error };
        }
      }

      return { ok: true, synced: false };
    },
    [apiKey, syncMode]
  );

  const getActivityMessages = useCallback(
    async (activityId: string): Promise<ActivityMessage[]> => {
      const localList = localActMessages[activityId] ?? [];
      if (syncMode === 'live' && apiKey) {
        try {
          const remote = await fetchActivityMessages(apiKey, activityId);
          const merged = new Map<string, ActivityMessage>();
          for (const msg of remote) {
            merged.set(String(msg.id), msg);
          }
          for (const msg of localList) {
            if (!merged.has(String(msg.id))) {
              merged.set(String(msg.id), msg);
            }
          }
          return [...merged.values()].sort((a, b) => a.created.localeCompare(b.created));
        } catch {
          return localList;
        }
      }
      return localList;
    },
    [apiKey, localActMessages, syncMode]
  );

  const addActivityComment = useCallback(
    async (
      activityId: string,
      content: string
    ): Promise<{ ok: boolean; synced: boolean; message?: ActivityMessage; error?: string }> => {
      const trimmed = content.trim();
      if (!trimmed) {
        return { ok: false, synced: false, error: 'Le commentaire est vide.' };
      }

      if (syncMode === 'live' && apiKey) {
        try {
          const message = await postActivityMessage(apiKey, activityId, trimmed);
          return { ok: true, synced: true, message };
        } catch (err) {
          const localMessage: ActivityMessage = {
            id: `local-${Date.now()}`,
            created: new Date().toISOString(),
            name: baseData.athlete?.name ?? 'Athlète',
            content: trimmed,
            type: 'TEXT',
          };
          setLocalActMessages((prev) => {
            const next = {
              ...prev,
              [activityId]: [...(prev[activityId] ?? []), localMessage],
            };
            writeJsonStorage(LS_LOCAL_ACT_MESSAGES, next);
            return next;
          });
          return {
            ok: true,
            synced: false,
            message: localMessage,
            error: toErrorMessage(err),
          };
        }
      }

      const localMessage: ActivityMessage = {
        id: `local-${Date.now()}`,
        created: new Date().toISOString(),
        name: baseData.athlete?.name ?? 'Athlète',
        content: trimmed,
        type: 'TEXT',
      };
      setLocalActMessages((prev) => {
        const next = {
          ...prev,
          [activityId]: [...(prev[activityId] ?? []), localMessage],
        };
        writeJsonStorage(LS_LOCAL_ACT_MESSAGES, next);
        return next;
      });
      return { ok: true, synced: false, message: localMessage };
    },
    [apiKey, baseData.athlete?.name, syncMode]
  );

  const addCoachNote = useCallback(
    async (
      dateIso: string,
      title: string,
      description: string
    ): Promise<{ ok: boolean; synced: boolean; error?: string }> => {
      if (syncMode === 'live' && apiKey && baseData.athlete?.id) {
        try {
          const created = await createCalendarNote(
            apiKey,
            baseData.athlete.id,
            dateIso,
            title,
            description
          );
          setBaseData((prev) => ({
            ...prev,
            events: [...prev.events, created],
          }));
          return { ok: true, synced: true };
        } catch (err) {
          const fallbackNote: LocalNoteEvent = {
            id: `local-note-${Date.now()}`,
            start_date_local: `${dateIso}T08:00:00`,
            category: 'NOTE',
            name: title,
            description,
            _pending: true,
          };
          setLocalNotes((prev) => {
            const next = [...prev, fallbackNote];
            writeJsonStorage(LS_LOCAL_NOTES, next);
            return next;
          });
          return { ok: true, synced: false, error: toErrorMessage(err) };
        }
      }

      const localNote: LocalNoteEvent = {
        id: `local-note-${Date.now()}`,
        start_date_local: `${dateIso}T08:00:00`,
        category: 'NOTE',
        name: title,
        description,
        _pending: true,
      };
      setLocalNotes((prev) => {
        const next = [...prev, localNote];
        writeJsonStorage(LS_LOCAL_NOTES, next);
        return next;
      });
      return { ok: true, synced: false };
    },
    [apiKey, baseData.athlete?.id, syncMode]
  );

  const logStrengthCompletion = useCallback(
    async (
      log: Omit<CompletedStrengthLog, 'id' | 'syncedToIntervals'>
    ): Promise<{ ok: boolean; synced: boolean; error?: string }> => {
      const logId = `strength-${Date.now()}`;
      const summaryLines = [
        `Séance renfo complétée : ${log.routineName} (${log.durationMin} min)`,
        log.exerciseIds.length > 0 ? `Exercices : ${log.exerciseIds.join(', ')}` : '',
        log.painScore != null ? `Douleur ressentie : ${log.painScore}/10` : '',
        log.notes ? `Notes : ${log.notes}` : '',
      ]
        .filter(Boolean)
        .join('\n');

      if (syncMode === 'live' && apiKey && baseData.athlete?.id) {
        try {
          const created = await logStrengthSessionToIntervals(
            apiKey,
            baseData.athlete.id,
            log.date,
            log.routineName,
            log.durationMin,
            summaryLines
          );
          const entry: CompletedStrengthLog = {
            ...log,
            id: logId,
            syncedToIntervals: true,
          };
          setBaseData((prev) => ({
            ...prev,
            events: [...prev.events, created],
          }));
          setCompletedStrengthLogs((prev) => {
            const next = [entry, ...prev];
            writeJsonStorage(LS_LOCAL_STRENGTH_LOGS, next);
            return next;
          });
          return { ok: true, synced: true };
        } catch (err) {
          const entry: CompletedStrengthLog = {
            ...log,
            id: logId,
            syncedToIntervals: false,
          };
          setCompletedStrengthLogs((prev) => {
            const next = [entry, ...prev];
            writeJsonStorage(LS_LOCAL_STRENGTH_LOGS, next);
            return next;
          });
          return { ok: true, synced: false, error: toErrorMessage(err) };
        }
      }

      const entry: CompletedStrengthLog = {
        ...log,
        id: logId,
        syncedToIntervals: false,
      };
      setCompletedStrengthLogs((prev) => {
        const next = [entry, ...prev];
        writeJsonStorage(LS_LOCAL_STRENGTH_LOGS, next);
        return next;
      });
      return { ok: true, synced: false };
    },
    [apiKey, baseData.athlete?.id, syncMode]
  );

  const value = useMemo<TrainingContextValue>(
    () => ({
      loading,
      fetchedAt: baseData.fetchedAt,
      athlete: baseData.athlete,
      runSettings: baseData.runSettings,
      events,
      activities,
      wellness,
      completedStrengthLogs,
      syncMode,
      isSyncing,
      lastSyncedAt,
      syncError,
      hasPendingLocalChanges,
      pendingLocalCount,
      lastFlushMessage,
      clearSyncError,
      clearFlushMessage,
      theme,
      toggleTheme,
      connectApiKey,
      disconnectApiKey,
      refreshData,
      submitCheckin,
      submitActivityFeedback,
      getActivityMessages,
      addActivityComment,
      addCoachNote,
      logStrengthCompletion,
    }),
    [
      loading,
      baseData.fetchedAt,
      baseData.athlete,
      baseData.runSettings,
      events,
      activities,
      wellness,
      completedStrengthLogs,
      syncMode,
      isSyncing,
      lastSyncedAt,
      syncError,
      hasPendingLocalChanges,
      pendingLocalCount,
      lastFlushMessage,
      clearSyncError,
      clearFlushMessage,
      theme,
      toggleTheme,
      connectApiKey,
      disconnectApiKey,
      refreshData,
      submitCheckin,
      submitActivityFeedback,
      getActivityMessages,
      addActivityComment,
      addCoachNote,
      logStrengthCompletion,
    ]
  );

  return <TrainingContext.Provider value={value}>{children}</TrainingContext.Provider>;
}

export function useTraining(): TrainingContextValue {
  const ctx = useContext(TrainingContext);
  if (!ctx) {
    throw new Error('useTraining doit être utilisé à l’intérieur de TrainingProvider.');
  }
  return ctx;
}
