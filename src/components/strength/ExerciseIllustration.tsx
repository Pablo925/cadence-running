import { useEffect, useRef, useState } from 'react';
import { Maximize2, Pause, Play, Video, X } from 'lucide-react';
import type { StrengthExercise } from '../../types/training';
import { getExerciseImageSrc, getExerciseVideoSrc } from '../../data/exerciseAssets';
import '../../styles/exercise-media.css';

export interface ExerciseIllustrationProps {
  exercise: StrengthExercise;
  compact?: boolean;
}

export function ExerciseIllustration({
  exercise,
  compact = false,
}: ExerciseIllustrationProps) {
  const [videoPlaying, setVideoPlaying] = useState<boolean>(() => !compact);
  const [videoError, setVideoError] = useState<boolean>(false);
  const [lightboxOpen, setLightboxOpen] = useState<boolean>(false);

  const mainVideoRef = useRef<HTMLVideoElement | null>(null);
  const lightboxVideoRef = useRef<HTMLVideoElement | null>(null);

  const [prevExerciseId, setPrevExerciseId] = useState<string>(exercise.id);
  if (prevExerciseId !== exercise.id) {
    setPrevExerciseId(exercise.id);
    setVideoError(false);
    setVideoPlaying(!compact);
  }

  const videoSrc = getExerciseVideoSrc(exercise.illustrationId);
  const hasVideo = Boolean(videoSrc) && !videoError;
  const imgSrc = getExerciseImageSrc(exercise.illustrationId);

  useEffect(() => {
    if (!hasVideo) return;
    const vid = mainVideoRef.current;
    if (!vid) return;
    if (videoPlaying && !lightboxOpen) {
      vid.play().catch(() => undefined);
    } else {
      vid.pause();
    }
  }, [hasVideo, videoPlaying, lightboxOpen, videoSrc]);

  useEffect(() => {
    if (!hasVideo || !lightboxOpen) return;
    const vid = lightboxVideoRef.current;
    if (!vid) return;
    vid.play().catch(() => undefined);
  }, [hasVideo, lightboxOpen, videoSrc]);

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

  const handleToggleVideo = () => {
    if (!hasVideo) return;
    setVideoPlaying((prev) => !prev);
  };

  const renderMediaPlate = (forLightbox = false) => (
    <div className="ex-media-frame">
      {hasVideo ? (
        <>
          <video
            ref={forLightbox ? lightboxVideoRef : mainVideoRef}
            src={videoSrc!}
            poster={imgSrc}
            className="ex-media-video"
            loop
            muted
            playsInline
            autoPlay={forLightbox || !compact || videoPlaying}
            preload={forLightbox || !compact ? 'auto' : 'metadata'}
            onError={() => setVideoError(true)}
          />
          {!forLightbox && (
            <button
              type="button"
              className="ex-video-tap-overlay"
              onClick={handleToggleVideo}
              aria-label={videoPlaying ? 'Mettre la vidéo en pause' : 'Lire la vidéo'}
            >
              {!videoPlaying && (
                <span className="ex-video-play-badge" aria-hidden="true">
                  <Play size={18} fill="currentColor" />
                </span>
              )}
            </button>
          )}
        </>
      ) : forLightbox ? (
        <img
          src={imgSrc}
          alt={`${exercise.name} — 1. ${exercise.phase1Label} / 2. ${exercise.phase2Label}`}
          className="ex-media-img"
          loading="eager"
          decoding="async"
        />
      ) : (
        <button
          type="button"
          className="ex-media-open-btn"
          onClick={() => setLightboxOpen(true)}
          aria-label={`Agrandir le guide visuel : ${exercise.name}`}
        >
          <img
            src={imgSrc}
            alt={`${exercise.name} — 1. ${exercise.phase1Label} / 2. ${exercise.phase2Label}`}
            className="ex-media-img"
            loading="lazy"
            decoding="async"
          />
        </button>
      )}

      {!forLightbox && (
        <button
          type="button"
          className="ex-media-zoom-btn"
          onClick={() => setLightboxOpen(true)}
          aria-label={`Agrandir ${exercise.shortName}`}
          title="Agrandir"
        >
          <Maximize2 size={14} aria-hidden="true" />
        </button>
      )}
    </div>
  );

  return (
    <>
      <div className={`ex-media-card ${compact ? 'is-compact' : ''}`}>
        {renderMediaPlate(false)}

        {compact ? (
          <div className="ex-compact-bar">
            {hasVideo ? (
              <span className="ex-video-pill">
                <Video size={12} aria-hidden="true" />
                Vidéo
              </span>
            ) : (
              <span className="ex-compact-hint">
                <span className="strength-phase-dot" aria-hidden="true" />
                1 → 2
                <span className="strength-phase-dot is-effort" aria-hidden="true" />
              </span>
            )}

            <div className="ex-compact-actions">
              <button
                type="button"
                className="ex-compact-action-btn"
                onClick={() => setLightboxOpen(true)}
                aria-label={`Aperçu agrandi de ${exercise.shortName}`}
              >
                <Maximize2 size={12} aria-hidden="true" />
                Aperçu
              </button>
              {hasVideo && (
                <button
                  type="button"
                  className={`ex-compact-action-btn ${videoPlaying ? 'is-playing' : ''}`}
                  onClick={handleToggleVideo}
                >
                  {videoPlaying ? <Pause size={12} aria-hidden="true" /> : <Play size={12} aria-hidden="true" />}
                  {videoPlaying ? 'Pause' : 'Lire'}
                </button>
              )}
            </div>
          </div>
        ) : hasVideo ? (
          <div className="ex-media-caption">
            <span className="ex-media-caption-text">
              <Video size={13} aria-hidden="true" />
              <span>Vidéo · {exercise.tempo.label}</span>
            </span>
            <button
              type="button"
              className={`ex-compact-action-btn ${videoPlaying ? 'is-playing' : ''}`}
              onClick={handleToggleVideo}
            >
              {videoPlaying ? <Pause size={12} aria-hidden="true" /> : <Play size={12} aria-hidden="true" />}
              {videoPlaying ? 'Pause' : 'Lire'}
            </button>
          </div>
        ) : (
          <div className="ex-phase-legends" aria-label="Repères visuels du mouvement">
            <div className="ex-phase-legend-item">
              <span className="strength-phase-dot" aria-hidden="true" />
              <span>
                <strong>1</strong> · {exercise.phase1Label}
              </span>
            </div>
            <div className="ex-phase-legend-item">
              <span className="strength-phase-dot is-effort" aria-hidden="true" />
              <span>
                <strong>2</strong> · {exercise.phase2Label}
              </span>
            </div>
          </div>
        )}
      </div>

      {lightboxOpen && (
        <div
          className="ex-lightbox-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label={`Démonstration grand format : ${exercise.name}`}
          onClick={(e) => {
            if (e.target === e.currentTarget) setLightboxOpen(false);
          }}
        >
          <div className="ex-lightbox-panel">
            <div className="modal-header">
              <div style={{ minWidth: 0, flex: 1 }}>
                <span className="card-kicker">{exercise.targetAreaLabel}</span>
                <h2 className="card-title">{exercise.name}</h2>
              </div>
              <button
                type="button"
                className="modal-close-btn"
                onClick={() => setLightboxOpen(false)}
                aria-label="Fermer l'aperçu agrandi"
              >
                <X size={17} />
              </button>
            </div>

            <div className="modal-body">
              {renderMediaPlate(true)}

              <div className="ex-lightbox-legends">
                <div className="ex-lightbox-legend-card">
                  <span className="ex-lightbox-legend-kicker">
                    <span className="strength-phase-dot" aria-hidden="true" />
                    1 · Départ
                  </span>
                  <span className="ex-lightbox-legend-text">{exercise.phase1Label}</span>
                </div>
                <div className="ex-lightbox-legend-card">
                  <span className="ex-lightbox-legend-kicker">
                    <span className="strength-phase-dot is-effort" aria-hidden="true" />
                    2 · Effort
                  </span>
                  <span className="ex-lightbox-legend-text">{exercise.phase2Label}</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
