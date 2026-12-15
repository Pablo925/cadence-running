import { useCallback, useMemo, useState } from 'react';
import {
  CalendarDays,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Dumbbell,
  Flag,
  History,
  List,
  Mountain,
  Route,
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
import { estimateEventDistanceMeters } from '../utils/workoutParser';
import { WorkoutDetailModal } from '../components/planning/WorkoutDetailModal';
import '../styles/planning.css';

export interface PlanningViewProps {
  onOpenStrengthEvent: (event: CalendarEvent) => void;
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
}

interface WeekGroup {
  weekStart: string;
  weekEnd: string;
  weekLabel: string;
  phase: string;
  isCurrent: boolean;
  isPast: boolean;
  plannedKmMeters: number;
  actualKmMeters: number;
  runCount: number;
  strengthCount: number;
  events: CalendarEvent[];
  unpairedActivities: Activity[];
  matchedActivityByEventId: Map<string, Activity>;
}

const PLAN_MONTHS: MonthOption[] = [
  { key: '2026-12', label: 'Décembre 2026', shortLabel: 'Déc. 2026' },
  { key: '2027-01', label: 'Janvier 2027', shortLabel: 'Jan. 2027' },
  { key: '2027-02', label: 'Février 2027', shortLabel: 'Fév. 2027' },
  { key: '2027-03', label: 'Mars 2027', shortLabel: 'Mars 2027' },
];

const WEEKDAY_HEADERS = ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'];

function addDaysIso(dateIso: string, days: number): string {
  const [y, m, d] = dateIso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

function isRunType(type?: string | null): boolean {
  return type === 'Run' || type === 'VirtualRun' || type === 'TrailRun';
}

function isStrengthEvent(event: CalendarEvent): boolean {
  if (event.type === 'WeightTraining') return true;
  if (event.category !== 'WORKOUT') return false;
  const hay = `${event.name} ${event.description ?? ''}`.toLowerCase();
  return hay.includes('renfo') || hay.includes('ppg') || hay.includes('hsr');
}

function isMarkerEvent(event: CalendarEvent): boolean {
  return (
    event.category === 'RACE_A' ||
    event.category === 'RACE_B' ||
    event.category === 'HOLIDAY' ||
    event.category === 'NOTE'
  );
}

function matchesFilter(event: CalendarEvent, filter: PlanningFilter): boolean {
  if (filter === 'all') return true;
  if (filter === 'markers') return isMarkerEvent(event);
  if (filter === 'strength') return isStrengthEvent(event);
  if (filter === 'run') {
    return (
      (event.category === 'WORKOUT' || event.category === 'RACE_A' || event.category === 'RACE_B') &&
      isRunType(event.type) &&
      !isStrengthEvent(event)
    );
  }
  return true;
}

function formatTimePart(dateStr: string): string {
  if (dateStr.length < 16) return '';
  const hhmm = dateStr.slice(11, 16);
  return hhmm === '00:00' ? '' : hhmm;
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

function getEventRowClass(event: CalendarEvent): string {
  if (event.category === 'RACE_A' || event.category === 'RACE_B') return 'is-race';
  if (event.category === 'HOLIDAY') return 'is-holiday';
  if (event.category === 'NOTE') return 'is-note';
  if (isStrengthEvent(event)) return 'is-strength';
  return 'is-run';
}

function getEventDotClass(event: CalendarEvent): string {
  if (event.category === 'RACE_A' || event.category === 'RACE_B') return 'type-dot-race';
  if (event.category === 'HOLIDAY') return 'type-dot-holiday';
  if (event.category === 'NOTE') return 'type-dot-note';
  if (isStrengthEvent(event)) return 'type-dot-strength';
  return 'type-dot-run';
}

function getEventTileClass(event: CalendarEvent): string {
  if (event.category === 'RACE_A' || event.category === 'RACE_B') return 'icon-tile-race';
  if (event.category === 'HOLIDAY') return 'icon-tile-holiday';
  if (event.category === 'NOTE') return 'icon-tile-note';
  if (isStrengthEvent(event)) return 'icon-tile-strength';
  return 'icon-tile-run';
}

function renderEventIcon(event: CalendarEvent) {
  if (event.category === 'RACE_A' || event.category === 'RACE_B') {
    return <Flag size={15} aria-hidden="true" />;
  }
  if (event.category === 'HOLIDAY') {
    return <Mountain size={15} aria-hidden="true" />;
  }
  if (event.category === 'NOTE') {
    return <StickyNote size={15} aria-hidden="true" />;
  }
  if (isStrengthEvent(event)) {
    return <Dumbbell size={15} aria-hidden="true" />;
  }
  return <Route size={15} aria-hidden="true" />;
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

export function PlanningView({ onOpenStrengthEvent }: PlanningViewProps) {
  const { events, activities } = useTraining();
  const todayIso = toLocalDateIso();
  const currentWeekStart = useMemo(() => getWeekStartIso(todayIso), [todayIso]);

  const defaultMonthKey = useMemo(() => {
    const ym = todayIso.slice(0, 7);
    return PLAN_MONTHS.some((m) => m.key === ym) ? ym : PLAN_MONTHS[0].key;
  }, [todayIso]);

  const [layoutMode, setLayoutMode] = useState<PlanningLayoutMode>('weeks');
  const [filter, setFilter] = useState<PlanningFilter>('all');
  const [showPastWeeks, setShowPastWeeks] = useState<boolean>(false);
  const [selectedMonth, setSelectedMonth] = useState<string>(defaultMonthKey);
  const [modalTarget, setModalTarget] = useState<ModalTarget | null>(null);

  // Determine plan start anchor (Monday of first planned workout, or 2026-12-14)
  const planAnchorWeekStart = useMemo(() => {
    const plannedStarts = events
      .filter((e) => e.category === 'WORKOUT' || e.category === 'RACE_A')
      .map((e) => getWeekStartIso(e.start_date_local.slice(0, 10)))
      .sort();
    return plannedStarts[0] ?? '2026-12-14';
  }, [events]);

  // Match activities to events globally
  const { matchedActivityByEventId, pairedActivityIds } = useMemo(() => {
    const byEvent = new Map<string, Activity>();
    const pairedIds = new Set<string>();

    // Pass 1: explicit paired_event_id
    for (const act of activities) {
      if (act.paired_event_id != null) {
        const key = String(act.paired_event_id);
        if (!byEvent.has(key)) {
          byEvent.set(key, act);
          pairedIds.add(act.id);
        }
      }
    }

    // Pass 2: same-day Run matching for unpaired Run events
    for (const ev of events) {
      const evKey = String(ev.id);
      if (byEvent.has(evKey)) continue;
      if (!isRunType(ev.type) || isStrengthEvent(ev)) continue;

      const evDate = ev.start_date_local.slice(0, 10);
      const candidate = activities.find(
        (act) =>
          !pairedIds.has(act.id) &&
          act.start_date_local.slice(0, 10) === evDate &&
          isRunType(act.type)
      );
      if (candidate) {
        byEvent.set(evKey, candidate);
        pairedIds.add(candidate.id);
      }
    }

    return { matchedActivityByEventId: byEvent, pairedActivityIds: pairedIds };
  }, [activities, events]);

  // Weekly grouping from currentWeekStart (or -4 weeks) to mid-March 2027
  const weekGroups = useMemo<WeekGroup[]>(() => {
    const startWeek = showPastWeeks ? addDaysIso(currentWeekStart, -28) : currentWeekStart;

    let endWeek = '2027-03-08';
    for (const ev of events) {
      const w = getWeekStartIso(ev.start_date_local.slice(0, 10));
      if (w > endWeek) endWeek = w;
    }

    const weeks: WeekGroup[] = [];
    let cursor = startWeek;
    let guard = 0;

    while (cursor <= endWeek && guard < 30) {
      const weekStart = cursor;
      const weekEnd = addDaysIso(weekStart, 6);

      const weekEventsRaw = events.filter((ev) => {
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

      for (const ev of weekEventsRaw) {
        if (isStrengthEvent(ev)) {
          strengthCount += 1;
        } else if (
          (ev.category === 'WORKOUT' || ev.category === 'RACE_A' || ev.category === 'RACE_B') &&
          isRunType(ev.type)
        ) {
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

      const filteredEvents = weekEventsRaw.filter((ev) => matchesFilter(ev, filter));
      const unpairedActivities =
        filter === 'all' || filter === 'run'
          ? weekActivities.filter(
              (act) => !pairedActivityIds.has(act.id) && (filter === 'all' || isRunType(act.type))
            )
          : [];

      const relWeekIdx = Math.round(daysBetween(planAnchorWeekStart, weekStart) / 7);
      const weekLabel = relWeekIdx >= 0 ? `S${relWeekIdx + 1}` : `S${relWeekIdx}`;
      const isPast = weekEnd < todayIso;
      const isCurrent = weekStart === currentWeekStart;

      // Skip completely empty future weeks after mid-March if any
      if (weekStart <= '2027-03-14' || weekEventsRaw.length > 0 || weekActivities.length > 0) {
        weeks.push({
          weekStart,
          weekEnd,
          weekLabel,
          phase: detectWeekPhase(weekStart, weekEnd, weekEventsRaw, isPast),
          isCurrent,
          isPast,
          plannedKmMeters,
          actualKmMeters,
          runCount,
          strengthCount,
          events: filteredEvents,
          unpairedActivities,
          matchedActivityByEventId,
        });
      }

      cursor = addDaysIso(cursor, 7);
      guard += 1;
    }

    return weeks;
  }, [
    activities,
    currentWeekStart,
    events,
    filter,
    matchedActivityByEventId,
    pairedActivityIds,
    planAnchorWeekStart,
    showPastWeeks,
    todayIso,
  ]);

  // Monthly calendar data
  const monthIndex = PLAN_MONTHS.findIndex((m) => m.key === selectedMonth);
  const currentMonthMeta = PLAN_MONTHS[monthIndex] ?? PLAN_MONTHS[0];
  const monthCells = useMemo(() => buildMonthCells(selectedMonth), [selectedMonth]);

  const getItemsForDay = useCallback(
    (dateIso: string) => {
      const dayEvents = events.filter((ev) => {
        if (!matchesFilter(ev, filter)) return false;
        const start = ev.start_date_local.slice(0, 10);
        if (ev.category === 'HOLIDAY') {
          const end = (ev.end_date_local ?? ev.start_date_local).slice(0, 10);
          return dateIso >= start && dateIso <= end;
        }
        return start === dateIso;
      });

      const dayExtraActivities =
        filter === 'all' || filter === 'run'
          ? activities.filter(
              (act) =>
                act.start_date_local.slice(0, 10) === dateIso &&
                !pairedActivityIds.has(act.id) &&
                (filter === 'all' || isRunType(act.type))
            )
          : [];

      const hasHoliday = events.some((ev) => {
        if (ev.category !== 'HOLIDAY') return false;
        const start = ev.start_date_local.slice(0, 10);
        const end = (ev.end_date_local ?? ev.start_date_local).slice(0, 10);
        return dateIso >= start && dateIso <= end;
      });

      return { dayEvents, dayExtraActivities, hasHoliday };
    },
    [activities, events, filter, pairedActivityIds]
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
            Par Semaines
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
            Calendrier Mensuel
          </button>
        </div>
      </header>

      {/* Filter & Controls Bar */}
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
      </div>

      {/* WEEKLY VIEW */}
      {layoutMode === 'weeks' && (
        <div className="planning-weeks-list">
          {weekGroups.map((week) => {
            const kmPct =
              week.plannedKmMeters > 0
                ? Math.min(100, Math.round((week.actualKmMeters / week.plannedKmMeters) * 100))
                : 0;

            return (
              <section
                key={week.weekStart}
                className={`card planning-week-card ${week.isCurrent ? 'is-current' : ''}`}
                aria-label={`Semaine ${week.weekLabel}`}
              >
                <div className="planning-week-head">
                  <div className="planning-week-title-row">
                    <span className="planning-week-code">{week.weekLabel}</span>
                    <h2 className="planning-week-dates">
                      {formatDateFr(week.weekStart, 'short')} –{' '}
                      {formatDateFr(week.weekEnd, 'short')}
                    </h2>
                    <span
                      className={`badge ${
                        week.phase === 'Course Semi-Marathon'
                          ? 'badge-race'
                          : week.phase.includes('Ski')
                            ? 'badge-holiday'
                            : week.isCurrent
                              ? 'badge-accent'
                              : ''
                      }`}
                    >
                      {week.phase}
                    </span>
                    {week.isCurrent && <span className="badge badge-ok">En cours</span>}
                  </div>

                  <div className="planning-week-stats">
                    <span className="mono">
                      <strong>{formatDistanceKm(week.actualKmMeters, 1)}</strong>
                      {week.plannedKmMeters > 0
                        ? ` / ${formatDistanceKm(week.plannedKmMeters, 1)} prévus`
                        : ' réalisés'}
                    </span>

                    {week.plannedKmMeters > 0 && (
                      <div className="planning-week-km-bar" aria-hidden="true">
                        <div className="planning-week-km-fill" style={{ width: `${kmPct}%` }} />
                      </div>
                    )}

                    <span className="mono">
                      {week.runCount} Run · {week.strengthCount} Renfo
                    </span>
                  </div>
                </div>

                {week.events.length === 0 && week.unpairedActivities.length === 0 ? (
                  <p className="view-subtitle" style={{ marginTop: 0 }}>
                    Aucune séance correspondant au filtre sur cette semaine.
                  </p>
                ) : (
                  <div className="planning-sessions-list">
                    {week.events.map((ev) => {
                      const match = week.matchedActivityByEventId.get(String(ev.id)) ?? null;
                      const strength = isStrengthEvent(ev);
                      const holiday = ev.category === 'HOLIDAY';
                      const race = ev.category === 'RACE_A' || ev.category === 'RACE_B';
                      const note = ev.category === 'NOTE';
                      const timeLabel = formatTimePart(ev.start_date_local);

                      return (
                        <button
                          key={`${week.weekStart}-${String(ev.id)}`}
                          type="button"
                          className={`planning-session-row ${getEventRowClass(ev)}`}
                          onClick={() => setModalTarget({ event: ev, matchingActivity: match })}
                        >
                          <div className="planning-session-main">
                            <div className={`icon-tile ${getEventTileClass(ev)}`} aria-hidden="true">
                              {renderEventIcon(ev)}
                            </div>

                            <div className="planning-session-datecol">
                              <span className="planning-session-day">
                                {holiday
                                  ? formatDateFr(ev.start_date_local, 'short')
                                  : formatDateFr(ev.start_date_local, 'medium')}
                              </span>
                              <span className="planning-session-time mono">
                                {holiday && ev.end_date_local
                                  ? `→ ${formatDateFr(ev.end_date_local, 'short')}`
                                  : timeLabel || 'Journée'}
                              </span>
                            </div>

                            <div className="planning-session-info">
                              <div className="planning-session-name">{ev.name}</div>
                              <div className="planning-session-sub">
                                {race
                                  ? 'Course Objectif A · Stratégie complète'
                                  : holiday
                                    ? 'Période ski & protection tendineuse'
                                    : note
                                      ? 'Consigne / note coach'
                                      : strength
                                        ? `Renfo maison · ${formatDuration(ev.moving_time)}`
                                        : `${formatDistanceKm(estimateEventDistanceMeters(ev))} · ${formatDuration(ev.moving_time)}`}
                              </div>
                            </div>
                          </div>

                          <div className="planning-session-right">
                            {match && (
                              <span className="badge badge-ok">
                                <CheckCircle2 size={13} aria-hidden="true" />
                                {formatDistanceKm(match.distance, 1)}
                              </span>
                            )}
                            <span className={`badge ${race ? 'badge-race' : ''}`}>
                              {!race && (
                                <span
                                  className={`type-dot ${getEventDotClass(ev)}`}
                                  aria-hidden="true"
                                />
                              )}
                              {race
                                ? 'Course'
                                : holiday
                                  ? 'Ski'
                                  : note
                                    ? 'Note'
                                    : strength
                                      ? 'Renfo'
                                      : 'Run'}
                            </span>
                          </div>
                        </button>
                      );
                    })}

                    {week.unpairedActivities.map((act) => (
                      <button
                        key={`act-${act.id}`}
                        type="button"
                        className="planning-session-row is-done"
                        onClick={() =>
                          setModalTarget({
                            event: activityToSyntheticEvent(act),
                            matchingActivity: act,
                          })
                        }
                      >
                        <div className="planning-session-main">
                          <div className="icon-tile icon-tile-done" aria-hidden="true">
                            <CheckCircle2 size={15} />
                          </div>
                          <div className="planning-session-datecol">
                            <span className="planning-session-day">
                              {formatDateFr(act.start_date_local, 'medium')}
                            </span>
                            <span className="planning-session-time mono">
                              {formatTimePart(act.start_date_local) || 'Activité'}
                            </span>
                          </div>
                          <div className="planning-session-info">
                            <div className="planning-session-name">{act.name}</div>
                            <div className="planning-session-sub mono">
                              {act.distance && act.distance > 0
                                ? `${formatDistanceKm(act.distance, 1)} · ${formatDuration(act.moving_time)} · ${formatPaceFromSpeed(act.average_speed)}`
                                : formatDuration(act.moving_time)}
                            </div>
                          </div>
                        </div>

                        <div className="planning-session-right">
                          <span className="badge badge-ok">
                            <span className="type-dot type-dot-done" aria-hidden="true" />
                            Réalisé ({act.type})
                          </span>
                        </div>
                      </button>
                    ))}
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
                  if (monthIndex > 0) setSelectedMonth(PLAN_MONTHS[monthIndex - 1].key);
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
                disabled={monthIndex >= PLAN_MONTHS.length - 1}
                onClick={() => {
                  if (monthIndex < PLAN_MONTHS.length - 1) {
                    setSelectedMonth(PLAN_MONTHS[monthIndex + 1].key);
                  }
                }}
                aria-label="Mois suivant"
              >
                <ChevronRight size={18} />
              </button>
            </div>

            <div className="calendar-month-tabs">
              {PLAN_MONTHS.map((m) => (
                <button
                  key={m.key}
                  type="button"
                  className={`chip ${selectedMonth === m.key ? 'is-active' : ''}`}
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
                        <span className="badge badge-accent" style={{ padding: '1px 6px', fontSize: '0.66rem' }}>
                          Auj.
                        </span>
                      )}
                    </div>

                    <div className="calendar-cell-events">
                      {dayEvents.map((ev) => {
                        const match = matchedActivityByEventId.get(String(ev.id)) ?? null;
                        const strength = isStrengthEvent(ev);
                        const holiday = ev.category === 'HOLIDAY';
                        const race = ev.category === 'RACE_A' || ev.category === 'RACE_B';
                        const pillClass = race
                          ? 'is-race'
                          : holiday
                            ? 'is-holiday'
                            : strength
                              ? 'is-strength'
                              : 'is-run';

                        return (
                          <button
                            key={`${cell.dateIso}-${String(ev.id)}`}
                            type="button"
                            className={`calendar-event-pill ${pillClass}`}
                            onClick={() => setModalTarget({ event: ev, matchingActivity: match })}
                          >
                            <span className="calendar-event-pill-head">
                              <span
                                className={`type-dot ${getEventDotClass(ev)}`}
                                aria-hidden="true"
                              />
                              <span className="calendar-event-pill-title">{ev.name}</span>
                            </span>
                            {!holiday && (
                              <span className="calendar-event-pill-meta mono">
                                {race
                                  ? '21,1 km · 09:00'
                                  : strength
                                    ? formatDuration(ev.moving_time)
                                    : formatDistanceKm(estimateEventDistanceMeters(ev), 1)}
                                {match ? ' · OK' : ''}
                              </span>
                            )}
                          </button>
                        );
                      })}

                      {dayExtraActivities.map((act) => (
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
                            <span className="type-dot type-dot-done" aria-hidden="true" />
                            <span className="calendar-event-pill-title">{act.name}</span>
                          </span>
                          <span className="calendar-event-pill-meta mono">
                            {act.distance && act.distance > 0
                              ? formatDistanceKm(act.distance, 1)
                              : formatDuration(act.moving_time)}
                          </span>
                        </button>
                      ))}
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

                    <div className="planning-sessions-list">
                      {day.dayEvents.map((ev) => {
                        const match = matchedActivityByEventId.get(String(ev.id)) ?? null;
                        const strength = isStrengthEvent(ev);
                        const holiday = ev.category === 'HOLIDAY';
                        const race = ev.category === 'RACE_A' || ev.category === 'RACE_B';

                        return (
                          <button
                            key={`mob-${day.dateIso}-${String(ev.id)}`}
                            type="button"
                            className={`planning-session-row ${getEventRowClass(ev)}`}
                            onClick={() => setModalTarget({ event: ev, matchingActivity: match })}
                          >
                            <div className="planning-session-main">
                              <div className={`icon-tile ${getEventTileClass(ev)}`} aria-hidden="true">
                                {renderEventIcon(ev)}
                              </div>
                              <div className="planning-session-info" style={{ flex: 1 }}>
                                <div className="planning-session-name">{ev.name}</div>
                                <div className="planning-session-sub mono">
                                  {holiday
                                    ? 'Vacances Ski — Morillon'
                                    : race
                                      ? '21,1 km · Départ 09:00'
                                      : strength
                                        ? `Renfo · ${formatDuration(ev.moving_time)}`
                                        : `${formatDistanceKm(estimateEventDistanceMeters(ev))} · ${formatDuration(ev.moving_time)}`}
                                </div>
                              </div>
                            </div>
                            {match && <CheckCircle2 size={16} color="var(--status-ok)" />}
                          </button>
                        );
                      })}

                      {day.dayExtraActivities.map((act) => (
                        <button
                          key={`mob-${day.dateIso}-${act.id}`}
                          type="button"
                          className="planning-session-row is-done"
                          onClick={() =>
                            setModalTarget({
                              event: activityToSyntheticEvent(act),
                              matchingActivity: act,
                            })
                          }
                        >
                          <div className="planning-session-main">
                            <div className="icon-tile icon-tile-done" aria-hidden="true">
                              <CheckCircle2 size={15} />
                            </div>
                            <div className="planning-session-info" style={{ flex: 1 }}>
                              <div className="planning-session-name">{act.name}</div>
                              <div className="planning-session-sub mono">
                                Réalisé ·{' '}
                                {act.distance && act.distance > 0
                                  ? formatDistanceKm(act.distance, 1)
                                  : formatDuration(act.moving_time)}
                              </div>
                            </div>
                          </div>
                          <CheckCircle2 size={16} color="var(--status-ok)" />
                        </button>
                      ))}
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
          onClose={() => setModalTarget(null)}
          onOpenStrengthEvent={onOpenStrengthEvent}
        />
      )}
    </div>
  );
}
