import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from 'react';
import {
  Activity as ActivityIcon,
  ArrowRight,
  Calendar,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Dumbbell,
  Flag,
  Footprints,
  HeartPulse,
  Moon,
  Mountain,
  Play,
  Route,
  StickyNote,
  X,
} from 'lucide-react';
import type { Activity, AppTab, CalendarEvent, WellnessEntry } from '../types/training';
import { useTraining } from '../context/TrainingContext';
import {
  daysBetween,
  formatCadence,
  formatDateFr,
  formatDistanceKm,
  formatDuration,
  formatPaceFromSpeed,
  formatSleepHours,
  getWeekStartIso,
  toLocalDateIso,
} from '../utils/formatters';
import { analyzeReadiness, formatSignedTsb } from '../utils/readinessHelper';
import { parseCoachComments } from '../utils/coachCodec';
import {
  buildTodayAndUpcomingSummary,
  isPlannedWorkoutEvent,
  isRunType,
  isStrengthEvent,
  isStrengthNoteEvent,
  type EventCompletion,
} from '../utils/sessionMatching';
import {
  classifyActivity,
  classifyCalendarEvent,
  cleanEventDisplayName,
  SESSION_KIND_META,
  type SessionKind,
} from '../utils/sessionClassifier';
import {
  estimateEventDistanceMeters,
  matchStrengthExercises,
  parseWorkoutSegments,
} from '../utils/workoutParser';
import { STRENGTH_EXERCISE_MAP } from '../data/strengthLibrary';
import { extractSummaryExcerpt } from '../components/common/StructuredDescription';
import { WorkoutProfileChart } from '../components/charts/WorkoutProfileChart';
import { WorkoutDetailModal } from '../components/planning/WorkoutDetailModal';
import '../styles/planning.css';
import '../styles/charts.css';

export interface OverviewViewProps {
  onNavigateTab: (tab: AppTab, anchor?: string) => void;
  onOpenStrengthEvent: (event: CalendarEvent) => void;
  onOpenActivity?: (activity: Activity, plannedEvent?: CalendarEvent | null) => void;
}

interface ModalTarget {
  event: CalendarEvent;
  matchingActivity?: Activity | null;
  completion?: EventCompletion | null;
}

function addDaysIso(dateIso: string, days: number): string {
  const [y, m, d] = dateIso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

function formatTimePart(dateStr: string): string {
  if (dateStr.length < 16) return '';
  const hhmm = dateStr.slice(11, 16);
  return hhmm === '00:00' ? '' : hhmm;
}

function formatUpcomingDateLabel(dateStr: string, todayIso: string): string {
  const diff = daysBetween(todayIso, dateStr.slice(0, 10));
  const time = formatTimePart(dateStr);
  const timeSuffix = time ? ` · ${time}` : '';
  if (diff === 0) return `Aujourd'hui${timeSuffix}`;
  if (diff === 1) return `Demain · ${formatDateFr(dateStr, 'short')}${timeSuffix}`;
  return `${formatDateFr(dateStr, 'medium')}${timeSuffix}`;
}

function formatRelativeGapLabel(dateStr: string, todayIso: string): string {
  const diff = daysBetween(todayIso, dateStr.slice(0, 10));
  if (diff === 0) return "Aujourd'hui";
  if (diff === 1) return 'Demain';
  if (diff > 1) return `Dans ${diff} j`;
  return '';
}

function activityToSyntheticEvent(act: Activity): CalendarEvent {
  return {
    id: act.id,
    start_date_local: act.start_date_local,
    category: 'WORKOUT',
    type: act.type,
    name: act.name,
    description: act.description,
    moving_time: act.moving_time,
    distance: act.distance,
    icu_training_load: act.icu_training_load,
    icu_intensity: act.icu_intensity,
  };
}

export function OverviewView({
  onNavigateTab,
  onOpenStrengthEvent,
  onOpenActivity,
}: OverviewViewProps) {
  const { athlete, runSettings, events, activities, wellness, completedStrengthLogs } =
    useTraining();
  const [modalTarget, setModalTarget] = useState<ModalTarget | null>(null);
  const [selectedWeekDayIso, setSelectedWeekDayIso] = useState<string | null>(null);

  const todayIso = toLocalDateIso();

  // Main race & holiday landmarks
  const mainRace = useMemo(
    () => events.find((e) => e.category === 'RACE_A') ?? null,
    [events]
  );

  const upcomingHoliday = useMemo(() => {
    return (
      events.find((e) => {
        if (e.category !== 'HOLIDAY') return false;
        const endIso = (e.end_date_local ?? e.start_date_local).slice(0, 10);
        return endIso >= todayIso;
      }) ?? null
    );
  }, [events, todayIso]);

  const raceCountdown = useMemo(() => {
    if (!mainRace) return null;
    const raceDate = mainRace.start_date_local.slice(0, 10);
    const diff = daysBetween(todayIso, raceDate);
    return {
      raceDate,
      diff,
      label: diff > 0 ? `J-${diff}` : diff === 0 ? 'Jour J' : `J+${Math.abs(diff)}`,
    };
  }, [mainRace, todayIso]);

  const planProgress = useMemo(() => {
    const workoutDates = events
      .filter((e) => e.category === 'WORKOUT')
      .map((e) => e.start_date_local.slice(0, 10))
      .sort();
    const startIso = workoutDates.length > 0 ? getWeekStartIso(workoutDates[0]) : '2026-12-14';
    const endIso = mainRace ? mainRace.start_date_local.slice(0, 10) : '2027-03-07';
    const totalDays = Math.max(1, daysBetween(startIso, endIso));
    const elapsedDays = Math.max(0, Math.min(totalDays, daysBetween(startIso, todayIso)));
    const pct = Math.round((elapsedDays / totalDays) * 100);
    const totalWeeks = Math.max(1, Math.ceil(totalDays / 7));
    const currentWeekNum = Math.max(
      1,
      Math.min(totalWeeks, Math.floor(Math.max(0, daysBetween(startIso, todayIso)) / 7) + 1)
    );
    return { pct, totalWeeks, currentWeekNum };
  }, [events, mainRace, todayIso]);

  const hasTodayCheckin = useMemo(() => {
    const todayEntry = wellness.find((w) => w.id === todayIso);
    if (!todayEntry) return false;
    const parsed = parseCoachComments(todayEntry.comments);
    return (
      parsed.achillesPain !== null ||
      parsed.itbPain !== null ||
      parsed.morningStiffness !== null ||
      parsed.freeNotes.length > 0
    );
  }, [todayIso, wellness]);

  // Unified Today & Upcoming summary (completion-aware, zero duplication)
  const daySummary = useMemo(
    () => buildTodayAndUpcomingSummary(events, activities, completedStrengthLogs, todayIso),
    [activities, completedStrengthLogs, events, todayIso]
  );

  const {
    completionIndex,
    activeHolidayToday,
    todayPlanned,
    todayBonusActivities,
    todayBonusStrength,
    todayCounts,
    nextRun,
    nextStrength,
    nextUpcomingOverall,
  } = daySummary;

  const nextRunSegments = useMemo(
    () => (nextRun ? parseWorkoutSegments(nextRun, runSettings) : []),
    [nextRun, runSettings]
  );

  const nextStrengthExercises = useMemo(() => {
    if (!nextStrength) return [];
    return matchStrengthExercises(nextStrength)
      .map((id) => STRENGTH_EXERCISE_MAP[id])
      .filter((ex) => Boolean(ex));
  }, [nextStrength]);

  // Current week Lun-Dim
  const weekStartIso = useMemo(() => getWeekStartIso(todayIso), [todayIso]);
  const weekEndIso = useMemo(() => addDaysIso(weekStartIso, 6), [weekStartIso]);

  // KPI 1: Weekly volume (actual vs planned)
  const weeklyVolume = useMemo(() => {
    let actualMeters = 0;
    for (const act of activities) {
      const d = act.start_date_local.slice(0, 10);
      if (d >= weekStartIso && d <= weekEndIso && isRunType(act.type)) {
        actualMeters += act.distance ?? 0;
      }
    }

    let plannedMeters = 0;
    let plannedSessions = 0;
    for (const ev of events) {
      const d = ev.start_date_local.slice(0, 10);
      if (
        d >= weekStartIso &&
        d <= weekEndIso &&
        (ev.category === 'WORKOUT' || ev.category === 'RACE_A') &&
        isRunType(ev.type) &&
        !isStrengthEvent(ev)
      ) {
        const dist = estimateEventDistanceMeters(ev);
        plannedMeters += dist;
        plannedSessions += 1;
      }
    }

    return {
      actualMeters,
      plannedMeters,
      plannedSessions,
      pct:
        plannedMeters > 0
          ? Math.min(100, Math.round((actualMeters / plannedMeters) * 100))
          : 0,
    };
  }, [activities, events, weekEndIso, weekStartIso]);

  // KPI 2: État de forme & Récupération (CTL / ATL / TSB)
  const fitnessLoad = useMemo(() => {
    const eligible = [...wellness]
      .filter((w) => w.id <= todayIso && (w.ctl != null || w.atl != null))
      .sort((a, b) => b.id.localeCompare(a.id));
    const latest =
      eligible[0] ??
      [...wellness]
        .filter((w) => w.ctl != null || w.atl != null)
        .sort((a, b) => b.id.localeCompare(a.id))[0] ??
      null;

    const ctl = latest?.ctl ?? null;
    const atl = latest?.atl ?? null;
    const rampRate = latest?.rampRate ?? null;
    return {
      readiness: analyzeReadiness(ctl, atl, rampRate),
      dateId: latest?.id ?? null,
    };
  }, [todayIso, wellness]);

  // KPI 3: Average Cadence (30d)
  const cadenceStats = useMemo(() => {
    const cutoffIso = addDaysIso(todayIso, -30);
    const values: number[] = [];
    for (const act of activities) {
      const d = act.start_date_local.slice(0, 10);
      if (d < cutoffIso || !isRunType(act.type)) continue;
      const spm = formatCadence(act.average_cadence);
      if (spm !== null) {
        values.push(spm);
      }
    }
    if (values.length === 0) {
      return { avgSpm: null, count: 0 };
    }
    const sum = values.reduce((acc, v) => acc + v, 0);
    return { avgSpm: Math.round(sum / values.length), count: values.length };
  }, [activities, todayIso]);

  // KPI 4: Health (HRV, Resting HR, Sleep & Tendon check-in)
  const healthSnapshot = useMemo(() => {
    const upToToday = wellness.filter((w) => w.id <= todayIso);
    const pool = upToToday.length > 0 ? upToToday : wellness;
    const sortedDesc = [...pool].sort((a, b) => b.id.localeCompare(a.id));

    let latestCheckin: {
      entry: WellnessEntry;
      meta: ReturnType<typeof parseCoachComments>;
    } | null = null;
    for (const w of sortedDesc) {
      const parsed = parseCoachComments(w.comments);
      if (
        parsed.achillesPain !== null ||
        parsed.itbPain !== null ||
        parsed.morningStiffness !== null ||
        parsed.freeNotes.length > 0
      ) {
        latestCheckin = { entry: w, meta: parsed };
        break;
      }
    }

    const latestSleep = sortedDesc.find((w) => w.sleepSecs != null && w.sleepSecs > 0) ?? null;
    const latestSleepScore =
      sortedDesc.find((w) => w.sleepScore != null && w.sleepScore > 0) ?? null;
    const latestHrv = sortedDesc.find((w) => w.hrv != null && w.hrv > 0) ?? null;
    const latestRestingHrEntry =
      sortedDesc.find((w) => w.restingHR != null && w.restingHR > 0) ?? null;
    const restingHrValue = latestRestingHrEntry?.restingHR ?? athlete?.icu_resting_hr ?? null;

    return {
      latestCheckin,
      latestSleep,
      latestSleepScore,
      latestHrv,
      restingHrValue,
    };
  }, [athlete?.icu_resting_hr, todayIso, wellness]);

  // Coach note or latest commented wellness (excluding [RENFO FAIT] sync notes)
  const latestCoachBrief = useMemo(() => {
    const coachNotes = events
      .filter((e) => e.category === 'NOTE' && !isStrengthNoteEvent(e))
      .sort((a, b) => b.start_date_local.localeCompare(a.start_date_local));

    if (coachNotes.length > 0) {
      const note = coachNotes[0];
      return {
        kind: 'note' as const,
        title: note.name || 'Consigne Coach',
        dateIso: note.start_date_local.slice(0, 10),
        body: note.description?.trim() || '',
        event: note,
      };
    }

    if (healthSnapshot.latestCheckin && healthSnapshot.latestCheckin.meta.freeNotes) {
      return {
        kind: 'wellness' as const,
        title: 'Dernier ressenti athlète',
        dateIso: healthSnapshot.latestCheckin.entry.id,
        body: healthSnapshot.latestCheckin.meta.freeNotes,
        event: null,
      };
    }

    return null;
  }, [events, healthSnapshot.latestCheckin]);

  // Swipeable multi-week strip data (-4 weeks through end of plan)
  const planAnchorWeekStart = useMemo(() => {
    const plannedStarts = events
      .filter((e) => e.category === 'WORKOUT' || e.category === 'RACE_A')
      .map((e) => getWeekStartIso(e.start_date_local.slice(0, 10)))
      .sort();
    return plannedStarts[0] ?? '2026-12-14';
  }, [events]);

  const stripWeeks = useMemo(() => {
    const startWeek = addDaysIso(weekStartIso, -28);
    let endWeek = '2027-03-08';
    for (const ev of events) {
      const w = getWeekStartIso(ev.start_date_local.slice(0, 10));
      if (w > endWeek) endWeek = w;
    }

    const weeks: Array<{
      weekStart: string;
      weekEnd: string;
      isCurrent: boolean;
      titleLabel: string;
      actualKmMeters: number;
      plannedKmMeters: number;
      plannedCount: number;
      completedCount: number;
      completionPct: number;
      hasRaceInWeek: boolean;
      days: Array<{
        dateIso: string;
        isToday: boolean;
        dayEvents: CalendarEvent[];
        extraActivities: Activity[];
        holidayEvent: CalendarEvent | null;
        dots: Array<{ id: string; kind: SessionKind; completed: boolean }>;
      }>;
    }> = [];

    let cursor = startWeek;
    let guard = 0;

    while (cursor <= endWeek && guard < 26) {
      const wStart = cursor;
      const wEnd = addDaysIso(wStart, 6);
      let plannedCount = 0;
      let completedCount = 0;
      let hasRaceInWeek = false;
      let actualKmMeters = 0;
      let plannedKmMeters = 0;

      for (const act of activities) {
        const d = act.start_date_local.slice(0, 10);
        if (d >= wStart && d <= wEnd && isRunType(act.type)) {
          actualKmMeters += act.distance ?? 0;
        }
      }

      for (const ev of events) {
        const d = ev.start_date_local.slice(0, 10);
        if (
          d >= wStart &&
          d <= wEnd &&
          (ev.category === 'WORKOUT' || ev.category === 'RACE_A' || ev.category === 'RACE_B') &&
          isRunType(ev.type) &&
          !isStrengthEvent(ev)
        ) {
          plannedKmMeters += estimateEventDistanceMeters(ev);
        }
      }

      const days = Array.from({ length: 7 }, (_, i) => {
        const dayIso = addDaysIso(wStart, i);
        const dayEvents = events
          .filter((ev) => {
            if (ev.category === 'HOLIDAY') return false;
            if (completionIndex.usedStrengthNoteIds.has(String(ev.id))) return false;
            if (ev.category === 'NOTE' && !isStrengthNoteEvent(ev)) return false;
            return ev.start_date_local.slice(0, 10) === dayIso;
          })
          .sort((a, b) => a.start_date_local.localeCompare(b.start_date_local));

        const extraActivities = activities.filter(
          (act) =>
            act.start_date_local.slice(0, 10) === dayIso &&
            !completionIndex.pairedActivityIds.has(act.id)
        );

        const holidayEvent =
          events.find((ev) => {
            if (ev.category !== 'HOLIDAY') return false;
            const start = ev.start_date_local.slice(0, 10);
            const end = (ev.end_date_local ?? ev.start_date_local).slice(0, 10);
            return dayIso >= start && dayIso <= end;
          }) ?? null;

        const dots: Array<{ id: string; kind: SessionKind; completed: boolean }> = [];

        for (const ev of dayEvents) {
          const kind = classifyCalendarEvent(ev);
          if (kind === 'race') hasRaceInWeek = true;
          const comp = completionIndex.completionByEventId.get(String(ev.id));
          const isDone = isStrengthNoteEvent(ev) ? true : Boolean(comp?.isCompleted);
          if (isPlannedWorkoutEvent(ev)) {
            plannedCount += 1;
            if (isDone) completedCount += 1;
          }
          dots.push({ id: String(ev.id), kind, completed: isDone });
        }

        for (const act of extraActivities) {
          dots.push({
            id: `act-${act.id}`,
            kind: classifyActivity(act),
            completed: true,
          });
        }

        return {
          dateIso: dayIso,
          isToday: dayIso === todayIso,
          dayEvents,
          extraActivities,
          holidayEvent,
          dots: dots.slice(0, 3),
        };
      });

      const relIdx = Math.round(daysBetween(planAnchorWeekStart, wStart) / 7);
      const titleLabel = relIdx >= 0 ? `Semaine ${relIdx + 1}` : `S${relIdx}`;
      const completionPct =
        plannedCount > 0 ? Math.min(100, Math.round((completedCount / plannedCount) * 100)) : 0;

      weeks.push({
        weekStart: wStart,
        weekEnd: wEnd,
        isCurrent: wStart === weekStartIso,
        titleLabel,
        actualKmMeters,
        plannedKmMeters,
        plannedCount,
        completedCount,
        completionPct,
        hasRaceInWeek,
        days,
      });

      cursor = addDaysIso(cursor, 7);
      guard += 1;
    }

    return weeks;
  }, [activities, completionIndex, events, planAnchorWeekStart, todayIso, weekStartIso]);

  const currentWeekIdx = useMemo(
    () => Math.max(0, stripWeeks.findIndex((w) => w.isCurrent)),
    [stripWeeks]
  );

  const [activeWeekIdx, setActiveWeekIdx] = useState<number>(currentWeekIdx);
  const safeWeekIdx = Math.min(Math.max(0, activeWeekIdx), Math.max(0, stripWeeks.length - 1));
  const displayedWeek = stripWeeks[safeWeekIdx] ?? stripWeeks[currentWeekIdx];

  const weekTrackRef = useRef<HTMLDivElement | null>(null);
  const hasAlignedTrackRef = useRef(false);
  const lastTrackWidthRef = useRef(0);
  const scrollRafRef = useRef<number | null>(null);
  const safeWeekIdxRef = useRef(safeWeekIdx);
  const stripWeeksRef = useRef(stripWeeks);
  const selectedDayRef = useRef(selectedWeekDayIso);

  useEffect(() => {
    safeWeekIdxRef.current = safeWeekIdx;
  }, [safeWeekIdx]);

  useEffect(() => {
    stripWeeksRef.current = stripWeeks;
  }, [stripWeeks]);

  useEffect(() => {
    selectedDayRef.current = selectedWeekDayIso;
  }, [selectedWeekDayIso]);

  useLayoutEffect(() => {
    const el = weekTrackRef.current;
    if (!el || el.clientWidth <= 0 || hasAlignedTrackRef.current) return;
    el.scrollLeft = currentWeekIdx * el.clientWidth;
    lastTrackWidthRef.current = el.clientWidth;
    hasAlignedTrackRef.current = true;
    setActiveWeekIdx(currentWeekIdx);
  }, [currentWeekIdx, stripWeeks.length]);

  useEffect(() => {
    const el = weekTrackRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => {
      if (el.clientWidth > 0 && el.clientWidth !== lastTrackWidthRef.current) {
        lastTrackWidthRef.current = el.clientWidth;
        el.scrollLeft = safeWeekIdxRef.current * el.clientWidth;
      }
    });
    ro.observe(el);
    return () => {
      ro.disconnect();
      if (scrollRafRef.current != null) {
        cancelAnimationFrame(scrollRafRef.current);
      }
    };
  }, []);

  const handleWeekTrackScroll = useCallback(() => {
    if (scrollRafRef.current != null) return;
    scrollRafRef.current = requestAnimationFrame(() => {
      scrollRafRef.current = null;
      const el = weekTrackRef.current;
      if (!el || el.clientWidth <= 0) return;
      const weeks = stripWeeksRef.current;
      const next = Math.min(
        Math.max(0, Math.round(el.scrollLeft / el.clientWidth)),
        Math.max(0, weeks.length - 1)
      );
      setActiveWeekIdx((prev) => (prev === next ? prev : next));
      const openDay = selectedDayRef.current;
      const targetWeek = weeks[next];
      if (openDay && targetWeek && !targetWeek.days.some((d) => d.dateIso === openDay)) {
        setSelectedWeekDayIso(null);
      }
    });
  }, []);

  const scrollToWeekIdx = useCallback(
    (targetIdx: number) => {
      const clamped = Math.min(Math.max(0, targetIdx), Math.max(0, stripWeeks.length - 1));
      const targetWeek = stripWeeks[clamped];
      if (
        selectedWeekDayIso &&
        targetWeek &&
        !targetWeek.days.some((d) => d.dateIso === selectedWeekDayIso)
      ) {
        setSelectedWeekDayIso(null);
      }
      setActiveWeekIdx(clamped);
      const el = weekTrackRef.current;
      if (el && el.clientWidth > 0) {
        el.scrollTo({ left: clamped * el.clientWidth, behavior: 'smooth' });
      }
    },
    [selectedWeekDayIso, stripWeeks]
  );

  const selectedStripDay = useMemo(
    () =>
      selectedWeekDayIso && displayedWeek
        ? displayedWeek.days.find((d) => d.dateIso === selectedWeekDayIso) ?? null
        : null,
    [displayedWeek, selectedWeekDayIso]
  );

  // Helper to match an event with a realized activity
  const findMatchingActivity = (event: CalendarEvent): Activity | null =>
    completionIndex.completionByEventId.get(String(event.id))?.activity ?? null;

  const findCompletion = (event: CalendarEvent): EventCompletion | null =>
    completionIndex.completionByEventId.get(String(event.id)) ?? null;

  const totalTodayCards =
    todayPlanned.length + todayBonusActivities.length + todayBonusStrength.length;

  const ringRadius = 10;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const displayedCompletionPct = displayedWeek?.completionPct ?? 0;
  const ringOffset = ringCircumference * (1 - displayedCompletionPct / 100);
  const stripLegendKinds: SessionKind[] = displayedWeek?.hasRaceInWeek
    ? ['easy', 'quality', 'long', 'strength', 'race']
    : ['easy', 'quality', 'long', 'strength'];

  return (
    <div className="view-stack">
      {/* 0. Runna-inspired Swipeable Week Strip */}
      <section className="card overview-week-strip" aria-label="Semaines d'entraînement">
        <div className="overview-week-head">
          <div className="overview-week-ring-wrap">
            <svg
              width="26"
              height="26"
              viewBox="0 0 26 26"
              className="overview-week-ring"
              aria-hidden="true"
            >
              <circle
                cx="13"
                cy="13"
                r={ringRadius}
                fill="none"
                stroke="var(--border-strong)"
                strokeWidth="3"
              />
              {displayedCompletionPct > 0 && (
                <circle
                  cx="13"
                  cy="13"
                  r={ringRadius}
                  fill="none"
                  stroke="var(--session-easy)"
                  strokeWidth="3"
                  strokeLinecap="round"
                  strokeDasharray={ringCircumference}
                  strokeDashoffset={ringOffset}
                  transform="rotate(-90 13 13)"
                />
              )}
            </svg>
            <div className="overview-week-title-group">
              <span className="overview-week-title">
                {displayedWeek?.titleLabel ?? `Semaine ${planProgress.currentWeekNum}`}
              </span>
              {displayedWeek && (
                <span className="overview-week-dates">
                  {formatDateFr(displayedWeek.weekStart, 'short')} –{' '}
                  {formatDateFr(displayedWeek.weekEnd, 'short')}
                </span>
              )}
            </div>
          </div>

          <div className="overview-week-head-right">
            {displayedWeek && !displayedWeek.isCurrent && (
              <button
                type="button"
                className="overview-week-today-pill"
                onClick={() => scrollToWeekIdx(currentWeekIdx)}
              >
                En cours
              </button>
            )}

            <div className="overview-week-nav-group" role="group" aria-label="Changer de semaine">
              <button
                type="button"
                className="overview-week-nav-btn"
                disabled={safeWeekIdx <= 0}
                onClick={() => scrollToWeekIdx(safeWeekIdx - 1)}
                aria-label="Semaine précédente"
              >
                <ChevronLeft size={15} aria-hidden="true" />
              </button>
              <button
                type="button"
                className="overview-week-nav-btn"
                disabled={safeWeekIdx >= stripWeeks.length - 1}
                onClick={() => scrollToWeekIdx(safeWeekIdx + 1)}
                aria-label="Semaine suivante"
              >
                <ChevronRight size={15} aria-hidden="true" />
              </button>
            </div>

            {displayedWeek && (
              <span className="overview-week-km mono">
                <strong>{formatDistanceKm(displayedWeek.actualKmMeters, 1)}</strong>
                {displayedWeek.plannedKmMeters > 0
                  ? ` / ${formatDistanceKm(displayedWeek.plannedKmMeters, 1)}`
                  : ''}
              </span>
            )}
            <button
              type="button"
              className="overview-week-plan-link"
              onClick={() => onNavigateTab('planning')}
            >
              Planning
              <ArrowRight size={13} aria-hidden="true" />
            </button>
          </div>
        </div>

        <div
          ref={weekTrackRef}
          className="runna-week-track"
          onScroll={handleWeekTrackScroll}
          aria-label="Semaines défilables (glisser horizontalement)"
        >
          {stripWeeks.map((week) => (
            <div key={week.weekStart} className="runna-week-slide">
              <div className="runna-week-days" role="group" aria-label={week.titleLabel}>
                {week.days.map((day) => {
                  const isSelected = selectedWeekDayIso === day.dateIso;
                  const dayNumber = Number(day.dateIso.slice(8, 10));
                  return (
                    <button
                      key={day.dateIso}
                      type="button"
                      aria-pressed={isSelected}
                      aria-label={`${formatDateFr(day.dateIso, 'long')} (${day.dots.length} séance${day.dots.length > 1 ? 's' : ''})`}
                      className={`runna-day-btn ${day.isToday ? 'is-today' : ''} ${
                        isSelected ? 'is-selected' : ''
                      }`}
                      onClick={() =>
                        setSelectedWeekDayIso((prev) =>
                          prev === day.dateIso ? null : day.dateIso
                        )
                      }
                    >
                      <span className="runna-day-weekday">
                        {formatDateFr(day.dateIso, 'weekday')}
                      </span>
                      <span
                        className={`runna-day-num mono ${day.isToday ? 'is-today' : ''} ${
                          isSelected ? 'is-selected' : ''
                        }`}
                      >
                        {dayNumber}
                      </span>
                      <span className="runna-day-dots" aria-hidden="true">
                        {day.dots.map((dot) => (
                          <span
                            key={dot.id}
                            className={`runna-day-dot ${dot.completed ? 'is-completed' : ''}`}
                            style={{ background: SESSION_KIND_META[dot.kind].colorVar }}
                          />
                        ))}
                        {day.dots.length === 0 && day.holidayEvent && (
                          <span
                            className="runna-day-dot"
                            style={{ background: SESSION_KIND_META.holiday.colorVar }}
                          />
                        )}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>

        {selectedStripDay && (
          <div className="overview-week-drawer">
            <div className="overview-week-drawer-head">
              <span className="overview-week-drawer-title" style={{ textTransform: 'capitalize' }}>
                {formatDateFr(selectedStripDay.dateIso, 'long')}
              </span>
              <button
                type="button"
                className="icon-btn"
                style={{ width: 32, height: 32 }}
                onClick={() => setSelectedWeekDayIso(null)}
                aria-label="Fermer le détail du jour"
              >
                <X size={15} />
              </button>
            </div>

            {selectedStripDay.dayEvents.length === 0 &&
            selectedStripDay.extraActivities.length === 0 ? (
              <p className="cal-day-rest" style={{ padding: '4px 0' }}>
                {selectedStripDay.holidayEvent
                  ? `Repère : ${selectedStripDay.holidayEvent.name}`
                  : 'Jour de repos'}
              </p>
            ) : (
              <div className="cal-session-grid has-multi">
                {selectedStripDay.dayEvents.map((ev) => {
                  const kind = classifyCalendarEvent(ev);
                  const meta = SESSION_KIND_META[kind];
                  const comp = completionIndex.completionByEventId.get(String(ev.id)) ?? null;
                  const isDone = isStrengthNoteEvent(ev) ? true : Boolean(comp?.isCompleted);
                  const isStr = kind === 'strength';
                  const durationStr = comp?.strengthLog
                    ? `${comp.strengthLog.durationMin} min`
                    : comp?.activity?.moving_time
                      ? formatDuration(comp.activity.moving_time)
                      : comp?.strengthNote?.moving_time
                        ? formatDuration(comp.strengthNote.moving_time)
                        : formatDuration(ev.moving_time);
                  const distMeters = comp?.activity?.distance ?? estimateEventDistanceMeters(ev);

                  return (
                    <button
                      key={`strip-${String(ev.id)}`}
                      type="button"
                      className={`cal-session-card ${isDone ? 'is-completed' : ''}`}
                      style={{ '--session-accent': meta.colorVar } as CSSProperties}
                      onClick={() =>
                        setModalTarget({
                          event: ev,
                          matchingActivity: comp?.activity ?? null,
                          completion: comp,
                        })
                      }
                    >
                      <div className="cal-session-card-top">
                        <span className="cal-session-title">{cleanEventDisplayName(ev)}</span>
                        {isDone && (
                          <CheckCircle2
                            size={16}
                            className="cal-check-icon"
                            aria-label="Séance réalisée"
                          />
                        )}
                      </div>
                      <span className="cal-session-meta mono">
                        {isStr
                          ? `Renfo · ${durationStr}`
                          : comp?.activity
                            ? `${formatDistanceKm(comp.activity.distance, 1)} · ${formatDuration(comp.activity.moving_time)}`
                            : `${meta.shortLabel} · ${distMeters > 0 ? formatDistanceKm(distMeters, 1) : durationStr}`}
                      </span>
                    </button>
                  );
                })}

                {selectedStripDay.extraActivities.map((act) => {
                  const kind = classifyActivity(act);
                  const meta = SESSION_KIND_META[kind];
                  return (
                    <button
                      key={`strip-act-${act.id}`}
                      type="button"
                      className="cal-session-card is-completed"
                      style={{ '--session-accent': meta.colorVar } as CSSProperties}
                      onClick={() =>
                        setModalTarget({
                          event: activityToSyntheticEvent(act),
                          matchingActivity: act,
                        })
                      }
                    >
                      <div className="cal-session-card-top">
                        <span className="cal-session-title">{act.name}</span>
                        <CheckCircle2
                          size={16}
                          className="cal-check-icon"
                          aria-label="Activité réalisée"
                        />
                      </div>
                      <span className="cal-session-meta mono">
                        {act.distance && act.distance > 0
                          ? `${formatDistanceKm(act.distance, 1)} · ${formatDuration(act.moving_time)}`
                          : formatDuration(act.moving_time)}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}

        <div className="session-legend-row" aria-label="Légende des couleurs de séance">
          {stripLegendKinds.map((kind) => (
            <span key={kind} className="session-legend-item">
              <span
                className="session-legend-dot"
                style={{ background: SESSION_KIND_META[kind].colorVar }}
                aria-hidden="true"
              />
              {SESSION_KIND_META[kind].shortLabel}
            </span>
          ))}
        </div>
      </section>

      {/* 1. Compact Goal Strip */}
      {((mainRace && raceCountdown) || upcomingHoliday) && (
        <section className="card overview-goal-strip" aria-label="Objectif principal">
          {mainRace && raceCountdown && (
            <>
              <div className="overview-goal-top">
                <button
                  type="button"
                  className="overview-goal-btn"
                  onClick={() =>
                    setModalTarget({
                      event: mainRace,
                      matchingActivity: findMatchingActivity(mainRace),
                    })
                  }
                >
                  <Flag size={15} color="var(--accent)" aria-hidden="true" />
                  <span className="overview-goal-text">
                    <span className="overview-goal-name">
                      {mainRace.name
                        .replace(/^HOKA\s+/i, '')
                        .replace(/\s*\([^)]*\)\s*/g, '')
                        .trim()}
                    </span>
                    <span className="overview-goal-date">
                      {formatDateFr(raceCountdown.raceDate, 'short')}
                    </span>
                  </span>
                </button>
                <span className="overview-goal-countdown mono">{raceCountdown.label}</span>
              </div>

              <div
                className="overview-progress-track"
                style={{ height: 5 }}
                role="progressbar"
                aria-valuenow={planProgress.pct}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-label="Avancement du plan vers le semi-marathon"
              >
                <div
                  className="overview-progress-fill"
                  style={{ width: `${planProgress.pct}%` }}
                />
              </div>
            </>
          )}

          <div className="overview-goal-foot">
            {mainRace && raceCountdown ? (
              <span className="mono overview-goal-progress-meta">
                Sem. {planProgress.currentWeekNum}/{planProgress.totalWeeks} · {planProgress.pct}%
              </span>
            ) : (
              <span />
            )}

            {upcomingHoliday && (
              <button
                type="button"
                className="overview-goal-holiday-chip"
                onClick={() => setModalTarget({ event: upcomingHoliday })}
              >
                <Mountain size={13} color="var(--session-holiday)" aria-hidden="true" />
                <span>
                  {upcomingHoliday.name
                    .replace(/^Vacances\s+/i, '')
                    .replace(/\s*—\s*/g, ' · ')
                    .replace(/Ski Alpin/i, 'Ski')}
                </span>
                <span className="mono overview-goal-holiday-cd">
                  {daysBetween(todayIso, upcomingHoliday.start_date_local.slice(0, 10)) > 0
                    ? `J-${daysBetween(todayIso, upcomingHoliday.start_date_local.slice(0, 10))}`
                    : 'En cours'}
                </span>
              </button>
            )}
          </div>
        </section>
      )}

      {/* 2A. Today's Agenda (Planned Remaining + Completed Today + Rest Day) */}
      <section aria-label="Programme du jour">
        <div className="planning-section-header" style={{ marginBottom: 12 }}>
          <div>
            <div className="card-kicker">Aujourd&apos;hui</div>
            <h2>Programme du jour</h2>
          </div>
          {todayCounts.plannedTotal > 0 && todayCounts.plannedRemaining === 0 ? (
            <span className="badge badge-ok">
              <CheckCircle2 size={13} aria-hidden="true" />
              Journée terminée ({todayCounts.plannedCompleted}/{todayCounts.plannedTotal})
            </span>
          ) : todayCounts.plannedTotal > 0 && todayCounts.plannedCompleted > 0 ? (
            <span className="badge badge-accent">
              {todayCounts.plannedCompleted}/{todayCounts.plannedTotal} réalisée
              {todayCounts.plannedCompleted > 1 ? 's' : ''}
            </span>
          ) : todayCounts.plannedTotal > 0 ? (
            <span className="badge badge-accent">
              {todayCounts.plannedRemaining} séance{todayCounts.plannedRemaining > 1 ? 's' : ''} à
              faire
            </span>
          ) : activeHolidayToday ? (
            <span className="badge badge-holiday">
              <Mountain size={13} aria-hidden="true" />
              Période repère
            </span>
          ) : todayCounts.bonusCount > 0 ? (
            <span className="badge badge-ok">
              <CheckCircle2 size={13} aria-hidden="true" />
              Sortie libre réalisée
            </span>
          ) : (
            <span className="badge badge-ok">Jour de repos</span>
          )}
        </div>

        {todayCounts.plannedTotal > 0 || todayCounts.bonusCount > 0 ? (
          <>
            <div className={`overview-today-grid ${totalTodayCards === 1 ? 'is-single' : ''}`}>
              {todayPlanned.map(({ event, kind, completion }) => {
                const plannedTime = formatTimePart(event.start_date_local);

                if (completion.isCompleted) {
                  if (kind === 'run') {
                    const act = completion.activity;
                    const actTime = act ? formatTimePart(act.start_date_local) : '';
                    return (
                      <article key={String(event.id)} className="card overview-today-card is-done">
                        <div className="overview-session-head">
                          <div className="planning-pill-row">
                            <span className="badge badge-ok">
                              <CheckCircle2 size={13} aria-hidden="true" />
                              Course réalisée
                            </span>
                            <span className="badge mono">
                              Aujourd&apos;hui{actTime ? ` · ${actTime}` : ''}
                            </span>
                          </div>

                          <h3 className="overview-session-title">{event.name}</h3>

                          <div className="overview-session-metrics mono">
                            <span className="overview-session-metric">
                              <Route size={14} aria-hidden="true" />
                              {act?.distance != null
                                ? formatDistanceKm(act.distance, 2)
                                : formatDistanceKm(estimateEventDistanceMeters(event), 1)}
                            </span>
                            <span className="overview-session-metric">
                              <Clock size={14} aria-hidden="true" />
                              {formatDuration(act?.moving_time ?? event.moving_time)}
                            </span>
                            {act?.average_speed != null && act.average_speed > 0 && (
                              <span className="overview-session-metric">
                                {formatPaceFromSpeed(act.average_speed)}
                              </span>
                            )}
                            {act?.average_heartrate != null && (
                              <span className="overview-session-metric">
                                {Math.round(act.average_heartrate)} bpm
                              </span>
                            )}
                            {act?.icu_training_load != null && (
                              <span className="overview-session-metric">
                                {Math.round(act.icu_training_load)} TSS
                              </span>
                            )}
                            {act?.icu_rpe != null && (
                              <span className="overview-session-metric">
                                RPE {act.icu_rpe}
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="overview-card-actions">
                          <button
                            type="button"
                            className="btn btn-secondary"
                            onClick={() =>
                              setModalTarget({
                                event,
                                matchingActivity: act,
                              })
                            }
                          >
                            Voir le bilan
                          </button>
                        </div>
                      </article>
                    );
                  }

                  const strengthExercises = matchStrengthExercises(event)
                    .map((id) => STRENGTH_EXERCISE_MAP[id])
                    .filter((ex) => Boolean(ex));
                  const durationLabel = completion.strengthLog
                    ? `${completion.strengthLog.durationMin} min`
                    : formatDuration(completion.activity?.moving_time ?? event.moving_time);

                  return (
                    <article key={String(event.id)} className="card overview-today-card is-done">
                      <div className="overview-session-head">
                        <div className="planning-pill-row">
                          <span className="badge badge-ok">
                            <CheckCircle2 size={13} aria-hidden="true" />
                            Renfo réalisé
                          </span>
                          <span className="badge">Aujourd&apos;hui</span>
                        </div>

                        <h3 className="overview-session-title">{event.name}</h3>

                        <div className="overview-session-metrics mono">
                          <span className="overview-session-metric">
                            <Clock size={14} aria-hidden="true" />
                            {durationLabel}
                          </span>
                          {strengthExercises.length > 0 && (
                            <span>{strengthExercises.length} exercices</span>
                          )}
                          {completion.strengthLog?.painScore != null && (
                            <span>Douleur {completion.strengthLog.painScore}/10</span>
                          )}
                        </div>
                      </div>

                      <div className="overview-card-actions">
                        <button
                          type="button"
                          className="btn btn-secondary"
                          onClick={() =>
                            setModalTarget({
                              event,
                              matchingActivity: completion.activity,
                            })
                          }
                        >
                          Détails
                        </button>
                      </div>
                    </article>
                  );
                }

                // Planned & still TODO today
                if (kind === 'run') {
                  const segments = parseWorkoutSegments(event, runSettings);
                  return (
                    <article
                      key={String(event.id)}
                      className="card overview-today-card overview-run-card"
                    >
                      <div className="overview-session-head">
                        <div className="planning-pill-row">
                          <span className="badge badge-accent">
                            <span className="type-dot is-run" aria-hidden="true" />
                            <Route size={13} aria-hidden="true" />
                            Course · À faire
                          </span>
                          <span className="badge">
                            <Calendar size={12} aria-hidden="true" />
                            Aujourd&apos;hui{plannedTime ? ` · ${plannedTime}` : ''}
                          </span>
                        </div>

                        <h3 className="overview-session-title">{event.name}</h3>

                        <div className="overview-session-metrics mono">
                          <span className="overview-session-metric">
                            <Clock size={14} aria-hidden="true" />
                            {formatDuration(event.moving_time)}
                          </span>
                          <span className="overview-session-metric">
                            <Route size={14} aria-hidden="true" />
                            {formatDistanceKm(estimateEventDistanceMeters(event))}
                          </span>
                          {event.icu_training_load != null && (
                            <span className="overview-session-metric">
                              {Math.round(event.icu_training_load)} TSS
                            </span>
                          )}
                        </div>
                      </div>

                      {segments.length > 0 && (
                        <div>
                          <WorkoutProfileChart segments={segments} compact />
                        </div>
                      )}

                      <div className="overview-card-actions">
                        <button
                          type="button"
                          className="btn btn-primary"
                          onClick={() =>
                            setModalTarget({
                              event,
                              matchingActivity: null,
                            })
                          }
                        >
                          Voir les blocs
                        </button>
                      </div>
                    </article>
                  );
                }

                const exercises = matchStrengthExercises(event)
                  .map((id) => STRENGTH_EXERCISE_MAP[id])
                  .filter((ex) => Boolean(ex));

                return (
                  <article
                    key={String(event.id)}
                    className="card overview-today-card overview-strength-card"
                  >
                    <div className="overview-session-head">
                      <div className="planning-pill-row">
                        <span className="badge badge-strength">
                          <span className="type-dot is-strength" aria-hidden="true" />
                          <Dumbbell size={13} aria-hidden="true" />
                          Renfo · À faire
                        </span>
                        <span className="badge">
                          Aujourd&apos;hui{plannedTime ? ` · ${plannedTime}` : ''}
                        </span>
                      </div>

                      <h3 className="overview-session-title">{event.name}</h3>

                      <div className="overview-session-metrics mono">
                        <span className="overview-session-metric">
                          <Clock size={14} aria-hidden="true" />
                          {formatDuration(event.moving_time)}
                        </span>
                        <span>
                          {exercises.length > 0
                            ? `${exercises.length} exercices ciblés`
                            : 'Protocole HSR & hanche'}
                        </span>
                      </div>

                      {exercises.length > 0 && (
                        <div className="overview-ex-badges">
                          {exercises.map((ex) => (
                            <span key={ex.id} className="overview-ex-chip">
                              {ex.shortName}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="overview-card-actions">
                      <button
                        type="button"
                        className="btn btn-primary"
                        style={{ background: 'var(--zone-strength)' }}
                        onClick={() => onOpenStrengthEvent(event)}
                      >
                        <Play size={15} aria-hidden="true" />
                        Lancer le renfo guidé
                      </button>
                      <button
                        type="button"
                        className="btn btn-secondary"
                        onClick={() => setModalTarget({ event })}
                      >
                        Détails
                      </button>
                    </div>
                  </article>
                );
              })}

              {todayBonusActivities.map((act) => {
                const actTime = formatTimePart(act.start_date_local);
                return (
                  <article key={`bonus-${act.id}`} className="card overview-today-card is-done">
                    <div className="overview-session-head">
                      <div className="planning-pill-row">
                        <span className="badge badge-ok">
                          <CheckCircle2 size={13} aria-hidden="true" />
                          Activité réalisée
                        </span>
                        <span className="badge">Hors plan</span>
                        {actTime && <span className="badge mono">{actTime}</span>}
                      </div>

                      <h3 className="overview-session-title">{act.name}</h3>

                      <div className="overview-session-metrics mono">
                        {act.distance != null && act.distance > 0 && (
                          <span className="overview-session-metric">
                            <Route size={14} aria-hidden="true" />
                            {formatDistanceKm(act.distance, 2)}
                          </span>
                        )}
                        <span className="overview-session-metric">
                          <Clock size={14} aria-hidden="true" />
                          {formatDuration(act.moving_time)}
                        </span>
                        {act.average_speed != null &&
                          act.average_speed > 0 &&
                          isRunType(act.type) && (
                            <span className="overview-session-metric">
                              {formatPaceFromSpeed(act.average_speed)}
                            </span>
                          )}
                        {act.average_heartrate != null && (
                          <span className="overview-session-metric">
                            {Math.round(act.average_heartrate)} bpm
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="overview-card-actions">
                      <button
                        type="button"
                        className="btn btn-secondary"
                        onClick={() =>
                          setModalTarget({
                            event: activityToSyntheticEvent(act),
                            matchingActivity: act,
                          })
                        }
                      >
                        Voir le bilan
                      </button>
                    </div>
                  </article>
                );
              })}

              {todayBonusStrength.map((item) => (
                <article key={`bonus-str-${item.id}`} className="card overview-today-card is-done">
                  <div className="overview-session-head">
                    <div className="planning-pill-row">
                      <span className="badge badge-ok">
                        <CheckCircle2 size={13} aria-hidden="true" />
                        Renfo réalisé
                      </span>
                      <span className="badge">Hors plan</span>
                    </div>

                    <h3 className="overview-session-title">{item.title}</h3>

                    {(item.durationMin != null || item.painScore != null) && (
                      <div className="overview-session-metrics mono">
                        {item.durationMin != null && (
                          <span className="overview-session-metric">
                            <Clock size={14} aria-hidden="true" />
                            {item.durationMin} min
                          </span>
                        )}
                        {item.painScore != null && <span>Douleur {item.painScore}/10</span>}
                      </div>
                    )}
                  </div>

                  {item.noteEvent && (
                    <div className="overview-card-actions">
                      <button
                        type="button"
                        className="btn btn-secondary"
                        onClick={() => setModalTarget({ event: item.noteEvent! })}
                      >
                        Détails
                      </button>
                    </div>
                  )}
                </article>
              ))}
            </div>

            {todayCounts.plannedTotal > 0 && todayCounts.plannedRemaining === 0 && (
              <div className="overview-today-summary-bar">
                <span className="overview-today-summary-text">
                  Tout est bouclé pour aujourd&apos;hui — place à la récupération.
                  {nextUpcomingOverall
                    ? ` Prochaine séance : ${formatUpcomingDateLabel(nextUpcomingOverall.start_date_local, todayIso)}.`
                    : ''}
                </span>
                {hasTodayCheckin ? (
                  <span className="badge badge-ok">
                    <CheckCircle2 size={12} aria-hidden="true" />
                    Check-in santé OK
                  </span>
                ) : (
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    style={{ minHeight: 44 }}
                    onClick={() => onNavigateTab('health')}
                  >
                    <HeartPulse size={14} aria-hidden="true" />
                    Check-in Santé
                  </button>
                )}
              </div>
            )}
          </>
        ) : (
          <article className="card overview-today-rest">
            <div className="overview-today-rest-top">
              <div className="overview-today-rest-lead">
                <div
                  className={`icon-tile ${
                    activeHolidayToday ? 'icon-tile-holiday' : 'icon-tile-done'
                  }`}
                >
                  {activeHolidayToday ? (
                    <Mountain size={18} aria-hidden="true" />
                  ) : (
                    <Moon size={18} aria-hidden="true" />
                  )}
                </div>
                <div>
                  <h3 className="overview-session-title">
                    {activeHolidayToday
                      ? `Vacances · ${activeHolidayToday.name}`
                      : 'Repos'}
                  </h3>
                  <p className="view-subtitle" style={{ marginTop: 2 }}>
                    {activeHolidayToday
                      ? 'Mobilité & écoute du tendon'
                      : 'Récupération musculaire et tendineuse'}
                  </p>
                </div>
              </div>

              {hasTodayCheckin ? (
                <span className="badge badge-ok" style={{ flexShrink: 0 }}>
                  <CheckCircle2 size={12} aria-hidden="true" />
                  Check-in OK
                </span>
              ) : (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  style={{ minHeight: 44, flexShrink: 0 }}
                  onClick={() => onNavigateTab('health')}
                >
                  <HeartPulse size={15} aria-hidden="true" />
                  Check-in Santé
                </button>
              )}
            </div>
          </article>
        )}
      </section>

      {/* 2B. Featured Upcoming Sessions (Run + Strength, strictly future & uncompleted) */}
      <section aria-label="Prochaines séances">
        <div className="planning-section-header" style={{ marginBottom: 12 }}>
          <div>
            <div className="card-kicker">À venir</div>
            <h2>Prochaines séances clés</h2>
          </div>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            style={{ minHeight: 44 }}
            onClick={() => onNavigateTab('planning')}
          >
            Voir tout le planning
            <ArrowRight size={15} aria-hidden="true" />
          </button>
        </div>

        <div className="overview-featured-grid">
          {/* Next Run Card */}
          {nextRun ? (
            <article className="card overview-run-card overview-card-run">
              <div className="overview-session-head">
                <div className="planning-pill-row">
                  <span className="badge badge-accent">
                    <span className="type-dot is-run" aria-hidden="true" />
                    <Route size={13} aria-hidden="true" />
                    Prochaine course
                  </span>
                  <span className="badge">
                    <Calendar size={12} aria-hidden="true" />
                    {formatUpcomingDateLabel(nextRun.start_date_local, todayIso)}
                  </span>
                  {daysBetween(todayIso, nextRun.start_date_local.slice(0, 10)) > 1 && (
                    <span className="badge mono">
                      {formatRelativeGapLabel(nextRun.start_date_local, todayIso)}
                    </span>
                  )}
                </div>

                <h3 className="overview-session-title">{nextRun.name}</h3>

                <div className="overview-session-metrics mono">
                  <span className="overview-session-metric">
                    <Clock size={14} aria-hidden="true" />
                    {formatDuration(nextRun.moving_time)}
                  </span>
                  <span className="overview-session-metric">
                    <Route size={14} aria-hidden="true" />
                    {formatDistanceKm(estimateEventDistanceMeters(nextRun))}
                  </span>
                  {nextRun.icu_training_load != null && (
                    <span className="overview-session-metric">
                      {Math.round(nextRun.icu_training_load)} TSS
                    </span>
                  )}
                </div>
              </div>

              {nextRunSegments.length > 0 && (
                <div>
                  <WorkoutProfileChart segments={nextRunSegments} compact />
                </div>
              )}

              <div className="overview-card-actions">
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() =>
                    setModalTarget({
                      event: nextRun,
                      matchingActivity: findMatchingActivity(nextRun),
                    })
                  }
                >
                  Voir les blocs
                </button>
              </div>
            </article>
          ) : (
            <article className="card overview-run-card overview-card-run">
              <div className="card-kicker" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <span className="type-dot is-run" aria-hidden="true" />
                Prochaine course
              </div>
              <p className="view-subtitle">
                Aucune course planifiée à venir. Consulte le planning pour ajouter une séance.
              </p>
            </article>
          )}

          {/* Next Strength Companion Card */}
          {nextStrength ? (
            <article className="card overview-strength-card overview-card-strength">
              <div className="overview-session-head">
                <div className="planning-pill-row">
                  <span className="badge badge-strength">
                    <span className="type-dot is-strength" aria-hidden="true" />
                    <Dumbbell size={13} aria-hidden="true" />
                    Renfo compagnon
                  </span>
                  <span className="badge">
                    <Calendar size={12} aria-hidden="true" />
                    {formatUpcomingDateLabel(nextStrength.start_date_local, todayIso)}
                  </span>
                  {daysBetween(todayIso, nextStrength.start_date_local.slice(0, 10)) > 1 && (
                    <span className="badge mono">
                      {formatRelativeGapLabel(nextStrength.start_date_local, todayIso)}
                    </span>
                  )}
                </div>

                <h3 className="overview-session-title">{nextStrength.name}</h3>

                <div className="overview-session-metrics mono">
                  <span className="overview-session-metric">
                    <Clock size={14} aria-hidden="true" />
                    {formatDuration(nextStrength.moving_time)}
                  </span>
                  <span>
                    {nextStrengthExercises.length > 0
                      ? `${nextStrengthExercises.length} exercices ciblés`
                      : 'Protocole HSR & hanche'}
                  </span>
                </div>

                {nextStrengthExercises.length > 0 && (
                  <div className="overview-ex-badges">
                    {nextStrengthExercises.map((ex) => (
                      <span key={ex.id} className="overview-ex-chip">
                        {ex.shortName}
                      </span>
                    ))}
                  </div>
                )}
              </div>

              <div className="overview-card-actions">
                <button
                  type="button"
                  className="btn btn-primary"
                  style={{ background: 'var(--zone-strength)' }}
                  onClick={() => onOpenStrengthEvent(nextStrength)}
                >
                  <Play size={15} aria-hidden="true" />
                  Lancer le renfo guidé
                </button>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => setModalTarget({ event: nextStrength })}
                >
                  Détails
                </button>
              </div>
            </article>
          ) : (
            <article className="card overview-strength-card overview-card-strength">
              <div className="overview-session-head">
                <span className="badge badge-strength">
                  <span className="type-dot is-strength" aria-hidden="true" />
                  <Dumbbell size={13} aria-hidden="true" />
                  Renfo &amp; Prévention
                </span>
                <h3 className="overview-session-title">Protocole HSR &amp; Hanches</h3>
                <p className="view-subtitle">
                  Aucune séance renfo planifiée prochainement — tu peux lancer le circuit maison à
                  tout moment.
                </p>
              </div>
              <div className="overview-card-actions">
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => onNavigateTab('strength')}
                >
                  Ouvrir l&apos;atelier Renfo
                </button>
              </div>
            </article>
          )}
        </div>
      </section>

      {/* 3. 4 Form KPIs (.grid-4) */}
      <section aria-label="Indicateurs de forme">
        <div className="grid-4">
          {/* KPI 1: Weekly Volume */}
          <div className="kpi-card">
            <div className="kpi-label">
              <span>Volume semaine</span>
              <Route size={15} color="var(--accent)" aria-hidden="true" />
            </div>
            <div className="kpi-value">
              {formatDistanceKm(weeklyVolume.actualMeters, 1)}
            </div>
            <div className="kpi-meta">
              sur {formatDistanceKm(weeklyVolume.plannedMeters, 1)} prévus (
              {weeklyVolume.plannedSessions} sorties)
            </div>
            <div className="overview-progress-track" style={{ marginTop: 4 }}>
              <div
                className="overview-progress-fill"
                style={{
                  width: `${weeklyVolume.pct}%`,
                  background: 'var(--status-ok)',
                }}
              />
            </div>
          </div>

          {/* KPI 2: État de forme & Récupération */}
          <div className="kpi-card">
            <div className="kpi-label">
              <span>État de forme &amp; Récupération</span>
              <ActivityIcon
                size={15}
                color={fitnessLoad.readiness.colorVar}
                aria-hidden="true"
              />
            </div>
            <div className="overview-readiness-headline">{fitnessLoad.readiness.headline}</div>
            <div className="readiness-mini-gauge" aria-label="Jauge de fraîcheur 5 zones">
              <div className="readiness-gauge-bar" role="presentation">
                <div className="readiness-gauge-seg is-overload" />
                <div className="readiness-gauge-seg is-productive" />
                <div className="readiness-gauge-seg is-balanced" />
                <div className="readiness-gauge-seg is-fresh" />
                <div className="readiness-gauge-seg is-detraining" />
              </div>
              {fitnessLoad.readiness.hasData && (
                <div
                  className="readiness-gauge-cursor"
                  style={{ left: `${fitnessLoad.readiness.gaugePct}%` }}
                  aria-hidden="true"
                />
              )}
            </div>
            <div className="overview-kpi-footer">
              <span className="kpi-meta mono">
                Condition{' '}
                {fitnessLoad.readiness.ctl != null
                  ? Math.round(fitnessLoad.readiness.ctl)
                  : '—'}{' '}
                · Fatigue{' '}
                {fitnessLoad.readiness.atl != null
                  ? Math.round(fitnessLoad.readiness.atl)
                  : '—'}{' '}
                · Fraîcheur {formatSignedTsb(fitnessLoad.readiness.tsb, 1)}
              </span>
              <span className={fitnessLoad.readiness.badgeClass}>
                {fitnessLoad.readiness.shortLabel}
              </span>
            </div>
          </div>

          {/* KPI 3: Average Cadence 30d */}
          <div className="kpi-card">
            <div className="kpi-label">
              <span>Cadence moy. (30j)</span>
              <Footprints size={15} color="var(--zone-z2)" aria-hidden="true" />
            </div>
            <div className="kpi-value">
              {cadenceStats.avgSpm !== null ? `${cadenceStats.avgSpm} spm` : '—'}
            </div>
            <div className="overview-kpi-footer">
              <span className="kpi-meta">Cible : 166–170 spm</span>
              {cadenceStats.avgSpm !== null && (
                <span
                  className={
                    cadenceStats.avgSpm >= 166
                      ? 'badge badge-ok'
                      : cadenceStats.avgSpm >= 162
                        ? 'badge badge-warn'
                        : 'badge'
                  }
                >
                  {cadenceStats.avgSpm >= 166 ? 'Dans la cible' : `${cadenceStats.count} sorties`}
                </span>
              )}
            </div>
          </div>

          {/* KPI 4: Health, Biometrics & Sleep */}
          <div className="kpi-card">
            <div className="kpi-label">
              <span>Santé &amp; Récupération</span>
              <HeartPulse size={15} color="var(--status-alert)" aria-hidden="true" />
            </div>
            <div className="kpi-value" style={{ fontSize: '1.08rem', lineHeight: 1.3 }}>
              {healthSnapshot.latestHrv?.hrv != null || healthSnapshot.restingHrValue != null ? (
                <>
                  {healthSnapshot.latestHrv?.hrv != null
                    ? `HRV ${Math.round(healthSnapshot.latestHrv.hrv)} ms`
                    : ''}
                  {healthSnapshot.latestHrv?.hrv != null && healthSnapshot.restingHrValue != null
                    ? ' · '
                    : ''}
                  {healthSnapshot.restingHrValue != null
                    ? `FC ${Math.round(healthSnapshot.restingHrValue)} bpm`
                    : ''}
                </>
              ) : healthSnapshot.latestCheckin ? (
                <>
                  Achille {healthSnapshot.latestCheckin.meta.achillesPain ?? '—'}/10 · ITB{' '}
                  {healthSnapshot.latestCheckin.meta.itbPain ?? '—'}/10
                </>
              ) : (
                'À renseigner'
              )}
            </div>
            <div className="overview-kpi-footer">
              <span className="kpi-meta" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                <Moon size={13} aria-hidden="true" />
                {formatSleepHours(healthSnapshot.latestSleep?.sleepSecs)}
                {healthSnapshot.latestSleepScore?.sleepScore != null
                  ? ` · ${Math.round(healthSnapshot.latestSleepScore.sleepScore)}/100`
                  : ''}
                {healthSnapshot.latestCheckin &&
                (healthSnapshot.latestHrv?.hrv != null || healthSnapshot.restingHrValue != null)
                  ? ` · Ach. ${healthSnapshot.latestCheckin.meta.achillesPain ?? '—'}/10`
                  : ''}
              </span>
              <button
                type="button"
                className="overview-kpi-link"
                onClick={() => onNavigateTab('health', 'trends')}
              >
                Détails
                <ArrowRight size={13} aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* 5. Latest Coach Note / Wellness Note + Check-in Shortcut */}
      <section className="card overview-coach-card" aria-label="Bilan et consigne coach">
        <div className="overview-coach-body">
          <div className="planning-pill-row">
            <span className="badge badge-ok">
              <StickyNote size={13} aria-hidden="true" />
              {latestCoachBrief?.kind === 'wellness' ? 'Dernier ressenti' : 'Bilan Coach'}
            </span>
            {latestCoachBrief && (
              <span className="badge mono">{formatDateFr(latestCoachBrief.dateIso, 'medium')}</span>
            )}
          </div>

          {latestCoachBrief && (
            <h3 className="overview-coach-title">
              {latestCoachBrief.title.replace(/^Bilan\s+Coach\s*[—–-]\s*/i, '').trim()}
            </h3>
          )}

          {latestCoachBrief && latestCoachBrief.body ? (
            <p className="overview-coach-excerpt">
              {extractSummaryExcerpt(latestCoachBrief.body, 175)}
            </p>
          ) : (
            <p className="overview-coach-excerpt">
              Aucune note coach récente. Enregistre ton ressenti après ta séance.
            </p>
          )}
        </div>

        <div className="overview-card-actions" style={{ flexShrink: 0 }}>
          {latestCoachBrief?.event && (
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => setModalTarget({ event: latestCoachBrief.event })}
            >
              Lire le bilan
            </button>
          )}
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => onNavigateTab('health')}
          >
            <HeartPulse size={16} aria-hidden="true" />
            Check-in Santé
          </button>
        </div>
      </section>

      {modalTarget && (
        <WorkoutDetailModal
          event={modalTarget.event}
          matchingActivity={modalTarget.matchingActivity}
          completion={modalTarget.completion ?? findCompletion(modalTarget.event)}
          onClose={() => setModalTarget(null)}
          onOpenStrengthEvent={onOpenStrengthEvent}
          onOpenActivity={onOpenActivity}
        />
      )}
    </div>
  );
}
