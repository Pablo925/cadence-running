import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
  Vibrate,
  Volume2,
  VolumeX,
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

const LS_AUTO_REST = 'cadence_guided_auto_rest';
const LS_HAPTICS = 'cadence_guided_haptics';
const LS_SOUND = 'cadence_guided_sound';

function readBoolPref(key: string, fallback: boolean): boolean {
  try {
    const raw = window.localStorage.getItem(key);
    if (raw === 'true') return true;
    if (raw === 'false') return false;
  } catch {
    // Ignore storage errors
  }
  return fallback;
}

function writeBoolPref(key: string, value: boolean): void {
  try {
    window.localStorage.setItem(key, value ? 'true' : 'false');
  } catch {
    // Ignore storage errors
  }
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
  const [autoRest, setAutoRest] = useState<boolean>(() => readBoolPref(LS_AUTO_REST, true));
  const [hapticsEnabled, setHapticsEnabled] = useState<boolean>(() =>
    readBoolPref(LS_HAPTICS, true)
  );
  const [soundEnabled, setSoundEnabled] = useState<boolean>(() => readBoolPref(LS_SOUND, false));
  const [showFinishStep, setShowFinishStep] = useState(false);
  const [confirmClose, setConfirmClose] = useState(false);

  const [painScore, setPainScore] = useState<number>(0);
  const [notes, setNotes] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [saveFeedback, setSaveFeedback] = useState<{ ok: boolean; message: string } | null>(null);
  const [elapsedMinutesStart] = useState(() => Date.now());

  const audioCtxRef = useRef<AudioContext | null>(null);
  const prevStageRef = useRef<MetronomeStage>(metronome.stage);
  const prevRepCountRef = useRef<number>(metronome.repCount);
  const prevRestRef = useRef<number>(restSecondsLeft);

  const currentEntry = resolvedEntries[currentIndex];
  const currentEx = currentEntry?.exercise;
  const currentItem = currentEntry?.item;

  const totalSetsCompleted = Object.values(completedSets).reduce(
    (sum, arr) => sum + arr.length,
    0
  );
  const totalSetsPlanned = resolvedEntries.reduce((sum, entry) => sum + entry.item.sets, 0);

  const ensureAudioContext = useCallback(() => {
    try {
      const AudioCtor =
        window.AudioContext ??
        (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtor) return null;
      if (!audioCtxRef.current) {
        audioCtxRef.current = new AudioCtor();
      }
      if (audioCtxRef.current.state === 'suspended') {
        void audioCtxRef.current.resume();
      }
      return audioCtxRef.current;
    } catch {
      return null;
    }
  }, []);

  const playCue = useCallback(
    (kind: 'stage' | 'rest_done') => {
      if (hapticsEnabled && typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        try {
          navigator.vibrate(kind === 'rest_done' ? [120, 60, 120] : 35);
        } catch {
          // Ignore vibrate errors
        }
      }
      if (soundEnabled) {
        const ctx = audioCtxRef.current;
        if (ctx && ctx.state === 'running') {
          try {
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();
            osc.type = 'sine';
            osc.frequency.value = kind === 'rest_done' ? 880 : 520;
            gain.gain.setValueAtTime(0.06, ctx.currentTime);
            gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + (kind === 'rest_done' ? 0.22 : 0.09));
            osc.connect(gain);
            gain.connect(ctx.destination);
            osc.start();
            osc.stop(ctx.currentTime + (kind === 'rest_done' ? 0.24 : 0.1));
          } catch {
            // Ignore audio errors
          }
        }
      }
    },
    [hapticsEnabled, soundEnabled]
  );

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

  const requestClose = useCallback((): boolean => {
    if (totalSetsCompleted > 0 && !saveFeedback?.ok) {
      setConfirmClose(true);
      return false;
    }
    onClose();
    return true;
  }, [onClose, saveFeedback?.ok, totalSetsCompleted]);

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

  const selectExercise = (nextIdx: number) => {
    const clamped = Math.max(0, Math.min(resolvedEntries.length - 1, nextIdx));
    const targetEx = resolvedEntries[clamped]?.exercise;
    setShowFinishStep(false);
    setConfirmClose(false);
    setCurrentIndex(clamped);
    if (targetEx) {
      const nextMetro = getInitialMetronome(targetEx);
      setMetronome(nextMetro);
      prevStageRef.current = nextMetro.stage;
      prevRepCountRef.current = nextMetro.repCount;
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

  // Trigger sensory cue on tempo stage transition or iso completion
  useEffect(() => {
    const stageChanged = prevStageRef.current !== metronome.stage;
    const repCompleted = metronome.repCount > prevRepCountRef.current;
    if ((metronome.running && stageChanged) || (metronome.stage === 'iso' && repCompleted)) {
      playCue(metronome.stage === 'iso' && repCompleted ? 'rest_done' : 'stage');
    }
    prevStageRef.current = metronome.stage;
    prevRepCountRef.current = metronome.repCount;
  }, [metronome.repCount, metronome.running, metronome.stage, playCue]);

  const isResting = restSecondsLeft > 0;

  useEffect(() => {
    if (!isResting) return;
    const timer = window.setInterval(() => {
      setRestSecondsLeft((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [isResting]);

  // Trigger double vibration/beep when rest countdown hits 0
  useEffect(() => {
    if (prevRestRef.current === 1 && restSecondsLeft === 0) {
      playCue('rest_done');
    }
    prevRestRef.current = restSecondsLeft;
  }, [playCue, restSecondsLeft]);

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
    const existing = completedSets[currentIndex] ?? [];
    const exists = existing.includes(setNum);
    const next = exists
      ? existing.filter((s) => s !== setNum)
      : [...existing, setNum].sort((a, b) => a - b);

    setCompletedSets((prev) => ({ ...prev, [currentIndex]: next }));
    setConfirmClose(false);

    if (!exists && autoRest) {
      const nextTotalCompleted = totalSetsCompleted + 1;
      const isLastExerciseAllDone =
        currentIndex === resolvedEntries.length - 1 && nextTotalCompleted >= totalSetsPlanned;
      if (!isLastExerciseAllDone) {
        if (soundEnabled) {
          ensureAudioContext();
        }
        setRestTotalSeconds(currentEx.restSec);
        setRestSecondsLeft(currentEx.restSec);
        setMetronome((prev) => ({ ...prev, running: false }));
      }
    }
  };

  const startRestTimer = (seconds: number) => {
    if (soundEnabled) {
      ensureAudioContext();
    }
    setRestTotalSeconds(seconds);
    setRestSecondsLeft(seconds);
    setMetronome((prev) => ({ ...prev, running: false }));
  };

  const toggleAutoRest = () => {
    setAutoRest((prev) => {
      const next = !prev;
      writeBoolPref(LS_AUTO_REST, next);
      return next;
    });
  };

  const toggleHaptics = () => {
    setHapticsEnabled((prev) => {
      const next = !prev;
      writeBoolPref(LS_HAPTICS, next);
      return next;
    });
  };

  const toggleSound = () => {
    setSoundEnabled((prev) => {
      const next = !prev;
      writeBoolPref(LS_SOUND, next);
      if (next) {
        ensureAudioContext();
      }
      return next;
    });
  };

  const toggleMetronome = () => {
    if (soundEnabled) {
      ensureAudioContext();
    }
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
    const next = getInitialMetronome(currentEx);
    setMetronome(next);
    prevStageRef.current = next.stage;
    prevRepCountRef.current = next.repCount;
  };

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
          <button type="button" className="icon-btn" onClick={requestClose} aria-label="Fermer le mode guidé">
            <X size={18} />
          </button>
        </div>

        {confirmClose && (
          <div className="guided-confirm-banner" role="alertdialog" aria-label="Confirmation de fermeture">
            <div className="guided-confirm-msg">
              <AlertTriangle size={16} aria-hidden="true" />
              <span>
                Quitter sans enregistrer ? {totalSetsCompleted} série{totalSetsCompleted > 1 ? 's' : ''} cochée{totalSetsCompleted > 1 ? 's' : ''} seront perdues.
              </span>
            </div>
            <div className="guided-confirm-actions">
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setConfirmClose(false)}
              >
                Continuer la séance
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

                  <div className="guided-pref-toggles">
                    <button
                      type="button"
                      className={`guided-pref-btn ${hapticsEnabled ? 'is-active' : ''}`}
                      aria-pressed={hapticsEnabled}
                      onClick={toggleHaptics}
                      title="Vibration aux changements de phase et fin de repos"
                    >
                      <Vibrate size={13} aria-hidden="true" />
                      <span>Vibreur</span>
                    </button>
                    <button
                      type="button"
                      className={`guided-pref-btn ${soundEnabled ? 'is-active' : ''}`}
                      aria-pressed={soundEnabled}
                      onClick={toggleSound}
                      title="Bip discret optionnel"
                    >
                      {soundEnabled ? (
                        <Volume2 size={13} aria-hidden="true" />
                      ) : (
                        <VolumeX size={13} aria-hidden="true" />
                      )}
                      <span>Bip</span>
                    </button>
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
                    <button
                      type="button"
                      className={`guided-pref-btn ${autoRest ? 'is-active' : ''}`}
                      aria-pressed={autoRest}
                      onClick={toggleAutoRest}
                      title="Démarrer automatiquement le repos en cochant une série"
                    >
                      <Timer size={13} aria-hidden="true" />
                      <span>Auto : {autoRest ? 'ON' : 'OFF'}</span>
                    </button>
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
