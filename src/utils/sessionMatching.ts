import type { Activity, CalendarEvent, CompletedStrengthLog } from '../types/training';

export interface EventCompletion {
  isCompleted: boolean;
  activity: Activity | null;
  strengthLog: CompletedStrengthLog | null;
  strengthNote: CalendarEvent | null;
}

export interface EventCompletionIndex {
  completionByEventId: Map<string, EventCompletion>;
  pairedActivityIds: Set<string>;
  usedStrengthLogIds: Set<string>;
  usedStrengthNoteIds: Set<string>;
}

export interface TodayPlannedItem {
  event: CalendarEvent;
  kind: 'run' | 'strength';
  completion: EventCompletion;
}

export interface TodayBonusStrengthItem {
  id: string;
  title: string;
  durationMin: number | null;
  painScore?: number | null;
  noteEvent?: CalendarEvent | null;
}

export interface TodayAndUpcomingSummary {
  completionIndex: EventCompletionIndex;
  activeHolidayToday: CalendarEvent | null;
  todayPlanned: TodayPlannedItem[];
  todayBonusActivities: Activity[];
  todayBonusStrength: TodayBonusStrengthItem[];
  todayCounts: {
    plannedTotal: number;
    plannedCompleted: number;
    plannedRemaining: number;
    bonusCount: number;
  };
  nextRun: CalendarEvent | null;
  nextStrength: CalendarEvent | null;
  nextUpcomingOverall: CalendarEvent | null;
}

export function isRunType(type?: string | null): boolean {
  return type === 'Run' || type === 'VirtualRun' || type === 'TrailRun';
}

export function isStrengthActivity(activity: Activity): boolean {
  return activity.type === 'WeightTraining' || activity.type === 'Strength';
}

export function isStrengthNoteEvent(event: CalendarEvent): boolean {
  return (
    event.category === 'NOTE' &&
    event.name.trim().toUpperCase().startsWith('[RENFO FAIT]')
  );
}

export function isStrengthEvent(event: CalendarEvent): boolean {
  if (
    event.category === 'NOTE' ||
    event.category === 'HOLIDAY' ||
    event.category === 'RACE_A' ||
    event.category === 'RACE_B'
  ) {
    return false;
  }
  if (event.type === 'WeightTraining') {
    return true;
  }
  if (event.category !== 'WORKOUT') {
    return false;
  }
  const hay = `${event.name} ${event.description ?? ''}`.toLowerCase();
  return hay.includes('renfo') || hay.includes('ppg') || hay.includes('hsr');
}

export function isPlannedRunEvent(event: CalendarEvent): boolean {
  return (
    (event.category === 'WORKOUT' ||
      event.category === 'RACE_A' ||
      event.category === 'RACE_B') &&
    isRunType(event.type) &&
    !isStrengthEvent(event)
  );
}

export function isPlannedWorkoutEvent(event: CalendarEvent): boolean {
  return isPlannedRunEvent(event) || isStrengthEvent(event);
}

export function buildEventCompletionMap(
  events: CalendarEvent[],
  activities: Activity[],
  completedStrengthLogs: CompletedStrengthLog[]
): EventCompletionIndex {
  const completionByEventId = new Map<string, EventCompletion>();
  const pairedActivityByEventId = new Map<string, Activity>();
  const pairedActivityIds = new Set<string>();
  const usedStrengthLogIds = new Set<string>();
  const usedStrengthNoteIds = new Set<string>();

  // Pass 1: explicit paired_event_id from Intervals.icu / Garmin
  for (const act of activities) {
    if (act.paired_event_id != null) {
      const evKey = String(act.paired_event_id);
      if (!pairedActivityByEventId.has(evKey)) {
        pairedActivityByEventId.set(evKey, act);
        pairedActivityIds.add(act.id);
      }
    }
  }

  // Pass 2: same-day Run matching fallback for unpaired planned Run / Race events
  for (const ev of events) {
    const evKey = String(ev.id);
    if (!isPlannedRunEvent(ev)) continue;

    let activity = pairedActivityByEventId.get(evKey) ?? null;
    if (!activity) {
      const evDate = ev.start_date_local.slice(0, 10);
      const candidate =
        activities.find(
          (act) =>
            !pairedActivityIds.has(act.id) &&
            act.start_date_local.slice(0, 10) === evDate &&
            isRunType(act.type)
        ) ?? null;
      if (candidate) {
        activity = candidate;
        pairedActivityByEventId.set(evKey, candidate);
        pairedActivityIds.add(candidate.id);
      }
    }

    completionByEventId.set(evKey, {
      isCompleted: Boolean(activity),
      activity,
      strengthLog: null,
      strengthNote: null,
    });
  }

  // Pass 3: same-day Strength matching (Garmin WeightTraining activity, local guided log, or [RENFO FAIT] note)
  for (const ev of events) {
    if (!isStrengthEvent(ev)) continue;
    const evKey = String(ev.id);
    const evDate = ev.start_date_local.slice(0, 10);

    let activity = pairedActivityByEventId.get(evKey) ?? null;
    if (!activity) {
      const candidateAct =
        activities.find(
          (act) =>
            !pairedActivityIds.has(act.id) &&
            act.start_date_local.slice(0, 10) === evDate &&
            isStrengthActivity(act)
        ) ?? null;
      if (candidateAct) {
        activity = candidateAct;
        pairedActivityByEventId.set(evKey, candidateAct);
        pairedActivityIds.add(candidateAct.id);
      }
    }

    const strengthLog =
      completedStrengthLogs.find(
        (log) => log.date === evDate && !usedStrengthLogIds.has(log.id)
      ) ?? null;
    if (strengthLog) {
      usedStrengthLogIds.add(strengthLog.id);
    }

    const strengthNote =
      events.find(
        (note) =>
          isStrengthNoteEvent(note) &&
          note.start_date_local.slice(0, 10) === evDate &&
          !usedStrengthNoteIds.has(String(note.id))
      ) ?? null;
    if (strengthNote) {
      usedStrengthNoteIds.add(String(strengthNote.id));
    }

    completionByEventId.set(evKey, {
      isCompleted: Boolean(activity || strengthLog || strengthNote),
      activity,
      strengthLog,
      strengthNote,
    });
  }

  // Fallback for any other explicitly paired non-run/non-strength events (e.g. Ski/Ride/Swim)
  for (const ev of events) {
    const evKey = String(ev.id);
    if (completionByEventId.has(evKey)) continue;
    const activity = pairedActivityByEventId.get(evKey) ?? null;
    if (activity) {
      completionByEventId.set(evKey, {
        isCompleted: true,
        activity,
        strengthLog: null,
        strengthNote: null,
      });
    }
  }

  return {
    completionByEventId,
    pairedActivityIds,
    usedStrengthLogIds,
    usedStrengthNoteIds,
  };
}

function stripRenfoPrefix(title: string): string {
  return title.replace(/^\[RENFO FAIT\]\s*/i, '').trim() || 'Renforcement';
}

export function buildTodayAndUpcomingSummary(
  events: CalendarEvent[],
  activities: Activity[],
  completedStrengthLogs: CompletedStrengthLog[],
  todayIso: string
): TodayAndUpcomingSummary {
  const sortedEvents = [...events].sort((a, b) =>
    a.start_date_local.localeCompare(b.start_date_local)
  );
  const completionIndex = buildEventCompletionMap(
    sortedEvents,
    activities,
    completedStrengthLogs
  );

  const activeHolidayToday =
    sortedEvents.find((ev) => {
      if (ev.category !== 'HOLIDAY') return false;
      const start = ev.start_date_local.slice(0, 10);
      const end = (ev.end_date_local ?? ev.start_date_local).slice(0, 10);
      return todayIso >= start && todayIso <= end;
    }) ?? null;

  const todayPlannedRaw: TodayPlannedItem[] = [];
  for (const ev of sortedEvents) {
    if (ev.start_date_local.slice(0, 10) !== todayIso) continue;
    if (!isPlannedWorkoutEvent(ev)) continue;

    const kind: 'run' | 'strength' = isStrengthEvent(ev) ? 'strength' : 'run';
    const completion = completionIndex.completionByEventId.get(String(ev.id)) ?? {
      isCompleted: false,
      activity: null,
      strengthLog: null,
      strengthNote: null,
    };

    todayPlannedRaw.push({ event: ev, kind, completion });
  }

  // Sort uncompleted (TODO) sessions first, then completed sessions, preserving start time order
  const todayPlanned = [...todayPlannedRaw].sort((a, b) => {
    if (a.completion.isCompleted !== b.completion.isCompleted) {
      return a.completion.isCompleted ? 1 : -1;
    }
    return a.event.start_date_local.localeCompare(b.event.start_date_local);
  });

  const todayBonusActivities = activities.filter(
    (act) =>
      act.start_date_local.slice(0, 10) === todayIso &&
      !completionIndex.pairedActivityIds.has(act.id)
  );

  // Build unplanned strength entries for today without duplicating a local log + synced [RENFO FAIT] note
  const unusedLogsToday = completedStrengthLogs.filter(
    (log) =>
      log.date === todayIso && !completionIndex.usedStrengthLogIds.has(log.id)
  );
  const unusedNotesToday = sortedEvents.filter(
    (ev) =>
      isStrengthNoteEvent(ev) &&
      ev.start_date_local.slice(0, 10) === todayIso &&
      !completionIndex.usedStrengthNoteIds.has(String(ev.id))
  );

  const consumedBonusNoteIds = new Set<string>();
  const todayBonusStrength: TodayBonusStrengthItem[] = [];

  for (const log of unusedLogsToday) {
    const cleanTarget = log.routineName.trim().toLowerCase();
    const matchedNote =
      unusedNotesToday.find(
        (note) =>
          !consumedBonusNoteIds.has(String(note.id)) &&
          stripRenfoPrefix(note.name).toLowerCase() === cleanTarget
      ) ??
      unusedNotesToday.find(
        (note) => !consumedBonusNoteIds.has(String(note.id))
      ) ??
      null;

    if (matchedNote) {
      consumedBonusNoteIds.add(String(matchedNote.id));
    }

    todayBonusStrength.push({
      id: log.id,
      title: log.routineName,
      durationMin: log.durationMin,
      painScore: log.painScore ?? null,
      noteEvent: matchedNote,
    });
  }

  for (const note of unusedNotesToday) {
    const noteId = String(note.id);
    if (consumedBonusNoteIds.has(noteId)) continue;
    todayBonusStrength.push({
      id: `note-${noteId}`,
      title: stripRenfoPrefix(note.name),
      durationMin:
        note.moving_time && note.moving_time > 0
          ? Math.round(note.moving_time / 60)
          : null,
      painScore: null,
      noteEvent: note,
    });
  }

  const plannedTotal = todayPlanned.length;
  const plannedCompleted = todayPlanned.filter(
    (item) => item.completion.isCompleted
  ).length;
  const plannedRemaining = plannedTotal - plannedCompleted;
  const bonusCount = todayBonusActivities.length + todayBonusStrength.length;

  // Upcoming sessions strictly after today (zero duplication with today's section)
  const nextRun =
    sortedEvents.find((ev) => {
      const dateIso = ev.start_date_local.slice(0, 10);
      if (dateIso <= todayIso) return false;
      if (!isPlannedRunEvent(ev)) return false;
      return !completionIndex.completionByEventId.get(String(ev.id))
        ?.isCompleted;
    }) ?? null;

  const nextStrength =
    sortedEvents.find((ev) => {
      const dateIso = ev.start_date_local.slice(0, 10);
      if (dateIso <= todayIso) return false;
      if (!isStrengthEvent(ev)) return false;
      return !completionIndex.completionByEventId.get(String(ev.id))
        ?.isCompleted;
    }) ?? null;

  let nextUpcomingOverall: CalendarEvent | null = null;
  if (nextRun && nextStrength) {
    nextUpcomingOverall =
      nextRun.start_date_local <= nextStrength.start_date_local
        ? nextRun
        : nextStrength;
  } else {
    nextUpcomingOverall = nextRun ?? nextStrength;
  }

  return {
    completionIndex,
    activeHolidayToday,
    todayPlanned,
    todayBonusActivities,
    todayBonusStrength,
    todayCounts: {
      plannedTotal,
      plannedCompleted,
      plannedRemaining,
      bonusCount,
    },
    nextRun,
    nextStrength,
    nextUpcomingOverall,
  };
}
