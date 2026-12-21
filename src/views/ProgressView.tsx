import { useMemo, useState } from 'react';
import {
  Activity as ActivityIcon,
  CalendarCheck2,
  Flame,
  Footprints,
  Gauge,
  MessageSquareText,
  Mountain,
  RefreshCw,
  Route,
  Search,
  X,
} from 'lucide-react';
import type { Activity, CalendarEvent } from '../types/training';
import { useTraining } from '../context/TrainingContext';
import {
  formatCadenceLabel,
  formatDateFr,
  formatDistanceKm,
  formatDuration,
  formatPaceFromSpeed,
  toLocalDateIso,
} from '../utils/formatters';
import { FitnessLoadChart } from '../components/charts/FitnessLoadChart';
import { WeeklyVolumeChart } from '../components/charts/WeeklyVolumeChart';
import { PaceCadenceChart } from '../components/charts/PaceCadenceChart';
import { HrZonesChart } from '../components/charts/HrZonesChart';
import { ActivityDetailModal } from '../components/progress/ActivityDetailModal';
import { RacePaceSimulator } from '../components/progress/RacePaceSimulator';
import '../styles/progress.css';

type PeriodDays = 30 | 90 | 180;
type SportFilter = 'run' | 'all';
type FeelFilter = 'all' | 'with_feedback' | 'missing_feedback' | 'strong' | 'tired';
type RpeFilter = 'all' | 'easy' | 'moderate' | 'hard' | 'max';

const RUN_TYPES = new Set(['Run', 'TrailRun', 'VirtualRun']);

const PERIOD_OPTIONS: ReadonlyArray<{ value: PeriodDays; label: string }> = [
  { value: 30, label: '30 jours' },
  { value: 90, label: '90 jours' },
  { value: 180, label: '6 mois' },
];

const SPORT_SHORT_LABELS: Record<string, string> = {
  Run: 'Course',
  TrailRun: 'Trail',
  VirtualRun: 'Tapis',
  Ride: 'Vélo',
  GravelRide: 'Gravel',
  MountainBikeRide: 'VTT',
  VirtualRide: 'Home Trainer',
  Swim: 'Natation',
  Hike: 'Rando',
  Walk: 'Marche',
  WeightTraining: 'Renfo',
};

const FEEL_BADGE_META: Record<number, { label: string; tone: string }> = {
  1: { label: '1 · Très bien', tone: 'is-good' },
  2: { label: '2 · Bien', tone: 'is-good' },
  3: { label: '3 · Moyen', tone: 'is-neutral' },
  4: { label: '4 · Fatigué', tone: 'is-hard' },
  5: { label: '5 · Épuisé', tone: 'is-hard' },
};

function shiftIsoDays(isoDate: string, deltaDays: number): string {
  const parts = isoDate.slice(0, 10).split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => Number.isNaN(n))) return isoDate;
  const dt = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2] + deltaDays));
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getSportShortLabel(type: string): string {
  return SPORT_SHORT_LABELS[type] ?? type;
}

function formatTimeShort(isoDateTime: string): string | null {
  const match = /T(\d{2}):(\d{2})/.exec(isoDateTime);
  return match ? `${match[1]}:${match[2]}` : null;
}

function findMatchingPlannedEvent(
  activity: Activity,
  events: CalendarEvent[]
): CalendarEvent | null {
  if (activity.paired_event_id != null) {
    const direct = events.find((e) => String(e.id) === String(activity.paired_event_id));
    if (direct) return direct;
  }

  const activityDate = activity.start_date_local.slice(0, 10);
  const sameDayWorkouts = events.filter(
    (e) => e.category === 'WORKOUT' && e.start_date_local.slice(0, 10) === activityDate
  );

  if (sameDayWorkouts.length === 0) return null;

  const exactType = sameDayWorkouts.find((e) => e.type === activity.type);
  if (exactType) return exactType;

  if (RUN_TYPES.has(activity.type)) {
    const runWorkout = sameDayWorkouts.find((e) => !e.type || RUN_TYPES.has(e.type));
    if (runWorkout) return runWorkout;
  }

  return null;
}

export function ProgressView() {
  const { activities, events, wellness, runSettings, loading, isSyncing, refreshData } =
    useTraining();

  const [days, setDays] = useState<PeriodDays>(90);
  const [sportFilter, setSportFilter] = useState<SportFilter>('run');
  const [searchQuery, setSearchQuery] = useState('');
  const [feelFilter, setFeelFilter] = useState<FeelFilter>('all');
  const [rpeFilter, setRpeFilter] = useState<RpeFilter>('all');
  const [selectedActivityId, setSelectedActivityId] = useState<string | null>(null);

  const mainRace = useMemo(
    () =>
      events.find((e) => e.category === 'RACE_A') ??
      events.find((e) => /semi-marathon/i.test(e.name)) ??
      null,
    [events]
  );

  const referenceDateIso = useMemo(() => {
    if (activities.length === 0) return toLocalDateIso();
    let maxDate = activities[0].start_date_local.slice(0, 10);
    for (const act of activities) {
      const d = act.start_date_local.slice(0, 10);
      if (d > maxDate) maxDate = d;
    }
    return maxDate || toLocalDateIso();
  }, [activities]);

  const cutoffDateIso = useMemo(
    () => shiftIsoDays(referenceDateIso, -(days - 1)),
    [referenceDateIso, days]
  );

  const sportFilteredActivities = useMemo(() => {
    if (sportFilter === 'all') return activities;
    return activities.filter((act) => RUN_TYPES.has(act.type));
  }, [activities, sportFilter]);

  const periodActivities = useMemo(() => {
    return sportFilteredActivities
      .filter((act) => act.start_date_local.slice(0, 10) >= cutoffDateIso)
      .slice()
      .sort((a, b) => b.start_date_local.localeCompare(a.start_date_local));
  }, [sportFilteredActivities, cutoffDateIso]);

  const periodSummary = useMemo(() => {
    let totalDistance = 0;
    let totalElevation = 0;
    let totalDurationSecs = 0;
    let runDistance = 0;
    let runMovingSecs = 0;
    let tssSum = 0;
    let tssCount = 0;

    for (const act of periodActivities) {
      const dist = act.distance ?? 0;
      const dur = act.moving_time ?? act.elapsed_time ?? 0;
      totalDistance += dist;
      totalElevation += act.total_elevation_gain ?? 0;
      totalDurationSecs += dur;

      if (RUN_TYPES.has(act.type) && dist > 0 && dur > 0) {
        runDistance += dist;
        runMovingSecs += dur;
      }

      if (act.icu_training_load != null && Number.isFinite(act.icu_training_load)) {
        tssSum += act.icu_training_load;
        tssCount += 1;
      }
    }

    const avgRunSpeedMs =
      runDistance > 0 && runMovingSecs > 0 ? runDistance / runMovingSecs : null;
    const avgTss = tssCount > 0 ? tssSum / tssCount : null;

    return {
      totalDistance,
      activityCount: periodActivities.length,
      avgRunSpeedMs,
      totalElevation,
      avgTss,
      tssSum,
      totalDurationSecs,
    };
  }, [periodActivities]);

  const { aggregatedZoneTimes, hrZoneContributors } = useMemo(() => {
    let maxLen = 0;
    let contributors = 0;

    for (const act of periodActivities) {
      if (Array.isArray(act.icu_hr_zone_times) && act.icu_hr_zone_times.length > 0) {
        maxLen = Math.max(maxLen, act.icu_hr_zone_times.length);
        if (act.icu_hr_zone_times.some((v) => v > 0)) {
          contributors += 1;
        }
      }
    }

    if (maxLen === 0) {
      return { aggregatedZoneTimes: [] as number[], hrZoneContributors: 0 };
    }

    const totals = new Array<number>(maxLen).fill(0);
    for (const act of periodActivities) {
      if (!Array.isArray(act.icu_hr_zone_times)) continue;
      for (let i = 0; i < act.icu_hr_zone_times.length; i++) {
        totals[i] += Math.max(0, act.icu_hr_zone_times[i] ?? 0);
      }
    }

    return { aggregatedZoneTimes: totals, hrZoneContributors: contributors };
  }, [periodActivities]);

  const historyActivities = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();

    return periodActivities.filter((act) => {
      if (query) {
        const hay = `${act.name} ${act.description ?? ''} ${getSportShortLabel(act.type)} ${act.device_name ?? ''}`.toLowerCase();
        if (!hay.includes(query)) return false;
      }

      if (feelFilter === 'with_feedback') {
        if (act.feel == null && act.icu_rpe == null && !act.description) return false;
      } else if (feelFilter === 'missing_feedback') {
        if (act.feel != null || act.icu_rpe != null) return false;
      } else if (feelFilter === 'strong') {
        if (act.feel == null || act.feel > 2) return false;
      } else if (feelFilter === 'tired') {
        if (act.feel == null || act.feel < 4) return false;
      }

      if (rpeFilter !== 'all') {
        const rpe = act.icu_rpe;
        if (rpe == null) return false;
        if (rpeFilter === 'easy' && rpe > 4) return false;
        if (rpeFilter === 'moderate' && (rpe < 5 || rpe > 6)) return false;
        if (rpeFilter === 'hard' && (rpe < 7 || rpe > 8)) return false;
        if (rpeFilter === 'max' && rpe < 9) return false;
      }

      return true;
    });
  }, [periodActivities, searchQuery, feelFilter, rpeFilter]);

  const plannedByActivityId = useMemo(() => {
    const map = new Map<string, CalendarEvent | null>();
    for (const act of historyActivities) {
      map.set(act.id, findMatchingPlannedEvent(act, events));
    }
    return map;
  }, [historyActivities, events]);

  const selectedActivity = useMemo(
    () => (selectedActivityId ? activities.find((a) => a.id === selectedActivityId) ?? null : null),
    [activities, selectedActivityId]
  );

  const selectedPlannedEvent = useMemo(
    () => (selectedActivity ? findMatchingPlannedEvent(selectedActivity, events) : null),
    [selectedActivity, events]
  );

  const hasSubFilters =
    searchQuery.trim().length > 0 || feelFilter !== 'all' || rpeFilter !== 'all';

  const resetSubFilters = () => {
    setSearchQuery('');
    setFeelFilter('all');
    setRpeFilter('all');
  };

  if (loading && activities.length === 0) {
    return (
      <div className="view-stack" aria-busy="true" aria-label="Chargement des sorties et graphiques">
        <div className="progress-kpi-grid">
          {Array.from({ length: 5 }, (_, idx) => (
            <div key={idx} className="kpi-card skeleton-card">
              <div className="skeleton-block" style={{ width: '58%', height: 12 }} />
              <div className="skeleton-block" style={{ width: '72%', height: 28, marginTop: 8 }} />
              <div className="skeleton-block" style={{ width: '48%', height: 12, marginTop: 6 }} />
            </div>
          ))}
        </div>
        <div className="progress-charts-grid">
          <div className="card skeleton-card">
            <div className="skeleton-block" style={{ width: '42%', height: 14 }} />
            <div className="skeleton-block" style={{ width: '100%', height: 180, marginTop: 12 }} />
          </div>
          <div className="card skeleton-card">
            <div className="skeleton-block" style={{ width: '46%', height: 14 }} />
            <div className="skeleton-block" style={{ width: '100%', height: 180, marginTop: 12 }} />
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="view-stack">
      {/* Header & Top Filter Bar */}
      <header className="view-header">
        <div>
          <h1>Progrès &amp; Sorties</h1>
          <p className="view-subtitle">
            Analyse de charge, progression d&apos;allure et retour d&apos;expérience sur{' '}
            {days === 180 ? '6 mois' : `${days} jours`}.
          </p>
        </div>

        <div className="progress-header-controls">
          <div className="segmented" role="group" aria-label="Filtre de période">
            {PERIOD_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                className={`segmented-btn ${days === opt.value ? 'is-active' : ''}`}
                aria-pressed={days === opt.value}
                onClick={() => setDays(opt.value)}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="segmented" role="group" aria-label="Filtre de sport">
            <button
              type="button"
              className={`segmented-btn ${sportFilter === 'run' ? 'is-active' : ''}`}
              aria-pressed={sportFilter === 'run'}
              onClick={() => setSportFilter('run')}
            >
              Course à pied
            </button>
            <button
              type="button"
              className={`segmented-btn ${sportFilter === 'all' ? 'is-active' : ''}`}
              aria-pressed={sportFilter === 'all'}
              onClick={() => setSportFilter('all')}
            >
              Tous sports
            </button>
          </div>
        </div>
      </header>

      {/* Period Summary KPI Cards */}
      <section className="progress-kpi-grid" aria-label="Synthèse de la période">
        <article className="kpi-card">
          <div className="kpi-label">
            <span>Distance totale</span>
            <Route size={15} className="progress-kpi-icon" aria-hidden="true" />
          </div>
          <div className="kpi-value">{formatDistanceKm(periodSummary.totalDistance, 1)}</div>
          <div className="kpi-meta mono">
            {formatDuration(periodSummary.totalDurationSecs)} au total
          </div>
        </article>

        <article className="kpi-card">
          <div className="kpi-label">
            <span>Nombre de sorties</span>
            <Footprints size={15} className="progress-kpi-icon" aria-hidden="true" />
          </div>
          <div className="kpi-value">{periodSummary.activityCount}</div>
          <div className="kpi-meta">
            {sportFilter === 'run' ? 'Course & trail' : 'Toutes disciplines'}
          </div>
        </article>

        <article className="kpi-card">
          <div className="kpi-label">
            <span>Allure moy. course</span>
            <Gauge size={15} className="progress-kpi-icon" aria-hidden="true" />
          </div>
          <div className="kpi-value">{formatPaceFromSpeed(periodSummary.avgRunSpeedMs)}</div>
          <div className="kpi-meta">Pondérée sur les sorties course</div>
        </article>

        <article className="kpi-card">
          <div className="kpi-label">
            <span>Dénivelé cumulé</span>
            <Mountain size={15} className="progress-kpi-icon" aria-hidden="true" />
          </div>
          <div className="kpi-value">{Math.round(periodSummary.totalElevation)} m D+</div>
          <div className="kpi-meta">Ascension totale</div>
        </article>

        <article className="kpi-card">
          <div className="kpi-label">
            <span>Charge moyenne</span>
            <Flame size={15} className="progress-kpi-icon" aria-hidden="true" />
          </div>
          <div className="kpi-value">
            {periodSummary.avgTss != null ? `${Math.round(periodSummary.avgTss)} TSS` : '—'}
          </div>
          <div className="kpi-meta mono">
            {periodSummary.tssSum > 0
              ? `${Math.round(periodSummary.tssSum)} TSS cumulé`
              : 'Aucune charge mesurée'}
          </div>
        </article>
      </section>

      {/* 4 Analytics Charts Grid */}
      <section className="progress-charts-grid" aria-label="Graphiques analytiques">
        <article className="card progress-chart-card">
          <div className="card-header">
            <div>
              <div className="card-kicker">Charge &amp; Récupération</div>
              <h2 className="card-title">Fitness (CTL), Fatigue (ATL) &amp; Forme</h2>
            </div>
            <span className="badge mono">{days} j</span>
          </div>
          <FitnessLoadChart wellness={wellness} days={days} />
        </article>

        <article className="card progress-chart-card">
          <div className="card-header">
            <div>
              <div className="card-kicker">Régularité hebdomadaire</div>
              <h2 className="card-title">Volume réalisé vs planifié</h2>
            </div>
            <span className="badge">8 sem. + 4 à venir</span>
          </div>
          <WeeklyVolumeChart
            activities={sportFilteredActivities}
            events={events}
            pastWeeks={8}
            futureWeeks={4}
          />
        </article>

        <article className="card progress-chart-card">
          <div className="card-header">
            <div>
              <div className="card-kicker">Efficacité de foulée</div>
              <h2 className="card-title">Allure, FC &amp; Cadence</h2>
            </div>
            <span className="badge">Cible 166–170 spm</span>
          </div>
          <PaceCadenceChart activities={activities} days={days} />
        </article>

        <article className="card progress-chart-card">
          <div className="card-header">
            <div>
              <div className="card-kicker">Intensités cumulées</div>
              <h2 className="card-title">Distribution des zones FC</h2>
            </div>
            <span className="badge mono">{hrZoneContributors} sorties</span>
          </div>
          <HrZonesChart zoneTimes={aggregatedZoneTimes} runSettings={runSettings} />
        </article>
      </section>

      {/* Race Pace, Splits & Cadence Simulator (F-4) */}
      <section className="card" aria-label="Simulateur Semi-Marathon et cadence">
        <div className="card-header">
          <div>
            <div className="card-kicker">Objectif &amp; Biomécanique</div>
            <h2 className="card-title">
              Simulateur Semi-Marathon &amp; Cadence
            </h2>
          </div>
          {mainRace && (
            <span className="badge badge-accent">
              {mainRace.name.replace(/^HOKA\s+/i, '').replace(/\s*\([^)]*\)\s*/g, '').trim()}
            </span>
          )}
        </div>
        <RacePaceSimulator
          activities={activities}
          runSettings={runSettings}
          raceEvent={mainRace}
        />
      </section>

      {/* Past Activities History */}
      <section className="card" aria-label="Historique des sorties passées">
        <div className="card-header">
          <div>
            <div className="card-kicker">Journal d&apos;entraînement</div>
            <h2 className="card-title">Historique des sorties</h2>
          </div>
          <span className="badge mono">
            {historyActivities.length} / {periodActivities.length}
          </span>
        </div>

        <div className="progress-history-toolbar">
          <div className="progress-search-wrap">
            <Search size={16} className="progress-search-icon" aria-hidden="true" />
            <input
              type="search"
              className="input progress-search-input"
              placeholder="Rechercher une sortie, un mot-clé, un appareil…"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              aria-label="Rechercher dans l'historique des sorties"
            />
            {searchQuery && (
              <button
                type="button"
                className="progress-search-clear"
                onClick={() => setSearchQuery('')}
                aria-label="Effacer la recherche"
              >
                <X size={13} />
              </button>
            )}
          </div>

          <div className="progress-history-filters">
            <div className="chip-row" role="group" aria-label="Filtrer par ressenti">
              <button
                type="button"
                className={`chip ${feelFilter === 'all' ? 'is-active' : ''}`}
                onClick={() => setFeelFilter('all')}
              >
                Tout
              </button>
              <button
                type="button"
                className={`chip ${feelFilter === 'with_feedback' ? 'is-active' : ''}`}
                onClick={() => setFeelFilter('with_feedback')}
              >
                Avec ressenti
              </button>
              <button
                type="button"
                className={`chip ${feelFilter === 'missing_feedback' ? 'is-active' : ''}`}
                onClick={() => setFeelFilter('missing_feedback')}
              >
                À compléter
              </button>
              <button
                type="button"
                className={`chip ${feelFilter === 'strong' ? 'is-active' : ''}`}
                onClick={() => setFeelFilter('strong')}
              >
                Fort (1–2)
              </button>
              <button
                type="button"
                className={`chip ${feelFilter === 'tired' ? 'is-active' : ''}`}
                onClick={() => setFeelFilter('tired')}
              >
                Fatigué (4–5)
              </button>
            </div>

            <select
              className="select progress-rpe-select"
              value={rpeFilter}
              onChange={(e) => setRpeFilter(e.target.value as RpeFilter)}
              aria-label="Filtrer par RPE"
            >
              <option value="all">Tous RPE</option>
              <option value="easy">RPE 1–4 (Facile)</option>
              <option value="moderate">RPE 5–6 (Modéré)</option>
              <option value="hard">RPE 7–8 (Soutenu)</option>
              <option value="max">RPE 9–10 (Maximal)</option>
            </select>
          </div>
        </div>

        {historyActivities.length === 0 ? (
          activities.length === 0 ? (
            <div className="progress-empty-state">
              <ActivityIcon size={22} aria-hidden="true" />
              <strong>Aucune sortie synchronisée pour le moment</strong>
              <span>
                Lance une synchronisation avec Intervals.icu pour importer ton historique et tes
                courbes.
              </span>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={isSyncing}
                onClick={() => void refreshData()}
              >
                <RefreshCw size={14} className={isSyncing ? 'spin-icon' : ''} aria-hidden="true" />
                {isSyncing ? 'Synchronisation…' : 'Synchroniser'}
              </button>
            </div>
          ) : periodActivities.length === 0 && days < 180 ? (
            <div className="progress-empty-state">
              <ActivityIcon size={22} aria-hidden="true" />
              <strong>Aucune sortie sur les {days} derniers jours</strong>
              <span>
                Élargis la fenêtre d&apos;analyse pour retrouver tes sorties plus anciennes.
              </span>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setDays(180)}
              >
                Afficher 6 mois
              </button>
            </div>
          ) : (
            <div className="progress-empty-state">
              <ActivityIcon size={22} aria-hidden="true" />
              <strong>Aucune sortie ne correspond aux filtres actifs</strong>
              <span>
                Élargis la période ou réinitialise la recherche pour afficher tes entraînements.
              </span>
              {hasSubFilters && (
                <button type="button" className="btn btn-secondary btn-sm" onClick={resetSubFilters}>
                  Réinitialiser les filtres
                </button>
              )}
            </div>
          )
        ) : (
          <>
            {/* Desktop Table (>= 760px) */}
            <div className="progress-table-wrap">
              <table className="progress-table">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Sortie</th>
                    <th className="is-num">Distance</th>
                    <th className="is-num">Durée</th>
                    <th className="is-num">Allure</th>
                    <th className="is-num">FC moy</th>
                    <th className="is-num">Cadence</th>
                    <th className="is-num">TSS</th>
                    <th className="is-num">Ressenti / RPE</th>
                  </tr>
                </thead>
                <tbody>
                  {historyActivities.map((act) => {
                    const planned = plannedByActivityId.get(act.id) ?? null;
                    const feelMeta = act.feel != null ? FEEL_BADGE_META[act.feel] : null;
                    const timeStr = formatTimeShort(act.start_date_local);
                    const isRun = RUN_TYPES.has(act.type);

                    return (
                      <tr
                        key={act.id}
                        tabIndex={0}
                        aria-label={`Ouvrir les détails de ${act.name} du ${formatDateFr(act.start_date_local, 'medium')}`}
                        onClick={() => setSelectedActivityId(act.id)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            setSelectedActivityId(act.id);
                          }
                        }}
                      >
                        <td>
                          <div className="progress-date-cell">
                            <span className="progress-date-main">
                              {formatDateFr(act.start_date_local, 'medium')}
                            </span>
                            {timeStr && <span className="progress-date-sub mono">{timeStr}</span>}
                          </div>
                        </td>

                        <td>
                          <div className="progress-name-cell">
                            <span className="progress-name-title" title={act.name}>
                              {act.name}
                            </span>
                            <div className="progress-name-tags">
                              <span className={`progress-sport-tag ${isRun ? 'is-run' : ''}`}>
                                {getSportShortLabel(act.type)}
                              </span>
                              {planned && (
                                <span
                                  className="progress-paired-dot"
                                  title={`Séance prévue associée : ${planned.name}`}
                                >
                                  <CalendarCheck2 size={12} aria-hidden="true" />
                                  Prévue
                                </span>
                              )}
                              {act.description && (
                                <span className="progress-note-dot" title="Notes enregistrées">
                                  <MessageSquareText size={12} aria-hidden="true" />
                                  Notes
                                </span>
                              )}
                            </div>
                          </div>
                        </td>

                        <td className="is-num mono">{formatDistanceKm(act.distance, 2)}</td>
                        <td className="is-num mono">
                          {formatDuration(act.moving_time ?? act.elapsed_time)}
                        </td>
                        <td className="is-num mono">{formatPaceFromSpeed(act.average_speed)}</td>
                        <td className="is-num mono">
                          {act.average_heartrate != null
                            ? `${Math.round(act.average_heartrate)} bpm`
                            : '—'}
                        </td>
                        <td className="is-num mono">
                          {formatCadenceLabel(act.average_cadence)}
                        </td>
                        <td className="is-num mono">
                          {act.icu_training_load != null
                            ? Math.round(act.icu_training_load)
                            : '—'}
                        </td>
                        <td className="is-num">
                          <div className="progress-feedback-cell">
                            {feelMeta && (
                              <span className={`progress-feel-pill ${feelMeta.tone}`}>
                                {feelMeta.label}
                              </span>
                            )}
                            {act.icu_rpe != null && (
                              <span className="progress-rpe-pill">RPE {act.icu_rpe}</span>
                            )}
                            {!feelMeta && act.icu_rpe == null && (
                              <span className="progress-missing-feedback">+ Saisir</span>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile Compact Touch Cards (< 760px) */}
            <div className="progress-mobile-list">
              {historyActivities.map((act) => {
                const planned = plannedByActivityId.get(act.id) ?? null;
                const feelMeta = act.feel != null ? FEEL_BADGE_META[act.feel] : null;
                const isRun = RUN_TYPES.has(act.type);

                return (
                  <button
                    key={act.id}
                    type="button"
                    className="progress-mobile-card"
                    onClick={() => setSelectedActivityId(act.id)}
                  >
                    <div className="progress-mobile-top">
                      <span className="progress-mobile-date">
                        {formatDateFr(act.start_date_local, 'medium')}
                      </span>
                      <div className="progress-name-tags">
                        <span className={`progress-sport-tag ${isRun ? 'is-run' : ''}`}>
                          {getSportShortLabel(act.type)}
                        </span>
                        {planned && (
                          <span className="progress-paired-dot">
                            <CalendarCheck2 size={12} aria-hidden="true" />
                            Prévue
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="progress-mobile-title">{act.name}</div>

                    <div className="progress-mobile-metrics">
                      <div className="progress-mobile-stat">
                        <span className="progress-mobile-stat-label">Dist.</span>
                        <span className="progress-mobile-stat-val">
                          {formatDistanceKm(act.distance, 2)}
                        </span>
                      </div>
                      <div className="progress-mobile-stat">
                        <span className="progress-mobile-stat-label">Durée</span>
                        <span className="progress-mobile-stat-val">
                          {formatDuration(act.moving_time ?? act.elapsed_time)}
                        </span>
                      </div>
                      <div className="progress-mobile-stat">
                        <span className="progress-mobile-stat-label">Allure</span>
                        <span className="progress-mobile-stat-val">
                          {formatPaceFromSpeed(act.average_speed)}
                        </span>
                      </div>
                      <div className="progress-mobile-stat">
                        <span className="progress-mobile-stat-label">FC moy</span>
                        <span className="progress-mobile-stat-val">
                          {act.average_heartrate != null
                            ? `${Math.round(act.average_heartrate)} bpm`
                            : '—'}
                        </span>
                      </div>
                      <div className="progress-mobile-stat">
                        <span className="progress-mobile-stat-label">Cadence</span>
                        <span className="progress-mobile-stat-val">
                          {formatCadenceLabel(act.average_cadence)}
                        </span>
                      </div>
                      <div className="progress-mobile-stat">
                        <span className="progress-mobile-stat-label">Charge</span>
                        <span className="progress-mobile-stat-val">
                          {act.icu_training_load != null
                            ? `${Math.round(act.icu_training_load)} TSS`
                            : '—'}
                        </span>
                      </div>
                    </div>

                    <div className="progress-mobile-bottom">
                      <div className="progress-feedback-cell">
                        {feelMeta && (
                          <span className={`progress-feel-pill ${feelMeta.tone}`}>
                            {feelMeta.label}
                          </span>
                        )}
                        {act.icu_rpe != null && (
                          <span className="progress-rpe-pill">RPE {act.icu_rpe}/10</span>
                        )}
                        {!feelMeta && act.icu_rpe == null && (
                          <span className="progress-missing-feedback">+ Saisir ressenti</span>
                        )}
                      </div>
                      {act.description && (
                        <span className="progress-note-dot">
                          <MessageSquareText size={12} aria-hidden="true" />
                          Notes
                        </span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          </>
        )}
      </section>

      {selectedActivity && (
        <ActivityDetailModal
          key={selectedActivity.id}
          activity={selectedActivity}
          plannedEvent={selectedPlannedEvent}
          onClose={() => setSelectedActivityId(null)}
        />
      )}
    </div>
  );
}
