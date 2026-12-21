import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  Activity as ActivityIcon,
  AlertTriangle,
  Calendar,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  FileText,
  HeartPulse,
  MessageSquarePlus,
  Moon,
  RefreshCw,
  ShieldAlert,
  Sparkles,
} from 'lucide-react';
import { useTraining } from '../context/TrainingContext';
import type {
  CalendarEvent,
  MorningStiffness,
  WellnessEntry,
} from '../types/training';
import { parseCoachComments } from '../utils/coachCodec';
import { formatDateFr, formatSleepHours, toLocalDateIso } from '../utils/formatters';
import { isStrengthNoteEvent } from '../utils/sessionMatching';
import { StructuredDescription } from '../components/common/StructuredDescription';
import '../styles/health.css';

export interface HealthCoachViewProps {
  initialAnchor?: string | null;
  onClearAnchor?: () => void;
}

// SVG Geometry Constants
const SLEEP_SVG_W = 600;
const SLEEP_SVG_H = 196;
const SLEEP_PAD_L = 36;
const SLEEP_PAD_R = 14;
const SLEEP_PAD_T = 16;
const SLEEP_PAD_B = 26;
const SLEEP_PLOT_W = SLEEP_SVG_W - SLEEP_PAD_L - SLEEP_PAD_R;
const SLEEP_PLOT_H = SLEEP_SVG_H - SLEEP_PAD_T - SLEEP_PAD_B;
const MAX_SLEEP_SECS = 10 * 3600;
const MIN_SLEEP_SECS = 4 * 3600;

function sleepY(secs: number): number {
  const clamped = Math.max(MIN_SLEEP_SECS, Math.min(MAX_SLEEP_SECS, secs));
  const ratio = (clamped - MIN_SLEEP_SECS) / (MAX_SLEEP_SECS - MIN_SLEEP_SECS);
  return SLEEP_PAD_T + SLEEP_PLOT_H - ratio * SLEEP_PLOT_H;
}

const TENDON_SVG_W = 600;
const TENDON_SVG_H = 186;
const TENDON_PAD_L = 30;
const TENDON_PAD_R = 14;
const TENDON_PAD_T = 14;
const TENDON_PAD_B = 26;
const TENDON_PLOT_W = TENDON_SVG_W - TENDON_PAD_L - TENDON_PAD_R;
const TENDON_PLOT_H = TENDON_SVG_H - TENDON_PAD_T - TENDON_PAD_B;

function tendonX(dayIndex: number): number {
  return TENDON_PAD_L + (dayIndex / 29) * TENDON_PLOT_W;
}

function tendonY(score: number): number {
  const clamped = Math.max(0, Math.min(10, score));
  return TENDON_PAD_T + TENDON_PLOT_H - (clamped / 10) * TENDON_PLOT_H;
}

interface PainStatusInfo {
  tier: 'ok' | 'warn' | 'alert' | 'unset';
  label: string;
  badgeClass: string;
  color: string;
}

function getPainStatus(score: number | null): PainStatusInfo {
  if (score === null) {
    return {
      tier: 'unset',
      label: 'Non évalué',
      badgeClass: 'badge',
      color: 'var(--border-strong)',
    };
  }
  if (score < 2) {
    return {
      tier: 'ok',
      label: '0–1 Serein',
      badgeClass: 'badge-ok',
      color: 'var(--status-ok)',
    };
  }
  if (score < 4) {
    return {
      tier: 'warn',
      label: '2–3 Seuil HSR toléré',
      badgeClass: 'badge-warn',
      color: 'var(--status-warn)',
    };
  }
  return {
    tier: 'alert',
    label: '4+ Alerte surcharge',
    badgeClass: 'badge-alert',
    color: 'var(--status-alert)',
  };
}

function getStiffnessLabel(stiffness: MorningStiffness): string {
  if (stiffness === 'ok') return 'OK / aucune';
  if (stiffness === 'mild') return 'Légère (<10 min)';
  return 'Raide / sensibilité';
}

function addDaysIso(baseIso: string, deltaDays: number): string {
  const parts = /^(\d{4})-(\d{2})-(\d{2})$/.exec(baseIso);
  if (!parts) return baseIso;
  const dt = new Date(Date.UTC(Number(parts[1]), Number(parts[2]) - 1, Number(parts[3])));
  dt.setUTCDate(dt.getUTCDate() + deltaDays);
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

interface ScaleMetricConfig {
  key: 'fatigue' | 'soreness' | 'mood' | 'stress' | 'sleepQuality';
  label: string;
  options: Array<{ value: number; text: string }>;
}

const WELLNESS_SCALE_CONFIG: ScaleMetricConfig[] = [
  {
    key: 'fatigue',
    label: 'Fatigue',
    options: [
      { value: 1, text: 'Faible' },
      { value: 2, text: 'Modérée' },
      { value: 3, text: 'Élevée' },
      { value: 4, text: 'Extrême' },
    ],
  },
  {
    key: 'soreness',
    label: 'Courbatures',
    options: [
      { value: 1, text: 'Faibles' },
      { value: 2, text: 'Modérées' },
      { value: 3, text: 'Élevées' },
      { value: 4, text: 'Extrêmes' },
    ],
  },
  {
    key: 'mood',
    label: 'Humeur',
    options: [
      { value: 1, text: 'Au top' },
      { value: 2, text: 'Bonne' },
      { value: 3, text: 'Neutre' },
      { value: 4, text: 'Basse' },
    ],
  },
  {
    key: 'stress',
    label: 'Stress',
    options: [
      { value: 1, text: 'Faible' },
      { value: 2, text: 'Modéré' },
      { value: 3, text: 'Élevé' },
      { value: 4, text: 'Extrême' },
    ],
  },
  {
    key: 'sleepQuality',
    label: 'Qualité sommeil',
    options: [
      { value: 1, text: 'Excellent' },
      { value: 2, text: 'Bon' },
      { value: 3, text: 'Moyen' },
      { value: 4, text: 'Mauvais' },
    ],
  },
];

const PAIN_STEPS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

interface SleepDayPoint {
  dateIso: string;
  sleepSecs: number | null;
  sleepScore: number | null;
  sleepQuality: number | null;
}

interface BiometricDayPoint {
  dateIso: string;
  index: number;
  hrv: number | null;
  restingHR: number | null;
  sleepSecs: number | null;
  sleepScore: number | null;
}

type BiometricChartMode = 'both' | 'hrv' | 'rhr';

interface TendonDayPoint {
  dateIso: string;
  index: number;
  achillesPain: number | null;
  itbPain: number | null;
  morningStiffness: MorningStiffness | null;
}

type JournalFilter = 'all' | 'note' | 'wellness';

interface JournalFeedItem {
  id: string;
  kind: 'note' | 'wellness';
  dateIso: string;
  title: string;
  body: string;
  achillesPain?: number | null;
  itbPain?: number | null;
  morningStiffness?: MorningStiffness | null;
  fatigue?: number | null;
  soreness?: number | null;
  sleepSecs?: number | null;
}

export function HealthCoachView({ initialAnchor, onClearAnchor }: HealthCoachViewProps = {}) {
  const {
    athlete,
    wellness,
    events,
    syncMode,
    isSyncing,
    hasPendingLocalChanges,
    submitCheckin,
    addCoachNote,
  } = useTraining();

  const todayIso = useMemo(() => toLocalDateIso(), []);

  useEffect(() => {
    if (initialAnchor === 'trends') {
      const target = document.getElementById('health-trends');
      if (target) {
        window.setTimeout(() => {
          target.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }, 60);
      }
      onClearAnchor?.();
    }
  }, [initialAnchor, onClearAnchor]);

  // Check-in form state (starts unset on blank dates)
  const [selectedDate, setSelectedDate] = useState<string>(todayIso);
  const [achillesPain, setAchillesPain] = useState<number | null>(null);
  const [itbPain, setItbPain] = useState<number | null>(null);
  const [morningStiffness, setMorningStiffness] = useState<MorningStiffness | null>(null);
  const [fatigue, setFatigue] = useState<number | null>(null);
  const [soreness, setSoreness] = useState<number | null>(null);
  const [mood, setMood] = useState<number | null>(null);
  const [stress, setStress] = useState<number | null>(null);
  const [sleepQuality, setSleepQuality] = useState<number | null>(null);
  const [freeNotes, setFreeNotes] = useState<string>('');
  const [isSubmittingCheckin, setIsSubmittingCheckin] = useState<boolean>(false);
  const [checkinFeedback, setCheckinFeedback] = useState<{
    tone: 'ok' | 'warn' | 'alert';
    message: string;
  } | null>(null);

  // Chart interactive inspection states
  const [selectedBioDate, setSelectedBioDate] = useState<string | null>(null);
  const [bioChartMode, setBioChartMode] = useState<BiometricChartMode>('both');
  const [selectedSleepDate, setSelectedSleepDate] = useState<string | null>(null);
  const [selectedTendonDate, setSelectedTendonDate] = useState<string | null>(null);

  // Coach journal form & filter states
  const [noteDate, setNoteDate] = useState<string>(todayIso);
  const [noteTitle, setNoteTitle] = useState<string>('');
  const [noteDescription, setNoteDescription] = useState<string>('');
  const [isSubmittingNote, setIsSubmittingNote] = useState<boolean>(false);
  const [noteFeedback, setNoteFeedback] = useState<{
    tone: 'ok' | 'warn' | 'alert';
    message: string;
  } | null>(null);
  const [journalFilter, setJournalFilter] = useState<JournalFilter>('all');

  const wellnessByDate = useMemo(() => {
    const map = new Map<string, WellnessEntry>();
    for (const entry of wellness) {
      map.set(entry.id, entry);
    }
    return map;
  }, [wellness]);

  const matchedEntry = wellnessByDate.get(selectedDate);
  const hydrationKey = `${selectedDate}|${matchedEntry?.comments ?? ''}|${matchedEntry?.fatigue ?? ''}|${matchedEntry?.soreness ?? ''}|${matchedEntry?.mood ?? ''}|${matchedEntry?.stress ?? ''}|${matchedEntry?.sleepQuality ?? ''}`;
  const [prevHydrationKey, setPrevHydrationKey] = useState<string>('');

  if (hydrationKey !== prevHydrationKey) {
    setPrevHydrationKey(hydrationKey);
    const meta = parseCoachComments(matchedEntry?.comments);
    setAchillesPain(meta.achillesPain);
    setItbPain(meta.itbPain);
    setMorningStiffness(meta.morningStiffness);
    setFreeNotes(meta.freeNotes ?? '');
    setFatigue(matchedEntry?.fatigue ?? null);
    setSoreness(matchedEntry?.soreness ?? null);
    setMood(matchedEntry?.mood ?? null);
    setStress(matchedEntry?.stress ?? null);
    setSleepQuality(matchedEntry?.sleepQuality ?? null);
  }

  const handleDateChange = (nextDate: string): void => {
    if (!nextDate) return;
    setSelectedDate(nextDate);
    setCheckinFeedback(null);
  };

  const handleQuickAllClear = (): void => {
    setAchillesPain(0);
    setItbPain(0);
    setMorningStiffness('ok');
    setCheckinFeedback(null);
  };

  const handleCheckinSubmit = async (e: FormEvent): Promise<void> => {
    e.preventDefault();
    const hasAnyInput =
      achillesPain !== null ||
      itbPain !== null ||
      morningStiffness !== null ||
      fatigue !== null ||
      soreness !== null ||
      mood !== null ||
      stress !== null ||
      sleepQuality !== null ||
      freeNotes.trim().length > 0;

    if (!hasAnyInput) {
      setCheckinFeedback({
        tone: 'warn',
        message: "Renseigne au moins un indicateur ou une note avant d'enregistrer.",
      });
      return;
    }

    setIsSubmittingCheckin(true);
    setCheckinFeedback(null);
    try {
      const res = await submitCheckin({
        dateIso: selectedDate,
        achillesPain,
        itbPain,
        morningStiffness,
        fatigue,
        soreness,
        mood,
        stress,
        sleepQuality,
        freeNotes,
      });

      if (res.synced) {
        setCheckinFeedback({
          tone: 'ok',
          message: 'Synchronisé avec Intervals.icu',
        });
      } else if (res.ok && res.error) {
        setCheckinFeedback({
          tone: 'warn',
          message: `Enregistré localement (${res.error}) — prêt à synchroniser dès connexion`,
        });
      } else if (res.ok) {
        setCheckinFeedback({
          tone: 'ok',
          message: 'Enregistré localement — prêt à synchroniser dès connexion',
        });
      } else {
        setCheckinFeedback({
          tone: 'alert',
          message: res.error ?? "Impossible d'enregistrer le check-in.",
        });
      }
    } finally {
      setIsSubmittingCheckin(false);
    }
  };

  const handleMetricToggle = (
    key: ScaleMetricConfig['key'],
    value: number | null
  ): void => {
    const toggle = (prev: number | null): number | null =>
      value === null ? null : prev === value ? null : value;

    switch (key) {
      case 'fatigue':
        setFatigue(toggle);
        break;
      case 'soreness':
        setSoreness(toggle);
        break;
      case 'mood':
        setMood(toggle);
        break;
      case 'stress':
        setStress(toggle);
        break;
      case 'sleepQuality':
        setSleepQuality(toggle);
        break;
    }
  };

  const getMetricValue = (key: ScaleMetricConfig['key']): number | null => {
    switch (key) {
      case 'fatigue':
        return fatigue;
      case 'soreness':
        return soreness;
      case 'mood':
        return mood;
      case 'stress':
        return stress;
      case 'sleepQuality':
        return sleepQuality;
    }
  };

  // Build 30-day window anchored on todayIso
  const dates30 = useMemo<string[]>(() => {
    const list: string[] = [];
    for (let i = 29; i >= 0; i--) {
      list.push(addDaysIso(todayIso, -i));
    }
    return list;
  }, [todayIso]);

  const sleepSeries = useMemo<SleepDayPoint[]>(() => {
    return dates30.map((dateIso) => {
      const entry = wellnessByDate.get(dateIso);
      return {
        dateIso,
        sleepSecs: entry?.sleepSecs ?? null,
        sleepScore: entry?.sleepScore ?? null,
        sleepQuality: entry?.sleepQuality ?? null,
      };
    });
  }, [dates30, wellnessByDate]);

  const sleepStats = useMemo(() => {
    const valid = sleepSeries.filter(
      (d): d is SleepDayPoint & { sleepSecs: number } =>
        d.sleepSecs != null && d.sleepSecs > 0
    );
    if (valid.length === 0) {
      return { avgSecs: null, count: 0, targetMetCount: 0 };
    }
    const sum = valid.reduce((acc, item) => acc + item.sleepSecs, 0);
    const targetMetCount = valid.filter((item) => item.sleepSecs >= 27000).length;
    return {
      avgSecs: Math.round(sum / valid.length),
      count: valid.length,
      targetMetCount,
    };
  }, [sleepSeries]);

  const biometricSeries = useMemo<BiometricDayPoint[]>(() => {
    return dates30.map((dateIso, index) => {
      const entry = wellnessByDate.get(dateIso);
      return {
        dateIso,
        index,
        hrv: entry?.hrv != null && entry.hrv > 0 ? entry.hrv : null,
        restingHR: entry?.restingHR != null && entry.restingHR > 0 ? entry.restingHR : null,
        sleepSecs: entry?.sleepSecs != null && entry.sleepSecs > 0 ? entry.sleepSecs : null,
        sleepScore: entry?.sleepScore != null && entry.sleepScore > 0 ? entry.sleepScore : null,
      };
    });
  }, [dates30, wellnessByDate]);

  const biometricStats = useMemo(() => {
    const hrvVals = biometricSeries
      .map((p) => p.hrv)
      .filter((v): v is number => v !== null);
    const rhrVals = biometricSeries
      .map((p) => p.restingHR)
      .filter((v): v is number => v !== null);
    const scoreVals = biometricSeries
      .map((p) => p.sleepScore)
      .filter((v): v is number => v !== null);

    const rev = [...biometricSeries].reverse();
    const latestHrvPoint = rev.find((p) => p.hrv !== null) ?? null;
    const latestRhrPoint = rev.find((p) => p.restingHR !== null) ?? null;
    const latestScorePoint = rev.find((p) => p.sleepScore !== null) ?? null;
    const latestSleepPoint = rev.find((p) => p.sleepSecs !== null) ?? null;

    const hrvAvg =
      hrvVals.length > 0
        ? hrvVals.reduce((acc, v) => acc + v, 0) / hrvVals.length
        : null;
    const hrvStd =
      hrvVals.length >= 3 && hrvAvg !== null
        ? Math.sqrt(
            hrvVals.reduce((acc, v) => acc + (v - hrvAvg) ** 2, 0) / hrvVals.length
          )
        : null;

    const rhrAvg =
      rhrVals.length > 0
        ? rhrVals.reduce((acc, v) => acc + v, 0) / rhrVals.length
        : null;
    const sleepScoreAvg =
      scoreVals.length > 0
        ? Math.round(scoreVals.reduce((acc, v) => acc + v, 0) / scoreVals.length)
        : null;

    const latestHrv = latestHrvPoint?.hrv ?? null;
    let hrvStatus = { label: 'Aucune mesure', badgeClass: 'badge' };
    if (latestHrv !== null) {
      if (hrvVals.length < 5) {
        hrvStatus = {
          label: `Ligne de base (${hrvVals.length} j.)`,
          badgeClass: 'badge badge-strength',
        };
      } else if (hrvAvg !== null) {
        const threshold = Math.max(3, hrvStd ?? 4);
        if (latestHrv >= hrvAvg + threshold * 0.5) {
          hrvStatus = { label: 'Bonne récup.', badgeClass: 'badge badge-ok' };
        } else if (latestHrv >= hrvAvg - threshold) {
          hrvStatus = { label: 'Dans la normale', badgeClass: 'badge badge-ok' };
        } else {
          hrvStatus = { label: 'En baisse · vigilance', badgeClass: 'badge badge-warn' };
        }
      }
    }

    const latestRhr = latestRhrPoint?.restingHR ?? athlete?.icu_resting_hr ?? null;
    let rhrStatus = { label: 'Aucune mesure', badgeClass: 'badge' };
    if (latestRhr !== null) {
      if (rhrVals.length < 3 || rhrAvg === null) {
        rhrStatus = { label: 'Référence Garmin', badgeClass: 'badge badge-strength' };
      } else if (latestRhr - rhrAvg >= 3) {
        rhrStatus = { label: 'En hausse · vigilance', badgeClass: 'badge badge-warn' };
      } else {
        rhrStatus = { label: 'Stable', badgeClass: 'badge badge-ok' };
      }
    }

    return {
      latestHrv,
      hrvCount: hrvVals.length,
      hrvAvg,
      hrvStd,
      hrvStatus,
      latestRhr,
      rhrCount: rhrVals.length,
      rhrAvg,
      rhrStatus,
      latestSleepScore: latestScorePoint?.sleepScore ?? null,
      latestSleepSecs: latestSleepPoint?.sleepSecs ?? null,
      sleepScoreAvg,
      hasAnyBio: hrvVals.length > 0 || rhrVals.length > 0,
    };
  }, [athlete?.icu_resting_hr, biometricSeries]);

  const activeBioPoint = useMemo(() => {
    if (selectedBioDate) {
      return biometricSeries.find((p) => p.dateIso === selectedBioDate) ?? null;
    }
    const rev = [...biometricSeries].reverse();
    return (
      rev.find((p) => p.hrv !== null || p.restingHR !== null) ??
      rev.find((p) => p.sleepSecs !== null) ??
      null
    );
  }, [biometricSeries, selectedBioDate]);

  const bioGeometry = useMemo(() => {
    const hrvPts = biometricSeries.filter(
      (p): p is BiometricDayPoint & { hrv: number } => p.hrv !== null
    );
    const rhrPts = biometricSeries.filter(
      (p): p is BiometricDayPoint & { restingHR: number } => p.restingHR !== null
    );

    const hrvVals = hrvPts.map((p) => p.hrv);
    const minHrv = hrvVals.length > 0 ? Math.min(...hrvVals) : 35;
    const maxHrv = hrvVals.length > 0 ? Math.max(...hrvVals) : 65;
    const hrvLow = Math.max(10, Math.floor((minHrv - 8) / 5) * 5);
    const hrvHigh = Math.max(hrvLow + 15, Math.ceil((maxHrv + 8) / 5) * 5);

    const rhrVals = rhrPts.map((p) => p.restingHR);
    const minRhr = rhrVals.length > 0 ? Math.min(...rhrVals) : 48;
    const maxRhr = rhrVals.length > 0 ? Math.max(...rhrVals) : 64;
    const rhrLow = Math.max(30, Math.floor((minRhr - 5) / 2) * 2);
    const rhrHigh = Math.max(rhrLow + 10, Math.ceil((maxRhr + 5) / 2) * 2);

    const yForHrv = (val: number): number => {
      const ratio = (val - hrvLow) / Math.max(1, hrvHigh - hrvLow);
      return SLEEP_PAD_T + SLEEP_PLOT_H - ratio * SLEEP_PLOT_H;
    };
    const yForRhr = (val: number): number => {
      const ratio = (val - rhrLow) / Math.max(1, rhrHigh - rhrLow);
      return SLEEP_PAD_T + SLEEP_PLOT_H - ratio * SLEEP_PLOT_H;
    };

    const hrvPolyline =
      hrvPts.length >= 2
        ? hrvPts.map((p) => `${tendonX(p.index).toFixed(1)},${yForHrv(p.hrv).toFixed(1)}`).join(' ')
        : '';
    const rhrPolyline =
      rhrPts.length >= 2
        ? rhrPts
            .map((p) => `${tendonX(p.index).toFixed(1)},${yForRhr(p.restingHR).toFixed(1)}`)
            .join(' ')
        : '';

    return {
      hrvPts,
      rhrPts,
      hrvLow,
      hrvHigh,
      rhrLow,
      rhrHigh,
      yForHrv,
      yForRhr,
      hrvPolyline,
      rhrPolyline,
    };
  }, [biometricSeries]);

  const tendonSeries = useMemo<TendonDayPoint[]>(() => {
    const points: TendonDayPoint[] = [];
    dates30.forEach((dateIso, index) => {
      const entry = wellnessByDate.get(dateIso);
      if (!entry?.comments) return;
      const meta = parseCoachComments(entry.comments);
      if (
        meta.achillesPain !== null ||
        meta.itbPain !== null ||
        meta.morningStiffness !== null
      ) {
        points.push({
          dateIso,
          index,
          achillesPain: meta.achillesPain,
          itbPain: meta.itbPain,
          morningStiffness: meta.morningStiffness,
        });
      }
    });
    return points;
  }, [dates30, wellnessByDate]);

  const activeSleepPoint = useMemo(() => {
    if (selectedSleepDate) {
      return sleepSeries.find((p) => p.dateIso === selectedSleepDate) ?? null;
    }
    const reversed = [...sleepSeries].reverse();
    return reversed.find((p) => p.sleepSecs != null && p.sleepSecs > 0) ?? null;
  }, [selectedSleepDate, sleepSeries]);

  const activeTendonPoint = useMemo(() => {
    if (selectedTendonDate) {
      return tendonSeries.find((p) => p.dateIso === selectedTendonDate) ?? null;
    }
    return tendonSeries.length > 0 ? tendonSeries[tendonSeries.length - 1] : null;
  }, [selectedTendonDate, tendonSeries]);

  // Coach Journal Feed (NOTE events + wellness entries with comments/check-in)
  const journalFeed = useMemo<JournalFeedItem[]>(() => {
    const items: JournalFeedItem[] = [];

    const noteEvents = events.filter(
      (ev: CalendarEvent) => ev.category === 'NOTE' && !isStrengthNoteEvent(ev)
    );
    for (const ev of noteEvents) {
      const dateIso = ev.start_date_local.slice(0, 10);
      items.push({
        id: `note-${String(ev.id)}`,
        kind: 'note',
        dateIso,
        title: ev.name || 'Note coach',
        body: ev.description?.trim() || '—',
      });
    }

    for (const entry of wellness) {
      if (!entry.comments || !entry.comments.trim()) continue;
      const meta = parseCoachComments(entry.comments);
      const hasTendonMeta =
        meta.achillesPain !== null ||
        meta.itbPain !== null ||
        meta.morningStiffness !== null;

      if (!hasTendonMeta && !meta.freeNotes) continue;

      items.push({
        id: `wellness-${entry.id}`,
        kind: 'wellness',
        dateIso: entry.id,
        title: hasTendonMeta ? 'Check-in Tendon & Forme' : 'Note bien-être',
        body: meta.freeNotes || 'Check-in chiffré sans commentaire libre.',
        achillesPain: meta.achillesPain,
        itbPain: meta.itbPain,
        morningStiffness: meta.morningStiffness,
        fatigue: entry.fatigue,
        soreness: entry.soreness,
        sleepSecs: entry.sleepSecs,
      });
    }

    items.sort((a, b) => {
      const dateCmp = b.dateIso.localeCompare(a.dateIso);
      if (dateCmp !== 0) return dateCmp;
      if (a.kind !== b.kind) return a.kind === 'note' ? -1 : 1;
      return b.id.localeCompare(a.id);
    });

    if (journalFilter === 'all') return items;
    return items.filter((item) => item.kind === journalFilter);
  }, [events, wellness, journalFilter]);

  const handleNoteSubmit = async (e: FormEvent): Promise<void> => {
    e.preventDefault();
    const cleanTitle = noteTitle.trim();
    const cleanDesc = noteDescription.trim();
    if (!cleanTitle && !cleanDesc) {
      setNoteFeedback({
        tone: 'warn',
        message: 'Ajoute un titre ou un message avant d’enregistrer la note.',
      });
      return;
    }

    setIsSubmittingNote(true);
    setNoteFeedback(null);
    try {
      const res = await addCoachNote(
        noteDate || todayIso,
        cleanTitle || 'Note athlète / coach',
        cleanDesc || cleanTitle
      );
      if (res.synced) {
        setNoteFeedback({
          tone: 'ok',
          message: 'Note ajoutée au calendrier Intervals.icu.',
        });
        setNoteTitle('');
        setNoteDescription('');
      } else if (res.ok) {
        setNoteFeedback({
          tone: res.error ? 'warn' : 'ok',
          message: res.error
            ? `Note enregistrée localement (${res.error}).`
            : 'Note enregistrée localement — prête à synchroniser dès connexion.',
        });
        setNoteTitle('');
        setNoteDescription('');
      } else {
        setNoteFeedback({
          tone: 'alert',
          message: res.error ?? "Impossible d'ajouter la note.",
        });
      }
    } finally {
      setIsSubmittingNote(false);
    }
  };

  const achillesStatus = getPainStatus(achillesPain);
  const itbStatus = getPainStatus(itbPain);
  const hasExistingForDate = Boolean(
    matchedEntry &&
      (matchedEntry.comments?.trim() ||
        matchedEntry.fatigue != null ||
        matchedEntry.soreness != null ||
        matchedEntry.mood != null ||
        matchedEntry.stress != null ||
        matchedEntry.sleepQuality != null)
  );

  const achillesPolyline = useMemo(() => {
    const pts = tendonSeries.filter(
      (p): p is TendonDayPoint & { achillesPain: number } => p.achillesPain !== null
    );
    if (pts.length < 2) return '';
    return pts.map((p) => `${tendonX(p.index).toFixed(1)},${tendonY(p.achillesPain).toFixed(1)}`).join(' ');
  }, [tendonSeries]);

  const itbPolyline = useMemo(() => {
    const pts = tendonSeries.filter(
      (p): p is TendonDayPoint & { itbPain: number } => p.itbPain !== null
    );
    if (pts.length < 2) return '';
    return pts.map((p) => `${tendonX(p.index).toFixed(1)},${tendonY(p.itbPain).toFixed(1)}`).join(' ');
  }, [tendonSeries]);

  return (
    <div className="view-stack health-view">
      {/* Header */}
      <header className="view-header">
        <div>
          <h1>Santé &amp; Coach</h1>
          <p className="view-subtitle">
            Check-in Achille / Essuie-glace, récupération et journal partagé avec ton coach
          </p>
        </div>
        <div className="health-header-badges">
          <span className={`badge ${syncMode === 'live' ? 'badge-ok' : 'badge-warn'}`}>
            {syncMode === 'live' ? 'Synchro Live Intervals.icu' : 'Mode Aperçu local'}
          </span>
          {hasPendingLocalChanges && (
            <span className="badge badge-warn">Modifications locales en attente</span>
          )}
        </div>
      </header>

      {/* Top Grid: Quick Check-in + 30d Health Trends */}
      <div className="health-top-grid">
        {/* Check-in Quotidien Rapide */}
        <section className="card checkin-card" aria-labelledby="checkin-heading">
          <div className="card-header" style={{ marginBottom: 0 }}>
            <div>
              <div className="card-kicker">Routine quotidienne · Pixel 11 Pro</div>
              <h2 id="checkin-heading" className="card-title" style={{ marginTop: 3 }}>
                Check-in Quotidien Rapide
              </h2>
            </div>
            <span className={`badge ${hasExistingForDate ? 'badge-accent' : ''}`}>
              {hasExistingForDate ? 'Entrée existante' : 'Nouveau check-in'}
            </span>
          </div>

          <form onSubmit={(e) => void handleCheckinSubmit(e)} className="checkin-card">
            {/* Date Picker Bar */}
            <div className="checkin-date-bar">
              <div className="checkin-date-controls">
                <button
                  type="button"
                  className="icon-btn"
                  aria-label="Jour précédent"
                  onClick={() => handleDateChange(addDaysIso(selectedDate, -1))}
                >
                  <ChevronLeft size={18} />
                </button>
                <label className="sr-only" htmlFor="checkin-date">
                  Date du check-in
                </label>
                <input
                  id="checkin-date"
                  type="date"
                  className="input checkin-date-input"
                  value={selectedDate}
                  max={addDaysIso(todayIso, 2)}
                  onChange={(e) => handleDateChange(e.target.value)}
                />
                <button
                  type="button"
                  className="icon-btn"
                  aria-label="Jour suivant"
                  onClick={() => handleDateChange(addDaysIso(selectedDate, 1))}
                  disabled={selectedDate >= todayIso}
                >
                  <ChevronRight size={18} />
                </button>
              </div>
              <div className="checkin-date-meta">
                <span className="badge">
                  <Calendar size={13} aria-hidden="true" />
                  {formatDateFr(selectedDate, 'medium')}
                </span>
                {selectedDate !== todayIso && (
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => handleDateChange(todayIso)}
                  >
                    Aujourd&apos;hui
                  </button>
                )}
              </div>
            </div>

            {/* Quick 1-tap All-Clear + Tactile Pain Pips (0–10) */}
            <div className="pain-sliders-stack">
              <div className="checkin-quick-row">
                <span style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                  Évaluation tendon &amp; genou (optionnelle si note libre)
                </span>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm checkin-all-clear-btn"
                  onClick={handleQuickAllClear}
                >
                  <CheckCircle2 size={14} aria-hidden="true" />
                  Tout RAS (0/10 · Matin OK)
                </button>
              </div>

              {/* Achilles Pips */}
              <div className={`pain-slider-card is-${achillesStatus.tier}`}>
                <div className="pain-slider-top">
                  <div>
                    <span className="pain-slider-title">Tendon d&apos;Achille droit</span>
                    <p className="pain-slider-sub">
                      Gêne à la marche, au réveil ou pendant le footing (re-cliquer pour effacer)
                    </p>
                  </div>
                  <div className="pain-slider-readout">
                    <span className={`badge ${achillesStatus.badgeClass}`}>
                      {achillesStatus.label}
                    </span>
                    <span className={`pain-score-value is-${achillesStatus.tier}`}>
                      {achillesPain !== null ? `${achillesPain}/10` : '—'}
                    </span>
                  </div>
                </div>

                <div className="pain-scale-pips" role="group" aria-label="Score douleur Achille 0 à 10">
                  {PAIN_STEPS.map((step) => {
                    const stepTier = getPainStatus(step).tier;
                    const active = achillesPain !== null && Math.round(achillesPain) === step;
                    return (
                      <button
                        key={step}
                        type="button"
                        aria-pressed={active}
                        className={`pain-pip-btn ${active ? `is-active is-${stepTier}` : ''}`}
                        onClick={() =>
                          setAchillesPain((prev) =>
                            prev !== null && Math.round(prev) === step ? null : step
                          )
                        }
                      >
                        {step}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* ITB / TFL Pips */}
              <div className={`pain-slider-card is-${itbStatus.tier}`}>
                <div className="pain-slider-top">
                  <div>
                    <span className="pain-slider-title">Essuie-glace / Genou TFL droit</span>
                    <p className="pain-slider-sub">
                      Sensibilité face externe du genou / bandelette ilio-tibiale
                    </p>
                  </div>
                  <div className="pain-slider-readout">
                    <span className={`badge ${itbStatus.badgeClass}`}>{itbStatus.label}</span>
                    <span className={`pain-score-value is-${itbStatus.tier}`}>
                      {itbPain !== null ? `${itbPain}/10` : '—'}
                    </span>
                  </div>
                </div>

                <div
                  className="pain-scale-pips"
                  role="group"
                  aria-label="Score douleur Essuie-glace 0 à 10"
                >
                  {PAIN_STEPS.map((step) => {
                    const stepTier = getPainStatus(step).tier;
                    const active = itbPain !== null && Math.round(itbPain) === step;
                    return (
                      <button
                        key={step}
                        type="button"
                        aria-pressed={active}
                        className={`pain-pip-btn ${active ? `is-active is-${stepTier}` : ''}`}
                        onClick={() =>
                          setItbPain((prev) =>
                            prev !== null && Math.round(prev) === step ? null : step
                          )
                        }
                      >
                        {step}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Morning Stiffness Segmented Control */}
            <div className="field-group">
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                <span className="field-label">Raideur matinale au réveil (premiers pas)</span>
                <button
                  type="button"
                  className="wellness-metric-clear"
                  disabled={morningStiffness === null}
                  onClick={() => setMorningStiffness(null)}
                >
                  {morningStiffness === null ? 'Non renseigné' : 'Effacer (—)'}
                </button>
              </div>
              <div
                className="stiffness-group"
                role="group"
                aria-label="Raideur matinale au réveil"
              >
                {(
                  [
                    { value: 'ok', label: 'OK / aucune' },
                    { value: 'mild', label: 'Légère (<10 min)' },
                    { value: 'stiff', label: 'Raide / sensibilité' },
                  ] as const
                ).map((opt) => {
                  const isActive = morningStiffness === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      aria-pressed={isActive}
                      className={`stiffness-btn ${isActive ? `is-active is-${opt.value}` : ''}`}
                      onClick={() =>
                        setMorningStiffness((prev) => (prev === opt.value ? null : opt.value))
                      }
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Intervals.icu 1-4 General Indicators */}
            <div className="field-group">
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                <span className="field-label">Indicateurs généraux (échelle Intervals.icu 1–4)</span>
                <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                  Optionnel
                </span>
              </div>

              <div className="wellness-metrics-grid">
                {WELLNESS_SCALE_CONFIG.map((metric) => {
                  const currentVal = getMetricValue(metric.key);
                  return (
                    <div key={metric.key} className="wellness-metric-row">
                      <div className="wellness-metric-header">
                        <span className="wellness-metric-name">{metric.label}</span>
                        <button
                          type="button"
                          className="wellness-metric-clear"
                          disabled={currentVal === null}
                          onClick={() => handleMetricToggle(metric.key, null)}
                        >
                          {currentVal === null ? 'Non renseigné' : 'Effacer (—)'}
                        </button>
                      </div>
                      <div
                        className="wellness-pills-row"
                        role="group"
                        aria-label={metric.label}
                      >
                        {metric.options.map((opt) => {
                          const active = currentVal === opt.value;
                          return (
                            <button
                              key={opt.value}
                              type="button"
                              aria-pressed={active}
                              className={`wellness-pill-btn level-${opt.value} ${
                                active ? 'is-active' : ''
                              }`}
                              onClick={() => handleMetricToggle(metric.key, opt.value)}
                            >
                              <span className="wellness-pill-num">{opt.value}</span>
                              <span>{opt.text}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Free Notes */}
            <div className="field-group">
              <label htmlFor="checkin-notes" className="field-label">
                Notes libres du jour
              </label>
              <textarea
                id="checkin-notes"
                className="textarea"
                placeholder="Ex. : HSR réalisé le matin, légère tension sur les 500 premiers mètres puis fluide, bonnes sensations globales..."
                value={freeNotes}
                onChange={(e) => setFreeNotes(e.target.value)}
              />
            </div>

            {/* Submit & Feedback */}
            <div className="checkin-submit-row">
              <button
                type="submit"
                className="btn btn-primary checkin-submit-btn"
                disabled={isSubmittingCheckin || isSyncing}
              >
                {isSubmittingCheckin ? (
                  <>
                    <RefreshCw size={18} className="health-spin" aria-hidden="true" />
                    Enregistrement...
                  </>
                ) : (
                  <>
                    <CheckCircle2 size={18} aria-hidden="true" />
                    Enregistrer &amp; Synchroniser
                  </>
                )}
              </button>

              {checkinFeedback && (
                <div className={`notice-banner is-${checkinFeedback.tone}`} role="status">
                  {checkinFeedback.tone === 'ok' ? (
                    <CheckCircle2 size={18} style={{ flexShrink: 0, marginTop: 1 }} />
                  ) : (
                    <AlertTriangle size={18} style={{ flexShrink: 0, marginTop: 1 }} />
                  )}
                  <span>{checkinFeedback.message}</span>
                </div>
              )}
            </div>
          </form>
        </section>

        {/* Tendances Santé (30 derniers jours) */}
        <section id="health-trends" className="trends-stack" aria-label="Tendances santé sur 30 jours">
          {/* Biometrics: HRV, Resting HR & Sleep Score */}
          <article className="card health-chart-wrap" aria-label="Biométrie et récupération">
            <div className="biometrics-toolbar">
              <div>
                <div className="card-kicker">Biométrie Garmin · 30 derniers jours</div>
                <h2 className="card-title" style={{ marginTop: 3 }}>
                  <HeartPulse
                    size={17}
                    aria-hidden="true"
                    style={{ display: 'inline', verticalAlign: '-3px', marginRight: 6 }}
                  />
                  HRV, FC de repos &amp; Sommeil
                </h2>
              </div>

              <div className="segmented" role="group" aria-label="Affichage biométrique">
                <button
                  type="button"
                  className={`segmented-btn ${bioChartMode === 'both' ? 'is-active' : ''}`}
                  onClick={() => setBioChartMode('both')}
                >
                  HRV &amp; FC
                </button>
                <button
                  type="button"
                  className={`segmented-btn ${bioChartMode === 'hrv' ? 'is-active' : ''}`}
                  onClick={() => setBioChartMode('hrv')}
                >
                  HRV seule
                </button>
                <button
                  type="button"
                  className={`segmented-btn ${bioChartMode === 'rhr' ? 'is-active' : ''}`}
                  onClick={() => setBioChartMode('rhr')}
                >
                  FC repos
                </button>
              </div>
            </div>

            <div className="biometrics-summary-grid">
              <div className="biometrics-stat-box">
                <div className="biometrics-stat-head">
                  <span>HRV / VFC</span>
                  <span className={biometricStats.hrvStatus.badgeClass}>
                    {biometricStats.hrvStatus.label}
                  </span>
                </div>
                <div className="biometrics-stat-val">
                  {biometricStats.latestHrv !== null
                    ? Math.round(biometricStats.latestHrv)
                    : '—'}
                  {biometricStats.latestHrv !== null && (
                    <span className="biometrics-stat-unit">ms</span>
                  )}
                </div>
                <div className="biometrics-stat-foot">
                  <span>
                    {biometricStats.hrvAvg !== null
                      ? `Moy. ${Math.round(biometricStats.hrvAvg)} ms (${biometricStats.hrvCount} j.)`
                      : 'En attente de synchro Garmin'}
                  </span>
                </div>
              </div>

              <div className="biometrics-stat-box">
                <div className="biometrics-stat-head">
                  <span>FC de repos</span>
                  <span className={biometricStats.rhrStatus.badgeClass}>
                    {biometricStats.rhrStatus.label}
                  </span>
                </div>
                <div className="biometrics-stat-val">
                  {biometricStats.latestRhr !== null
                    ? Math.round(biometricStats.latestRhr)
                    : '—'}
                  {biometricStats.latestRhr !== null && (
                    <span className="biometrics-stat-unit">bpm</span>
                  )}
                </div>
                <div className="biometrics-stat-foot">
                  <span>
                    {biometricStats.rhrAvg !== null
                      ? `Moy. 30j : ${Math.round(biometricStats.rhrAvg)} bpm`
                      : 'Profil athlète Intervals.icu'}
                  </span>
                </div>
              </div>

              <div className="biometrics-stat-box">
                <div className="biometrics-stat-head">
                  <span>Score sommeil</span>
                  {biometricStats.sleepScoreAvg !== null && (
                    <span className="badge">Moy. {biometricStats.sleepScoreAvg}/100</span>
                  )}
                </div>
                <div className="biometrics-stat-val">
                  {biometricStats.latestSleepScore !== null
                    ? Math.round(biometricStats.latestSleepScore)
                    : '—'}
                  {biometricStats.latestSleepScore !== null && (
                    <span className="biometrics-stat-unit">/100</span>
                  )}
                </div>
                <div className="biometrics-stat-foot">
                  <span>
                    Dernière nuit :{' '}
                    {biometricStats.latestSleepSecs !== null
                      ? formatSleepHours(biometricStats.latestSleepSecs)
                      : '—'}
                  </span>
                </div>
              </div>
            </div>

            {biometricStats.hasAnyBio ? (
              <>
                <div className="chart-legend">
                  {bioChartMode !== 'rhr' && (
                    <span className="chart-legend-item">
                      <span
                        className="chart-swatch-line"
                        style={{ background: 'var(--zone-z2)' }}
                      />
                      HRV (ms)
                    </span>
                  )}
                  {bioChartMode !== 'hrv' && (
                    <span className="chart-legend-item">
                      <span
                        className="chart-swatch-line"
                        style={{ background: 'var(--accent)' }}
                      />
                      FC repos (bpm)
                    </span>
                  )}
                  {bioChartMode !== 'rhr' && biometricStats.hrvAvg !== null && (
                    <span className="chart-legend-item">
                      Moy. HRV {Math.round(biometricStats.hrvAvg)} ms
                    </span>
                  )}
                </div>

                <svg
                  viewBox={`0 0 ${SLEEP_SVG_W} ${SLEEP_SVG_H}`}
                  className="health-chart-svg"
                  role="img"
                  aria-label="Graphique HRV et fréquence cardiaque de repos sur 30 jours"
                >
                  {/* Baseline band (+/- 1 SD) when >= 3 HRV points */}
                  {bioChartMode !== 'rhr' &&
                    biometricStats.hrvAvg !== null &&
                    biometricStats.hrvStd !== null && (
                      <rect
                        x={TENDON_PAD_L}
                        y={bioGeometry.yForHrv(
                          Math.min(
                            bioGeometry.hrvHigh,
                            biometricStats.hrvAvg + Math.max(3, biometricStats.hrvStd)
                          )
                        )}
                        width={TENDON_PLOT_W}
                        height={Math.max(
                          6,
                          bioGeometry.yForHrv(
                            Math.max(
                              bioGeometry.hrvLow,
                              biometricStats.hrvAvg - Math.max(3, biometricStats.hrvStd)
                            )
                          ) -
                            bioGeometry.yForHrv(
                              Math.min(
                                bioGeometry.hrvHigh,
                                biometricStats.hrvAvg + Math.max(3, biometricStats.hrvStd)
                              )
                            )
                        )}
                        fill="var(--status-ok-soft)"
                        opacity={0.55}
                        rx={3}
                      />
                    )}

                  {/* Horizontal reference ticks */}
                  {[0, 0.5, 1].map((frac) => {
                    const y = SLEEP_PAD_T + SLEEP_PLOT_H * (1 - frac);
                    const hrvTick = Math.round(
                      bioGeometry.hrvLow + frac * (bioGeometry.hrvHigh - bioGeometry.hrvLow)
                    );
                    const rhrTick = Math.round(
                      bioGeometry.rhrLow + frac * (bioGeometry.rhrHigh - bioGeometry.rhrLow)
                    );
                    return (
                      <g key={frac}>
                        <line
                          x1={TENDON_PAD_L}
                          x2={TENDON_SVG_W - TENDON_PAD_R}
                          y1={y}
                          y2={y}
                          stroke="var(--border)"
                          strokeWidth={1}
                          strokeDasharray="2 3"
                          opacity={0.75}
                        />
                        {bioChartMode !== 'rhr' && (
                          <text
                            x={TENDON_PAD_L - 6}
                            y={y + 3.5}
                            textAnchor="end"
                            className="health-chart-axis-text"
                            style={{ fill: 'var(--zone-z2)' }}
                          >
                            {hrvTick}
                          </text>
                        )}
                        {bioChartMode !== 'hrv' && (
                          <text
                            x={
                              bioChartMode === 'rhr'
                                ? TENDON_PAD_L - 6
                                : TENDON_SVG_W - TENDON_PAD_R + 4
                            }
                            y={y + 3.5}
                            textAnchor={bioChartMode === 'rhr' ? 'end' : 'start'}
                            className="health-chart-axis-text"
                            style={{ fill: 'var(--accent)' }}
                          >
                            {rhrTick}
                          </text>
                        )}
                      </g>
                    );
                  })}

                  {/* Dashed mean line */}
                  {bioChartMode !== 'rhr' && biometricStats.hrvAvg !== null && (
                    <line
                      x1={TENDON_PAD_L}
                      x2={TENDON_SVG_W - TENDON_PAD_R}
                      y1={bioGeometry.yForHrv(biometricStats.hrvAvg)}
                      y2={bioGeometry.yForHrv(biometricStats.hrvAvg)}
                      stroke="var(--zone-z2)"
                      strokeWidth={1.3}
                      strokeDasharray="5 4"
                      opacity={0.8}
                    />
                  )}
                  {bioChartMode === 'rhr' && biometricStats.rhrAvg !== null && (
                    <line
                      x1={TENDON_PAD_L}
                      x2={TENDON_SVG_W - TENDON_PAD_R}
                      y1={bioGeometry.yForRhr(biometricStats.rhrAvg)}
                      y2={bioGeometry.yForRhr(biometricStats.rhrAvg)}
                      stroke="var(--accent)"
                      strokeWidth={1.3}
                      strokeDasharray="5 4"
                      opacity={0.8}
                    />
                  )}

                  {/* Polylines */}
                  {bioChartMode !== 'rhr' && bioGeometry.hrvPolyline && (
                    <polyline
                      fill="none"
                      stroke="var(--zone-z2)"
                      strokeWidth={2.5}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      points={bioGeometry.hrvPolyline}
                    />
                  )}
                  {bioChartMode !== 'hrv' && bioGeometry.rhrPolyline && (
                    <polyline
                      fill="none"
                      stroke="var(--accent)"
                      strokeWidth={2.5}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      points={bioGeometry.rhrPolyline}
                    />
                  )}

                  {/* Interactive points */}
                  {biometricSeries.map((pt) => {
                    if (pt.hrv === null && pt.restingHR === null) return null;
                    const cx = tendonX(pt.index);
                    const isSelected = activeBioPoint?.dateIso === pt.dateIso;
                    return (
                      <g
                        key={pt.dateIso}
                        style={{ cursor: 'pointer' }}
                        onClick={() => setSelectedBioDate(pt.dateIso)}
                        onMouseEnter={() => setSelectedBioDate(pt.dateIso)}
                      >
                        <rect
                          x={cx - 10}
                          y={SLEEP_PAD_T}
                          width={20}
                          height={SLEEP_PLOT_H}
                          fill="transparent"
                        />
                        {isSelected && (
                          <line
                            x1={cx}
                            x2={cx}
                            y1={SLEEP_PAD_T}
                            y2={SLEEP_PAD_T + SLEEP_PLOT_H}
                            stroke="var(--border-strong)"
                            strokeWidth={1}
                            strokeDasharray="3 3"
                          />
                        )}
                        {bioChartMode !== 'hrv' && pt.restingHR !== null && (
                          <circle
                            cx={cx}
                            cy={bioGeometry.yForRhr(pt.restingHR)}
                            r={isSelected ? 6 : 4.5}
                            fill="var(--accent)"
                            stroke="var(--surface)"
                            strokeWidth={1.8}
                          />
                        )}
                        {bioChartMode !== 'rhr' && pt.hrv !== null && (
                          <circle
                            cx={cx}
                            cy={bioGeometry.yForHrv(pt.hrv)}
                            r={isSelected ? 6 : 4.5}
                            fill="var(--zone-z2)"
                            stroke="var(--surface)"
                            strokeWidth={1.8}
                          />
                        )}
                      </g>
                    );
                  })}

                  {/* X axis labels */}
                  {[0, 7, 14, 21, 29].map((idx) => {
                    const d = dates30[idx];
                    if (!d) return null;
                    return (
                      <text
                        key={d}
                        x={tendonX(idx)}
                        y={SLEEP_SVG_H - 6}
                        textAnchor="middle"
                        className="health-chart-axis-text"
                      >
                        {formatDateFr(d, 'short')}
                      </text>
                    );
                  })}
                </svg>
              </>
            ) : (
              <div className="health-chart-inspect">
                <span>
                  En attente des premières mesures HRV et FC de repos depuis Garmin Connect.
                </span>
              </div>
            )}

            <div className="health-chart-inspect">
              {activeBioPoint &&
              (activeBioPoint.hrv !== null || activeBioPoint.restingHR !== null) ? (
                <>
                  <span>
                    <HeartPulse
                      size={14}
                      aria-hidden="true"
                      style={{ display: 'inline', verticalAlign: '-2px', marginRight: 5 }}
                    />
                    <strong>{formatDateFr(activeBioPoint.dateIso, 'medium')}</strong>
                  </span>
                  <span className="mono">
                    HRV{' '}
                    <strong>
                      {activeBioPoint.hrv !== null ? `${Math.round(activeBioPoint.hrv)} ms` : '—'}
                    </strong>{' '}
                    · FC repos{' '}
                    <strong>
                      {activeBioPoint.restingHR !== null
                        ? `${Math.round(activeBioPoint.restingHR)} bpm`
                        : '—'}
                    </strong>
                    {activeBioPoint.sleepScore !== null
                      ? ` · Score ${Math.round(activeBioPoint.sleepScore)}/100`
                      : ''}
                  </span>
                </>
              ) : (
                <span>
                  Clique ou survole un point pour afficher la HRV et la FC de repos du jour.
                </span>
              )}
            </div>

            <details className="biometrics-guide">
              <summary>Comment lire la HRV et la FC de repos ?</summary>
              <ul>
                <li>
                  <strong>HRV / VFC (en ms) :</strong> reflète l&apos;équilibre de ton système
                  nerveux autonome. Une valeur stable ou en hausse indique une bonne récupération.
                </li>
                <li>
                  <strong>FC de repos (en bpm) :</strong> une hausse inhabituelle (+3 à +5 bpm sur
                  plusieurs matins) signale souvent de la fatigue accumulée ou un début de coup de
                  froid.
                </li>
                <li>
                  <strong>Ligne de base personnelle :</strong> ta montre Garmin affine ta zone
                  normale après 5 à 14 jours de mesures nocturnes régulières.
                </li>
              </ul>
            </details>
          </article>

          {/* Sleep 30d Chart */}
          <article className="card health-chart-wrap">
            <div className="card-header" style={{ marginBottom: 0 }}>
              <div>
                <div className="card-kicker">Récupération · 30 derniers jours</div>
                <h2 className="card-title" style={{ marginTop: 3 }}>
                  <Moon
                    size={17}
                    aria-hidden="true"
                    style={{ display: 'inline', verticalAlign: '-3px', marginRight: 6 }}
                  />
                  Sommeil nocturne
                </h2>
              </div>
              <div className="chart-kpis">
                <span className="chart-kpi-pill is-ok">
                  Moy. 30j{' '}
                  <strong>
                    {sleepStats.avgSecs ? formatSleepHours(sleepStats.avgSecs) : '—'}
                  </strong>
                </span>
                <span className="chart-kpi-pill">
                  &ge;7h30{' '}
                  <strong>
                    {sleepStats.targetMetCount}/{sleepStats.count || 0}
                  </strong>
                </span>
              </div>
            </div>

            <div className="chart-legend">
              <span className="chart-legend-item">
                <span className="chart-swatch" style={{ background: 'var(--status-ok)' }} />
                &ge; 7h30
              </span>
              <span className="chart-legend-item">
                <span className="chart-swatch" style={{ background: 'var(--status-warn)' }} />
                6h30–7h30
              </span>
              <span className="chart-legend-item">
                <span className="chart-swatch" style={{ background: 'var(--status-alert)' }} />
                &lt; 6h30
              </span>
            </div>

            <svg
              viewBox={`0 0 ${SLEEP_SVG_W} ${SLEEP_SVG_H}`}
              className="health-chart-svg"
              role="img"
              aria-label="Graphique du sommeil sur les 30 derniers jours"
            >
              {/* Grid lines at 5h, 6h, 7h30, 8h, 9h */}
              {[5, 6, 7.5, 8, 9].map((hours) => {
                const y = sleepY(hours * 3600);
                const isRef = hours === 7.5 || hours === 8;
                return (
                  <g key={hours}>
                    <line
                      x1={SLEEP_PAD_L}
                      x2={SLEEP_SVG_W - SLEEP_PAD_R}
                      y1={y}
                      y2={y}
                      stroke={
                        hours === 8
                          ? 'var(--status-ok)'
                          : hours === 7.5
                            ? 'var(--status-warn)'
                            : 'var(--border)'
                      }
                      strokeWidth={isRef ? 1.3 : 1}
                      strokeDasharray={isRef ? '5 4' : '2 3'}
                      opacity={isRef ? 0.85 : 0.7}
                    />
                    <text
                      x={SLEEP_PAD_L - 6}
                      y={y + 3.5}
                      textAnchor="end"
                      className={isRef ? 'health-chart-ref-text' : 'health-chart-axis-text'}
                    >
                      {hours === 7.5 ? '7h30' : `${hours}h`}
                    </text>
                  </g>
                );
              })}

              {/* 30 day bars */}
              {sleepSeries.map((day, idx) => {
                const slotW = SLEEP_PLOT_W / 30;
                const barW = Math.max(8, slotW - 4);
                const x = SLEEP_PAD_L + idx * slotW + (slotW - barW) / 2;
                const bottomY = SLEEP_PAD_T + SLEEP_PLOT_H;
                const isSelected = activeSleepPoint?.dateIso === day.dateIso;

                if (!day.sleepSecs || day.sleepSecs <= 0) {
                  return (
                    <rect
                      key={day.dateIso}
                      x={x}
                      y={bottomY - 4}
                      width={barW}
                      height={4}
                      rx={2}
                      fill="var(--border)"
                      opacity={0.45}
                    />
                  );
                }

                const topY = sleepY(day.sleepSecs);
                const barH = Math.max(6, bottomY - topY);
                const fill =
                  day.sleepSecs >= 27000
                    ? 'var(--status-ok)'
                    : day.sleepSecs >= 23400
                      ? 'var(--status-warn)'
                      : 'var(--status-alert)';

                return (
                  <g
                    key={day.dateIso}
                    style={{ cursor: 'pointer' }}
                    onClick={() => setSelectedSleepDate(day.dateIso)}
                    onMouseEnter={() => setSelectedSleepDate(day.dateIso)}
                  >
                    <rect
                      x={x}
                      y={topY}
                      width={barW}
                      height={barH}
                      rx={3}
                      fill={fill}
                      opacity={isSelected ? 1 : 0.8}
                      stroke={isSelected ? 'var(--text)' : 'none'}
                      strokeWidth={isSelected ? 1.5 : 0}
                    />
                  </g>
                );
              })}

              {/* X axis labels every ~7 days */}
              {[0, 7, 14, 21, 29].map((idx) => {
                const day = sleepSeries[idx];
                if (!day) return null;
                const slotW = SLEEP_PLOT_W / 30;
                const cx = SLEEP_PAD_L + idx * slotW + slotW / 2;
                return (
                  <text
                    key={day.dateIso}
                    x={cx}
                    y={SLEEP_SVG_H - 6}
                    textAnchor="middle"
                    className="health-chart-axis-text"
                  >
                    {formatDateFr(day.dateIso, 'short')}
                  </text>
                );
              })}
            </svg>

            <div className="health-chart-inspect">
              {activeSleepPoint && activeSleepPoint.sleepSecs ? (
                <>
                  <span>
                    <Clock
                      size={14}
                      aria-hidden="true"
                      style={{ display: 'inline', verticalAlign: '-2px', marginRight: 5 }}
                    />
                    <strong>{formatDateFr(activeSleepPoint.dateIso, 'medium')}</strong>
                  </span>
                  <span className="mono">
                    <strong>{formatSleepHours(activeSleepPoint.sleepSecs)}</strong>
                    {activeSleepPoint.sleepScore != null
                      ? ` · Score ${Math.round(activeSleepPoint.sleepScore)}/100`
                      : ''}
                    {activeSleepPoint.sleepQuality != null
                      ? ` · Qualité ${activeSleepPoint.sleepQuality}/4`
                      : ''}
                  </span>
                </>
              ) : (
                <span>Aucune donnée de sommeil enregistrée sur les 30 derniers jours.</span>
              )}
            </div>
          </article>

          {/* Tendon & ITB 30d Timeline */}
          <article className="card health-chart-wrap">
            <div className="card-header" style={{ marginBottom: 0 }}>
              <div>
                <div className="card-kicker">Vigilance orthopédique · 30 jours</div>
                <h2 className="card-title" style={{ marginTop: 3 }}>
                  <ActivityIcon
                    size={17}
                    aria-hidden="true"
                    style={{ display: 'inline', verticalAlign: '-3px', marginRight: 6 }}
                  />
                  Scores Achille &amp; Essuie-glace
                </h2>
              </div>
              <span className="badge">
                {tendonSeries.length} check-in{tendonSeries.length > 1 ? 's' : ''}
              </span>
            </div>

            <div className="chart-legend">
              <span className="chart-legend-item">
                <span className="chart-swatch-line" style={{ background: 'var(--accent)' }} />
                Achille droit
              </span>
              <span className="chart-legend-item">
                <span className="chart-swatch-line" style={{ background: 'var(--zone-strength)' }} />
                Essuie-glace / TFL
              </span>
              <span className="chart-legend-item">
                <span className="chart-swatch" style={{ background: 'var(--status-warn)' }} />
                Seuil max HSR (3/10)
              </span>
            </div>

            <svg
              viewBox={`0 0 ${TENDON_SVG_W} ${TENDON_SVG_H}`}
              className="health-chart-svg"
              role="img"
              aria-label="Timeline des scores de douleur Achille et Essuie-glace sur 30 jours"
            >
              {/* Threshold Zones */}
              <rect
                x={TENDON_PAD_L}
                y={tendonY(10)}
                width={TENDON_PLOT_W}
                height={tendonY(3.5) - tendonY(10)}
                fill="var(--status-alert-soft)"
                opacity={0.45}
              />
              <rect
                x={TENDON_PAD_L}
                y={tendonY(3.5)}
                width={TENDON_PLOT_W}
                height={tendonY(1.5) - tendonY(3.5)}
                fill="var(--status-warn-soft)"
                opacity={0.55}
              />
              <rect
                x={TENDON_PAD_L}
                y={tendonY(1.5)}
                width={TENDON_PLOT_W}
                height={tendonY(0) - tendonY(1.5)}
                fill="var(--status-ok-soft)"
                opacity={0.55}
              />

              {/* Horizontal Scale Lines */}
              {[0, 2, 3, 5, 8, 10].map((val) => {
                const y = tendonY(val);
                const isThreshold = val === 3;
                return (
                  <g key={val}>
                    <line
                      x1={TENDON_PAD_L}
                      x2={TENDON_SVG_W - TENDON_PAD_R}
                      y1={y}
                      y2={y}
                      stroke={isThreshold ? 'var(--status-warn)' : 'var(--border)'}
                      strokeWidth={isThreshold ? 1.5 : 1}
                      strokeDasharray={isThreshold ? '5 4' : '2 3'}
                    />
                    <text
                      x={TENDON_PAD_L - 6}
                      y={y + 3.5}
                      textAnchor="end"
                      className={isThreshold ? 'health-chart-ref-text' : 'health-chart-axis-text'}
                    >
                      {val}
                    </text>
                  </g>
                );
              })}

              {/* Polylines */}
              {achillesPolyline && (
                <polyline
                  fill="none"
                  stroke="var(--accent)"
                  strokeWidth={2.5}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  points={achillesPolyline}
                />
              )}
              {itbPolyline && (
                <polyline
                  fill="none"
                  stroke="var(--zone-strength)"
                  strokeWidth={2.5}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeDasharray="5 3"
                  points={itbPolyline}
                />
              )}

              {/* Data points */}
              {tendonSeries.map((pt) => {
                const cx = tendonX(pt.index);
                const isSelected = activeTendonPoint?.dateIso === pt.dateIso;
                return (
                  <g
                    key={pt.dateIso}
                    style={{ cursor: 'pointer' }}
                    onClick={() => setSelectedTendonDate(pt.dateIso)}
                    onMouseEnter={() => setSelectedTendonDate(pt.dateIso)}
                  >
                    <line
                      x1={cx}
                      x2={cx}
                      y1={TENDON_PAD_T}
                      y2={TENDON_PAD_T + TENDON_PLOT_H}
                      stroke="var(--text-muted)"
                      strokeWidth={isSelected ? 1 : 0}
                      strokeDasharray="2 2"
                    />
                    {pt.itbPain !== null && (
                      <circle
                        cx={cx}
                        cy={tendonY(pt.itbPain)}
                        r={isSelected ? 6 : 4.5}
                        fill="var(--zone-strength)"
                        stroke="var(--surface)"
                        strokeWidth={1.8}
                      />
                    )}
                    {pt.achillesPain !== null && (
                      <circle
                        cx={cx}
                        cy={tendonY(pt.achillesPain)}
                        r={isSelected ? 6 : 4.5}
                        fill="var(--accent)"
                        stroke="var(--surface)"
                        strokeWidth={1.8}
                      />
                    )}
                  </g>
                );
              })}

              {/* X axis labels */}
              {[0, 7, 14, 21, 29].map((idx) => {
                const d = dates30[idx];
                if (!d) return null;
                return (
                  <text
                    key={d}
                    x={tendonX(idx)}
                    y={TENDON_SVG_H - 6}
                    textAnchor="middle"
                    className="health-chart-axis-text"
                  >
                    {formatDateFr(d, 'short')}
                  </text>
                );
              })}
            </svg>

            <div className="health-chart-inspect">
              {activeTendonPoint ? (
                <>
                  <span>
                    <HeartPulse
                      size={14}
                      aria-hidden="true"
                      style={{ display: 'inline', verticalAlign: '-2px', marginRight: 5 }}
                    />
                    <strong>{formatDateFr(activeTendonPoint.dateIso, 'medium')}</strong>
                  </span>
                  <span className="mono">
                    Achille{' '}
                    <strong>
                      {activeTendonPoint.achillesPain != null
                        ? `${activeTendonPoint.achillesPain}/10`
                        : '—'}
                    </strong>{' '}
                    · TFL{' '}
                    <strong>
                      {activeTendonPoint.itbPain != null ? `${activeTendonPoint.itbPain}/10` : '—'}
                    </strong>
                    {activeTendonPoint.morningStiffness
                      ? ` · Matin : ${getStiffnessLabel(activeTendonPoint.morningStiffness)}`
                      : ''}
                  </span>
                </>
              ) : (
                <span>
                  Enregistre ton premier check-in à gauche pour tracer l&apos;évolution Achille &amp;
                  TFL sur 30 jours.
                </span>
              )}
            </div>

            {/* Golden HSR Rule Box */}
            <div className="hsr-rule-box">
              <ShieldAlert size={20} className="hsr-rule-icon" aria-hidden="true" />
              <div>
                <div className="hsr-rule-title">Règle d&apos;or HSR &amp; reprise tendon</div>
                <p className="hsr-rule-text">
                  Tension max <strong>3/10</strong> pendant l&apos;effort,{' '}
                  <strong>zéro aggravation le lendemain matin</strong> (raideur au lever identique ou
                  moindre). Au-delà de 3/10 : baisse de charge immédiate.
                </p>
              </div>
            </div>
          </article>
        </section>
      </div>

      {/* Journal & Bilans Coach (Synchro Chat ↔ App) */}
      <section className="card" aria-labelledby="journal-coach-heading">
        <div className="card-header">
          <div>
            <div className="card-kicker">Synchro Chat Antigravity ↔ App</div>
            <h2 id="journal-coach-heading" className="card-title" style={{ marginTop: 3 }}>
              Journal &amp; Bilans Coach
            </h2>
          </div>
          <span className="badge badge-accent">
            <Sparkles size={13} aria-hidden="true" />
            Intervals.icu centralisé
          </span>
        </div>

        <div className="journal-sync-callout" style={{ marginBottom: 18 }}>
          <FileText size={19} style={{ color: 'var(--accent)', flexShrink: 0, marginTop: 2 }} />
          <div>
            Les <strong>bilans saisis dans tes chats Antigravity</strong> et les{' '}
            <strong>check-ins ou consignes ajoutés ici</strong> sont centralisés directement dans
            Intervals.icu (événements calendrier <code>NOTE</code> + champs quotidiens{' '}
            <code>wellness</code>), pour garder un historique unique entre le téléphone et le coach.
          </div>
        </div>

        <div className="journal-grid">
          {/* Quick Note Form */}
          <form
            onSubmit={(e) => void handleNoteSubmit(e)}
            className="card-subtle journal-form"
            aria-labelledby="add-note-title"
          >
            <h3 id="add-note-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <MessageSquarePlus size={17} style={{ color: 'var(--accent)' }} aria-hidden="true" />
              Ajouter une note / consigne au journal
            </h3>

            <div className="journal-form-row">
              <div className="field-group">
                <label htmlFor="coach-note-date" className="field-label">
                  Date
                </label>
                <input
                  id="coach-note-date"
                  type="date"
                  className="input mono"
                  value={noteDate}
                  onChange={(e) => setNoteDate(e.target.value)}
                />
              </div>

              <div className="field-group">
                <label htmlFor="coach-note-title" className="field-label">
                  Titre
                </label>
                <input
                  id="coach-note-title"
                  type="text"
                  className="input"
                  placeholder="Ex. : Bilan kiné / Consigne semaine"
                  value={noteTitle}
                  onChange={(e) => setNoteTitle(e.target.value)}
                />
              </div>
            </div>

            <div className="field-group">
              <label htmlFor="coach-note-desc" className="field-label">
                Contenu de la note
              </label>
              <textarea
                id="coach-note-desc"
                className="textarea"
                placeholder="Ex. : Feu vert pour réintroduire 2x5 min tempo doux si raideur matinale = OK."
                value={noteDescription}
                onChange={(e) => setNoteDescription(e.target.value)}
              />
            </div>

            <button
              type="submit"
              className="btn btn-primary"
              disabled={isSubmittingNote || isSyncing}
            >
              {isSubmittingNote ? 'Enregistrement...' : 'Ajouter au journal'}
            </button>

            {noteFeedback && (
              <div className={`notice-banner is-${noteFeedback.tone}`} role="status">
                {noteFeedback.tone === 'ok' ? (
                  <CheckCircle2 size={17} style={{ flexShrink: 0, marginTop: 1 }} />
                ) : (
                  <AlertTriangle size={17} style={{ flexShrink: 0, marginTop: 1 }} />
                )}
                <span>{noteFeedback.message}</span>
              </div>
            )}
          </form>

          {/* Chronological Journal Feed */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div
              style={{
                display: 'flex',
                flexWrap: 'wrap',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 8,
              }}
            >
              <h3>Historique chronologique</h3>
              <div className="chip-row" role="group" aria-label="Filtrer le journal">
                {(
                  [
                    { id: 'all', label: 'Tout' },
                    { id: 'note', label: 'Notes Coach' },
                    { id: 'wellness', label: 'Check-ins' },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    className={`chip ${journalFilter === tab.id ? 'is-active' : ''}`}
                    onClick={() => setJournalFilter(tab.id)}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>

            {journalFeed.length === 0 ? (
              <div className="card-subtle" style={{ color: 'var(--text-secondary)' }}>
                Aucune note coach ni check-in commenté pour l&apos;instant. Enregistre un check-in
                ci-dessus ou ajoute une première note au journal.
              </div>
            ) : (
              <div className="journal-feed-list">
                {journalFeed.map((item) => (
                  <article key={item.id} className={`journal-entry-card is-${item.kind}`}>
                    <div className="journal-entry-top">
                      <span className="journal-entry-date">
                        {formatDateFr(item.dateIso, 'medium')}
                      </span>
                      <span
                        className={`badge ${
                          item.kind === 'note' ? 'badge-accent' : 'badge-strength'
                        }`}
                      >
                        {item.kind === 'note' ? 'NOTE Calendrier' : 'Check-in Wellness'}
                      </span>
                    </div>

                    <div className="journal-entry-title">{item.title}</div>
                    <div className="journal-entry-body">
                      <StructuredDescription
                        text={item.body}
                        compact
                        collapsibleLimit={2}
                      />
                    </div>

                    {item.kind === 'wellness' && (
                      <div className="journal-entry-badges">
                        {item.achillesPain != null && (
                          <span className={`badge ${getPainStatus(item.achillesPain).badgeClass}`}>
                            Achille {item.achillesPain}/10
                          </span>
                        )}
                        {item.itbPain != null && (
                          <span className={`badge ${getPainStatus(item.itbPain).badgeClass}`}>
                            TFL {item.itbPain}/10
                          </span>
                        )}
                        {item.morningStiffness && (
                          <span className="badge">
                            Matin : {getStiffnessLabel(item.morningStiffness)}
                          </span>
                        )}
                        {item.fatigue != null && (
                          <span className="badge">Fatigue {item.fatigue}/4</span>
                        )}
                        {item.soreness != null && (
                          <span className="badge">Courbatures {item.soreness}/4</span>
                        )}
                        {item.sleepSecs != null && item.sleepSecs > 0 && (
                          <span className="badge">
                            Sommeil {formatSleepHours(item.sleepSecs)}
                          </span>
                        )}
                      </div>
                    )}
                  </article>
                ))}
              </div>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
