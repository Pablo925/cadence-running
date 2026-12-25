import { useMemo, useState, type CSSProperties } from 'react';
import {
  CheckCircle2,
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
  cleanCoachNoteTitle,
  cleanEventDisplayName,
  SESSION_KIND_META,
} from '../utils/sessionClassifier';
import { estimateEventDistanceMeters } from '../utils/workoutParser';
import { WorkoutDetailModal } from '../components/planning/WorkoutDetailModal';
import '../styles/planning.css';

export interface PlanningViewProps {
  onOpenStrengthEvent: (event: CalendarEvent) => void;
  onOpenActivity?: (activity: Activity, plannedEvent?: CalendarEvent | null) => void;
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

function addDaysIso(dateIso: string, days: number): string {
  const [y, m, d] = dateIso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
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

  // Determine plan start anchor (Monday of first planned workout, or 2026-12-14)
  const planAnchorWeekStart = useMemo(() => {
    const plannedStarts = visibleEvents
      .filter((e) => e.category === 'WORKOUT' || e.category === 'RACE_A')
      .map((e) => getWeekStartIso(e.start_date_local.slice(0, 10)))
      .sort();
    return plannedStarts[0] ?? '2026-12-14';
  }, [visibleEvents]);

  // Weekly grouping from currentWeekStart to mid-March 2027 (or last planned event)
  const weekGroups = useMemo<WeekGroup[]>(() => {
    let endWeek = '2027-03-08';
    for (const ev of visibleEvents) {
      const w = getWeekStartIso(ev.start_date_local.slice(0, 10));
      if (w > endWeek) endWeek = w;
    }

    const weeks: WeekGroup[] = [];
    let cursor = currentWeekStart;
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

      const holidayEvents = weekEventsRaw.filter((ev) => ev.category === 'HOLIDAY');

      const days: DayRow[] = Array.from({ length: 7 }, (_, i) => {
        const dateIso = addDaysIso(weekStart, i);
        const dayEvents = weekEventsRaw.filter(
          (ev) => ev.category !== 'HOLIDAY' && ev.start_date_local.slice(0, 10) === dateIso
        );

        const coachNotes = dayEvents.filter(
          (ev) => ev.category === 'NOTE' && !isStrengthNoteEvent(ev)
        );
        const workouts = dayEvents
          .filter((ev) => !(ev.category === 'NOTE' && !isStrengthNoteEvent(ev)))
          .sort(sortWorkoutsInDay);

        const extraActivities = weekActivities.filter(
          (act) =>
            act.start_date_local.slice(0, 10) === dateIso &&
            !completionIndex.pairedActivityIds.has(act.id)
        );

        return { dateIso, workouts, coachNotes, extraActivities };
      });

      const relWeekIdx = Math.round(daysBetween(planAnchorWeekStart, weekStart) / 7);
      const weekLabel = relWeekIdx >= 0 ? `S${relWeekIdx + 1}` : `S${relWeekIdx}`;
      const weekPillLabel = relWeekIdx >= 0 ? `Semaine ${relWeekIdx + 1}` : `S${relWeekIdx}`;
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
    planAnchorWeekStart,
    todayIso,
    visibleEvents,
  ]);

  return (
    <div className="view-stack">
      <h1 className="sr-only">Planning</h1>

      {/* Day-by-Day Weekly Calendar View */}
      <div className="planning-weeks-list">
        {weekGroups.map((week) => {
          const kmPct =
            week.plannedKmMeters > 0
              ? Math.min(100, Math.round((week.actualKmMeters / week.plannedKmMeters) * 100))
              : 0;

          return (
              <section
                key={week.weekStart}
                className={`cal-week-section ${week.isCurrent ? 'is-current' : ''}`}
                aria-label={`Semaine ${week.weekLabel}`}
              >
                <div className="cal-week-header">
                  <div className="cal-week-title-row">
                    <div>
                      <h2 className="cal-week-range">
                        {formatDateFr(week.weekStart, 'short')} –{' '}
                        {formatDateFr(week.weekEnd, 'short')}
                      </h2>
                      <div className="cal-week-subline">
                        <span>{week.phase}</span>
                        <span>·</span>
                        <span className="tabular">
                          {week.runCount} Run · {week.strengthCount} Renfo
                        </span>
                      </div>
                    </div>

                    <span className={`cal-week-pill ${week.isCurrent ? 'is-current' : ''}`}>
                      {week.weekPillLabel}
                    </span>
                  </div>

                  <div className="cal-week-summary-row">
                    <span className="tabular">
                      <strong>{(week.actualKmMeters / 1000).toFixed(1).replace('.', ',')}</strong>
                      {week.plannedKmMeters > 0
                        ? ` / ${formatDistanceKm(week.plannedKmMeters, 1)}`
                        : ' km'}
                    </span>

                    {week.plannedKmMeters > 0 && (
                      <div className="planning-week-km-bar" aria-hidden="true">
                        <div className="planning-week-km-fill" style={{ width: `${kmPct}%` }} />
                      </div>
                    )}

                    {(week.isCurrent || week.isPast) && week.plannedTotal > 0 && (
                      <span className="tabular cal-week-done-stat">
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
                          <span className="tabular cal-holiday-dates">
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

                <div className="cal-week-days">
                  {week.days.map((day) => {
                      const isToday = day.dateIso === todayIso;
                      const dayNum = Number(day.dateIso.slice(8, 10));
                      const totalCards = day.workouts.length + day.extraActivities.length;
                      const isEmpty =
                        totalCards === 0 && day.coachNotes.length === 0;

                      if (isEmpty && !isToday) {
                        return (
                          <div key={day.dateIso} className="cal-day-row is-rest">
                            <div className="cal-day-gutter is-rest">
                              <span className="cal-day-weekday">
                                {formatDateFr(day.dateIso, 'weekday').toUpperCase()}
                              </span>
                              <span className="cal-day-num-inline tabular">{dayNum}</span>
                            </div>
                            <div className="cal-day-rest">Repos</div>
                          </div>
                        );
                      }

                      return (
                        <div
                          key={day.dateIso}
                          className={`cal-day-row ${isToday ? 'is-today' : ''}`}
                        >
                          <div className="cal-day-gutter">
                            <span className={`cal-day-weekday ${isToday ? 'is-today' : ''}`}>
                              {formatDateFr(day.dateIso, 'weekday').toUpperCase()}
                            </span>
                            <span className={`cal-day-num tabular ${isToday ? 'is-today' : ''}`}>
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
                                                size={16}
                                                className="cal-check-icon"
                                                aria-label="Séance réalisée"
                                              />
                                            )}
                                          </div>
                                          <span className="cal-session-meta tabular">{subtitle}</span>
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
                                              size={16}
                                              className="cal-check-icon"
                                              aria-label="Activité réalisée"
                                            />
                                          </div>
                                          <span className="cal-session-meta tabular">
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
                                        <span className="cal-note-pill-text">
                                          {cleanCoachNoteTitle(note.name)}
                                        </span>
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
              </section>
            );
          })}
        </div>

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
