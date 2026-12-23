import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Minus,
  Play,
  Plus,
  Timer,
  X,
} from 'lucide-react';
import type {
  StrengthExercise,
  StrengthMuscleGroup,
  StrengthRoutineItem,
} from '../../types/training';
import { useTraining } from '../../context/TrainingContext';
import { toLocalDateIso } from '../../utils/formatters';
import { useModalBackClose } from '../../utils/useModalBackClose';
import { STRENGTH_EXERCISE_MAP } from '../../data/strengthLibrary';
import { ExerciseIllustration } from './ExerciseIllustration';

export interface GuidedWorkoutModalProps {
  title: string;
  subtitle?: string;
  items: StrengthRoutineItem[];
  onClose: () => void;
  onCompleted?: () => void;
}

function getDefaultDurationMin(startMs: number, exerciseCount: number): number {
  const elapsedMin = Math.round((Date.now() - startMs) / 60000);
  if (elapsedMin >= 5) {
    return Math.max(5, Math.min(120, elapsedMin));
  }
  return Math.max(10, Math.min(120, Math.round((exerciseCount * 4) / 5) * 5));
}

function formatRestClock(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  if (mins <= 0) return `${secs}s`;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

export function GuidedWorkoutModal({
  title,
  items,
  onClose,
  onCompleted,
}: GuidedWorkoutModalProps) {
  const { logStrengthCompletion } = useTraining();

  const resolvedEntries = useMemo(
    () =>
      items
        .map((item) => ({
          item,
          exercise: STRENGTH_EXERCISE_MAP[item.exerciseId],
        }))
        .filter((entry): entry is { item: StrengthRoutineItem; exercise: StrengthExercise } =>
          Boolean(entry.exercise)
        ),
    [items]
  );

  const [currentIndex, setCurrentIndex] = useState(0);
  const [completedSets, setCompletedSets] = useState<Record<number, number[]>>({});
  const [restSecondsLeft, setRestSecondsLeft] = useState<number>(0);
  const [restTotalSeconds, setRestTotalSeconds] = useState<number>(60);
  const [showFinishStep, setShowFinishStep] = useState(false);
  const [autoPreselectedAll, setAutoPreselectedAll] = useState(false);
  const [confirmClose, setConfirmClose] = useState(false);

  const [elapsedMinutesStart] = useState(() => Date.now());
  const [durationMin, setDurationMin] = useState<number>(() =>
    getDefaultDurationMin(Date.now(), Math.max(1, items.length))
  );
  const durationEditedRef = useRef(false);

  const [painScore, setPainScore] = useState<number>(0);
  const [notes, setNotes] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [saveFeedback, setSaveFeedback] = useState<{ ok: boolean; message: string } | null>(null);

  const modalBodyRef = useRef<HTMLDivElement | null>(null);
  const activePillRef = useRef<HTMLButtonElement | null>(null);

  const currentEntry = resolvedEntries[currentIndex];
  const currentEx = currentEntry?.exercise;
  const currentItem = currentEntry?.item;

  const totalSetsCompleted = Object.values(completedSets).reduce(
    (sum, arr) => sum + arr.length,
    0
  );
  const totalSetsPlanned = resolvedEntries.reduce((sum, entry) => sum + entry.item.sets, 0);
  const doneExercisesCount = resolvedEntries.filter(
    (_, idx) => (completedSets[idx]?.length ?? 0) > 0
  ).length;

  // Screen Wake Lock while guided workout is open
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('wakeLock' in navigator)) {
      return;
    }
    let sentinel: WakeLockSentinel | null = null;
    let released = false;

    const acquire = async () => {
      if (released || document.visibilityState !== 'visible') return;
      try {
        sentinel = await navigator.wakeLock.request('screen');
      } catch {
        // Silently degrade if Wake Lock is blocked or unsupported
      }
    };

    void acquire();
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        void acquire();
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      released = true;
      document.removeEventListener('visibilitychange', handleVisibility);
      if (sentinel) {
        void sentinel.release().catch(() => {});
      }
    };
  }, []);

  // Scroll modal body to top and keep active step pill centered
  useEffect(() => {
    modalBodyRef.current?.scrollTo({ top: 0 });
    activePillRef.current?.scrollIntoView({
      behavior: 'smooth',
      inline: 'center',
      block: 'nearest',
    });
  }, [currentIndex, showFinishStep]);

  const requestClose = useCallback((): boolean => {
    if (totalSetsCompleted > 0 && !autoPreselectedAll && !saveFeedback?.ok) {
      setConfirmClose(true);
      return false;
    }
    onClose();
    return true;
  }, [autoPreselectedAll, onClose, saveFeedback?.ok, totalSetsCompleted]);

  useModalBackClose(true, requestClose);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        requestClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [requestClose]);

  const isResting = restSecondsLeft > 0;

  useEffect(() => {
    if (!isResting) return;
    const timer = window.setInterval(() => {
      setRestSecondsLeft((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [isResting]);

  const selectExercise = (nextIdx: number) => {
    const clamped = Math.max(0, Math.min(resolvedEntries.length - 1, nextIdx));
    setShowFinishStep(false);
    setConfirmClose(false);
    setCurrentIndex(clamped);
    setRestSecondsLeft(0);
  };

  const openFinishStep = () => {
    setRestSecondsLeft(0);
    setConfirmClose(false);
    if (!durationEditedRef.current) {
      setDurationMin(getDefaultDurationMin(elapsedMinutesStart, resolvedEntries.length));
    }
    if (totalSetsCompleted === 0) {
      const prefilled: Record<number, number[]> = {};
      resolvedEntries.forEach((entry, idx) => {
        prefilled[idx] = Array.from({ length: entry.item.sets }, (_, i) => i + 1);
      });
      setCompletedSets(prefilled);
      setAutoPreselectedAll(true);
    } else {
      setAutoPreselectedAll(false);
    }
    setShowFinishStep(true);
  };

  if (!currentEx || !currentItem) {
    return (
      <div className="modal-backdrop" role="dialog" aria-modal="true">
        <div className="modal-panel">
          <div className="modal-header">
            <h2 className="card-title">Aucun exercice disponible</h2>
            <button type="button" className="modal-close-btn" onClick={onClose} aria-label="Fermer">
              <X size={17} />
            </button>
          </div>
          <div className="modal-body">
            <p>Cette séance ne contient pas d’exercice reconnu dans la bibliothèque.</p>
          </div>
        </div>
      </div>
    );
  }

  const activeSetList = completedSets[currentIndex] ?? [];
  const allCurrentDone = activeSetList.length >= currentItem.sets;

  const progressPct = showFinishStep
    ? 100
    : totalSetsCompleted > 0 && totalSetsPlanned > 0
      ? Math.min(100, (totalSetsCompleted / totalSetsPlanned) * 100)
      : Math.min(100, ((currentIndex + 1) / Math.max(1, resolvedEntries.length)) * 100);

  const toggleSet = (setNum: number) => {
    setAutoPreselectedAll(false);
    setConfirmClose(false);
    setCompletedSets((prev) => {
      const existing = prev[currentIndex] ?? [];
      const exists = existing.includes(setNum);
      const next = exists
        ? existing.filter((s) => s !== setNum)
        : [...existing, setNum].sort((a, b) => a - b);
      return { ...prev, [currentIndex]: next };
    });
  };

  const toggleAllSetsForExercise = (idx: number) => {
    const entry = resolvedEntries[idx];
    if (!entry) return;
    setAutoPreselectedAll(false);
    setConfirmClose(false);
    setCompletedSets((prev) => {
      const existing = prev[idx] ?? [];
      const isComplete = existing.length >= entry.item.sets;
      return {
        ...prev,
        [idx]: isComplete
          ? []
          : Array.from({ length: entry.item.sets }, (_, i) => i + 1),
      };
    });
  };

  const toggleExerciseOnSummary = (idx: number) => {
    const entry = resolvedEntries[idx];
    if (!entry) return;
    setAutoPreselectedAll(false);
    setConfirmClose(false);
    setCompletedSets((prev) => {
      const hasAny = (prev[idx]?.length ?? 0) > 0;
      return {
        ...prev,
        [idx]: hasAny
          ? []
          : Array.from({ length: entry.item.sets }, (_, i) => i + 1),
      };
    });
  };

  const startRestTimer = (seconds: number) => {
    setRestTotalSeconds(seconds);
    setRestSecondsLeft(seconds);
  };

  const adjustDuration = (delta: number) => {
    durationEditedRef.current = true;
    setDurationMin((prev) => Math.max(5, Math.min(120, prev + delta)));
  };

  const handleSaveWorkout = async () => {
    const doneEntries = resolvedEntries.filter(
      (_, idx) => (completedSets[idx]?.length ?? 0) > 0
    );
    if (doneEntries.length === 0) return;

    setIsSaving(true);
    setSaveFeedback(null);

    const uniqueMuscleGroups: StrengthMuscleGroup[] = Array.from(
      new Set(
        doneEntries.flatMap((entry) => [
          entry.exercise.muscleGroup,
          ...entry.exercise.secondaryMuscles,
        ])
      )
    );

    try {
      const result = await logStrengthCompletion({
        date: toLocalDateIso(new Date()),
        routineName: title,
        durationMin,
        exerciseIds: doneEntries.map((entry) => entry.exercise.id),
        muscleGroups: uniqueMuscleGroups,
        painScore,
        notes: notes.trim() || undefined,
      });

      if (result.ok) {
        setSaveFeedback({
          ok: true,
          message: result.synced
            ? 'Séance enregistrée et synchronisée avec Intervals.icu.'
            : 'Séance enregistrée localement (mode aperçu / hors-ligne).',
        });
        window.setTimeout(() => {
          onCompleted?.();
          onClose();
        }, 900);
      } else {
        setSaveFeedback({
          ok: false,
          message: result.error ?? 'Impossible d’enregistrer la séance.',
        });
      }
    } catch (err) {
      setSaveFeedback({
        ok: false,
        message: err instanceof Error ? err.message : 'Erreur inattendue lors de l’enregistrement.',
      });
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label={title}>
      <div className="modal-panel guided-modal-panel">
        <div className="modal-header guided-header">
          <div className="guided-header-text">
            <div className="modal-kicker-row">
              <span className="modal-kicker-label is-strength">
                <span className="type-dot type-dot-strength" aria-hidden="true" />
                {title}
              </span>
              <span className="overview-status-chip tabular">
                {showFinishStep
                  ? 'Bilan'
                  : `${currentIndex + 1}/${resolvedEntries.length}`}
              </span>
            </div>
            <h2 className="card-title guided-title">
              {showFinishStep ? 'Clôturer la séance' : currentEx.name}
            </h2>
            {!showFinishStep && (
              <p className="guided-subtitle">{currentEx.targetAreaLabel}</p>
            )}
          </div>
          <button
            type="button"
            className="modal-close-btn"
            onClick={requestClose}
            aria-label="Fermer le mode guidé"
          >
            <X size={17} />
          </button>
        </div>

        {confirmClose && (
          <div className="guided-confirm-banner" role="alertdialog" aria-label="Confirmation de fermeture">
            <div className="guided-confirm-msg">
              <AlertTriangle size={16} aria-hidden="true" />
              <span>
                Quitter sans enregistrer ? {totalSetsCompleted} série{totalSetsCompleted > 1 ? 's' : ''} perdue{totalSetsCompleted > 1 ? 's' : ''}.
              </span>
            </div>
            <div className="guided-confirm-actions">
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setConfirmClose(false)}
              >
                Continuer
              </button>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                style={{ background: 'var(--status-alert)' }}
                onClick={onClose}
              >
                Quitter
              </button>
            </div>
          </div>
        )}

        {/* Step Navigation Strip */}
        <div className="guided-step-strip" aria-label="Progression des exercices">
          {resolvedEntries.map((entry, idx) => {
            const doneCount = (completedSets[idx] ?? []).length;
            const allDone = doneCount >= entry.item.sets;
            const isPartial = doneCount > 0 && !allDone;
            const isActive = !showFinishStep && idx === currentIndex;
            return (
              <button
                key={`${entry.exercise.id}-${idx}`}
                ref={isActive ? activePillRef : undefined}
                type="button"
                className={`guided-step-pill ${isActive ? 'is-active' : ''} ${allDone ? 'is-done' : ''}`}
                onClick={() => selectExercise(idx)}
                aria-current={isActive ? 'step' : undefined}
              >
                <span className="mono guided-step-pill-num">{idx + 1}</span>
                <span className="guided-step-pill-name">{entry.exercise.shortName}</span>
                {allDone && <Check size={13} aria-hidden="true" />}
                {isPartial && (
                  <span className="mono guided-step-pill-partial">
                    {doneCount}/{entry.item.sets}
                  </span>
                )}
              </button>
            );
          })}
          <button
            ref={showFinishStep ? activePillRef : undefined}
            type="button"
            className={`guided-step-pill is-finish ${showFinishStep ? 'is-active' : ''}`}
            onClick={openFinishStep}
            aria-current={showFinishStep ? 'step' : undefined}
          >
            <CheckCircle2 size={13} aria-hidden="true" />
            <span>Bilan</span>
          </button>
        </div>

        {/* Hairline Progress Bar */}
        <div className="guided-progress-track" aria-hidden="true">
          <div className="guided-progress-fill" style={{ width: `${progressPct}%` }} />
        </div>

        <div className="modal-body" ref={modalBodyRef}>
          {!showFinishStep ? (
            <>
              <ExerciseIllustration exercise={currentEx} />

              {/* Prescription & Sets */}
              <div className="modal-section guided-sets-box">
                <div className="guided-box-header">
                  <div className="guided-prescription-info">
                    <span className="card-kicker">Séries &amp; charge</span>
                    <div className="guided-prescription-main tabular">
                      {currentItem.sets} × {currentItem.reps}
                    </div>
                    <div className="guided-prescription-sub">
                      {currentItem.load ?? currentEx.equipment} · {currentItem.tempoLabel ?? currentEx.tempo.label}
                    </div>
                  </div>
                  <button
                    type="button"
                    className={`guided-toggle-all-btn ${allCurrentDone ? 'is-done' : ''}`}
                    onClick={() => toggleAllSetsForExercise(currentIndex)}
                    aria-pressed={allCurrentDone}
                  >
                    <Check size={14} aria-hidden="true" />
                    <span>{allCurrentDone ? 'Fait' : 'Tout cocher'}</span>
                  </button>
                </div>

                <div className="guided-set-pills">
                  {Array.from({ length: currentItem.sets }, (_, i) => i + 1).map((setNum) => {
                    const checked = activeSetList.includes(setNum);
                    return (
                      <button
                        key={setNum}
                        type="button"
                        className={`guided-set-pill ${checked ? 'is-checked' : ''}`}
                        onClick={() => toggleSet(setNum)}
                        aria-pressed={checked}
                      >
                        {checked && <Check size={15} aria-hidden="true" />}
                        <span>Série {setNum}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Compact Optional Rest Timer Strip */}
              <div className={`guided-rest-strip ${isResting ? 'is-active' : ''}`}>
                {isResting ? (
                  <>
                    <div className="guided-rest-strip-top">
                      <span className="guided-rest-live">
                        <Timer size={14} aria-hidden="true" />
                        <span className="mono">{formatRestClock(restSecondsLeft)}</span>
                      </span>
                      <div className="guided-rest-actions">
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => {
                            setRestSecondsLeft((s) => s + 15);
                            setRestTotalSeconds((t) => Math.max(t, restSecondsLeft + 15));
                          }}
                        >
                          +15s
                        </button>
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={() => setRestSecondsLeft(0)}
                        >
                          Passer
                        </button>
                      </div>
                    </div>
                    <div className="guided-rest-progress-track">
                      <div
                        className="guided-rest-progress-fill"
                        style={{
                          width: `${Math.max(
                            0,
                            Math.min(100, (restSecondsLeft / Math.max(1, restTotalSeconds)) * 100)
                          )}%`,
                        }}
                      />
                    </div>
                  </>
                ) : (
                  <div className="guided-rest-strip-idle">
                    <span className="guided-rest-label">
                      <Timer size={14} aria-hidden="true" />
                      <span>
                        Repos conseillé · <strong className="mono">{currentEx.restSec}s</strong>
                      </span>
                    </span>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => startRestTimer(currentEx.restSec)}
                    >
                      <Play size={13} aria-hidden="true" />
                      {currentEx.restSec}s
                    </button>
                  </div>
                )}
              </div>

              {/* Key Cues (visible) */}
              <div className="modal-section guided-cue-card">
                <h3 className="guided-cue-heading is-ok">
                  <CheckCircle2 size={16} aria-hidden="true" />
                  Consignes clés
                </h3>
                <ul className="guided-cue-list">
                  {currentEx.keyCues.map((cue, idx) => (
                    <li key={idx}>{cue}</li>
                  ))}
                </ul>
              </div>

              {/* Avoid Mistakes (collapsible per exercise) */}
              <details className="guided-collapsible" key={currentEx.id}>
                <summary className="guided-collapsible-summary">
                  <span className="guided-collapsible-title">
                    <AlertTriangle size={15} aria-hidden="true" />
                    Erreurs à éviter ({currentEx.avoidMistakes.length})
                  </span>
                  <ChevronDown size={16} className="guided-collapsible-chevron" aria-hidden="true" />
                </summary>
                <div className="guided-collapsible-body">
                  <ul className="guided-cue-list">
                    {currentEx.avoidMistakes.map((mistake, idx) => (
                      <li key={idx}>{mistake}</li>
                    ))}
                  </ul>
                </div>
              </details>

              <div className="notice-banner is-warn">
                <AlertTriangle size={16} style={{ flexShrink: 0, marginTop: 2 }} aria-hidden="true" />
                <span>{currentEx.safetyNote}</span>
              </div>
            </>
          ) : (
            /* Finalize & Sync Step */
            <div className="guided-finish-panel">
              <div className="modal-section">
                <div className="guided-finish-head">
                  <span className="card-kicker">Récapitulatif</span>
                  <span className="guided-finish-summary tabular">
                    <strong>{totalSetsCompleted}/{totalSetsPlanned}</strong> séries ·{' '}
                    <strong>{doneExercisesCount}/{resolvedEntries.length}</strong> exos
                  </span>
                </div>
                {autoPreselectedAll && (
                  <p className="guided-finish-hint">
                    Tous les exercices pré-validés — décoche si besoin.
                  </p>
                )}
                <div className="guided-finish-list" role="group" aria-label="Exercices réalisés">
                  {resolvedEntries.map((entry, idx) => {
                    const doneCount = (completedSets[idx] ?? []).length;
                    const isDone = doneCount > 0;
                    return (
                      <button
                        key={`${entry.exercise.id}-summary-${idx}`}
                        type="button"
                        className={`guided-finish-ex-btn ${isDone ? 'is-done' : ''}`}
                        onClick={() => toggleExerciseOnSummary(idx)}
                        aria-pressed={isDone}
                      >
                        <span className="guided-finish-ex-left">
                          <span className={`guided-finish-check ${isDone ? 'is-checked' : ''}`} aria-hidden="true">
                            {isDone && <Check size={12} />}
                          </span>
                          <span className="guided-finish-ex-name">{entry.exercise.shortName}</span>
                        </span>
                        <span className="mono guided-finish-ex-count">
                          {doneCount}/{entry.item.sets}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="modal-section guided-duration-row">
                <span className="field-label">Durée de la séance</span>
                <div className="guided-duration-stepper">
                  <button
                    type="button"
                    className="icon-btn guided-stepper-btn"
                    onClick={() => adjustDuration(-5)}
                    disabled={durationMin <= 5}
                    aria-label="Retirer 5 minutes"
                  >
                    <Minus size={15} aria-hidden="true" />
                  </button>
                  <span className="guided-duration-val tabular">{durationMin} min</span>
                  <button
                    type="button"
                    className="icon-btn guided-stepper-btn"
                    onClick={() => adjustDuration(5)}
                    disabled={durationMin >= 120}
                    aria-label="Ajouter 5 minutes"
                  >
                    <Plus size={15} aria-hidden="true" />
                  </button>
                </div>
              </div>

              <div className="field-group">
                <label className="field-label">
                  Gêne tendon / genou (0–10) : <strong className="mono">{painScore}/10</strong>
                </label>
                <div className="guided-pain-scale" role="radiogroup" aria-label="Gêne ressentie de 0 à 10">
                  {Array.from({ length: 11 }, (_, n) => (
                    <button
                      key={n}
                      type="button"
                      className={`guided-pain-btn ${painScore === n ? 'is-selected' : ''} ${
                        n <= 3 ? 'is-safe' : n <= 5 ? 'is-caution' : 'is-high'
                      }`}
                      onClick={() => setPainScore(n)}
                      aria-checked={painScore === n}
                      role="radio"
                    >
                      {n}
                    </button>
                  ))}
                </div>
                {painScore > 3 && (
                  <div className="notice-banner is-warn" style={{ marginTop: 8 }}>
                    <AlertTriangle size={16} style={{ flexShrink: 0, marginTop: 2 }} aria-hidden="true" />
                    <span>
                      <strong>Règle HSR (&gt; 3/10) :</strong> gêne légèrement au-dessus du seuil
                      optimal. Réduis le lest ou l’amplitude à la prochaine séance et vérifie la
                      raideur demain matin.
                    </span>
                  </div>
                )}
              </div>

              <div className="field-group">
                <label className="field-label" htmlFor="strength-session-notes">
                  Notes
                </label>
                <textarea
                  id="strength-session-notes"
                  className="textarea"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Charge, sensations…"
                />
              </div>

              {saveFeedback && (
                <div className={`notice-banner ${saveFeedback.ok ? 'is-ok' : 'is-alert'}`}>
                  <span>{saveFeedback.message}</span>
                </div>
              )}
            </div>
          )}
        </div>

        <div className="modal-footer guided-footer">
          {!showFinishStep ? (
            <>
              <button
                type="button"
                className="btn btn-secondary"
                disabled={currentIndex === 0}
                onClick={() => selectExercise(currentIndex - 1)}
              >
                <ChevronLeft size={16} />
                Précédent
              </button>

              {currentIndex < resolvedEntries.length - 1 ? (
                <button
                  type="button"
                  className="btn btn-strength"
                  onClick={() => selectExercise(currentIndex + 1)}
                >
                  Suivant
                  <ChevronRight size={16} />
                </button>
              ) : (
                <button
                  type="button"
                  className="btn btn-strength"
                  onClick={openFinishStep}
                >
                  Terminer
                  <Check size={16} />
                </button>
              )}
            </>
          ) : (
            <>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setShowFinishStep(false)}
                disabled={isSaving}
              >
                <ChevronLeft size={16} />
                Retour
              </button>
              <button
                type="button"
                className="btn btn-strength"
                onClick={handleSaveWorkout}
                disabled={isSaving || doneExercisesCount === 0}
              >
                <CheckCircle2 size={16} />
                {isSaving ? 'Envoi…' : 'Valider'}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
