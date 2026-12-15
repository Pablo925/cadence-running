import { useMemo, useState } from 'react';
import {
  Activity as ActivityIcon,
  ArrowRight,
  Calendar,
  CheckCircle2,
  Clock,
  Dumbbell,
  Flag,
  Footprints,
  HeartPulse,
  MapPin,
  Moon,
  Mountain,
  Play,
  Route,
  StickyNote,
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
  estimateEventDistanceMeters,
  extractObjectiveLine,
  matchStrengthExercises,
  parseWorkoutSegments,
} from '../utils/workoutParser';
import { STRENGTH_EXERCISE_MAP } from '../data/strengthLibrary';
import { WorkoutProfileChart } from '../components/charts/WorkoutProfileChart';
import { WorkoutDetailModal } from '../components/planning/WorkoutDetailModal';
import '../styles/planning.css';
import '../styles/charts.css';

export interface OverviewViewProps {
  onNavigateTab: (tab: AppTab) => void;
  onOpenStrengthEvent: (event: CalendarEvent) => void;
}

interface ModalTarget {
  event: CalendarEvent;
  matchingActivity?: Activity | null;
}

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

export function OverviewView({ onNavigateTab, onOpenStrengthEvent }: OverviewViewProps) {
  const { athlete, runSettings, events, activities, wellness } = useTraining();
  const [modalTarget, setModalTarget] = useState<ModalTarget | null>(null);

  const todayIso = toLocalDateIso();
  const firstName = athlete?.name?.split(' ')[0] ?? 'Pablo';
  const city = athlete?.city ?? 'Paris';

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

  // Next Run & Next Strength from today
  const nextRun = useMemo(() => {
    return (
      events.find((e) => {
        const dateIso = e.start_date_local.slice(0, 10);
        if (dateIso < todayIso) return false;
        return (
          (e.category === 'WORKOUT' || e.category === 'RACE_A') &&
          isRunType(e.type) &&
          !isStrengthEvent(e)
        );
      }) ?? null
    );
  }, [events, todayIso]);

  const nextRunSegments = useMemo(
    () => (nextRun ? parseWorkoutSegments(nextRun, runSettings) : []),
    [nextRun, runSettings]
  );

  const nextRunObjective = useMemo(
    () => (nextRun ? extractObjectiveLine(nextRun.description) : ''),
    [nextRun]
  );

  const nextStrength = useMemo(() => {
    return (
      events.find((e) => {
        const dateIso = e.start_date_local.slice(0, 10);
        return dateIso >= todayIso && isStrengthEvent(e);
      }) ?? null
    );
  }, [events, todayIso]);

  const nextStrengthExercises = useMemo(() => {
    if (!nextStrength) return [];
    return matchStrengthExercises(nextStrength)
      .map((id) => STRENGTH_EXERCISE_MAP[id])
      .filter((ex) => Boolean(ex));
  }, [nextStrength]);

  // Current week Lun-Dim
  const weekStartIso = useMemo(() => getWeekStartIso(todayIso), [todayIso]);
  const weekEndIso = useMemo(() => addDaysIso(weekStartIso, 6), [weekStartIso]);
  const weekDays = useMemo(
    () => Array.from({ length: 7 }, (_, i) => addDaysIso(weekStartIso, i)),
    [weekStartIso]
  );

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

  // Coach note or latest commented wellness
  const latestCoachBrief = useMemo(() => {
    const coachNotes = events
      .filter((e) => e.category === 'NOTE')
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

  // Helper to match an event with a realized activity
  const findMatchingActivity = (event: CalendarEvent): Activity | null => {
    const byPair = activities.find(
      (a) => a.paired_event_id != null && String(a.paired_event_id) === String(event.id)
    );
    if (byPair) return byPair;

    if (isRunType(event.type)) {
      const evDate = event.start_date_local.slice(0, 10);
      return (
        activities.find(
          (a) => a.start_date_local.slice(0, 10) === evDate && isRunType(a.type)
        ) ?? null
      );
    }
    return null;
  };

  return (
    <div className="view-stack">
      {/* 1. Editorial Hero Banner */}
      <section className="overview-hero" aria-label="Synthèse et objectif">
        <div className="overview-hero-top">
          <div>
            <div className="overview-greeting-meta">
              <span className="overview-session-metric">
                <MapPin size={14} aria-hidden="true" />
                {city}
              </span>
              <span className="overview-greeting-sep" aria-hidden="true">
                ·
              </span>
              <span style={{ textTransform: 'capitalize' }}>
                {formatDateFr(todayIso, 'long')}
              </span>
            </div>
            <h1 className="overview-hero-title">Bonjour {firstName}, cap sur Paris</h1>
            <p className="overview-hero-sub">
              Progression maîtrisée : allure semi cible 5:00–5:06/km, cadence haute 166–170 spm
              et protection continue du tendon d&apos;Achille droit et de l&apos;essuie-glace.
            </p>
          </div>

          {mainRace && raceCountdown && (
            <div className="overview-race-panel">
              <div className="overview-race-top">
                <span className="badge badge-race">
                  <Flag size={12} aria-hidden="true" />
                  Objectif A
                </span>
                <span className="overview-race-countdown mono">{raceCountdown.label}</span>
              </div>
              <button
                type="button"
                onClick={() =>
                  setModalTarget({
                    event: mainRace,
                    matchingActivity: findMatchingActivity(mainRace),
                  })
                }
                style={{
                  background: 'none',
                  border: 'none',
                  padding: 0,
                  textAlign: 'left',
                }}
              >
                <div className="overview-race-name">{mainRace.name}</div>
                <div className="overview-race-date">
                  {formatDateFr(raceCountdown.raceDate, 'long')}
                </div>
              </button>
              <div
                className="overview-progress-track"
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
              <div className="overview-progress-meta mono">
                <span>
                  Semaine {planProgress.currentWeekNum}/{planProgress.totalWeeks}
                </span>
                <span>{planProgress.pct}% du plan</span>
              </div>
            </div>
          )}
        </div>

        {upcomingHoliday && (
          <div className="overview-landmark-row">
            <button
              type="button"
              className="overview-landmark-btn"
              onClick={() => setModalTarget({ event: upcomingHoliday })}
            >
              <Mountain size={15} color="var(--zone-z3)" aria-hidden="true" />
              <span>{upcomingHoliday.name}</span>
              <span className="badge badge-holiday mono">
                {formatDateFr(upcomingHoliday.start_date_local, 'short')}
                {upcomingHoliday.end_date_local
                  ? ` – ${formatDateFr(upcomingHoliday.end_date_local, 'short')}`
                  : ''}
                {' · '}
                {daysBetween(todayIso, upcomingHoliday.start_date_local.slice(0, 10)) > 0
                  ? `J-${daysBetween(todayIso, upcomingHoliday.start_date_local.slice(0, 10))}`
                  : 'En cours'}
              </span>
            </button>
          </div>
        )}
      </section>

      {/* 2. Featured Upcoming Sessions (Run + Strength) */}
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
                    {nextRun.start_date_local.slice(0, 10) === todayIso
                      ? "Aujourd'hui"
                      : formatDateFr(nextRun.start_date_local, 'medium')}
                    {formatTimePart(nextRun.start_date_local)
                      ? ` · ${formatTimePart(nextRun.start_date_local)}`
                      : ''}
                  </span>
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

              {nextRunObjective && (
                <div className="overview-objective-box">
                  <strong>Objectif : </strong>
                  {nextRunObjective}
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
                    {nextStrength.start_date_local.slice(0, 10) === todayIso
                      ? "Aujourd'hui"
                      : formatDateFr(nextStrength.start_date_local, 'medium')}
                    {formatTimePart(nextStrength.start_date_local)
                      ? ` · ${formatTimePart(nextStrength.start_date_local)}`
                      : ''}
                  </span>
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
                onClick={() => onNavigateTab('health')}
              >
                Détails
                <ArrowRight size={13} aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* 4. 7-Day Current Week Strip (Lun-Dim) */}
      <section className="card" aria-label="Semaine en cours">
        <div className="card-header">
          <div>
            <div className="card-kicker">Semaine en cours</div>
            <h2 className="card-title">
              Du {formatDateFr(weekStartIso, 'short')} au {formatDateFr(weekEndIso, 'short')}
            </h2>
          </div>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            style={{ minHeight: 44 }}
            onClick={() => onNavigateTab('planning')}
          >
            Ouvrir Planning
          </button>
        </div>

        <div className="week-strip-grid">
          {weekDays.map((dayIso) => {
            const isToday = dayIso === todayIso;
            const dayEvents = events.filter((e) => {
              const start = e.start_date_local.slice(0, 10);
              if (e.category === 'HOLIDAY') {
                const end = (e.end_date_local ?? e.start_date_local).slice(0, 10);
                return dayIso >= start && dayIso <= end;
              }
              return start === dayIso;
            });

            const pairedIds = new Set<string>();
            for (const ev of dayEvents) {
              const match = findMatchingActivity(ev);
              if (match) pairedIds.add(match.id);
            }

            const extraActivities = activities.filter(
              (a) => a.start_date_local.slice(0, 10) === dayIso && !pairedIds.has(a.id)
            );

            return (
              <div key={dayIso} className={`week-strip-day ${isToday ? 'is-today' : ''}`}>
                <div className="week-strip-day-head">
                  <span className="week-strip-weekday">
                    {formatDateFr(dayIso, 'weekday')}
                    {isToday ? ' · Auj.' : ''}
                  </span>
                  <span className="week-strip-date">{dayIso.slice(8, 10)}</span>
                </div>

                <div className="week-strip-items">
                  {dayEvents.map((ev) => {
                    const match = findMatchingActivity(ev);
                    const strength = isStrengthEvent(ev);
                    const holiday = ev.category === 'HOLIDAY';
                    const itemClass = holiday
                      ? 'is-holiday'
                      : strength
                        ? 'is-strength'
                        : 'is-run';

                    const dotClass = holiday
                      ? 'is-holiday'
                      : ev.category === 'NOTE'
                        ? 'is-note'
                        : strength
                          ? 'is-strength'
                          : 'is-run';

                    return (
                      <button
                        key={String(ev.id)}
                        type="button"
                        className={`week-strip-item ${itemClass}`}
                        onClick={() => setModalTarget({ event: ev, matchingActivity: match })}
                      >
                        <span className="week-strip-item-type">
                          <span className="week-strip-item-type-label">
                            <span className={`type-dot ${dotClass}`} aria-hidden="true" />
                            {holiday
                              ? 'Repère'
                              : ev.category === 'NOTE'
                                ? 'Note'
                                : strength
                                  ? 'Renfo'
                                  : 'Course'}
                          </span>
                          {match && <CheckCircle2 size={12} color="var(--status-ok)" />}
                        </span>
                        <span className="week-strip-item-title">{ev.name}</span>
                        {!holiday && (estimateEventDistanceMeters(ev) > 0 || ev.moving_time) ? (
                          <span className="week-strip-item-meta mono">
                            {estimateEventDistanceMeters(ev) > 0
                              ? formatDistanceKm(estimateEventDistanceMeters(ev), 1)
                              : formatDuration(ev.moving_time)}
                          </span>
                        ) : null}
                      </button>
                    );
                  })}

                  {extraActivities.map((act) => (
                    <button
                      key={act.id}
                      type="button"
                      className="week-strip-item is-done"
                      onClick={() =>
                        setModalTarget({
                          event: activityToSyntheticEvent(act),
                          matchingActivity: act,
                        })
                      }
                    >
                      <span className="week-strip-item-type">
                        <span className="week-strip-item-type-label">
                          <span className="type-dot is-done" aria-hidden="true" />
                          Réalisé
                        </span>
                        <CheckCircle2 size={12} color="var(--status-ok)" />
                      </span>
                      <span className="week-strip-item-title">{act.name}</span>
                      <span className="week-strip-item-meta mono">
                        {act.distance && act.distance > 0
                          ? `${formatDistanceKm(act.distance, 1)} · ${formatPaceFromSpeed(act.average_speed)}`
                          : formatDuration(act.moving_time)}
                      </span>
                    </button>
                  ))}

                  {dayEvents.length === 0 && extraActivities.length === 0 && (
                    <div className="week-strip-rest">Repos</div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* 5. Latest Coach Note / Wellness Note + Check-in Shortcut */}
      <section className="card overview-coach-card" aria-label="Bilan et consigne coach">
        <div className="overview-coach-body">
          <div className="planning-pill-row">
            <span className="badge badge-ok">
              <StickyNote size={13} aria-hidden="true" />
              {latestCoachBrief ? latestCoachBrief.title : 'Suivi Coach & Tendons'}
            </span>
            {latestCoachBrief && (
              <span className="badge mono">{formatDateFr(latestCoachBrief.dateIso, 'medium')}</span>
            )}
          </div>

          {latestCoachBrief && latestCoachBrief.body ? (
            <p className="overview-coach-text">{latestCoachBrief.body}</p>
          ) : (
            <p className="overview-coach-text">
              Aucune note coach ou commentaire de check-in récent. Pense à enregistrer ton ressenti
              Achille &amp; essuie-glace après tes sorties ou au réveil.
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
              Lire la note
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
          onClose={() => setModalTarget(null)}
          onOpenStrengthEvent={onOpenStrengthEvent}
        />
      )}
    </div>
  );
}
