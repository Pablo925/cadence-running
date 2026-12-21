import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Dumbbell,
  Eye,
  FileText,
  Flame,
  Layers,
  Play,
  Plus,
  Search,
  X,
} from 'lucide-react';
import type {
  CalendarEvent,
  StrengthExercise,
  StrengthMuscleGroup,
  StrengthRoutine,
  StrengthRoutineItem,
} from '../types/training';
import { useTraining } from '../context/TrainingContext';
import { buildEventCompletionMap, buildUnifiedStrengthLogs, isStrengthEvent } from '../utils/sessionMatching';
import { matchStrengthExercises } from '../utils/workoutParser';
import { formatDateFr, formatDuration, toLocalDateIso } from '../utils/formatters';
import { useModalBackClose } from '../utils/useModalBackClose';
import {
  MUSCLE_GROUP_META,
  MUSCLE_GROUP_ORDER,
  STRENGTH_EXERCISES,
  STRENGTH_EXERCISE_MAP,
  STRENGTH_ROUTINES,
} from '../data/strengthLibrary';
import { StructuredDescription } from '../components/common/StructuredDescription';
import { ExerciseIllustration } from '../components/strength/ExerciseIllustration';
import { GuidedWorkoutModal } from '../components/strength/GuidedWorkoutModal';
import { MuscleBalanceMap } from '../components/strength/MuscleBalanceMap';
import '../styles/strength.css';
import '../styles/exercise-media.css';

export interface StrengthViewProps {
  initialExerciseId?: string | null;
  initialRoutineEvent?: CalendarEvent | null;
  onClearInitial?: () => void;
}

type StrengthSubTab = 'programs' | 'guide' | 'balance';
type PriorityFilter = 'all' | 'core_rehab' | 'running_essential';

interface ActiveGuidedSession {
  title: string;
  subtitle?: string;
  items: StrengthRoutineItem[];
}

function buildItemsFromEvent(
  event: CalendarEvent,
  includeFullCircuit: boolean
): StrengthRoutineItem[] {
  const matchedIds = matchStrengthExercises(event);
  const baseIds =
    matchedIds.length > 0
      ? matchedIds
      : STRENGTH_ROUTINES[1].exercises.map((item) => item.exerciseId);

  const items: StrengthRoutineItem[] = [];
  for (const id of baseIds) {
    const ex = STRENGTH_EXERCISE_MAP[id];
    if (!ex) continue;
    items.push({
      exerciseId: ex.id,
      sets: ex.setsDefault,
      reps: ex.repsDefault,
      load: ex.equipment,
      tempoLabel: ex.tempo.label,
    });
  }

  if (includeFullCircuit) {
    const existingIds = new Set(items.map((item) => item.exerciseId));
    const fullCircuit = STRENGTH_ROUTINES[0];
    for (const circuitItem of fullCircuit.exercises) {
      if (!existingIds.has(circuitItem.exerciseId)) {
        items.push(circuitItem);
        existingIds.add(circuitItem.exerciseId);
      }
    }
  }

  return items;
}

export function StrengthView({
  initialExerciseId,
  initialRoutineEvent,
  onClearInitial,
}: StrengthViewProps) {
  const { events, activities, completedStrengthLogs } = useTraining();

  const [activeTab, setActiveTab] = useState<StrengthSubTab>('programs');
  const [searchQuery, setSearchQuery] = useState('');
  const [groupFilter, setGroupFilter] = useState<StrengthMuscleGroup | 'all'>('all');
  const [priorityFilter, setPriorityFilter] = useState<PriorityFilter>('all');

  const [detailExercise, setDetailExercise] = useState<StrengthExercise | null>(null);

  const [enrichPlanWithCircuit, setEnrichPlanWithCircuit] = useState(false);
  const [showProtocolDetails, setShowProtocolDetails] = useState(false);
  const [guidedSession, setGuidedSession] = useState<ActiveGuidedSession | null>(null);
  const [referenceNow] = useState<Date>(() => new Date());

  const [prevInitialExerciseId, setPrevInitialExerciseId] = useState<string | null | undefined>(null);
  const [prevInitialRoutineEvent, setPrevInitialRoutineEvent] = useState<CalendarEvent | null | undefined>(null);

  useModalBackClose(Boolean(detailExercise), () => setDetailExercise(null));

  useEffect(() => {
    if (!detailExercise) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setDetailExercise(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [detailExercise]);

  if (initialExerciseId !== prevInitialExerciseId) {
    setPrevInitialExerciseId(initialExerciseId);
    if (initialExerciseId && STRENGTH_EXERCISE_MAP[initialExerciseId]) {
      setActiveTab('guide');
      setDetailExercise(STRENGTH_EXERCISE_MAP[initialExerciseId]);
    }
  }

  if (initialRoutineEvent !== prevInitialRoutineEvent) {
    setPrevInitialRoutineEvent(initialRoutineEvent);
    if (initialRoutineEvent) {
      setActiveTab('programs');
      setGuidedSession({
        title: initialRoutineEvent.name,
        subtitle: `Séance du plan · ${formatDateFr(initialRoutineEvent.start_date_local)}`,
        items: buildItemsFromEvent(initialRoutineEvent, false),
      });
    }
  }

  useEffect(() => {
    if (initialExerciseId || initialRoutineEvent) {
      onClearInitial?.();
    }
  }, [initialExerciseId, initialRoutineEvent, onClearInitial]);

  const unifiedStrengthLogs = useMemo(
    () => buildUnifiedStrengthLogs(events, activities, completedStrengthLogs),
    [activities, completedStrengthLogs, events]
  );

  const upcomingStrengthEvents = useMemo(() => {
    const todayIso = toLocalDateIso(referenceNow);
    const completionIndex = buildEventCompletionMap(
      events,
      activities,
      completedStrengthLogs
    );
    return [...events]
      .filter((ev) => {
        if (ev.start_date_local.slice(0, 10) < todayIso) return false;
        if (!isStrengthEvent(ev)) return false;
        return !completionIndex.completionByEventId.get(String(ev.id))?.isCompleted;
      })
      .sort((a, b) => a.start_date_local.localeCompare(b.start_date_local));
  }, [activities, completedStrengthLogs, events, referenceNow]);

  const nextStrengthEvent = upcomingStrengthEvents[0] ?? null;

  const nextEventMatchedExercises = useMemo(() => {
    if (!nextStrengthEvent) return [];
    return buildItemsFromEvent(nextStrengthEvent, enrichPlanWithCircuit)
      .map((item) => STRENGTH_EXERCISE_MAP[item.exerciseId])
      .filter((ex): ex is StrengthExercise => Boolean(ex));
  }, [nextStrengthEvent, enrichPlanWithCircuit]);

  const filteredExercises = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return STRENGTH_EXERCISES.filter((ex) => {
      if (groupFilter !== 'all' && ex.muscleGroup !== groupFilter && !ex.secondaryMuscles.includes(groupFilter)) {
        return false;
      }
      if (priorityFilter !== 'all' && ex.priority !== priorityFilter) {
        return false;
      }
      if (!q) return true;
      const haystack = `${ex.name} ${ex.shortName} ${ex.equipment} ${ex.targetAreaLabel} ${ex.keyCues.join(' ')}`.toLowerCase();
      return haystack.includes(q);
    });
  }, [searchQuery, groupFilter, priorityFilter]);

  const launchRoutine = (routine: StrengthRoutine) => {
    setGuidedSession({
      title: routine.title,
      subtitle: `${routine.durationMin} min · ${routine.focusTag}`,
      items: routine.exercises,
    });
  };

  const launchNextPlanSession = () => {
    if (!nextStrengthEvent) return;
    const items = buildItemsFromEvent(nextStrengthEvent, enrichPlanWithCircuit);
    setGuidedSession({
      title: enrichPlanWithCircuit
        ? `${nextStrengthEvent.name} + Circuit Coureur`
        : nextStrengthEvent.name,
      subtitle: `Planifié le ${formatDateFr(nextStrengthEvent.start_date_local)}`,
      items,
    });
  };

  const launchSingleExercise = (ex: StrengthExercise) => {
    setDetailExercise(null);
    setGuidedSession({
      title: ex.shortName,
      subtitle: `${MUSCLE_GROUP_META[ex.muscleGroup].label} · Pratique ciblée`,
      items: [
        {
          exerciseId: ex.id,
          sets: ex.setsDefault,
          reps: ex.repsDefault,
          load: ex.equipment,
          tempoLabel: ex.tempo.label,
        },
      ],
    });
  };

  const openExerciseDetail = (ex: StrengthExercise) => {
    setDetailExercise(ex);
  };

  return (
    <section className="view-stack">
      {/* Header */}
      <header className="view-header">
        <div>
          <h1>Renforcement & Biomécanique Coureur</h1>
          <p className="view-subtitle">
            HSR Achille, essuie-glace &amp; 5 chaînes du coureur.
          </p>
        </div>

        <div className="segmented" role="tablist" aria-label="Sous-onglets renforcement">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'programs'}
            className={`segmented-btn ${activeTab === 'programs' ? 'is-active' : ''}`}
            onClick={() => setActiveTab('programs')}
          >
            Programmes & Séance du plan
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'guide'}
            className={`segmented-btn ${activeTab === 'guide' ? 'is-active' : ''}`}
            onClick={() => setActiveTab('guide')}
          >
            Guide Visuel ({STRENGTH_EXERCISES.length} exercices illustrés)
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'balance'}
            className={`segmented-btn ${activeTab === 'balance' ? 'is-active' : ''}`}
            onClick={() => setActiveTab('balance')}
          >
            Équilibre Musculaire
          </button>
        </div>
      </header>

      {/* TAB 1: PROGRAMS & NEXT PLANNED SESSION */}
      {activeTab === 'programs' && (
        <div className="view-stack">
          {/* Next WeightTraining Event Card */}
          <div className="card strength-plan-hero">
            <div className="strength-plan-hero-top">
              <div style={{ minWidth: 0, flex: 1 }}>
                <div className="strength-plan-badges">
                  <span className="badge badge-strength">
                    <Calendar size={12} />
                    Prochaine séance
                  </span>
                  {nextStrengthEvent && (
                    <span className="badge badge-accent">
                      {formatDateFr(nextStrengthEvent.start_date_local)}
                    </span>
                  )}
                  {nextStrengthEvent?.moving_time != null && nextStrengthEvent.moving_time > 0 && (
                    <span className="badge mono">
                      <Clock size={12} aria-hidden="true" />
                      {formatDuration(nextStrengthEvent.moving_time)}
                    </span>
                  )}
                </div>
                <h2 className="strength-plan-title">
                  {nextStrengthEvent
                    ? nextStrengthEvent.name
                    : 'Aucune séance WeightTraining planifiée prochainement'}
                </h2>
                {!nextStrengthEvent && (
                  <p className="strength-plan-desc">
                    Tu peux lancer à tout moment une routine structurée ci-dessous.
                  </p>
                )}
              </div>

              {nextStrengthEvent && (
                <div className="strength-plan-actions">
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={launchNextPlanSession}
                  >
                    <Play size={16} />
                    Lancer la séance du plan en mode guidé
                  </button>
                  <button
                    type="button"
                    className={`btn btn-sm ${enrichPlanWithCircuit ? 'btn-secondary' : 'btn-ghost'}`}
                    onClick={() => setEnrichPlanWithCircuit((v) => !v)}
                  >
                    <Plus size={14} />
                    {enrichPlanWithCircuit
                      ? 'Circuit Complet Coureur ajouté'
                      : 'Compléter avec Circuit Complet Coureur'}
                  </button>
                </div>
              )}
            </div>

            {nextStrengthEvent && nextEventMatchedExercises.length > 0 && (
              <div className="strength-plan-pills">
                {nextEventMatchedExercises.map((ex) => (
                  <button
                    key={ex.id}
                    type="button"
                    className="strength-plan-ex-chip"
                    onClick={() => openExerciseDetail(ex)}
                  >
                    <span
                      className={`strength-priority-dot ${
                        ex.priority === 'core_rehab' ? 'is-rehab' : 'is-runner'
                      }`}
                    />
                    <span>{ex.shortName}</span>
                    <span className="mono">{ex.setsDefault}×{ex.repsDefault.split(' ')[0]}</span>
                  </button>
                ))}
              </div>
            )}

            {nextStrengthEvent?.description?.trim() && (
              <div>
                <button
                  type="button"
                  className="strength-protocol-toggle"
                  aria-expanded={showProtocolDetails}
                  onClick={() => setShowProtocolDetails((prev) => !prev)}
                >
                  <span className="strength-protocol-toggle-left">
                    <FileText size={15} aria-hidden="true" />
                    Consignes du protocole
                  </span>
                  {showProtocolDetails ? (
                    <ChevronUp size={16} aria-hidden="true" />
                  ) : (
                    <ChevronDown size={16} aria-hidden="true" />
                  )}
                </button>
                {showProtocolDetails && (
                  <div className="strength-protocol-drawer">
                    <StructuredDescription text={nextStrengthEvent.description} />
                  </div>
                )}
              </div>
            )}
          </div>

          {/* 4 Structured Routines */}
          <div>
            <div className="strength-section-head">
              <h2>Routines structurées ({STRENGTH_ROUTINES.length})</h2>
              <span className="strength-section-note">
                Matériel maison : sac 5–10 kg, haltères 2×5 kg, step 10 cm, mini-band, mur & tapis
              </span>
            </div>

            <div className="grid-2">
              {STRENGTH_ROUTINES.map((routine) => {
                const isRehab = routine.id === 'hsr-rehab-focus';
                return (
                  <article key={routine.id} className="card strength-routine-card">
                    <div className="card-header">
                      <div>
                        <div className="strength-routine-tags">
                          <span className={`badge ${isRehab ? 'badge-accent' : 'badge-strength'}`}>
                            {routine.focusTag}
                          </span>
                          <span className="badge">
                            <Clock size={12} />
                            {routine.durationMin} min
                          </span>
                        </div>
                        <h3 className="strength-routine-title">{routine.title}</h3>
                        <p className="strength-routine-sub">{routine.subtitle}</p>
                      </div>
                    </div>

                    <p className="strength-routine-desc">{routine.description}</p>

                    <ul className="strength-routine-list">
                      {routine.exercises.map((item) => {
                        const ex = STRENGTH_EXERCISE_MAP[item.exerciseId];
                        if (!ex) return null;
                        return (
                          <li key={item.exerciseId} className="strength-routine-item">
                            <button
                              type="button"
                              className="strength-routine-item-btn"
                              onClick={() => openExerciseDetail(ex)}
                            >
                              <span className="strength-routine-item-name">{ex.shortName}</span>
                              <span className="mono strength-routine-item-meta">
                                {item.sets} × {item.reps}
                                {item.tempoLabel ? ` · ${item.tempoLabel}` : ''}
                              </span>
                            </button>
                          </li>
                        );
                      })}
                    </ul>

                    <div className="strength-routine-footer">
                      <button
                        type="button"
                        className="btn btn-primary"
                        onClick={() => launchRoutine(routine)}
                      >
                        <Play size={15} />
                        Démarrer en mode guidé
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          </div>

          {/* Completed Strength Logs History */}
          <div className="card">
            <div className="card-header">
              <div>
                <span className="card-kicker">Suivi récent</span>
                <h3 className="card-title">Séances validées ({unifiedStrengthLogs.length})</h3>
              </div>
            </div>

            {unifiedStrengthLogs.length === 0 ? (
              <p className="strength-empty-note">
                Aucune séance de renforcement encore enregistrée ici. Lance une routine guidée pour
                valider tes séries et synchroniser ton suivi avec Intervals.icu.
              </p>
            ) : (
              <div className="strength-log-list">
                {unifiedStrengthLogs.slice(0, 6).map((log) => {
                  const sourceLabel =
                    log.source === 'activity'
                      ? 'Garmin'
                      : log.source === 'intervals_note'
                        ? 'Intervals.icu'
                        : log.syncedToIntervals
                          ? 'Synchronisé'
                          : 'Local';
                  return (
                    <div key={log.id} className="strength-log-row">
                      <div>
                        <div className="strength-log-title">
                          <span>{log.routineName}</span>
                          <span className="badge mono">{formatDateFr(log.date)}</span>
                        </div>
                        <div className="strength-log-meta">
                          <span>{log.durationMin} min</span>
                          {log.exerciseIds.length > 0 && (
                            <span>· {log.exerciseIds.length} exercices</span>
                          )}
                          {log.notes && <span>· « {log.notes} »</span>}
                        </div>
                      </div>

                      <div className="strength-log-badges">
                        {typeof log.painScore === 'number' && (
                          <span
                            className={`badge ${
                              log.painScore <= 3 ? 'badge-ok' : 'badge-warn'
                            }`}
                          >
                            Gêne {log.painScore}/10
                          </span>
                        )}
                        <span className={`badge ${log.syncedToIntervals ? 'badge-ok' : ''}`}>
                          <CheckCircle2 size={12} />
                          {sourceLabel}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: VISUAL GUIDE (15 EXERCISES) */}
      {activeTab === 'guide' && (
        <div className="view-stack">
          <div className="card strength-filter-bar">
            <div className="strength-filter-top">
              <div className="strength-search-wrap">
                <Search size={16} className="strength-search-icon" />
                <input
                  type="search"
                  className="input strength-search-input"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Rechercher un exercice, matériel (step, sac, bande) ou zone..."
                  aria-label="Rechercher un exercice"
                />
              </div>

              <div className="chip-row" aria-label="Filtre priorité">
                <button
                  type="button"
                  className={`chip ${priorityFilter === 'all' ? 'is-active' : ''}`}
                  onClick={() => setPriorityFilter('all')}
                >
                  Tous ({STRENGTH_EXERCISES.length})
                </button>
                <button
                  type="button"
                  className={`chip ${priorityFilter === 'core_rehab' ? 'is-active' : ''}`}
                  onClick={() => setPriorityFilter('core_rehab')}
                >
                  <Flame size={14} />
                  Focus Réhab Achille / Essuie-glace
                </button>
                <button
                  type="button"
                  className={`chip ${priorityFilter === 'running_essential' ? 'is-active' : ''}`}
                  onClick={() => setPriorityFilter('running_essential')}
                >
                  <Dumbbell size={14} />
                  Chaîne Coureur
                </button>
              </div>
            </div>

            <div className="chip-row" aria-label="Filtre groupe musculaire">
              <button
                type="button"
                className={`chip ${groupFilter === 'all' ? 'is-active' : ''}`}
                onClick={() => setGroupFilter('all')}
              >
                <Layers size={14} />
                Toutes les zones
              </button>
              {MUSCLE_GROUP_ORDER.map((group) => (
                <button
                  key={group}
                  type="button"
                  className={`chip ${groupFilter === group ? 'is-active' : ''}`}
                  onClick={() => setGroupFilter(group)}
                >
                  {MUSCLE_GROUP_META[group].shortLabel}
                </button>
              ))}
            </div>
          </div>

          {filteredExercises.length === 0 ? (
            <div className="card" style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 10 }}>
              <p className="strength-empty-note" style={{ margin: 0 }}>
                Aucun exercice ne correspond à ces filtres. Réinitialise la recherche ou la zone sélectionnée.
              </p>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => {
                  setSearchQuery('');
                  setGroupFilter('all');
                  setPriorityFilter('all');
                }}
              >
                Réinitialiser les filtres
              </button>
            </div>
          ) : (
            <div className="strength-guide-grid">
              {filteredExercises.map((ex) => {
                const isRehab = ex.priority === 'core_rehab';
                return (
                  <article key={ex.id} className="card strength-ex-card">
                    <div className="strength-ex-card-top">
                      <div className="strength-ex-badges">
                        <span className={`badge ${isRehab ? 'badge-accent' : 'badge-strength'}`}>
                          {isRehab ? 'Focus Réhab Achille / ITB' : 'Chaîne Coureur'}
                        </span>
                        <span className="badge">
                          {MUSCLE_GROUP_META[ex.muscleGroup].shortLabel}
                        </span>
                      </div>
                      <h3 className="strength-ex-title">{ex.name}</h3>
                      <p className="strength-ex-target">{ex.targetAreaLabel}</p>
                    </div>

                    <div className="strength-ex-visual">
                      <ExerciseIllustration exercise={ex} compact />
                    </div>

                    <div className="strength-ex-specs mono">
                      <span>{ex.setsDefault} × {ex.repsDefault}</span>
                      <span>· {ex.tempo.label}</span>
                      <span>· {ex.equipment}</span>
                    </div>

                    <div className="strength-ex-card-footer">
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => openExerciseDetail(ex)}
                      >
                        <Eye size={14} />
                        Fiche & Consignes
                      </button>
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        onClick={() => launchSingleExercise(ex)}
                      >
                        <Play size={14} />
                        Pratiquer
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB 3: MUSCLE BALANCE MAP */}
      {activeTab === 'balance' && (
        <MuscleBalanceMap
          completedLogs={unifiedStrengthLogs}
          upcomingStrengthEvents={upcomingStrengthEvents}
          onSelectExercise={(exerciseId) => {
            const ex = STRENGTH_EXERCISE_MAP[exerciseId];
            if (ex) {
              setActiveTab('guide');
              openExerciseDetail(ex);
            }
          }}
        />
      )}

      {/* EXERCISE DETAIL MODAL */}
      {detailExercise && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label={detailExercise.name}
          onClick={(e) => {
            if (e.target === e.currentTarget) setDetailExercise(null);
          }}
        >
          <div className="modal-panel">
            <div className="modal-header">
              <div>
                <div className="strength-ex-badges" style={{ marginBottom: 6 }}>
                  <span
                    className={`badge ${
                      detailExercise.priority === 'core_rehab' ? 'badge-accent' : 'badge-strength'
                    }`}
                  >
                    {detailExercise.priority === 'core_rehab'
                      ? 'Focus Réhab Achille / ITB'
                      : 'Chaîne Coureur'}
                  </span>
                  <span className="badge">
                    {MUSCLE_GROUP_META[detailExercise.muscleGroup].label}
                  </span>
                </div>
                <h2 className="card-title">{detailExercise.name}</h2>
              </div>
              <button
                type="button"
                className="icon-btn"
                onClick={() => setDetailExercise(null)}
                aria-label="Fermer la fiche exercice"
              >
                <X size={18} />
              </button>
            </div>

            <div className="modal-body">
              <ExerciseIllustration exercise={detailExercise} animate />

              <div className="card-subtle strength-detail-specs">
                <div>
                  <span className="card-kicker">Prescription</span>
                  <div className="mono">
                    {detailExercise.setsDefault} × {detailExercise.repsDefault}
                  </div>
                </div>
                <div>
                  <span className="card-kicker">Tempo & Repos</span>
                  <div className="mono">
                    {detailExercise.tempo.label} · {detailExercise.restSec}s
                  </div>
                </div>
                <div>
                  <span className="card-kicker">Matériel</span>
                  <div>{detailExercise.equipment}</div>
                </div>
              </div>

              <div className="guided-cues-grid">
                <div className="card-compact guided-cue-card">
                  <h3 className="guided-cue-heading is-ok">
                    <CheckCircle2 size={16} />
                    Consignes clés
                  </h3>
                  <ul className="guided-cue-list">
                    {detailExercise.keyCues.map((cue, idx) => (
                      <li key={idx}>{cue}</li>
                    ))}
                  </ul>
                </div>

                <div className="card-compact guided-cue-card">
                  <h3 className="guided-cue-heading is-warn">
                    <AlertTriangle size={16} />
                    Erreurs à éviter
                  </h3>
                  <ul className="guided-cue-list">
                    {detailExercise.avoidMistakes.map((mistake, idx) => (
                      <li key={idx}>{mistake}</li>
                    ))}
                  </ul>
                </div>
              </div>

              <div className="notice-banner is-warn">
                <AlertTriangle size={16} style={{ flexShrink: 0, marginTop: 2 }} />
                <span>{detailExercise.safetyNote}</span>
              </div>
            </div>

            <div className="modal-footer">
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setDetailExercise(null)}
              >
                Fermer
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => launchSingleExercise(detailExercise)}
              >
                <Play size={15} />
                Lancer en mode guidé
              </button>
            </div>
          </div>
        </div>
      )}

      {/* GUIDED WORKOUT MODAL */}
      {guidedSession && (
        <GuidedWorkoutModal
          title={guidedSession.title}
          subtitle={guidedSession.subtitle}
          items={guidedSession.items}
          onClose={() => setGuidedSession(null)}
        />
      )}
    </section>
  );
}
