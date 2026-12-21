import { useEffect, useMemo } from 'react';
import {
  Calendar,
  CheckCircle2,
  Dumbbell,
  Flag,
  MessageSquare,
  Mountain,
  Play,
  Route,
  StickyNote,
  Target,
  X,
} from 'lucide-react';
import type { Activity, CalendarEvent, StrengthExercise } from '../../types/training';
import { useTraining } from '../../context/TrainingContext';
import { useModalBackClose } from '../../utils/useModalBackClose';
import {
  daysBetween,
  formatCadenceLabel,
  formatDateFr,
  formatDistanceKm,
  formatDuration,
  formatPaceFromSpeed,
  toLocalDateIso,
} from '../../utils/formatters';
import {
  estimateEventDistanceMeters,
  extractObjectiveLine,
  matchStrengthExercises,
  parseWorkoutSegments,
} from '../../utils/workoutParser';
import { MUSCLE_GROUP_META, STRENGTH_EXERCISE_MAP } from '../../data/strengthLibrary';
import type { EventCompletion } from '../../utils/sessionMatching';
import {
  hasStructuredContent,
  StructuredDescription,
} from '../common/StructuredDescription';
import { WorkoutProfileChart } from '../charts/WorkoutProfileChart';
import { RacePaceSimulator } from '../progress/RacePaceSimulator';
import '../../styles/planning.css';

export interface WorkoutDetailModalProps {
  event: CalendarEvent;
  matchingActivity?: Activity | null;
  completion?: EventCompletion | null;
  onClose: () => void;
  onOpenStrengthEvent?: (event: CalendarEvent) => void;
  onOpenActivity?: (activity: Activity, plannedEvent?: CalendarEvent | null) => void;
}

function formatEventTime(dateStr?: string | null): string {
  if (!dateStr || dateStr.length < 16) return '';
  const timePart = dateStr.slice(11, 16);
  if (timePart === '00:00') return '';
  return timePart;
}

function formatCountdownLabel(dateIso: string): string {
  const todayIso = toLocalDateIso();
  const diff = daysBetween(todayIso, dateIso);
  if (diff === 0) return "Aujourd'hui";
  if (diff > 0) return `J-${diff}`;
  return `Il y a ${Math.abs(diff)} j`;
}

function formatTargetLabel(target?: string | null): string {
  if (!target) return 'Libre';
  if (target === 'PACE') return 'Allure (PACE)';
  if (target === 'HR') return 'Cardio (HR)';
  return target;
}

function formatStrengthFlag(event: CalendarEvent): boolean {
  if (event.type === 'WeightTraining') return true;
  if (event.category !== 'WORKOUT') return false;
  const hay = `${event.name} ${event.description ?? ''}`.toLowerCase();
  return (
    hay.includes('renfo') ||
    hay.includes('ppg') ||
    hay.includes('hsr') ||
    hay.includes('muscu')
  );
}

export function WorkoutDetailModal({
  event,
  matchingActivity = null,
  completion = null,
  onClose,
  onOpenStrengthEvent,
  onOpenActivity,
}: WorkoutDetailModalProps) {
  const { runSettings, activities } = useTraining();

  useModalBackClose(true, onClose);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [onClose]);

  const isRace = event.category === 'RACE_A' || event.category === 'RACE_B';
  const isHoliday = event.category === 'HOLIDAY';
  const isNote = event.category === 'NOTE';
  const isStrength = !isRace && !isHoliday && !isNote && formatStrengthFlag(event);
  const isRun = !isRace && !isHoliday && !isNote && !isStrength;

  const isSyntheticCompletedOnly =
    matchingActivity != null && String(event.id) === String(matchingActivity.id);
  const isCompleted = Boolean(
    completion?.isCompleted || (matchingActivity && !isSyntheticCompletedOnly)
  );

  const eventDateIso = event.start_date_local.slice(0, 10);
  const endDateIso = event.end_date_local ? event.end_date_local.slice(0, 10) : null;
  const timeLabel = formatEventTime(event.start_date_local);
  const countdownLabel = formatCountdownLabel(eventDateIso);

  const segments = useMemo(
    () => (isRun || isRace ? parseWorkoutSegments(event, runSettings) : []),
    [event, isRace, isRun, runSettings]
  );

  const matchedStrengthExercises = useMemo<StrengthExercise[]>(() => {
    if (!isStrength) return [];
    return matchStrengthExercises(event)
      .map((id) => STRENGTH_EXERCISE_MAP[id])
      .filter((ex): ex is StrengthExercise => Boolean(ex));
  }, [event, isStrength]);

  const objectiveLine = useMemo(
    () => (isRun ? extractObjectiveLine(event.description) : ''),
    [event.description, isRun]
  );

  const handleOpenStrength = () => {
    onOpenStrengthEvent?.(event);
    onClose();
  };

  const raceDistanceMeters =
    event.distance && event.distance > 0
      ? event.distance
      : event.category === 'RACE_A'
        ? 21097
        : null;

  return (
    <div
      className="modal-backdrop"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        className="modal-panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby="workout-modal-title"
      >
        <div className="modal-header">
          <div style={{ minWidth: 0 }}>
            <div className="planning-pill-row">
              {isRace && (
                <span className="badge badge-race">
                  <Flag size={13} aria-hidden="true" />
                  {event.category === 'RACE_A' ? 'Course Objectif A' : 'Course'}
                </span>
              )}
              {isHoliday && (
                <span className="badge badge-holiday">
                  <Mountain size={13} aria-hidden="true" />
                  Période repère
                </span>
              )}
              {isNote && (
                <span className="badge badge-ok">
                  <StickyNote size={13} aria-hidden="true" />
                  Note Coach
                </span>
              )}
              {isStrength && (
                <span className="badge badge-strength">
                  <Dumbbell size={13} aria-hidden="true" />
                  Renfo & Prévention
                </span>
              )}
              {isRun && (
                <span className={`badge ${isSyntheticCompletedOnly ? 'badge-ok' : 'badge-accent'}`}>
                  <Route size={13} aria-hidden="true" />
                  {isSyntheticCompletedOnly ? 'Sortie réalisée' : 'Course à pied'}
                </span>
              )}
              <span className="badge mono">{countdownLabel}</span>
              {isCompleted && !isSyntheticCompletedOnly && (
                <span className="badge badge-ok">
                  <CheckCircle2 size={13} aria-hidden="true" />
                  Réalisé
                </span>
              )}
            </div>

            <h2 id="workout-modal-title" className="workout-modal-title">
              {event.name}
            </h2>
            <p className="view-subtitle" style={{ marginTop: 4 }}>
              <Calendar size={14} style={{ display: 'inline', verticalAlign: '-2px', marginRight: 6 }} />
              {formatDateFr(event.start_date_local, 'long')}
              {timeLabel ? ` · ${timeLabel}` : ''}
              {isHoliday && endDateIso && endDateIso !== eventDateIso
                ? ` au ${formatDateFr(endDateIso, 'long')}`
                : ''}
            </p>
          </div>

          <button
            type="button"
            className="icon-btn"
            style={{ width: 44, height: 44, flexShrink: 0 }}
            onClick={onClose}
            aria-label="Fermer la modale"
          >
            <X size={18} />
          </button>
        </div>

        <div className="modal-body">
          {/* RUN WORKOUT STATS & PROFILE */}
          {isRun && !isSyntheticCompletedOnly && (
            <>
              <div className="workout-modal-stats">
                <div className="workout-modal-stat">
                  <span className="workout-modal-stat-label">Durée</span>
                  <span className="workout-modal-stat-val">
                    {formatDuration(event.moving_time)}
                  </span>
                </div>
                <div className="workout-modal-stat">
                  <span className="workout-modal-stat-label">Distance est.</span>
                  <span className="workout-modal-stat-val">
                    {formatDistanceKm(estimateEventDistanceMeters(event))}
                  </span>
                </div>
                <div className="workout-modal-stat">
                  <span className="workout-modal-stat-label">Charge TSS</span>
                  <span className="workout-modal-stat-val">
                    {event.icu_training_load != null ? `${Math.round(event.icu_training_load)} TSS` : '—'}
                  </span>
                </div>
                <div className="workout-modal-stat">
                  <span className="workout-modal-stat-label">Cible</span>
                  <span className="workout-modal-stat-val" style={{ fontSize: '0.86rem' }}>
                    {formatTargetLabel(event.target)}
                  </span>
                </div>
              </div>

              {objectiveLine && (
                <div className="overview-objective-box">
                  <strong>Objectif : </strong>
                  {objectiveLine}
                </div>
              )}

              {segments.length > 0 && (
                <div className="card card-compact">
                  <div className="card-header" style={{ marginBottom: 10 }}>
                    <div>
                      <div className="card-kicker">Profil structuré</div>
                      <h3 className="card-title">Allures & intensités par bloc</h3>
                    </div>
                    <span className="badge mono">{segments.length} blocs</span>
                  </div>
                  <WorkoutProfileChart segments={segments} />
                </div>
              )}

              {segments.length > 0 && (
                <div>
                  <div className="card-kicker" style={{ marginBottom: 8 }}>
                    Détail des blocs ({segments.length})
                  </div>
                  <div className="workout-segments-list">
                    {segments.map((seg, idx) => (
                      <div key={seg.id || `seg-${idx}`} className="workout-segment-row">
                        <div className="workout-segment-left">
                          <span
                            className="workout-segment-swatch"
                            style={{ backgroundColor: seg.colorVar }}
                            aria-hidden="true"
                          />
                          <div style={{ minWidth: 0 }}>
                            <div className="workout-segment-name">{seg.label}</div>
                          </div>
                        </div>
                        <div className="workout-segment-right mono">
                          {seg.durationSecs > 0 && <span>{formatDuration(seg.durationSecs)}</span>}
                          {seg.distanceMeters > 0 && (
                            <span>· {formatDistanceKm(seg.distanceMeters, 2)}</span>
                          )}
                          {seg.targetText && (
                            <span className="badge">{seg.targetText}</span>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}

          {/* RACE DETAILS */}
          {isRace && (
            <>
              <div className="workout-modal-stats">
                <div className="workout-modal-stat">
                  <span className="workout-modal-stat-label">Compte à rebours</span>
                  <span className="workout-modal-stat-val" style={{ color: 'var(--accent)' }}>
                    {countdownLabel}
                  </span>
                </div>
                <div className="workout-modal-stat">
                  <span className="workout-modal-stat-label">Distance</span>
                  <span className="workout-modal-stat-val">
                    {formatDistanceKm(raceDistanceMeters, 1)}
                  </span>
                </div>
                <div className="workout-modal-stat">
                  <span className="workout-modal-stat-label">Départ</span>
                  <span className="workout-modal-stat-val">{timeLabel || '09:00'}</span>
                </div>
                <div className="workout-modal-stat">
                  <span className="workout-modal-stat-label">Priorité</span>
                  <span className="workout-modal-stat-val">
                    {event.category === 'RACE_A' ? 'Objectif A' : 'Objectif B'}
                  </span>
                </div>
              </div>

              {segments.length > 0 && (
                <div className="card card-compact">
                  <WorkoutProfileChart segments={segments} />
                </div>
              )}

              <RacePaceSimulator
                activities={activities}
                runSettings={runSettings}
                raceEvent={event}
                compact
              />
            </>
          )}

          {/* HOLIDAY DETAILS */}
          {isHoliday && (
            <div className="workout-modal-stats">
              <div className="workout-modal-stat">
                <span className="workout-modal-stat-label">Début</span>
                <span className="workout-modal-stat-val" style={{ fontSize: '0.86rem' }}>
                  {formatDateFr(eventDateIso, 'medium')}
                </span>
              </div>
              <div className="workout-modal-stat">
                <span className="workout-modal-stat-label">Fin</span>
                <span className="workout-modal-stat-val" style={{ fontSize: '0.86rem' }}>
                  {endDateIso ? formatDateFr(endDateIso, 'medium') : formatDateFr(eventDateIso, 'medium')}
                </span>
              </div>
              <div className="workout-modal-stat">
                <span className="workout-modal-stat-label">Échéance</span>
                <span className="workout-modal-stat-val" style={{ color: 'var(--zone-z3)' }}>
                  {countdownLabel}
                </span>
              </div>
              <div className="workout-modal-stat">
                <span className="workout-modal-stat-label">Focus</span>
                <span className="workout-modal-stat-val" style={{ fontSize: '0.86rem' }}>
                  Décharge tendon
                </span>
              </div>
            </div>
          )}

          {/* STRENGTH SESSION DETAILS */}
          {isStrength && (
            <>
              {completion?.isCompleted &&
                (completion.strengthLog || completion.strengthNote || completion.activity) && (
                  <div
                    className="card card-compact"
                    style={{
                      background: 'var(--status-ok-soft)',
                      borderColor: 'color-mix(in srgb, var(--status-ok) 35%, var(--border))',
                    }}
                  >
                    <div
                      className="planning-pill-row"
                      style={{ justifyContent: 'space-between', marginBottom: 4 }}
                    >
                      <span
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 6,
                          fontWeight: 700,
                          fontSize: '0.86rem',
                          color: 'var(--status-ok)',
                        }}
                      >
                        <CheckCircle2 size={15} aria-hidden="true" />
                        Séance de renforcement réalisée
                      </span>
                      <span className="mono" style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                        {completion.strengthLog
                          ? `${completion.strengthLog.durationMin} min`
                          : completion.activity?.moving_time
                            ? formatDuration(completion.activity.moving_time)
                            : completion.strengthNote?.moving_time
                              ? formatDuration(completion.strengthNote.moving_time)
                              : formatDuration(event.moving_time)}
                        {completion.strengthLog?.painScore != null
                          ? ` · Douleur ${completion.strengthLog.painScore}/10`
                          : ''}
                      </span>
                    </div>
                    {(completion.strengthLog?.notes ||
                      completion.strengthNote?.description?.trim()) && (
                      <div style={{ marginTop: 4 }}>
                        <StructuredDescription
                          text={
                            completion.strengthLog?.notes ||
                            completion.strengthNote?.description?.trim()
                          }
                          compact
                        />
                      </div>
                    )}
                  </div>
                )}

              <div className="workout-modal-stats">
                <div className="workout-modal-stat">
                  <span className="workout-modal-stat-label">Durée</span>
                  <span className="workout-modal-stat-val">
                    {formatDuration(event.moving_time)}
                  </span>
                </div>
                <div className="workout-modal-stat">
                  <span className="workout-modal-stat-label">Exercices</span>
                  <span className="workout-modal-stat-val">
                    {matchedStrengthExercises.length > 0
                      ? `${matchedStrengthExercises.length} ciblés`
                      : 'Protocole complet'}
                  </span>
                </div>
                <div className="workout-modal-stat">
                  <span className="workout-modal-stat-label">Charge TSS</span>
                  <span className="workout-modal-stat-val">
                    {event.icu_training_load != null ? `${Math.round(event.icu_training_load)} TSS` : '—'}
                  </span>
                </div>
                <div className="workout-modal-stat">
                  <span className="workout-modal-stat-label">Horaire</span>
                  <span className="workout-modal-stat-val">{timeLabel || 'Libre'}</span>
                </div>
              </div>

              {matchedStrengthExercises.length > 0 && (
                <div>
                  <div className="card-kicker" style={{ marginBottom: 8 }}>
                    Exercices reconnus ({matchedStrengthExercises.length})
                  </div>
                  <div className="workout-strength-list">
                    {matchedStrengthExercises.map((ex) => (
                      <div key={ex.id} className="workout-strength-ex">
                        <div className="workout-strength-ex-title">
                          <span className="type-dot type-dot-strength" aria-hidden="true" />
                          <span>{ex.name}</span>
                        </div>
                        <div className="workout-strength-ex-meta">
                          <span>{MUSCLE_GROUP_META[ex.muscleGroup].shortLabel}</span>
                          <span>· Équipement : {ex.equipment}</span>
                          <span className="mono">· {ex.tempo.label}</span>
                          <span className="mono">
                            · {ex.setsDefault} × {ex.repsDefault}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}

          {/* COMPARISON: PLANNED VS REALIZED (OR REALIZED-ONLY SUMMARY) */}
          {matchingActivity && (
            <div className="card card-compact">
              <div className="card-header" style={{ marginBottom: 10 }}>
                <div>
                  <div
                    className="card-kicker"
                    style={{
                      color: 'var(--status-ok)',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 6,
                    }}
                  >
                    <span className="type-dot type-dot-done" aria-hidden="true" />
                    {isSyntheticCompletedOnly ? 'Activité enregistrée' : 'Prévu vs Réalisé'}
                  </div>
                  <h3 className="card-title">{matchingActivity.name}</h3>
                </div>
                <span className="badge badge-ok">{matchingActivity.type}</span>
              </div>

              <div className="workout-compare-grid">
                <div className="workout-compare-item">
                  <span className="workout-compare-label">Distance</span>
                  <span className="workout-compare-val">
                    {!isSyntheticCompletedOnly && event.distance
                      ? `${formatDistanceKm(event.distance)} → ${formatDistanceKm(matchingActivity.distance)}`
                      : formatDistanceKm(matchingActivity.distance)}
                  </span>
                </div>
                <div className="workout-compare-item">
                  <span className="workout-compare-label">Durée</span>
                  <span className="workout-compare-val">
                    {!isSyntheticCompletedOnly && event.moving_time
                      ? `${formatDuration(event.moving_time)} → ${formatDuration(matchingActivity.moving_time)}`
                      : formatDuration(matchingActivity.moving_time)}
                  </span>
                </div>
                <div className="workout-compare-item">
                  <span className="workout-compare-label">Allure moy.</span>
                  <span className="workout-compare-val">
                    {formatPaceFromSpeed(matchingActivity.average_speed)}
                  </span>
                </div>
                <div className="workout-compare-item">
                  <span className="workout-compare-label">FC moyenne</span>
                  <span className="workout-compare-val">
                    {matchingActivity.average_heartrate != null
                      ? `${Math.round(matchingActivity.average_heartrate)} bpm`
                      : '—'}
                  </span>
                </div>
                <div className="workout-compare-item">
                  <span className="workout-compare-label">Cadence</span>
                  <span className="workout-compare-val">
                    {formatCadenceLabel(matchingActivity.average_cadence)}
                  </span>
                </div>
                <div className="workout-compare-item">
                  <span className="workout-compare-label">Charge / RPE</span>
                  <span className="workout-compare-val">
                    {matchingActivity.icu_training_load != null
                      ? `${Math.round(matchingActivity.icu_training_load)} TSS`
                      : '—'}
                    {matchingActivity.icu_rpe != null ? ` · RPE ${matchingActivity.icu_rpe}` : ''}
                  </span>
                </div>
              </div>

              {onOpenActivity && (
                <div
                  style={{
                    display: 'flex',
                    flexWrap: 'wrap',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 8,
                    marginTop: 12,
                    paddingTop: 10,
                    borderTop: '1px solid var(--border)',
                  }}
                >
                  {matchingActivity.feel == null && matchingActivity.icu_rpe == null ? (
                    <span className="badge badge-warn">Ressenti à compléter</span>
                  ) : (
                    <span className="mono" style={{ fontSize: '0.79rem', color: 'var(--text-secondary)' }}>
                      {matchingActivity.feel != null ? `Ressenti ${matchingActivity.feel}/5` : ''}
                      {matchingActivity.feel != null && matchingActivity.icu_rpe != null ? ' · ' : ''}
                      {matchingActivity.icu_rpe != null ? `RPE ${matchingActivity.icu_rpe}/10` : ''}
                    </span>
                  )}
                  <button
                    type="button"
                    className={`btn btn-sm ${
                      matchingActivity.feel == null && matchingActivity.icu_rpe == null
                        ? 'btn-primary'
                        : 'btn-secondary'
                    }`}
                    onClick={() => {
                      const targetActivity = matchingActivity;
                      const linkedEvent = isSyntheticCompletedOnly ? null : event;
                      onClose();
                      onOpenActivity(targetActivity, linkedEvent);
                    }}
                  >
                    <MessageSquare size={14} aria-hidden="true" />
                    {matchingActivity.feel == null && matchingActivity.icu_rpe == null
                      ? 'Saisir mon ressenti & RPE'
                      : 'Modifier ressenti & commentaires'}
                  </button>
                </div>
              )}
            </div>
          )}

          {/* FULL DESCRIPTION / COACH NOTE */}
          {hasStructuredContent(event.description, isRun && segments.length > 0) && (
            <div>
              <div className="card-kicker" style={{ marginBottom: 8 }}>
                {isNote
                  ? 'Bilan & consignes'
                  : isRace
                    ? 'Stratégie de course'
                    : isHoliday
                      ? 'Consignes de la période'
                      : 'Consignes'}
              </div>
              <div className="workout-description-box">
                <StructuredDescription
                  text={event.description}
                  stripWorkoutDsl={isRun && segments.length > 0}
                />
              </div>
            </div>
          )}

          {!event.description && !isRun && !isStrength && !isRace && !isHoliday && (
            <div className="notice-banner">
              <Target size={16} aria-hidden="true" />
              <span>Aucun détail supplémentaire renseigné pour cet événement.</span>
            </div>
          )}
        </div>

        <div className="modal-footer">
          {isStrength && onOpenStrengthEvent && (
            <button
              type="button"
              className="btn btn-primary"
              style={{ minHeight: 44 }}
              onClick={handleOpenStrength}
            >
              <Play size={15} aria-hidden="true" />
              Ouvrir dans Renfo &amp; lancer le guide visuel
            </button>
          )}
          <button
            type="button"
            className="btn btn-secondary"
            style={{ minHeight: 44 }}
            onClick={onClose}
          >
            Fermer
          </button>
        </div>
      </div>
    </div>
  );
}
