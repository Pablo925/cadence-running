import { useEffect, useState } from 'react';
import { Maximize2, Pause, Play, X } from 'lucide-react';
import type { StrengthExercise } from '../../types/training';
import { getExerciseImageSrc } from '../../data/exerciseAssets';
import '../../styles/exercise-media.css';

export type TempoStage = 'up' | 'hold' | 'down' | 'iso';

export interface ExerciseIllustrationProps {
  exercise: StrengthExercise;
  phase?: 1 | 2;
  animate?: boolean;
  compact?: boolean;
  externalControlled?: boolean;
  tempoStage?: TempoStage;
  onSelectPhase?: (phase: 1 | 2) => void;
}

interface TempoFrame {
  progress: number;
  stage: TempoStage;
  secondsLeft: number;
  spotlightPhase: 1 | 2;
}

function getStageText(stage: TempoStage, secondsLeft: number): string {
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

export function ExerciseIllustration({
  exercise,
  phase = 1,
  animate = false,
  compact = false,
  externalControlled = false,
  tempoStage,
  onSelectPhase,
}: ExerciseIllustrationProps) {
  const [localPhase, setLocalPhase] = useState<1 | 2>(phase);
  const [localAnimate, setLocalAnimate] = useState<boolean>(animate);
  const [lightboxOpen, setLightboxOpen] = useState<boolean>(false);

  const [prevProps, setPrevProps] = useState({
    exerciseId: exercise.id,
    phase,
    animate,
  });

  if (
    !externalControlled &&
    (prevProps.exerciseId !== exercise.id ||
      prevProps.phase !== phase ||
      prevProps.animate !== animate)
  ) {
    setPrevProps({ exerciseId: exercise.id, phase, animate });
    setLocalPhase(phase);
    setLocalAnimate(animate);
  }

  const isAnimating = externalControlled ? animate : localAnimate;
  const isIsoExercise = exercise.tempo.up === 0 && exercise.tempo.hold > 0;

  const [animFrame, setAnimFrame] = useState<TempoFrame>(() => ({
    progress: phase === 2 ? 1 : 0,
    stage: isIsoExercise ? 'iso' : 'up',
    secondsLeft: isIsoExercise ? exercise.tempo.hold : Math.max(1, exercise.tempo.up || 2),
    spotlightPhase: phase,
  }));

  useEffect(() => {
    if (!isAnimating) {
      return;
    }

    let rafId = 0;
    const startTime = performance.now();

    const upMs = Math.max(1000, (exercise.tempo.up || 2) * 1000);
    const holdMs = Math.max(0, exercise.tempo.hold * 1000);
    const downMs = Math.max(1000, (exercise.tempo.down || 2) * 1000);
    const isoHoldMs = Math.max(1000, (exercise.tempo.hold || 35) * 1000);
    const cycleMs = upMs + holdMs + downMs;

    const tick = (now: number) => {
      const elapsed = now - startTime;

      if (externalControlled && tempoStage) {
        if (tempoStage === 'up') {
          const t = Math.min(1, elapsed / upMs);
          setAnimFrame({
            progress: t,
            stage: 'up',
            secondsLeft: Math.max(1, Math.ceil((upMs - Math.min(elapsed, upMs)) / 1000)),
            spotlightPhase: 2,
          });
        } else if (tempoStage === 'hold') {
          const targetHoldMs = Math.max(1000, holdMs || 1000);
          setAnimFrame({
            progress: 1,
            stage: 'hold',
            secondsLeft: Math.max(
              1,
              Math.ceil((targetHoldMs - Math.min(elapsed, targetHoldMs)) / 1000)
            ),
            spotlightPhase: 2,
          });
        } else if (tempoStage === 'down') {
          const t = Math.min(1, elapsed / downMs);
          setAnimFrame({
            progress: 1 - t,
            stage: 'down',
            secondsLeft: Math.max(1, Math.ceil((downMs - Math.min(elapsed, downMs)) / 1000)),
            spotlightPhase: 1,
          });
        } else {
          const t = Math.min(1, elapsed / isoHoldMs);
          setAnimFrame({
            progress: t,
            stage: 'iso',
            secondsLeft: Math.max(1, Math.ceil((isoHoldMs - Math.min(elapsed, isoHoldMs)) / 1000)),
            spotlightPhase: 2,
          });
        }
      } else if (isIsoExercise) {
        const cycleElapsed = elapsed % isoHoldMs;
        const t = cycleElapsed / isoHoldMs;
        setAnimFrame({
          progress: t,
          stage: 'iso',
          secondsLeft: Math.max(1, Math.ceil((isoHoldMs - cycleElapsed) / 1000)),
          spotlightPhase: 2,
        });
      } else {
        const cycleElapsed = elapsed % cycleMs;
        if (cycleElapsed < upMs) {
          const t = cycleElapsed / upMs;
          setAnimFrame({
            progress: t,
            stage: 'up',
            secondsLeft: Math.max(1, Math.ceil((upMs - cycleElapsed) / 1000)),
            spotlightPhase: 2,
          });
        } else if (cycleElapsed < upMs + holdMs) {
          const holdElapsed = cycleElapsed - upMs;
          setAnimFrame({
            progress: 1,
            stage: 'hold',
            secondsLeft: Math.max(1, Math.ceil((holdMs - holdElapsed) / 1000)),
            spotlightPhase: 2,
          });
        } else {
          const downElapsed = cycleElapsed - upMs - holdMs;
          const t = downElapsed / downMs;
          setAnimFrame({
            progress: 1 - t,
            stage: 'down',
            secondsLeft: Math.max(1, Math.ceil((downMs - downElapsed) / 1000)),
            spotlightPhase: 1,
          });
        }
      }

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [
    isAnimating,
    externalControlled,
    tempoStage,
    isIsoExercise,
    exercise.id,
    exercise.tempo.up,
    exercise.tempo.hold,
    exercise.tempo.down,
  ]);

  useEffect(() => {
    if (!lightboxOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setLightboxOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [lightboxOpen]);

  const activePhase: 1 | 2 = externalControlled
    ? phase
    : isAnimating
      ? animFrame.spotlightPhase
      : localPhase;

  const isEffort = activePhase === 2;
  const barProgress = isAnimating ? animFrame.progress : isEffort ? 1 : 0;
  const barPct = Math.max(0, Math.min(100, barProgress * 100));
  const isHolding = isAnimating && (animFrame.stage === 'hold' || animFrame.stage === 'iso');
  const imgSrc = getExerciseImageSrc(exercise.illustrationId);
  const showTempoBar = isAnimating || externalControlled;

  const handleSelectHalf = (nextPhase: 1 | 2) => {
    if (externalControlled) {
      onSelectPhase?.(nextPhase);
      return;
    }
    setLocalAnimate(false);
    setLocalPhase(nextPhase);
  };

  const handleToggleAnimate = () => {
    if (externalControlled) return;
    setLocalAnimate((prev) => !prev);
  };

  const renderMediaPlate = (forLightbox = false) => (
    <>
      <div className="ex-media-frame">
        <img
          src={imgSrc}
          alt={`${exercise.name} — 1. ${exercise.phase1Label} / 2. ${exercise.phase2Label}`}
          className="ex-media-img"
          loading={forLightbox ? 'eager' : 'lazy'}
          decoding="async"
        />

        <div className="ex-media-split">
          <button
            type="button"
            className={`ex-media-half ${activePhase === 1 ? 'is-active' : 'is-dimmed'}`}
            onClick={() => handleSelectHalf(1)}
            aria-label={`Phase 1 Départ : ${exercise.phase1Label}`}
            aria-pressed={activePhase === 1}
          />
          <button
            type="button"
            className={`ex-media-half ${activePhase === 2 ? 'is-active' : 'is-dimmed'}`}
            onClick={() => handleSelectHalf(2)}
            aria-label={`Phase 2 Effort : ${exercise.phase2Label}`}
            aria-pressed={activePhase === 2}
          />
        </div>
      </div>

      {(showTempoBar || forLightbox) && (
        <div className="ex-tempo-bar-wrap" aria-live="off">
          <div className="ex-tempo-track">
            <div
              className={`ex-tempo-fill ${isHolding ? 'is-holding' : ''}`}
              style={{ width: `${barPct}%` }}
            />
            <div className="ex-tempo-thumb" style={{ left: `${barPct}%` }} />
          </div>
          <div className="ex-tempo-meta">
            <span className={`ex-tempo-stage-label ${isAnimating ? '' : 'is-idle'}`}>
              {isAnimating
                ? getStageText(animFrame.stage, animFrame.secondsLeft)
                : `Prêt · ${exercise.tempo.label}`}
            </span>
            <span className="mono">{isEffort ? '2 · Effort' : '1 · Départ'}</span>
          </div>
        </div>
      )}
    </>
  );

  return (
    <>
      <div className={`ex-media-card ${compact ? 'is-compact' : ''}`}>
        {renderMediaPlate(false)}

        {compact && !externalControlled ? (
          <div className="ex-compact-bar">
            <div className="ex-compact-seg" role="group" aria-label="Phase du mouvement">
              <button
                type="button"
                className={`ex-compact-seg-btn ${!isAnimating && activePhase === 1 ? 'is-active' : ''}`}
                onClick={() => handleSelectHalf(1)}
              >
                Départ
              </button>
              <button
                type="button"
                className={`ex-compact-seg-btn ${!isAnimating && activePhase === 2 ? 'is-active' : ''}`}
                onClick={() => handleSelectHalf(2)}
              >
                Effort
              </button>
            </div>

            <div className="ex-compact-actions">
              <button
                type="button"
                className="ex-compact-action-btn"
                onClick={() => setLightboxOpen(true)}
                aria-label={`Aperçu agrandi de ${exercise.shortName}`}
              >
                <Maximize2 size={12} />
                Aperçu
              </button>
              <button
                type="button"
                className={`ex-compact-action-btn ${isAnimating ? 'is-playing' : ''}`}
                onClick={handleToggleAnimate}
              >
                {isAnimating ? <Pause size={12} /> : <Play size={12} />}
                {isAnimating ? 'Pause' : 'Animer'}
              </button>
            </div>
          </div>
        ) : (
          <>
            <div className="ex-media-caption">
              <span className="ex-media-caption-text">
                <span className={`strength-phase-dot ${isEffort ? 'is-effort' : ''}`} />
                <span>
                  {isEffort ? `2 · ${exercise.phase2Label}` : `1 · ${exercise.phase1Label}`}
                </span>
              </span>

              {externalControlled && (
                <button
                  type="button"
                  className="icon-btn"
                  onClick={() => setLightboxOpen(true)}
                  aria-label="Agrandir l'illustration"
                  title="Agrandir"
                >
                  <Maximize2 size={15} />
                </button>
              )}
            </div>

            {!externalControlled && (
              <div className="ex-media-controls">
                <div className="segmented" role="group" aria-label="Phase du mouvement">
                  <button
                    type="button"
                    className={`segmented-btn ${!isAnimating && activePhase === 1 ? 'is-active' : ''}`}
                    onClick={() => handleSelectHalf(1)}
                  >
                    1 · Départ
                  </button>
                  <button
                    type="button"
                    className={`segmented-btn ${!isAnimating && activePhase === 2 ? 'is-active' : ''}`}
                    onClick={() => handleSelectHalf(2)}
                  >
                    2 · Effort
                  </button>
                </div>

                <div className="ex-media-controls-right">
                  <button
                    type="button"
                    className={`btn btn-sm ${isAnimating ? 'btn-primary' : 'btn-secondary'}`}
                    onClick={handleToggleAnimate}
                  >
                    {isAnimating ? <Pause size={14} /> : <Play size={14} />}
                    {isAnimating ? 'Pause' : 'Animer le tempo'}
                  </button>
                  <button
                    type="button"
                    className="icon-btn"
                    onClick={() => setLightboxOpen(true)}
                    aria-label="Agrandir l'illustration"
                    title="Agrandir"
                  >
                    <Maximize2 size={16} />
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {lightboxOpen && (
        <div
          className="ex-lightbox-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label={`Illustration grand format : ${exercise.name}`}
          onClick={(e) => {
            if (e.target === e.currentTarget) setLightboxOpen(false);
          }}
        >
          <div className="ex-lightbox-panel">
            <div className="modal-header">
              <div>
                <span className="card-kicker">{exercise.targetAreaLabel}</span>
                <h2 className="card-title">{exercise.name}</h2>
              </div>
              <button
                type="button"
                className="icon-btn"
                onClick={() => setLightboxOpen(false)}
                aria-label="Fermer l'aperçu agrandi"
              >
                <X size={18} />
              </button>
            </div>

            <div className="modal-body">
              {renderMediaPlate(true)}

              <div className="ex-lightbox-legends">
                <button
                  type="button"
                  className={`ex-lightbox-legend-card ${activePhase === 1 ? 'is-active' : ''}`}
                  onClick={() => handleSelectHalf(1)}
                >
                  <span className="ex-lightbox-legend-kicker">1 · Départ (gauche)</span>
                  <span className="ex-lightbox-legend-text">{exercise.phase1Label}</span>
                </button>
                <button
                  type="button"
                  className={`ex-lightbox-legend-card ${activePhase === 2 ? 'is-active' : ''}`}
                  onClick={() => handleSelectHalf(2)}
                >
                  <span className="ex-lightbox-legend-kicker">2 · Effort (droite)</span>
                  <span className="ex-lightbox-legend-text">{exercise.phase2Label}</span>
                </button>
              </div>

              {!externalControlled && (
                <div className="ex-media-controls">
                  <div className="segmented" role="group" aria-label="Phase du mouvement">
                    <button
                      type="button"
                      className={`segmented-btn ${!isAnimating && activePhase === 1 ? 'is-active' : ''}`}
                      onClick={() => handleSelectHalf(1)}
                    >
                      1 · Départ
                    </button>
                    <button
                      type="button"
                      className={`segmented-btn ${!isAnimating && activePhase === 2 ? 'is-active' : ''}`}
                      onClick={() => handleSelectHalf(2)}
                    >
                      2 · Effort
                    </button>
                  </div>

                  <button
                    type="button"
                    className={`btn btn-sm ${isAnimating ? 'btn-primary' : 'btn-secondary'}`}
                    onClick={handleToggleAnimate}
                  >
                    {isAnimating ? <Pause size={14} /> : <Play size={14} />}
                    {isAnimating ? 'Pause' : 'Animer le tempo'}
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
