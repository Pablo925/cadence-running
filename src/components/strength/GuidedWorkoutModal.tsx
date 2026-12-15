import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Pause,
  Play,
  RotateCcw,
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
import { MUSCLE_GROUP_META, STRENGTH_EXERCISE_MAP } from '../../data/strengthLibrary';
import { ExerciseIllustration } from './ExerciseIllustration';

export interface GuidedWorkoutModalProps {
  title: string;
  subtitle?: string;
  items: StrengthRoutineItem[];
  onClose: () => void;
  onCompleted?: () => void;
}

type MetronomeStage = 'up' | 'hold' | 'down' | 'iso';

interface MetronomeState {
  running: boolean;
  stage: MetronomeStage;
  secondsLeft: number;
  repCount: number;
}

function getInitialMetronome(ex: StrengthExercise): MetronomeState {
  if (ex.tempo.up === 0 && ex.tempo.hold > 0) {
    return { running: false, stage: 'iso', secondsLeft: ex.tempo.hold, repCount: 0 };
  }
  return {
    running: false,
    stage: 'up',
    secondsLeft: Math.max(1, ex.tempo.up || 2),
    repCount: 0,
  };
}

function getStageLabel(stage: MetronomeStage, secondsLeft: number): string {
  switch (stage) {
    case 'up':
      return `MONTER ${secondsLeft}s`;
    case 'hold':
      return `TENIR ${secondsLeft}s`;
    case 'down':
      return `DESCENDRE ${secondsLeft}s`;
    case 'iso':
      return `MAINTIEN ${secondsLeft}s`;
  }
}

export function GuidedWorkoutModal({
  title,
  subtitle,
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
  const [manualPhase, setManualPhase] = useState<1 | 2>(1);
  const [metronome, setMetronome] = useState<MetronomeState>(() =>
    resolvedEntries[0]
      ? getInitialMetronome(resolvedEntries[0].exercise)
      : { running: false, stage: 'up', secondsLeft: 3, repCount: 0 }
  );

  const [restSecondsLeft, setRestSecondsLeft] = useState<number>(0);
  const [restTotalSeconds, setRestTotalSeconds] = useState<number>(45);
  const [showFinishStep, setShowFinishStep] = useState(false);

  const [painScore, setPainScore] = useState<number>(1);
  const [notes, setNotes] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [saveFeedback, setSaveFeedback] = useState<{ ok: boolean; message: string } | null>(null);
  const [elapsedMinutesStart] = useState(() => Date.now());

  const currentEntry = resolvedEntries[currentIndex];
  const currentEx = currentEntry?.exercise;
  const currentItem = currentEntry?.item;

  const selectExercise = (nextIdx: number) => {
    const clamped = Math.max(0, Math.min(resolvedEntries.length - 1, nextIdx));
    const targetEx = resolvedEntries[clamped]?.exercise;
    setShowFinishStep(false);
    setCurrentIndex(clamped);
    if (targetEx) {
      setMetronome(getInitialMetronome(targetEx));
    }
    setManualPhase(1);
    setRestSecondsLeft(0);
  };

  useEffect(() => {
    if (!metronome.running || !currentEx) return;

    const timer = window.setInterval(() => {
      setMetronome((prev) => {
        if (!prev.running) return prev;
        if (prev.secondsLeft > 1) {
          return { ...prev, secondsLeft: prev.secondsLeft - 1 };
        }

        if (prev.stage === 'iso') {
          return {
            running: false,
            stage: 'iso',
            secondsLeft: currentEx.tempo.hold,
            repCount: prev.repCount + 1,
          };
        }

        if (prev.stage === 'up') {
          if (currentEx.tempo.hold > 0) {
            return { ...prev, stage: 'hold', secondsLeft: currentEx.tempo.hold };
          }
          return {
            ...prev,
            stage: 'down',
            secondsLeft: Math.max(1, currentEx.tempo.down || 2),
          };
        }

        if (prev.stage === 'hold') {
          return {
            ...prev,
            stage: 'down',
            secondsLeft: Math.max(1, currentEx.tempo.down || 2),
          };
        }

        return {
          ...prev,
          stage: 'up',
          secondsLeft: Math.max(1, currentEx.tempo.up || 2),
          repCount: prev.repCount + 1,
        };
      });
    }, 1000);

    return () => window.clearInterval(timer);
  }, [metronome.running, currentEx]);

  const isResting = restSecondsLeft > 0;

  useEffect(() => {
    if (!isResting) return;
    const timer = window.setInterval(() => {
      setRestSecondsLeft((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [isResting]);

  if (!currentEx || !currentItem) {
    return (
      <div className="modal-backdrop" role="dialog" aria-modal="true">
        <div className="modal-panel">
          <div className="modal-header">
            <h2 className="card-title">Aucun exercice disponible</h2>
            <button type="button" className="icon-btn" onClick={onClose} aria-label="Fermer">
              <X size={18} />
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
  const illustrationPhase: 1 | 2 = metronome.running
    ? metronome.stage === 'down'
      ? 1
      : 2
    : manualPhase;

  const toggleSet = (setNum: number) => {
    setCompletedSets((prev) => {
      const existing = prev[currentIndex] ?? [];
      const exists = existing.includes(setNum);
      const next = exists
        ? existing.filter((s) => s !== setNum)
        : [...existing, setNum].sort((a, b) => a - b);
      return { ...prev, [currentIndex]: next };
    });
  };

  const startRestTimer = (seconds: number) => {
    setRestTotalSeconds(seconds);
    setRestSecondsLeft(seconds);
    setMetronome((prev) => ({ ...prev, running: false }));
  };

  const toggleMetronome = () => {
    setRestSecondsLeft(0);
    setMetronome((prev) => {
      if (prev.running) {
        return { ...prev, running: false };
      }
      if (prev.stage === 'iso' && prev.secondsLeft === 0) {
        return { ...prev, running: true, secondsLeft: currentEx.tempo.hold };
      }
      return { ...prev, running: true };
    });
  };

  const resetMetronome = () => {
    setMetronome(getInitialMetronome(currentEx));
  };

  const totalSetsCompleted = Object.values(completedSets).reduce(
    (sum, arr) => sum + arr.length,
    0
  );
  const totalSetsPlanned = resolvedEntries.reduce((sum, entry) => sum + entry.item.sets, 0);

  const handleSaveWorkout = async () => {
    setIsSaving(true);
    setSaveFeedback(null);

    const uniqueMuscleGroups: StrengthMuscleGroup[] = Array.from(
      new Set(
        resolvedEntries.flatMap((entry) => [
          entry.exercise.muscleGroup,
          ...entry.exercise.secondaryMuscles,
        ])
      )
    );

    const durationMin = Math.max(
      8,
      Math.round((Date.now() - elapsedMinutesStart) / 60000) || resolvedEntries.length * 4
    );

    try {
      const result = await logStrengthCompletion({
        date: toLocalDateIso(new Date()),
        routineName: title,
        durationMin,
        exerciseIds: resolvedEntries.map((entry) => entry.exercise.id),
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

  const groupMeta = MUSCLE_GROUP_META[currentEx.muscleGroup];

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label={title}>
      <div className="modal-panel guided-modal-panel">
        <div className="modal-header">
          <div className="guided-header-text">
            <div className="guided-kicker-row">
              <span className="badge badge-strength">{title}</span>
              <span className="mono guided-step-counter">
                {showFinishStep
                  ? 'Bilan'
                  : `Exercice ${currentIndex + 1} / ${resolvedEntries.length}`}
              </span>
            </div>
            <h2 className="card-title">{showFinishStep ? 'Clôturer la séance' : currentEx.name}</h2>
            {subtitle && !showFinishStep && (
              <p className="guided-subtitle">{groupMeta.label} · {currentEx.targetAreaLabel}</p>
            )}
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Fermer le mode guidé">
            <X size={18} />
          </button>
        </div>

        {/* Step Navigation Strip */}
        <div className="guided-step-strip" aria-label="Progression des exercices">
          {resolvedEntries.map((entry, idx) => {
            const doneCount = (completedSets[idx] ?? []).length;
            const allDone = doneCount >= entry.item.sets;
            const isActive = !showFinishStep && idx === currentIndex;
            return (
              <button
                key={`${entry.exercise.id}-${idx}`}
                type="button"
                className={`guided-step-pill ${isActive ? 'is-active' : ''} ${allDone ? 'is-done' : ''}`}
                onClick={() => selectExercise(idx)}
              >
                <span className="mono">{idx + 1}</span>
                <span className="guided-step-pill-name">{entry.exercise.shortName}</span>
                {allDone && <Check size={13} />}
              </button>
            );
          })}
        </div>

        <div className="modal-body">
          {!showFinishStep ? (
            <>
              {/* Illustration + Metronome Panel */}
              <div className="guided-visual-card">
                <ExerciseIllustration
                  exercise={currentEx}
                  phase={illustrationPhase}
                  animate={metronome.running}
                  externalControlled
                  tempoStage={metronome.running ? metronome.stage : undefined}
                  onSelectPhase={(nextPhase) => {
                    if (!metronome.running) {
                      setManualPhase(nextPhase);
                    }
                  }}
                />

                <div className="guided-controls-bar">
                  <div className="guided-metronome-box">
                    <button
                      type="button"
                      className={`btn btn-sm ${metronome.running ? 'btn-secondary' : 'btn-primary'}`}
                      onClick={toggleMetronome}
                    >
                      {metronome.running ? <Pause size={15} /> : <Play size={15} />}
                      {metronome.running ? 'Pause' : 'Lancer tempo'}
                    </button>
                    <button
                      type="button"
                      className="icon-btn"
                      onClick={resetMetronome}
                      aria-label="Réinitialiser le métronome"
                      title="Réinitialiser"
                    >
                      <RotateCcw size={15} />
                    </button>

                    <div
                      className={`guided-tempo-readout ${metronome.running ? 'is-running' : ''}`}
                      aria-live="polite"
                    >
                      <span className="mono guided-tempo-stage">
                        {getStageLabel(metronome.stage, metronome.secondsLeft)}
                      </span>
                      <span className="guided-tempo-reps mono">
                        {metronome.repCount} {currentEx.tempo.up === 0 ? 'bloc' : 'rép.'}
                      </span>
                    </div>
                  </div>

                  {!metronome.running && (
                    <div className="segmented" aria-label="Position manuelle">
                      <button
                        type="button"
                        className={`segmented-btn ${manualPhase === 1 ? 'is-active' : ''}`}
                        onClick={() => setManualPhase(1)}
                      >
                        Départ
                      </button>
                      <button
                        type="button"
                        className={`segmented-btn ${manualPhase === 2 ? 'is-active' : ''}`}
                        onClick={() => setManualPhase(2)}
                      >
                        Effort
                      </button>
                    </div>
                  )}
                </div>
              </div>

              {/* Prescription + Sets + Rest Timer */}
              <div className="guided-prescription-grid">
                <div className="card-subtle guided-sets-box">
                  <div className="guided-box-header">
                    <div>
                      <span className="card-kicker">Séries & Charge</span>
                      <div className="guided-prescription-main mono">
                        {currentItem.sets} × {currentItem.reps}
                      </div>
                      <div className="guided-prescription-sub">
                        {currentItem.load ?? currentEx.equipment} · {currentItem.tempoLabel ?? currentEx.tempo.label}
                      </div>
                    </div>
                    <span className="badge">
                      {activeSetList.length}/{currentItem.sets} faites
                    </span>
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
                        >
                          {checked ? <Check size={15} /> : null}
                          <span>Série {setNum}/{currentItem.sets}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="card-subtle guided-rest-box">
                  <div className="guided-box-header">
                    <div>
                      <span className="card-kicker">Récupération entre séries</span>
                      <div className="guided-rest-display mono">
                        {restSecondsLeft > 0 ? `${restSecondsLeft}s` : `Prêt (${currentEx.restSec}s)`}
                      </div>
                    </div>
                    <Timer size={18} className="guided-rest-icon" />
                  </div>

                  {restSecondsLeft > 0 ? (
                    <div className="guided-rest-active">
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
                  ) : (
                    <div className="guided-rest-actions">
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => startRestTimer(currentEx.restSec)}
                      >
                        <Timer size={14} />
                        Repos {currentEx.restSec}s
                      </button>
                      {currentEx.restSec !== 45 && (
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={() => startRestTimer(45)}
                        >
                          Repos 45s
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>

              {/* Cues & Mistakes */}
              <div className="guided-cues-grid">
                <div className="card-compact guided-cue-card">
                  <h3 className="guided-cue-heading is-ok">
                    <CheckCircle2 size={16} />
                    Consignes clés
                  </h3>
                  <ul className="guided-cue-list">
                    {currentEx.keyCues.map((cue, idx) => (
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
                    {currentEx.avoidMistakes.map((mistake, idx) => (
                      <li key={idx}>{mistake}</li>
                    ))}
                  </ul>
                </div>
              </div>

              <div className="notice-banner is-warn">
                <AlertTriangle size={16} style={{ flexShrink: 0, marginTop: 2 }} />
                <span>{currentEx.safetyNote}</span>
              </div>
            </>
          ) : (
            /* Finalize & Sync Step */
            <div className="guided-finish-panel">
              <div className="card-subtle">
                <span className="card-kicker">Récapitulatif</span>
                <p className="guided-finish-summary">
                  <strong className="mono">{totalSetsCompleted}/{totalSetsPlanned}</strong> séries
                  cochées sur <strong className="mono">{resolvedEntries.length}</strong> exercices.
                </p>
              </div>

              <div className="field-group">
                <label className="field-label">
                  Gêne ressentie pendant la séance (Achille / Genou / TFL) :{' '}
                  <strong className="mono">{painScore}/10</strong>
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
                    >
                      {n}
                    </button>
                  ))}
                </div>
                {painScore > 3 && (
                  <div className="notice-banner is-warn" style={{ marginTop: 8 }}>
                    <AlertTriangle size={16} style={{ flexShrink: 0, marginTop: 2 }} />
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
                  Notes de séance (optionnel)
                </label>
                <textarea
                  id="strength-session-notes"
                  className="textarea"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Ex : sac à dos 7 kg, bonne tolérance sur le step 10 cm, élastique moyen..."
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

              <div className="guided-footer-right">
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={() => setShowFinishStep(true)}
                >
                  Clôturer
                </button>
                {currentIndex < resolvedEntries.length - 1 ? (
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => selectExercise(currentIndex + 1)}
                  >
                    Exercice suivant
                    <ChevronRight size={16} />
                  </button>
                ) : (
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => setShowFinishStep(true)}
                  >
                    Terminer la séance
                    <Check size={16} />
                  </button>
                )}
              </div>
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
                Revenir aux exercices
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={handleSaveWorkout}
                disabled={isSaving}
              >
                <CheckCircle2 size={16} />
                {isSaving ? 'Synchronisation...' : 'Valider la séance & synchroniser'}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
