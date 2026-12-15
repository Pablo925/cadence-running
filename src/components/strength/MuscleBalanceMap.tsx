import { useMemo, useState } from 'react';
import { ArrowRight, Calendar, CheckCircle2 } from 'lucide-react';
import type {
  CalendarEvent,
  CompletedStrengthLog,
  StrengthMuscleGroup,
} from '../../types/training';
import {
  MUSCLE_GROUP_META,
  MUSCLE_GROUP_ORDER,
  STRENGTH_EXERCISES,
  STRENGTH_EXERCISE_MAP,
} from '../../data/strengthLibrary';
import { getExerciseImageSrc } from '../../data/exerciseAssets';
import { matchStrengthExercises } from '../../utils/workoutParser';
import { toLocalDateIso } from '../../utils/formatters';
import '../../styles/exercise-media.css';

export interface MuscleBalanceMapProps {
  completedLogs: CompletedStrengthLog[];
  upcomingStrengthEvents: CalendarEvent[];
  onSelectExercise?: (exerciseId: string) => void;
}

const WEEKLY_TARGETS: Record<StrengthMuscleGroup, number> = {
  achilles_calves: 3,
  hip_itb: 3,
  glutes_hamstrings: 2,
  quads_knee: 2,
  core_pelvis: 2,
};

interface CoverageStats {
  completed7d: number;
  planned7d: number;
  totalCompleted: number;
  target: number;
}

const RING_RADIUS = 50;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

export function MuscleBalanceMap({
  completedLogs,
  upcomingStrengthEvents,
  onSelectExercise,
}: MuscleBalanceMapProps) {
  const [selectedGroup, setSelectedGroup] = useState<StrengthMuscleGroup>('achilles_calves');
  const [referenceNow] = useState<Date>(() => new Date());

  const coverageByGroup = useMemo(() => {
    const todayIso = toLocalDateIso(referenceNow);
    const past7 = new Date(referenceNow);
    past7.setDate(past7.getDate() - 6);
    const past7Iso = toLocalDateIso(past7);

    const next7 = new Date(referenceNow);
    next7.setDate(next7.getDate() + 7);
    const next7Iso = toLocalDateIso(next7);

    const stats = Object.fromEntries(
      MUSCLE_GROUP_ORDER.map((group) => [
        group,
        {
          completed7d: 0,
          planned7d: 0,
          totalCompleted: 0,
          target: WEEKLY_TARGETS[group],
        },
      ])
    ) as Record<StrengthMuscleGroup, CoverageStats>;

    for (const log of completedLogs) {
      const logDate = log.date.slice(0, 10);
      const isRecent = logDate >= past7Iso && logDate <= todayIso;
      const groupsInLog = new Set<StrengthMuscleGroup>(log.muscleGroups);
      for (const exId of log.exerciseIds) {
        const ex = STRENGTH_EXERCISE_MAP[exId];
        if (ex) {
          groupsInLog.add(ex.muscleGroup);
        }
      }
      for (const group of groupsInLog) {
        if (!stats[group]) continue;
        stats[group].totalCompleted += 1;
        if (isRecent) {
          stats[group].completed7d += 1;
        }
      }
    }

    for (const ev of upcomingStrengthEvents) {
      const evDate = ev.start_date_local.slice(0, 10);
      if (evDate < todayIso || evDate > next7Iso) continue;
      const matchedIds = matchStrengthExercises(ev);
      const groupsInEvent = new Set<StrengthMuscleGroup>();
      for (const exId of matchedIds) {
        const ex = STRENGTH_EXERCISE_MAP[exId];
        if (ex) {
          groupsInEvent.add(ex.muscleGroup);
          for (const sec of ex.secondaryMuscles) {
            groupsInEvent.add(sec);
          }
        }
      }
      if (groupsInEvent.size === 0) {
        groupsInEvent.add('achilles_calves');
        groupsInEvent.add('hip_itb');
      }
      for (const group of groupsInEvent) {
        if (!stats[group]) continue;
        stats[group].planned7d += 1;
      }
    }

    return stats;
  }, [completedLogs, upcomingStrengthEvents, referenceNow]);

  const weeklySummary = useMemo(() => {
    let targetSum = 0;
    let doneCappedSum = 0;
    let projectedCappedSum = 0;
    let totalDone = 0;
    let totalPlanned = 0;

    for (const group of MUSCLE_GROUP_ORDER) {
      const stat = coverageByGroup[group];
      targetSum += stat.target;
      totalDone += stat.completed7d;
      totalPlanned += stat.planned7d;
      doneCappedSum += Math.min(stat.target, stat.completed7d);
      projectedCappedSum += Math.min(stat.target, stat.completed7d + stat.planned7d);
    }

    const donePct = targetSum > 0 ? Math.round((doneCappedSum / targetSum) * 100) : 0;
    const projectedPct = targetSum > 0 ? Math.round((projectedCappedSum / targetSum) * 100) : 0;

    return {
      donePct,
      projectedPct,
      totalDone,
      totalPlanned,
      targetSum,
    };
  }, [coverageByGroup]);

  const selectedMeta = MUSCLE_GROUP_META[selectedGroup];
  const selectedStats = coverageByGroup[selectedGroup];

  const groupExercises = useMemo(() => {
    const matching = STRENGTH_EXERCISES.filter(
      (ex) => ex.muscleGroup === selectedGroup || ex.secondaryMuscles.includes(selectedGroup)
    );
    return matching.sort((a, b) => {
      const aPrimary = a.muscleGroup === selectedGroup ? 0 : 1;
      const bPrimary = b.muscleGroup === selectedGroup ? 0 : 1;
      return aPrimary - bPrimary;
    });
  }, [selectedGroup]);

  const doneDashOffset = RING_CIRCUMFERENCE * (1 - weeklySummary.donePct / 100);
  const projectedDashOffset = RING_CIRCUMFERENCE * (1 - weeklySummary.projectedPct / 100);

  return (
    <div className="fitness-balance-grid">
      {/* Left Column: Synthesis Ring + 5 Clickable Muscle Chain Cards */}
      <div className="fitness-left-col">
        <div className="card fitness-ring-card">
          <div className="card-header">
            <div>
              <span className="card-kicker">Synthèse 7 jours · 5 chaînes</span>
              <h3 className="card-title">Tableau d’équilibre musculaire</h3>
            </div>
            <span className="badge badge-accent">Focus Achille & ITB</span>
          </div>

          <div className="fitness-ring-hero">
            <div className="fitness-ring-box">
              <svg
                viewBox="0 0 124 124"
                className="fitness-ring-svg"
                role="img"
                aria-label={`${weeklySummary.donePct}% des cibles musculaires couvertes cette semaine`}
              >
                <circle cx={62} cy={62} r={RING_RADIUS} className="fitness-ring-track" />
                {weeklySummary.projectedPct > weeklySummary.donePct && (
                  <circle
                    cx={62}
                    cy={62}
                    r={RING_RADIUS}
                    className="fitness-ring-planned"
                    strokeDasharray={RING_CIRCUMFERENCE}
                    strokeDashoffset={projectedDashOffset}
                  />
                )}
                <circle
                  cx={62}
                  cy={62}
                  r={RING_RADIUS}
                  className="fitness-ring-progress"
                  strokeDasharray={RING_CIRCUMFERENCE}
                  strokeDashoffset={doneDashOffset}
                />
              </svg>
              <div className="fitness-ring-center">
                <span className="fitness-ring-pct">{weeklySummary.donePct}%</span>
                <span className="fitness-ring-sub">couvert</span>
              </div>
            </div>

            <div className="fitness-ring-stats">
              <div className="fitness-ring-headline">
                {weeklySummary.donePct}% couvert cette semaine
              </div>
              <p className="fitness-ring-caption">
                Sélectionne une chaîne ci-dessous pour inspecter son rôle biomécanique et les exercices associés.
              </p>
              <div className="fitness-ring-pills">
                <span className="badge badge-ok">
                  <CheckCircle2 size={12} />
                  {weeklySummary.totalDone} expositions faites
                </span>
                {weeklySummary.totalPlanned > 0 && (
                  <span className="badge badge-strength">
                    <Calendar size={12} />
                    +{weeklySummary.totalPlanned} prévues (7j)
                  </span>
                )}
              </div>
            </div>
          </div>
        </div>

        <div className="fitness-chain-list" role="radiogroup" aria-label="Chaînes musculaires du coureur">
          {MUSCLE_GROUP_ORDER.map((group) => {
            const meta = MUSCLE_GROUP_META[group];
            const stat = coverageByGroup[group];
            const completedPct = Math.min(100, (stat.completed7d / stat.target) * 100);
            const totalPct = Math.min(
              100,
              ((stat.completed7d + stat.planned7d) / stat.target) * 100
            );
            const isRehab = group === 'achilles_calves' || group === 'hip_itb';
            const active = selectedGroup === group;

            return (
              <button
                key={group}
                type="button"
                role="radio"
                aria-checked={active}
                className={`fitness-chain-card ${active ? 'is-selected' : ''}`}
                onClick={() => setSelectedGroup(group)}
              >
                <div className="fitness-chain-top">
                  <span className="fitness-chain-name-group">
                    <span className="fitness-chain-name">{meta.shortLabel}</span>
                    <span className={`badge ${isRehab ? 'badge-accent' : 'badge-strength'}`}>
                      {isRehab ? 'Priorité réhab' : 'Complément'}
                    </span>
                  </span>
                  <span className="fitness-chain-count">
                    {stat.completed7d}
                    {stat.planned7d > 0 ? ` + ${stat.planned7d} prévu` : ''} / {stat.target} cible hebdo
                  </span>
                </div>

                <div className="fitness-chain-track">
                  <div className="fitness-chain-planned" style={{ width: `${totalPct}%` }} />
                  <div
                    className={`fitness-chain-done ${isRehab ? 'is-rehab' : 'is-runner'}`}
                    style={{ width: `${completedPct}%` }}
                  />
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Right Column: Selected Chain Detail + Studio Thumbnails */}
      <div className="fitness-right-col">
        <div className="card balance-detail-card">
          <div className="card-header">
            <div>
              <span className="card-kicker">Chaîne sélectionnée</span>
              <h3 className="card-title">{selectedMeta.label}</h3>
            </div>
            <div className="balance-stat-pills">
              <span className="badge badge-ok">
                <CheckCircle2 size={12} />
                {selectedStats.completed7d} / {selectedStats.target} hebdo
              </span>
              {selectedStats.planned7d > 0 && (
                <span className="badge badge-strength">
                  <Calendar size={12} />
                  +{selectedStats.planned7d} prévu
                </span>
              )}
            </div>
          </div>

          <p className="balance-role-desc">{selectedMeta.roleDescription}</p>

          <div className="fitness-ex-list">
            {groupExercises.map((ex) => {
              const isPrimary = ex.muscleGroup === selectedGroup;
              return (
                <button
                  key={ex.id}
                  type="button"
                  className="fitness-ex-row"
                  onClick={() => onSelectExercise?.(ex.id)}
                >
                  <div className="fitness-ex-thumb-wrap">
                    <img
                      src={getExerciseImageSrc(ex.illustrationId)}
                      alt={ex.name}
                      className="fitness-ex-thumb"
                      loading="lazy"
                      decoding="async"
                    />
                  </div>

                  <div className="fitness-ex-body">
                    <div className="fitness-ex-title">
                      <span>{ex.shortName}</span>
                      <span className={`badge ${isPrimary ? 'badge-accent' : ''}`}>
                        {isPrimary ? 'Cible directe' : 'Secondaire'}
                      </span>
                    </div>
                    <span className="fitness-ex-meta mono">
                      {ex.setsDefault} × {ex.repsDefault} · {ex.tempo.label}
                    </span>
                  </div>

                  <span className="fitness-ex-action">
                    <span className="fitness-ex-action-label">Fiche</span>
                    <ArrowRight size={15} />
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
