import { useEffect, useState, type FormEvent } from 'react';
import {
  Activity as ActivityIcon,
  Calendar,
  CheckCircle2,
  Clock,
  Cpu,
  MessageSquare,
  Send,
  Sparkles,
  Target,
  Watch,
  X,
} from 'lucide-react';
import type { Activity, ActivityMessage, CalendarEvent } from '../../types/training';
import { useTraining } from '../../context/TrainingContext';
import {
  formatCadenceLabel,
  formatDateFr,
  formatDistanceKm,
  formatDuration,
  formatPaceFromSpeed,
} from '../../utils/formatters';
import { HrZonesChart } from '../charts/HrZonesChart';
import { useModalBackClose } from '../../utils/useModalBackClose';
import '../../styles/progress.css';

export interface ActivityDetailModalProps {
  activity: Activity;
  plannedEvent?: CalendarEvent | null;
  onClose: () => void;
}

const SPORT_LABELS: Record<string, string> = {
  Run: 'Course à pied',
  TrailRun: 'Trail',
  VirtualRun: 'Tapis / Course virtuelle',
  Ride: 'Vélo',
  GravelRide: 'Gravel',
  MountainBikeRide: 'VTT',
  VirtualRide: 'Home Trainer',
  Swim: 'Natation',
  Hike: 'Randonnée',
  Walk: 'Marche',
  WeightTraining: 'Renforcement',
};

const FEEL_OPTIONS = [
  {
    value: 1,
    label: 'Très bien',
    tooltip: '1 · Fort / Très bien (échelle Intervals.icu : 1 = Strong)',
    tone: 'is-good',
  },
  {
    value: 2,
    label: 'Bien',
    tooltip: '2 · Bonnes sensations (échelle Intervals.icu)',
    tone: 'is-good',
  },
  {
    value: 3,
    label: 'Moyen',
    tooltip: '3 · Sensations moyennes / normales (échelle Intervals.icu)',
    tone: 'is-neutral',
  },
  {
    value: 4,
    label: 'Fatigué',
    tooltip: '4 · Jambes lourdes / Fatigué (échelle Intervals.icu)',
    tone: 'is-hard',
  },
  {
    value: 5,
    label: 'Épuisé',
    tooltip: '5 · Épuisé / Très dur (échelle Intervals.icu : 5 = Weak)',
    tone: 'is-hard',
  },
] as const;

const RPE_VALUES = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] as const;

function getSportLabel(type: string): string {
  return SPORT_LABELS[type] ?? type;
}

function formatTimePart(isoDateTime: string): string | null {
  const match = /T(\d{2}):(\d{2})/.exec(isoDateTime);
  if (!match) return null;
  return `${match[1]}:${match[2]}`;
}

function formatMessageTimestamp(isoStr: string): string {
  const datePart = formatDateFr(isoStr, 'medium');
  const timePart = formatTimePart(isoStr);
  return timePart ? `${datePart} · ${timePart}` : datePart;
}

function getRpeTone(rpe: number): string {
  if (rpe <= 4) return 'is-easy';
  if (rpe <= 6) return 'is-moderate';
  if (rpe <= 8) return 'is-hard';
  return 'is-max';
}

function getRpeDescriptor(rpe: number | null): string {
  if (rpe == null) return 'Non renseigné';
  if (rpe <= 2) return `${rpe}/10 · Très facile`;
  if (rpe <= 4) return `${rpe}/10 · Endurance confortable`;
  if (rpe <= 6) return `${rpe}/10 · Soutenu / Tempo`;
  if (rpe <= 8) return `${rpe}/10 · Difficile / Seuil`;
  return `${rpe}/10 · Maximal`;
}

function formatDeltaMeters(actualMeters: number | null | undefined, plannedMeters: number): string {
  if (actualMeters == null) return '—';
  const diffKm = (actualMeters - plannedMeters) / 1000;
  const sign = diffKm > 0.05 ? '+' : '';
  return `${sign}${diffKm.toFixed(1).replace('.', ',')} km`;
}

function formatDeltaSecs(actualSecs: number | null | undefined, plannedSecs: number): string {
  if (actualSecs == null) return '—';
  const diffMins = Math.round((actualSecs - plannedSecs) / 60);
  if (diffMins === 0) return 'Exact';
  return diffMins > 0 ? `+${diffMins} min` : `${diffMins} min`;
}

export function ActivityDetailModal({
  activity,
  plannedEvent = null,
  onClose,
}: ActivityDetailModalProps) {
  const {
    runSettings,
    syncMode,
    submitActivityFeedback,
    getActivityMessages,
    addActivityComment,
  } = useTraining();

  const [trackedActivityId, setTrackedActivityId] = useState<string>(activity.id);
  const [feel, setFeel] = useState<number | null>(activity.feel ?? null);
  const [rpe, setRpe] = useState<number | null>(activity.icu_rpe ?? null);
  const [description, setDescription] = useState<string>(activity.description ?? '');
  const [isSavingFeedback, setIsSavingFeedback] = useState(false);
  const [feedbackNotice, setFeedbackNotice] = useState<{
    tone: 'is-ok' | 'is-warn' | 'is-alert';
    text: string;
  } | null>(null);

  const [messages, setMessages] = useState<ActivityMessage[]>([]);
  const [loadedMessagesId, setLoadedMessagesId] = useState<string | null>(null);
  const [commentText, setCommentText] = useState('');
  const [isPostingComment, setIsPostingComment] = useState(false);
  const [commentNotice, setCommentNotice] = useState<{
    tone: 'is-ok' | 'is-warn' | 'is-alert';
    text: string;
  } | null>(null);

  if (trackedActivityId !== activity.id) {
    setTrackedActivityId(activity.id);
    setFeel(activity.feel ?? null);
    setRpe(activity.icu_rpe ?? null);
    setDescription(activity.description ?? '');
    setFeedbackNotice(null);
    setCommentNotice(null);
    setMessages([]);
  }

  const messagesLoading = loadedMessagesId !== activity.id;

  useEffect(() => {
    let cancelled = false;
    void getActivityMessages(activity.id)
      .then((list) => {
        if (!cancelled) {
          setMessages(list);
          setLoadedMessagesId(activity.id);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setLoadedMessagesId(activity.id);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [activity.id, getActivityMessages]);

  useModalBackClose(true, onClose);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [onClose]);

  const timeLabel = formatTimePart(activity.start_date_local);
  const actualDurationSecs = activity.moving_time ?? activity.elapsed_time ?? null;

  const avgHr =
    activity.average_heartrate != null ? Math.round(activity.average_heartrate) : null;
  const maxHr = activity.max_heartrate != null ? Math.round(activity.max_heartrate) : null;
  const hrDisplay =
    avgHr != null && maxHr != null
      ? `${avgHr} / ${maxHr} bpm`
      : avgHr != null
        ? `${avgHr} bpm`
        : maxHr != null
          ? `max ${maxHr} bpm`
          : '—';

  const hasHrZones =
    Array.isArray(activity.icu_hr_zone_times) &&
    activity.icu_hr_zone_times.some((secs) => secs > 0);

  const plannedDistance =
    plannedEvent != null
      ? (plannedEvent.distance ?? plannedEvent.workout_doc?.distance ?? 0)
      : 0;
  const plannedDuration =
    plannedEvent != null
      ? (plannedEvent.moving_time ?? plannedEvent.workout_doc?.duration ?? 0)
      : 0;
  const plannedTss = plannedEvent?.icu_training_load ?? null;

  const handleSaveFeedback = async (event: FormEvent) => {
    event.preventDefault();
    setIsSavingFeedback(true);
    setFeedbackNotice(null);

    const cleanNotes = description.trim();
    const res = await submitActivityFeedback(activity.id, {
      feel,
      icu_rpe: rpe,
      description: cleanNotes.length > 0 ? cleanNotes : null,
    });

    setIsSavingFeedback(false);

    if (!res.ok) {
      setFeedbackNotice({
        tone: 'is-alert',
        text: res.error ?? 'Impossible d’enregistrer le ressenti.',
      });
      return;
    }

    if (res.synced) {
      setFeedbackNotice({
        tone: 'is-ok',
        text: 'Ressenti et notes synchronisés en direct sur Intervals.icu.',
      });
    } else if (res.error) {
      setFeedbackNotice({
        tone: 'is-warn',
        text: `Enregistré localement (${res.error}).`,
      });
    } else {
      setFeedbackNotice({
        tone: 'is-warn',
        text: 'Enregistré localement (mode aperçu). Connecte ta clé API pour synchroniser avec Intervals.icu.',
      });
    }
  };

  const handlePostComment = async (event: FormEvent) => {
    event.preventDefault();
    const trimmed = commentText.trim();
    if (!trimmed) return;

    setIsPostingComment(true);
    setCommentNotice(null);

    const res = await addActivityComment(activity.id, trimmed);
    setIsPostingComment(false);

    if (!res.ok) {
      setCommentNotice({
        tone: 'is-alert',
        text: res.error ?? 'Impossible d’envoyer le commentaire.',
      });
      return;
    }

    const postedMsg = res.message;
    if (postedMsg) {
      setMessages((prev) => {
        if (prev.some((m) => String(m.id) === String(postedMsg.id))) {
          return prev;
        }
        return [...prev, postedMsg];
      });
    }

    setCommentText('');

    if (res.synced) {
      setCommentNotice({
        tone: 'is-ok',
        text: 'Commentaire publié et synchronisé en direct sur Intervals.icu.',
      });
    } else if (res.error) {
      setCommentNotice({
        tone: 'is-warn',
        text: `Commentaire enregistré localement (${res.error}).`,
      });
    } else {
      setCommentNotice({
        tone: 'is-warn',
        text: 'Commentaire enregistré localement (mode aperçu).',
      });
    }
  };

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="activity-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div className="modal-panel">
        <div className="modal-header">
          <div className="activity-modal-header-main">
            <div className="activity-modal-badges">
              <span className="badge badge-accent">{getSportLabel(activity.type)}</span>
              {plannedEvent && (
                <span className="badge badge-ok">
                  <CheckCircle2 size={12} aria-hidden="true" />
                  Séance associée
                </span>
              )}
              <span className="badge">
                {syncMode === 'live' ? 'Intervals.icu Live' : 'Mode aperçu local'}
              </span>
            </div>

            <h2 id="activity-modal-title">{activity.name}</h2>

            <div className="activity-modal-meta">
              <span className="activity-modal-meta-item">
                <Calendar size={14} aria-hidden="true" />
                {formatDateFr(activity.start_date_local, 'long')}
              </span>
              {timeLabel && (
                <span className="activity-modal-meta-item mono">
                  <Clock size={14} aria-hidden="true" />
                  {timeLabel}
                </span>
              )}
              {activity.device_name && (
                <span className="activity-modal-meta-item">
                  <Watch size={14} aria-hidden="true" />
                  {activity.device_name}
                </span>
              )}
            </div>
          </div>

          <button
            type="button"
            className="icon-btn"
            onClick={onClose}
            aria-label="Fermer les détails de l'activité"
          >
            <X size={18} />
          </button>
        </div>

        <div className="modal-body">
          {/* Key Metrics Grid */}
          <div className="activity-metrics-grid" aria-label="Métriques de la sortie">
            <div className="activity-metric-tile">
              <span className="activity-metric-label">Distance</span>
              <span className="activity-metric-val mono">
                {formatDistanceKm(activity.distance, 2)}
              </span>
            </div>

            <div className="activity-metric-tile">
              <span className="activity-metric-label">Durée</span>
              <span className="activity-metric-val mono">
                {formatDuration(actualDurationSecs)}
              </span>
            </div>

            <div className="activity-metric-tile">
              <span className="activity-metric-label">Allure moy.</span>
              <span className="activity-metric-val mono">
                {formatPaceFromSpeed(activity.average_speed)}
              </span>
            </div>

            <div className="activity-metric-tile">
              <span className="activity-metric-label">Allure GAP</span>
              <span className="activity-metric-val mono">
                {formatPaceFromSpeed(activity.gap)}
              </span>
            </div>

            <div className="activity-metric-tile">
              <span className="activity-metric-label">FC moy / max</span>
              <span className="activity-metric-val mono">{hrDisplay}</span>
            </div>

            <div className="activity-metric-tile">
              <span className="activity-metric-label">Cadence</span>
              <span className="activity-metric-val mono">
                {formatCadenceLabel(activity.average_cadence)}
              </span>
            </div>

            <div className="activity-metric-tile">
              <span className="activity-metric-label">Dénivelé D+</span>
              <span className="activity-metric-val mono">
                {activity.total_elevation_gain != null
                  ? `${Math.round(activity.total_elevation_gain)} m`
                  : '—'}
              </span>
            </div>

            <div className="activity-metric-tile">
              <span className="activity-metric-label">Charge TSS</span>
              <span className="activity-metric-val mono">
                {activity.icu_training_load != null
                  ? `${Math.round(activity.icu_training_load)}`
                  : '—'}
              </span>
            </div>

            {activity.average_stride != null && activity.average_stride > 0 && (
              <div className="activity-metric-tile">
                <span className="activity-metric-label">Foulée</span>
                <span className="activity-metric-val mono">
                  {activity.average_stride.toFixed(2).replace('.', ',')} m
                </span>
              </div>
            )}

            {activity.decoupling != null && (
              <div className="activity-metric-tile">
                <span className="activity-metric-label">Découplage aéro</span>
                <span className="activity-metric-val mono">
                  {activity.decoupling.toFixed(1).replace('.', ',')} %
                </span>
              </div>
            )}
          </div>

          {/* Planned vs Actual Workout Comparison */}
          {plannedEvent && (
            <section className="activity-compare-card" aria-label="Séance prévue vs réalisée">
              <div className="activity-compare-head">
                <span className="activity-section-title">
                  <Target size={16} aria-hidden="true" />
                  Séance prévue vs Réalisée
                </span>
                <span className="badge badge-ok">{plannedEvent.name}</span>
              </div>

              <div className="activity-compare-grid">
                <div className="activity-compare-item">
                  <span className="activity-metric-label">Distance</span>
                  <div className="activity-compare-row">
                    <span>Prévue</span>
                    <strong>
                      {plannedDistance > 0 ? formatDistanceKm(plannedDistance, 2) : 'Au chrono'}
                    </strong>
                  </div>
                  <div className="activity-compare-row">
                    <span>Réalisée</span>
                    <strong>{formatDistanceKm(activity.distance, 2)}</strong>
                  </div>
                  {plannedDistance > 0 && (
                    <div className="activity-compare-row">
                      <span>Écart</span>
                      <span className="activity-compare-delta">
                        {formatDeltaMeters(activity.distance, plannedDistance)}
                      </span>
                    </div>
                  )}
                </div>

                <div className="activity-compare-item">
                  <span className="activity-metric-label">Durée</span>
                  <div className="activity-compare-row">
                    <span>Prévue</span>
                    <strong>
                      {plannedDuration > 0 ? formatDuration(plannedDuration) : '—'}
                    </strong>
                  </div>
                  <div className="activity-compare-row">
                    <span>Réalisée</span>
                    <strong>{formatDuration(actualDurationSecs)}</strong>
                  </div>
                  {plannedDuration > 0 && (
                    <div className="activity-compare-row">
                      <span>Écart</span>
                      <span className="activity-compare-delta">
                        {formatDeltaSecs(actualDurationSecs, plannedDuration)}
                      </span>
                    </div>
                  )}
                </div>

                <div className="activity-compare-item">
                  <span className="activity-metric-label">Charge TSS</span>
                  <div className="activity-compare-row">
                    <span>Prévue</span>
                    <strong>{plannedTss != null ? Math.round(plannedTss) : '—'}</strong>
                  </div>
                  <div className="activity-compare-row">
                    <span>Réalisée</span>
                    <strong>
                      {activity.icu_training_load != null
                        ? Math.round(activity.icu_training_load)
                        : '—'}
                    </strong>
                  </div>
                  {plannedTss != null && activity.icu_training_load != null && (
                    <div className="activity-compare-row">
                      <span>Écart</span>
                      <span className="activity-compare-delta">
                        {Math.round(activity.icu_training_load - plannedTss) > 0 ? '+' : ''}
                        {Math.round(activity.icu_training_load - plannedTss)} TSS
                      </span>
                    </div>
                  )}
                </div>
              </div>
            </section>
          )}

          {/* Heart Rate Zones Distribution */}
          {hasHrZones && activity.icu_hr_zone_times && (
            <section className="activity-modal-section" aria-label="Zones de fréquence cardiaque">
              <div className="activity-section-header">
                <span className="activity-section-title">
                  <ActivityIcon size={16} aria-hidden="true" />
                  Répartition des zones cardiaques
                </span>
                {runSettings?.lthr && (
                  <span className="badge mono">Seuil FC {runSettings.lthr} bpm</span>
                )}
              </div>
              <HrZonesChart
                zoneTimes={activity.icu_hr_zone_times}
                runSettings={runSettings}
              />
            </section>
          )}

          {/* Bidirectional Feedback Form */}
          <form className="activity-modal-section" onSubmit={handleSaveFeedback}>
            <div className="activity-section-header">
              <span className="activity-section-title">
                <Sparkles size={16} aria-hidden="true" />
                Ressenti &amp; Retour d&apos;expérience
              </span>
              <span className="badge">
                <Cpu size={12} aria-hidden="true" />
                {syncMode === 'live' ? 'Sync Intervals.icu' : 'Stockage local'}
              </span>
            </div>

            <div className="field-group">
              <span className="field-label">
                Ressenti global (1 Fort · 5 Dur)
              </span>
              <div className="feel-selector-grid" role="group" aria-label="Sélecteur de ressenti 1 à 5">
                {FEEL_OPTIONS.map((opt) => {
                  const isActive = feel === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      title={opt.tooltip}
                      aria-pressed={isActive}
                      className={`feel-btn ${opt.tone} ${isActive ? 'is-active' : ''}`}
                      onClick={() => setFeel((prev) => (prev === opt.value ? null : opt.value))}
                    >
                      <span className="feel-btn-num">{opt.value}</span>
                      <span className="feel-btn-label">{opt.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="field-group">
              <div className="activity-section-header">
                <span className="field-label">Perception de l&apos;effort (RPE)</span>
                <span className="kpi-meta mono">{getRpeDescriptor(rpe)}</span>
              </div>
              <div className="rpe-selector-grid" role="group" aria-label="Sélecteur RPE de 1 à 10">
                {RPE_VALUES.map((val) => {
                  const isActive = rpe === val;
                  return (
                    <button
                      key={val}
                      type="button"
                      aria-pressed={isActive}
                      className={`rpe-btn ${getRpeTone(val)} ${isActive ? 'is-active' : ''}`}
                      onClick={() => setRpe((prev) => (prev === val ? null : val))}
                    >
                      {val}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="field-group">
              <label htmlFor="activity-notes-input" className="field-label">
                Notes de sortie (sensations, tendons, météo, matériel)
              </label>
              <textarea
                id="activity-notes-input"
                className="textarea"
                placeholder="Ex. Foulée fluide sur la fin, légère raideur Achille les 5 premières minutes..."
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
            </div>

            {feedbackNotice && (
              <div className={`notice-banner ${feedbackNotice.tone}`} role="status">
                <span>{feedbackNotice.text}</span>
              </div>
            )}

            <div className="activity-form-actions">
              <span className="kpi-meta">
                {syncMode === 'live'
                  ? 'Mise à jour directe sur ton journal Intervals.icu.'
                  : 'Sauvegardé dans le navigateur en mode aperçu.'}
              </span>
              <button
                type="submit"
                className="btn btn-primary"
                disabled={isSavingFeedback}
              >
                {isSavingFeedback ? 'Enregistrement…' : 'Enregistrer le ressenti'}
              </button>
            </div>
          </form>

          {/* Activity Comments Thread */}
          <section className="activity-modal-section" aria-label="Commentaires de l'activité">
            <div className="activity-section-header">
              <span className="activity-section-title">
                <MessageSquare size={16} aria-hidden="true" />
                Fil de commentaires
              </span>
              <span className="badge mono">{messages.length}</span>
            </div>

            {messagesLoading ? (
              <div className="kpi-meta">Chargement des commentaires…</div>
            ) : messages.length === 0 ? (
              <div className="card-subtle kpi-meta">
                Aucun commentaire pour cette sortie. Ajoute un retour pour ton suivi ou ton coach.
              </div>
            ) : (
              <div className="activity-comments-list">
                {messages.map((msg) => {
                  const isLocalPending = String(msg.id).startsWith('local-');
                  return (
                    <div key={String(msg.id)} className="activity-comment-item">
                      <div className="activity-comment-meta">
                        <span className="activity-comment-author">
                          {msg.name || 'Athlète'}
                        </span>
                        <div className="activity-modal-badges">
                          {isLocalPending && (
                            <span className="badge badge-warn">Local</span>
                          )}
                          <span className="mono">{formatMessageTimestamp(msg.created)}</span>
                        </div>
                      </div>
                      <p className="activity-comment-body">{msg.content}</p>
                    </div>
                  );
                })}
              </div>
            )}

            {commentNotice && (
              <div className={`notice-banner ${commentNotice.tone}`} role="status">
                <span>{commentNotice.text}</span>
              </div>
            )}

            <form className="activity-comment-form" onSubmit={handlePostComment}>
              <div className="field-group activity-comment-input">
                <label htmlFor="activity-comment-input" className="sr-only">
                  Nouveau commentaire
                </label>
                <input
                  id="activity-comment-input"
                  type="text"
                  className="input"
                  placeholder="Ajouter un commentaire sur la séance…"
                  value={commentText}
                  onChange={(e) => setCommentText(e.target.value)}
                />
              </div>
              <button
                type="submit"
                className="btn btn-secondary"
                disabled={isPostingComment || commentText.trim().length === 0}
              >
                <Send size={15} aria-hidden="true" />
                {isPostingComment ? 'Envoi…' : 'Publier'}
              </button>
            </form>
          </section>
        </div>

        <div className="modal-footer">
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            Fermer
          </button>
        </div>
      </div>
    </div>
  );
}
