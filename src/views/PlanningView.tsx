import { useCallback, useMemo, useState, type CSSProperties } from 'react';
import {
  CalendarDays,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  History,
  List,
  Mountain,
  StickyNote,
} from 'lucide-react';
import type { Activity, CalendarEvent } from '../types/training';
import { useTraining } from '../context/TrainingContext';
import {
  daysBetween,
  formatDateFr,
  formatDistanceKm,
  formatDuration,
  formatPaceFromSpeed,
  getWeekStartIso,
  toLocalDateIso,
} from '../utils/formatters';
import {
  buildEventCompletionMap,
  isPlannedRunEvent,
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
  TRAINING_LEGEND_KINDS,
} from '../utils/sessionClassifier';
import { estimateEventDistanceMeters } from '../utils/workoutParser';
import { WorkoutDetailModal } from '../components/planning/WorkoutDetailModal';
import '../styles/planning.css';

export interface PlanningViewProps {
  onOpenStrengthEvent: (event: CalendarEvent) => void;
  onOpenActivity?: (activity: Activity, plannedEvent?: CalendarEvent | null) => void;
}

type PlanningLayoutMode = 'weeks' | 'month';
type PlanningFilter = 'all' | 'run' | 'strength' | 'markers';

interface MonthOption {
  key: string; // YYYY-MM
  label: string;
  shortLabel: string;
}

interface ModalTarget {
  event: CalendarEvent;
  matchingActivity?: Activity | null;
  completion?: EventCompletion | null;
}

interface DayRow {
  dateIso: string;
  workouts: CalendarEvent[];
  coachNotes: CalendarEvent[];
  extraActivities: Activity[];
}

interface WeekGroup {
  weekStart: string;
  weekEnd: string;
  weekLabel: string;
  weekPillLabel: string;
  phase: string;
  isCurrent: boolean;
  isPast: boolean;
  plannedKmMeters: number;
  actualKmMeters: number;
  runCount: number;
  strengthCount: number;
  plannedTotal: number;
  completedTotal: number;
  holidayEvents: CalendarEvent[];
  days: DayRow[];
}

function shiftMonthKey(ym: string, deltaMonths: number): string {
  const [y, m] = ym.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1 + deltaMonths, 1));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}`;
}

function formatMonthOption(key: string): MonthOption {
  const [y, m] = key.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, 15));
  const rawLong = new Intl.DateTimeFormat('fr-FR', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(dt);
  const rawShort = new Intl.DateTimeFormat('fr-FR', {
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(dt);
  return {
    key,
    label: rawLong.charAt(0).toUpperCase() + rawLong.slice(1),
    shortLabel: rawShort.charAt(0).toUpperCase() + rawShort.slice(1),
  };
}

function buildPlanMonths(
  todayIso: string,
  events: CalendarEvent[],
  activities: Activity[]
): MonthOption[] {
  const todayYm = todayIso.slice(0, 7);
  let minYm = shiftMonthKey(todayYm, -1);
  let maxYm = shiftMonthKey(todayYm, 2);

  for (const ev of events) {
    const startYm = ev.start_date_local.slice(0, 7);
    if (/^\d{4}-\d{2}$/.test(startYm)) {
      if (startYm < minYm) minYm = startYm;
      if (startYm > maxYm) maxYm = startYm;
    }
    const endYm = ev.end_date_local?.slice(0, 7);
    if (endYm && /^\d{4}-\d{2}$/.test(endYm) && endYm > maxYm) {
      maxYm = endYm;
    }
  }

  for (const act of activities) {
    const ym = act.start_date_local.slice(0, 7);
    if (/^\d{4}-\d{2}$/.test(ym)) {
      if (ym < minYm) minYm = ym;
      if (ym > maxYm) maxYm = ym;
    }
  }

  const months: MonthOption[] = [];
  let cursor = minYm;
  let guard = 0;
  while (cursor <= maxYm && guard < 18) {
    months.push(formatMonthOption(cursor));
    cursor = shiftMonthKey(cursor, 1);
    guard += 1;
  }

  return months.length > 0 ? months : [formatMonthOption(todayYm)];
}

const WEEKDAY_HEADERS = ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'];

function addDaysIso(dateIso: string, days: number): string {
  const [y, m, d] = dateIso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

function isMarkerEvent(event: CalendarEvent): boolean {
  if (event.category === 'NOTE') {
    return !isStrengthNoteEvent(event);
  }
  return (
    event.category === 'RACE_A' ||
    event.category === 'RACE_B' ||
    event.category === 'HOLIDAY'
  );
}

function matchesFilter(event: CalendarEvent, filter: PlanningFilter): boolean {
  if (filter === 'all') return true;
  if (filter === 'markers') return isMarkerEvent(event);
  if (filter === 'strength') {
    return isStrengthEvent(event) || isStrengthNoteEvent(event);
  }
  if (filter === 'run') {
    return isPlannedRunEvent(event);
  }
  return true;
}

function formatStrengthDuration(
  event: CalendarEvent,
  completion?: EventCompletion | null
): string {
  if (completion?.strengthLog?.durationMin) {
    return `${completion.strengthLog.durationMin} min`;
  }
  if (completion?.activity?.moving_time) {
    return formatDuration(completion.activity.moving_time);
  }
  if (completion?.strengthNote?.moving_time) {
    return formatDuration(completion.strengthNote.moving_time);
  }
  return formatDuration(event.moving_time);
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

function detectWeekPhase(
  weekStart: string,
  weekEnd: string,
  weekEvents: CalendarEvent[],
  isPast: boolean
): string {
  if (weekEvents.some((e) => e.category === 'RACE_A')) {
    return 'Course Semi-Marathon';
  }

  const holiday = weekEvents.find((e) => e.category === 'HOLIDAY');
  if (holiday) {
    const hStart = holiday.start_date_local.slice(0, 10);
    const hEnd = (holiday.end_date_local ?? holiday.start_date_local).slice(0, 10);
    const overlapStart = hStart > weekStart ? hStart : weekStart;
    const overlapEnd = hEnd < weekEnd ? hEnd : weekEnd;
    const overlapDays = daysBetween(overlapStart, overlapEnd) + 1;
    if (overlapDays >= 4) {
      return 'Vacances Ski';
    }
    return 'Pré-Ski & Assimilation';
  }

  const joinedNames = weekEvents.map((e) => e.name.toLowerCase()).join(' ');
  if (joinedNames.includes('affûtage') || joinedNames.includes('affutage')) {
    return 'Affûtage';
  }
  if (joinedNames.includes('test allure')) {
    return 'Test Allure Semi';
  }
  if (joinedNames.includes('spécifique') || joinedNames.includes('specifique')) {
    return 'Spécifique Semi';
  }
  if (joinedNames.includes('réadaptation') || joinedNames.includes('readaptation')) {
    return 'Réadaptation';
  }
  if (joinedNames.includes('assimilation')) {
    return 'Assimilation';
  }
  if (joinedNames.includes('tempo')) {
    return 'Tempo & Volume';
  }
  if (joinedNames.includes('seuil')) {
    return 'Seuil & Volume';
  }
  if (isPast) {
    return 'Historique récent';
  }
  return 'Entraînement';
}

function buildMonthCells(monthKey: string): Array<{ dateIso: string; inMonth: boolean }> {
  const [year, month] = monthKey.split('-').map(Number);
  const firstDay = new Date(Date.UTC(year, month - 1, 1));
  const lastDay = new Date(Date.UTC(year, month, 0));
  const firstDow = firstDay.getUTCDay(); // 0=Sun..6=Sat
  const leadingOffset = firstDow === 0 ? 6 : firstDow - 1;
  const daysInMonth = lastDay.getUTCDate();

  const totalCells = Math.ceil((leadingOffset + daysInMonth) / 7) * 7;
  const firstIso = `${year}-${String(month).padStart(2, '0')}-01`;
  const gridStartIso = addDaysIso(firstIso, -leadingOffset);

  return Array.from({ length: totalCells }, (_, idx) => {
    const dateIso = addDaysIso(gridStartIso, idx);
    return {
      dateIso,
      inMonth: dateIso.startsWith(monthKey),
    };
  });
}

function sortWorkoutsInDay(a: CalendarEvent, b: CalendarEvent): number {
  const timeCmp = a.start_date_local.localeCompare(b.start_date_local);
  if (timeCmp !== 0) return timeCmp;
  const aStr = isStrengthEvent(a) || isStrengthNoteEvent(a) ? 1 : 0;
  const bStr = isStrengthEvent(b) || isStrengthNoteEvent(b) ? 1 : 0;
  return aStr - bStr;
}

export function PlanningView({ onOpenStrengthEvent, onOpenActivity }: PlanningViewProps) {
  const { events, activities, completedStrengthLogs } = useTraining();
  const todayIso = toLocalDateIso();
  const currentWeekStart = useMemo(() => getWeekStartIso(todayIso), [todayIso]);

  const [layoutMode, setLayoutMode] = useState<PlanningLayoutMode>('weeks');
  const [filter, setFilter] = useState<PlanningFilter>('all');
  const [showPastWeeks, setShowPastWeeks] = useState<boolean>(false);
  const [selectedMonth, setSelectedMonth] = useState<string>(() => todayIso.slice(0, 7));
  const [modalTarget, setModalTarget] = useState<ModalTarget | null>(null);

  // Unified completion matching (Run + Strength + local logs + [RENFO FAIT] notes)
  const completionIndex = useMemo(
    () => buildEventCompletionMap(events, activities, completedStrengthLogs),
    [activities, completedStrengthLogs, events]
  );

  // Hide [RENFO FAIT] notes that already paired with a planned Strength session
  const visibleEvents = useMemo(
    () => events.filter((ev) => !completionIndex.usedStrengthNoteIds.has(String(ev.id))),
    [completionIndex.usedStrengthNoteIds, events]
  );

  const planMonths = useMemo(
    () => buildPlanMonths(todayIso, visibleEvents, activities),
    [activities, todayIso, visibleEvents]
  );

  // Determine plan start anchor (Monday of first planned workout, or 2026-12-14)
  const planAnchorWeekStart = useMemo(() => {
    const plannedStarts = visibleEvents
      .filter((e) => e.category === 'WORKOUT' || e.category === 'RACE_A')
      .map((e) => getWeekStartIso(e.start_date_local.slice(0, 10)))
      .sort();
    return plannedStarts[0] ?? '2026-12-14';
  }, [visibleEvents]);

  // Weekly grouping from currentWeekStart (or -4 weeks) to mid-March 2027
  const weekGroups = useMemo<WeekGroup[]>(() => {
    const startWeek = showPastWeeks ? addDaysIso(currentWeekStart, -28) : currentWeekStart;

    let endWeek = '2027-03-08';
    for (const ev of visibleEvents) {
      const w = getWeekStartIso(ev.start_date_local.slice(0, 10));
      if (w > endWeek) endWeek = w;
    }

    const weeks: WeekGroup[] = [];
    let cursor = startWeek;
    let guard = 0;

    while (cursor <= endWeek && guard < 30) {
      const weekStart = cursor;
      const weekEnd = addDaysIso(weekStart, 6);

      const weekEventsRaw = visibleEvents.filter((ev) => {
        const startIso = ev.start_date_local.slice(0, 10);
        if (ev.category === 'HOLIDAY') {
          const hEnd = (ev.end_date_local ?? ev.start_date_local).slice(0, 10);
          return startIso <= weekEnd && hEnd >= weekStart;
        }
        return startIso >= weekStart && startIso <= weekEnd;
      });

      const weekActivities = activities.filter((act) => {
        const d = act.start_date_local.slice(0, 10);
        return d >= weekStart && d <= weekEnd;
      });

      let plannedKmMeters = 0;
      let runCount = 0;
      let strengthCount = 0;
      let plannedTotal = 0;
      let completedTotal = 0;

      for (const ev of weekEventsRaw) {
        if (isPlannedWorkoutEvent(ev)) {
          plannedTotal += 1;
          if (completionIndex.completionByEventId.get(String(ev.id))?.isCompleted) {
            completedTotal += 1;
          }
        }
        if (isStrengthEvent(ev) || isStrengthNoteEvent(ev)) {
          strengthCount += 1;
        } else if (isPlannedRunEvent(ev)) {
          runCount += 1;
          plannedKmMeters += estimateEventDistanceMeters(ev);
        }
      }

      let actualKmMeters = 0;
      for (const act of weekActivities) {
        if (isRunType(act.type)) {
          actualKmMeters += act.distance ?? 0;
        }
      }

      const holidayEvents =
        filter === 'all' || filter === 'markers'
          ? weekEventsRaw.filter((ev) => ev.category === 'HOLIDAY')
          : [];

      const days: DayRow[] = Array.from({ length: 7 }, (_, i) => {
        const dateIso = addDaysIso(weekStart, i);
        const dayFiltered = weekEventsRaw.filter(
          (ev) =>
            ev.category !== 'HOLIDAY' &&
            ev.start_date_local.slice(0, 10) === dateIso &&
            matchesFilter(ev, filter)
        );

        const coachNotes = dayFiltered.filter(
          (ev) => ev.category === 'NOTE' && !isStrengthNoteEvent(ev)
        );
        const workouts = dayFiltered
          .filter((ev) => !(ev.category === 'NOTE' && !isStrengthNoteEvent(ev)))
          .sort(sortWorkoutsInDay);

        const extraActivities =
          filter === 'all' || filter === 'run'
            ? weekActivities.filter(
                (act) =>
                  act.start_date_local.slice(0, 10) === dateIso &&
                  !completionIndex.pairedActivityIds.has(act.id) &&
                  (filter === 'all' || isRunType(act.type))
              )
            : [];

        return { dateIso, workouts, coachNotes, extraActivities };
      });

      const relWeekIdx = Math.round(daysBetween(planAnchorWeekStart, weekStart) / 7);
      const weekLabel = relWeekIdx >= 0 ? `S${relWeekIdx + 1}` : `S${relWeekIdx}`;
      const weekPillLabel = relWeekIdx >= 0 ? `SEMAINE ${relWeekIdx + 1}` : `S${relWeekIdx}`;
      const isPast = weekEnd < todayIso;
      const isCurrent = weekStart === currentWeekStart;

      if (weekStart <= '2027-03-14' || weekEventsRaw.length > 0 || weekActivities.length > 0) {
        weeks.push({
          weekStart,
          weekEnd,
          weekLabel,
          weekPillLabel,
          phase: detectWeekPhase(weekStart, weekEnd, weekEventsRaw, isPast),
          isCurrent,
          isPast,
          plannedKmMeters,
          actualKmMeters,
          runCount,
          strengthCount,
          plannedTotal,
          completedTotal,
          holidayEvents,
          days,
        });
      }

      cursor = addDaysIso(cursor, 7);
      guard += 1;
    }

    return weeks;
  }, [
    activities,
    completionIndex,
    currentWeekStart,
    filter,
    planAnchorWeekStart,
    showPastWeeks,
    todayIso,
    visibleEvents,
  ]);

  // Monthly calendar data
  const rawMonthIndex = planMonths.findIndex((m) => m.key === selectedMonth);
  const currentMonthMeta =
    planMonths[rawMonthIndex >= 0 ? rawMonthIndex : 0] ?? planMonths[0];
  const monthIndex = rawMonthIndex >= 0 ? rawMonthIndex : 0;
  const activeMonthKey = currentMonthMeta.key;
  const monthCells = useMemo(() => buildMonthCells(activeMonthKey), [activeMonthKey]);

  const getItemsForDay = useCallback(
    (dateIso: string) => {
      const dayEvents = visibleEvents
        .filter((ev) => {
          if (!matchesFilter(ev, filter)) return false;
          const start = ev.start_date_local.slice(0, 10);
          if (ev.category === 'HOLIDAY') {
            const end = (ev.end_date_local ?? ev.start_date_local).slice(0, 10);
            return dateIso >= start && dateIso <= end;
          }
          return start === dateIso;
        })
        .sort(sortWorkoutsInDay);

      const dayExtraActivities =
        filter === 'all' || filter === 'run'
          ? activities.filter(
              (act) =>
                act.start_date_local.slice(0, 10) === dateIso &&
                !completionIndex.pairedActivityIds.has(act.id) &&
                (filter === 'all' || isRunType(act.type))
            )
          : [];

      const hasHoliday = visibleEvents.some((ev) => {
        if (ev.category !== 'HOLIDAY') return false;
        const start = ev.start_date_local.slice(0, 10);
        const end = (ev.end_date_local ?? ev.start_date_local).slice(0, 10);
        return dateIso >= start && dateIso <= end;
      });

      return { dayEvents, dayExtraActivities, hasHoliday };
    },
    [activities, completionIndex.pairedActivityIds, filter, visibleEvents]
  );

  const mobileMonthDays = useMemo(() => {
    return monthCells
      .filter((cell) => cell.inMonth)
      .map((cell) => ({
        dateIso: cell.dateIso,
        ...getItemsForDay(cell.dateIso),
      }))
      .filter(
        (day) =>
          day.dayEvents.length > 0 ||
          day.dayExtraActivities.length > 0 ||
          day.dateIso === todayIso
      );
  }, [getItemsForDay, monthCells, todayIso]);

  return (
    <div className="view-stack">
      {/* Header */}
      <header className="view-header">
        <div>
          <h1>Planning</h1>
          <p className="view-subtitle">
            Feuille de route vers le HOKA Semi-Marathon de Paris (7 mars 2027)
          </p>
        </div>

        <div className="segmented" role="tablist" aria-label="Mode d'affichage du planning">
          <button
            type="button"
            role="tab"
            aria-selected={layoutMode === 'weeks'}
            className={`segmented-btn ${layoutMode === 'weeks' ? 'is-active' : ''}`}
            onClick={() => setLayoutMode('weeks')}
          >
            <List size={15} style={{ display: 'inline', verticalAlign: '-2px', marginRight: 6 }} />
            Calendrier
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={layoutMode === 'month'}
            className={`segmented-btn ${layoutMode === 'month' ? 'is-active' : ''}`}
            onClick={() => setLayoutMode('month')}
          >
            <CalendarDays
              size={15}
              style={{ display: 'inline', verticalAlign: '-2px', marginRight: 6 }}
            />
            Mois
          </button>
        </div>
      </header>

      {/* Filter & Controls Bar + Session Color Legend */}
      <div className="planning-controls-bar">
        <div className="planning-controls-top">
          <div className="chip-row" role="group" aria-label="Filtres de séances">
            {(
              [
                { id: 'all', label: 'Tout' },
                { id: 'run', label: 'Course' },
                { id: 'strength', label: 'Renfo' },
                { id: 'markers', label: 'Repères & Notes' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                className={`chip ${filter === opt.id ? 'is-active' : ''}`}
                onClick={() => setFilter(opt.id)}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {layoutMode === 'weeks' && (
            <button
              type="button"
              className={`chip ${showPastWeeks ? 'is-active' : ''}`}
              onClick={() => setShowPastWeeks((prev) => !prev)}
            >
              <History size={14} aria-hidden="true" />
              {showPastWeeks
                ? 'Masquer les 4 dernières semaines'
                : 'Afficher les 4 dernières semaines'}
            </button>
          )}
        </div>

        <div className="session-legend-row" aria-label="Code couleur des séances">
          {TRAINING_LEGEND_KINDS.map((kind) => (
            <span key={kind} className="session-legend-item">
              <span
                className="session-legend-dot"
                style={{ background: SESSION_KIND_META[kind].colorVar }}
                aria-hidden="true"
              />
              {SESSION_KIND_META[kind].label}
            </span>
          ))}
        </div>
      </div>

      {/* RUNNA-INSPIRED DAY-BY-DAY WEEKLY CALENDAR VIEW */}
      {layoutMode === 'weeks' && (
        <div className="planning-weeks-list">
          {weekGroups.map((week) => {
            const kmPct =
              week.plannedKmMeters > 0
                ? Math.min(100, Math.round((week.actualKmMeters / week.plannedKmMeters) * 100))
                : 0;

            const visibleDays =
              filter === 'all'
                ? week.days
                : week.days.filter(
                    (d) =>
                      d.workouts.length > 0 ||
                      d.coachNotes.length > 0 ||
                      d.extraActivities.length > 0
                  );

            return (
              <section
                key={week.weekStart}
                className={`cal-week-section ${week.isCurrent ? 'is-current' : ''}`}
                aria-label={`Semaine ${week.weekLabel}`}
              >
                <div className="cal-week-header">
                  <div className="cal-week-title-row">
                    <h2 className="cal-week-range">
                      Du {formatDateFr(week.weekStart, 'short')} au{' '}
                      {formatDateFr(week.weekEnd, 'short')}
                    </h2>
                    <span className={`cal-week-pill ${week.isCurrent ? 'is-current' : ''}`}>
                      {week.weekPillLabel}
                    </span>
                    <span
                      className={`badge ${
                        week.phase === 'Course Semi-Marathon'
                          ? 'badge-race'
                          : week.phase.includes('Ski')
                            ? 'badge-holiday'
                            : ''
                      }`}
                    >
                      {week.phase}
                    </span>
                  </div>

                  <div className="cal-week-summary-row">
                    <span className="mono">
                      Total : <strong>{formatDistanceKm(week.actualKmMeters, 1)}</strong>
                      {week.plannedKmMeters > 0
                        ? ` / ${formatDistanceKm(week.plannedKmMeters, 1)}`
                        : ''}
                    </span>

                    {week.plannedKmMeters > 0 && (
                      <div className="planning-week-km-bar" aria-hidden="true">
                        <div className="planning-week-km-fill" style={{ width: `${kmPct}%` }} />
                      </div>
                    )}

                    <span className="mono">
                      {week.runCount} Run · {week.strengthCount} Renfo
                    </span>

                    {(week.isCurrent || week.isPast) && week.plannedTotal > 0 && (
                      <span className="mono cal-week-done-stat">
                        {week.completedTotal}/{week.plannedTotal} faites
                      </span>
                    )}
                  </div>

                  {week.holidayEvents.length > 0 && (
                    <div className="cal-week-holidays">
                      {week.holidayEvents.map((hol) => (
                        <button
                          key={`hol-${week.weekStart}-${String(hol.id)}`}
                          type="button"
                          className="cal-week-holiday-banner"
                          onClick={() => setModalTarget({ event: hol })}
                        >
                          <Mountain size={14} aria-hidden="true" />
                          <span>{hol.name}</span>
                          <span className="mono cal-holiday-dates">
                            {formatDateFr(hol.start_date_local, 'short')}
                            {hol.end_date_local
                              ? ` – ${formatDateFr(hol.end_date_local, 'short')}`
                              : ''}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {visibleDays.length === 0 ? (
                  <div className="cal-week-empty">
                    Aucune séance correspondant au filtre sur cette semaine.
                  </div>
                ) : (
                  <div className="cal-week-days">
                    {visibleDays.map((day) => {
                      const isToday = day.dateIso === todayIso;
                      const dayNum = Number(day.dateIso.slice(8, 10));
                      const totalCards = day.workouts.length + day.extraActivities.length;
                      const isEmpty =
                        totalCards === 0 && day.coachNotes.length === 0;

                      return (
                        <div
                          key={day.dateIso}
                          className={`cal-day-row ${isToday ? 'is-today' : ''}`}
                        >
                          <div className="cal-day-gutter">
                            <span className={`cal-day-weekday ${isToday ? 'is-today' : ''}`}>
                              {formatDateFr(day.dateIso, 'weekday').toUpperCase()}
                            </span>
                            <span className={`cal-day-num mono ${isToday ? 'is-today' : ''}`}>
                              {dayNum}
                            </span>
                          </div>

                          <div className="cal-day-body">
                            {isEmpty ? (
                              <div className="cal-day-rest">Repos</div>
                            ) : (
                              <>
                                {totalCards > 0 && (
                                  <div
                                    className={`cal-session-grid ${
                                      totalCards > 1 ? 'has-multi' : ''
                                    }`}
                                  >
                                    {day.workouts.map((ev) => {
                                      const kind = classifyCalendarEvent(ev);
                                      const meta = SESSION_KIND_META[kind];
                                      const comp =
                                        completionIndex.completionByEventId.get(String(ev.id)) ??
                                        null;
                                      const isDone = isStrengthNoteEvent(ev)
                                        ? true
                                        : Boolean(comp?.isCompleted);
                                      const isStr = kind === 'strength';
                                      const isRace = kind === 'race';
                                      const act = comp?.activity ?? null;

                                      let subtitle = '';
                                      if (isRace) {
                                        subtitle = act
                                          ? `${formatDistanceKm(act.distance, 1)} · ${formatDuration(act.moving_time)} · ${formatPaceFromSpeed(act.average_speed)}`
                                          : 'Objectif A · 21,1 km';
                                      } else if (isStr) {
                                        subtitle = `Renfo · ${formatStrengthDuration(ev, comp)}`;
                                      } else if (act) {
                                        subtitle = `${formatDistanceKm(act.distance, 1)} · ${formatDuration(act.moving_time)} · ${formatPaceFromSpeed(act.average_speed)}`;
                                      } else {
                                        const dist = estimateEventDistanceMeters(ev);
                                        subtitle = `${meta.shortLabel} · ${formatDistanceKm(dist, 1)} · ${formatDuration(ev.moving_time)}`;
                                      }

                                      return (
                                        <button
                                          key={`${week.weekStart}-${String(ev.id)}`}
                                          type="button"
                                          className={`cal-session-card ${
                                            isDone ? 'is-completed' : ''
                                          }`}
                                          style={
                                            { '--session-accent': meta.colorVar } as CSSProperties
                                          }
                                          onClick={() =>
                                            setModalTarget({
                                              event: ev,
                                              matchingActivity: act,
                                              completion: comp,
                                            })
                                          }
                                        >
                                          <div className="cal-session-card-top">
                                            <span className="cal-session-title">
                                              {cleanEventDisplayName(ev)}
                                            </span>
                                            {isDone && (
                                              <CheckCircle2
                                                size={17}
                                                className="cal-check-icon"
                                                aria-label="Séance réalisée"
                                              />
                                            )}
                                          </div>
                                          <span className="cal-session-meta mono">{subtitle}</span>
                                        </button>
                                      );
                                    })}

                                    {day.extraActivities.map((act) => {
                                      const kind = classifyActivity(act);
                                      const meta = SESSION_KIND_META[kind];
                                      return (
                                        <button
                                          key={`act-${act.id}`}
                                          type="button"
                                          className="cal-session-card is-completed"
                                          style={
                                            { '--session-accent': meta.colorVar } as CSSProperties
                                          }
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
                                              size={17}
                                              className="cal-check-icon"
                                              aria-label="Activité réalisée"
                                            />
                                          </div>
                                          <span className="cal-session-meta mono">
                                            {act.distance && act.distance > 0
                                              ? `${formatDistanceKm(act.distance, 1)} · ${formatDuration(act.moving_time)} · ${formatPaceFromSpeed(act.average_speed)}`
                                              : formatDuration(act.moving_time)}
                                          </span>
                                        </button>
                                      );
                                    })}
                                  </div>
                                )}

                                {day.coachNotes.length > 0 && (
                                  <div className="cal-notes-row">
                                    {day.coachNotes.map((note) => (
                                      <button
                                        key={`note-${String(note.id)}`}
                                        type="button"
                                        className="cal-note-pill"
                                        onClick={() => setModalTarget({ event: note })}
                                      >
                                        <StickyNote size={13} aria-hidden="true" />
                                        <span className="cal-note-pill-text">{note.name}</span>
                                      </button>
                                    ))}
                                  </div>
                                )}
                              </>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>
            );
          })}
        </div>
      )}

      {/* MONTHLY CALENDAR VIEW */}
      {layoutMode === 'month' && (
        <section className="card" aria-label={`Calendrier de ${currentMonthMeta.label}`}>
          <div className="calendar-month-header" style={{ marginBottom: 16 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <button
                type="button"
                className="icon-btn"
                style={{ width: 44, height: 44 }}
                disabled={monthIndex <= 0}
                onClick={() => {
                  if (monthIndex > 0) setSelectedMonth(planMonths[monthIndex - 1].key);
                }}
                aria-label="Mois précédent"
              >
                <ChevronLeft size={18} />
              </button>
              <h2 className="card-title" style={{ fontSize: '1.15rem' }}>
                {currentMonthMeta.label}
              </h2>
              <button
                type="button"
                className="icon-btn"
                style={{ width: 44, height: 44 }}
                disabled={monthIndex >= planMonths.length - 1}
                onClick={() => {
                  if (monthIndex < planMonths.length - 1) {
                    setSelectedMonth(planMonths[monthIndex + 1].key);
                  }
                }}
                aria-label="Mois suivant"
              >
                <ChevronRight size={18} />
              </button>
            </div>

            <div className="calendar-month-tabs">
              {planMonths.map((m) => (
                <button
                  key={m.key}
                  type="button"
                  className={`chip ${activeMonthKey === m.key ? 'is-active' : ''}`}
                  onClick={() => setSelectedMonth(m.key)}
                >
                  {m.shortLabel}
                </button>
              ))}
            </div>
          </div>

          {/* Desktop 7-Column Grid (>=640px) */}
          <div className="calendar-desktop-grid">
            <div className="calendar-weekdays">
              {WEEKDAY_HEADERS.map((wd) => (
                <div key={wd} className="calendar-weekday-label">
                  {wd}
                </div>
              ))}
            </div>

            <div className="calendar-days-grid">
              {monthCells.map((cell) => {
                const { dayEvents, dayExtraActivities, hasHoliday } = getItemsForDay(cell.dateIso);
                const isToday = cell.dateIso === todayIso;

                return (
                  <div
                    key={cell.dateIso}
                    className={`calendar-cell ${!cell.inMonth ? 'is-outside' : ''} ${
                      isToday ? 'is-today' : ''
                    } ${hasHoliday ? 'is-holiday-day' : ''}`}
                  >
                    <div className="calendar-cell-top">
                      <span className="calendar-day-num">{Number(cell.dateIso.slice(8, 10))}</span>
                      {isToday && (
                        <span
                          className="badge badge-accent"
                          style={{ padding: '1px 6px', fontSize: '0.66rem' }}
                        >
                          Auj.
                        </span>
                      )}
                    </div>

                    <div className="calendar-cell-events">
                      {dayEvents.map((ev) => {
                        const kind = classifyCalendarEvent(ev);
                        const meta = SESSION_KIND_META[kind];
                        const comp =
                          completionIndex.completionByEventId.get(String(ev.id)) ?? null;
                        const isDone = isStrengthNoteEvent(ev)
                          ? true
                          : Boolean(comp?.isCompleted);
                        const holiday = kind === 'holiday';
                        const race = kind === 'race';
                        const strength = kind === 'strength';

                        return (
                          <button
                            key={`${cell.dateIso}-${String(ev.id)}`}
                            type="button"
                            className={`calendar-event-pill ${
                              race
                                ? 'is-race'
                                : holiday
                                  ? 'is-holiday'
                                  : strength
                                    ? 'is-strength'
                                    : 'is-run'
                            }`}
                            onClick={() =>
                              setModalTarget({
                                event: ev,
                                matchingActivity: comp?.activity ?? null,
                                completion: comp,
                              })
                            }
                          >
                            <span className="calendar-event-pill-head">
                              <span
                                className="session-legend-dot"
                                style={{ background: meta.colorVar }}
                                aria-hidden="true"
                              />
                              <span className="calendar-event-pill-title">
                                {cleanEventDisplayName(ev)}
                              </span>
                            </span>
                            {!holiday && (
                              <span className="calendar-event-pill-meta mono">
                                {race
                                  ? '21,1 km · 09:00'
                                  : strength
                                    ? formatStrengthDuration(ev, comp)
                                    : formatDistanceKm(
                                        comp?.activity?.distance ?? estimateEventDistanceMeters(ev),
                                        1
                                      )}
                                {isDone ? ' · ✓' : ''}
                              </span>
                            )}
                          </button>
                        );
                      })}

                      {dayExtraActivities.map((act) => {
                        const kind = classifyActivity(act);
                        const meta = SESSION_KIND_META[kind];
                        return (
                          <button
                            key={`${cell.dateIso}-${act.id}`}
                            type="button"
                            className="calendar-event-pill is-done"
                            onClick={() =>
                              setModalTarget({
                                event: activityToSyntheticEvent(act),
                                matchingActivity: act,
                              })
                            }
                          >
                            <span className="calendar-event-pill-head">
                              <span
                                className="session-legend-dot"
                                style={{ background: meta.colorVar }}
                                aria-hidden="true"
                              />
                              <span className="calendar-event-pill-title">{act.name}</span>
                            </span>
                            <span className="calendar-event-pill-meta mono">
                              {act.distance && act.distance > 0
                                ? formatDistanceKm(act.distance, 1)
                                : formatDuration(act.moving_time)}
                              {' · ✓'}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Mobile Compact Day List (<640px — Pixel 11 Pro ergonomics) */}
          <div className="calendar-mobile-list">
            {mobileMonthDays.length === 0 ? (
              <p className="view-subtitle">
                Aucune séance sur {currentMonthMeta.label} pour ce filtre.
              </p>
            ) : (
              mobileMonthDays.map((day) => {
                const isToday = day.dateIso === todayIso;
                return (
                  <div
                    key={day.dateIso}
                    className={`calendar-mobile-day ${isToday ? 'is-today' : ''}`}
                  >
                    <div className="calendar-mobile-day-head">
                      <span className="calendar-mobile-day-title">
                        {formatDateFr(day.dateIso, 'long')}
                      </span>
                      {isToday && <span className="badge badge-accent">Aujourd&apos;hui</span>}
                    </div>

                    <div className="cal-session-grid">
                      {day.dayEvents.map((ev) => {
                        const kind = classifyCalendarEvent(ev);
                        const meta = SESSION_KIND_META[kind];
                        const comp =
                          completionIndex.completionByEventId.get(String(ev.id)) ?? null;
                        const isDone = isStrengthNoteEvent(ev)
                          ? true
                          : Boolean(comp?.isCompleted);
                        const isNote = kind === 'note';
                        const isHoliday = kind === 'holiday';
                        const isStr = kind === 'strength';
                        const isRace = kind === 'race';

                        if (isNote) {
                          return (
                            <button
                              key={`mob-${day.dateIso}-${String(ev.id)}`}
                              type="button"
                              className="cal-note-pill"
                              onClick={() => setModalTarget({ event: ev })}
                            >
                              <StickyNote size={13} aria-hidden="true" />
                              <span className="cal-note-pill-text">{ev.name}</span>
                            </button>
                          );
                        }

                        return (
                          <button
                            key={`mob-${day.dateIso}-${String(ev.id)}`}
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
                              <span className="cal-session-title">
                                {cleanEventDisplayName(ev)}
                              </span>
                              {isDone && (
                                <CheckCircle2
                                  size={17}
                                  className="cal-check-icon"
                                  aria-label="Séance réalisée"
                                />
                              )}
                            </div>
                            <span className="cal-session-meta mono">
                              {isHoliday
                                ? 'Vacances Ski — Morillon'
                                : isRace
                                  ? '21,1 km · Départ 09:00'
                                  : isStr
                                    ? `Renfo · ${formatStrengthDuration(ev, comp)}`
                                    : comp?.activity
                                      ? `${formatDistanceKm(comp.activity.distance, 1)} · ${formatDuration(comp.activity.moving_time)}`
                                      : `${meta.shortLabel} · ${formatDistanceKm(estimateEventDistanceMeters(ev), 1)} · ${formatDuration(ev.moving_time)}`}
                            </span>
                          </button>
                        );
                      })}

                      {day.dayExtraActivities.map((act) => {
                        const kind = classifyActivity(act);
                        const meta = SESSION_KIND_META[kind];
                        return (
                          <button
                            key={`mob-${day.dateIso}-${act.id}`}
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
                                size={17}
                                className="cal-check-icon"
                                aria-label="Activité réalisée"
                              />
                            </div>
                            <span className="cal-session-meta mono">
                              Réalisé ·{' '}
                              {act.distance && act.distance > 0
                                ? formatDistanceKm(act.distance, 1)
                                : formatDuration(act.moving_time)}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </section>
      )}

      {modalTarget && (
        <WorkoutDetailModal
          event={modalTarget.event}
          matchingActivity={modalTarget.matchingActivity}
          completion={modalTarget.completion}
          onClose={() => setModalTarget(null)}
          onOpenStrengthEvent={onOpenStrengthEvent}
          onOpenActivity={onOpenActivity}
        />
      )}
    </div>
  );
}
