import { useEffect, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  LogOut,
  Moon,
  RefreshCw,
  Smartphone,
  Sun,
  X,
} from 'lucide-react';
import { useTraining } from '../../context/TrainingContext';
import { useModalBackClose } from '../../utils/useModalBackClose';
import '../../styles/health.css';

export interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
}

function formatSyncTimestamp(iso?: string | null): string {
  if (!iso) return '—';
  const dateObj = new Date(iso);
  if (Number.isNaN(dateObj.getTime())) return iso;
  return new Intl.DateTimeFormat('fr-FR', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Europe/Paris',
  }).format(dateObj);
}

function SettingsModalContent({ onClose }: { onClose: () => void }) {
  const {
    athlete,
    fetchedAt,
    syncMode,
    isSyncing,
    lastSyncedAt,
    syncError,
    hasPendingLocalChanges,
    theme,
    toggleTheme,
    connectApiKey,
    disconnectApiKey,
    refreshData,
  } = useTraining();

  const [apiKeyInput, setApiKeyInput] = useState<string>('');
  const [showKey, setShowKey] = useState<boolean>(false);
  const [isConnecting, setIsConnecting] = useState<boolean>(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [localSuccess, setLocalSuccess] = useState<string | null>(null);

  useModalBackClose(true, onClose);

  useEffect(() => {
    const handleKeyDown = (ev: KeyboardEvent): void => {
      if (ev.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  const handleConnectSubmit = async (e: FormEvent): Promise<void> => {
    e.preventDefault();
    setLocalError(null);
    setLocalSuccess(null);

    const trimmed = apiKeyInput.trim();
    if (!trimmed) {
      setLocalError('Saisis ta clé API personnelle Intervals.icu.');
      return;
    }

    setIsConnecting(true);
    try {
      const res = await connectApiKey(trimmed);
      if (res.ok) {
        setApiKeyInput('');
        setShowKey(false);
        setLocalSuccess('Connexion établie avec Intervals.icu. Données synchronisées.');
      } else {
        setLocalError(res.error ?? 'Clé API invalide ou impossible de joindre Intervals.icu.');
      }
    } finally {
      setIsConnecting(false);
    }
  };

  const handleManualRefresh = async (): Promise<void> => {
    setLocalError(null);
    setLocalSuccess(null);
    await refreshData();
  };

  const handleDisconnect = (): void => {
    setApiKeyInput('');
    setShowKey(false);
    setLocalError(null);
    setLocalSuccess('Appareil déconnecté. Retour sur le snapshot local.');
    disconnectApiKey();
  };

  const displayName = athlete?.name ?? 'Athlète';
  const displayId = athlete?.id ?? '—';

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="settings-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div className="modal-panel">
        <header className="modal-header">
          <div>
            <div className="card-kicker">Configuration &amp; Synchro</div>
            <h2 id="settings-modal-title" className="card-title" style={{ marginTop: 3 }}>
              Paramètres &amp; Connexion Intervals.icu
            </h2>
          </div>
          <button
            type="button"
            className="icon-btn"
            onClick={onClose}
            aria-label="Fermer les paramètres"
          >
            <X size={18} />
          </button>
        </header>

        <div className="modal-body">
          {/* Statut de connexion */}
          <section className="settings-section" aria-label="Statut de connexion">
            <div className="settings-section-header">
              <h3 className="settings-section-title">
                <span
                  className={`settings-status-dot ${
                    syncMode === 'live' ? 'is-live' : 'is-snapshot'
                  }`}
                  aria-hidden="true"
                />
                Statut de connexion
              </h3>
              <span className={`badge ${syncMode === 'live' ? 'badge-ok' : 'badge-warn'}`}>
                {syncMode === 'live' ? 'Connecté en direct' : 'Mode Aperçu'}
              </span>
            </div>

            <div className="settings-status-card">
              {syncMode === 'live' ? (
                <>
                  <div className="settings-status-row">
                    <strong>
                      {displayName} · ID <span className="mono">{displayId}</span>
                    </strong>
                    {hasPendingLocalChanges && (
                      <span className="badge badge-warn">modifications locales en attente</span>
                    )}
                  </div>
                  <div style={{ fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
                    Dernière synchro :{' '}
                    <span className="mono">{formatSyncTimestamp(lastSyncedAt ?? fetchedAt)}</span>
                  </div>
                </>
              ) : (
                <>
                  <div className="settings-status-row">
                    <span>
                      Snapshot réel du{' '}
                      <strong className="mono">{formatSyncTimestamp(fetchedAt)}</strong>
                    </span>
                    {hasPendingLocalChanges && (
                      <span className="badge badge-warn">modifications locales en attente</span>
                    )}
                  </div>
                  <div style={{ fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
                    Profil embarqué : {displayName} (<span className="mono">{displayId}</span>).
                    Connecte ta clé API pour lire et écrire en direct sur Intervals.icu.
                  </div>
                </>
              )}
            </div>

            {syncError && (
              <div className="notice-banner is-alert" role="alert">
                <AlertTriangle size={17} style={{ flexShrink: 0, marginTop: 1 }} />
                <span>{syncError}</span>
              </div>
            )}
          </section>

          {/* Connexion Directe Intervals.icu */}
          <section className="settings-section" aria-label="Connexion Directe Intervals.icu">
            <div className="settings-section-header">
              <h3 className="settings-section-title">
                <KeyRound size={17} style={{ color: 'var(--accent)' }} aria-hidden="true" />
                Connexion Directe Intervals.icu
              </h3>
            </div>

            {syncMode === 'live' ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <p className="settings-guide">
                  Ta clé API personnelle est enregistrée uniquement sur cet appareil (
                  <code>localStorage</code>) pour synchroniser tes séances, check-ins et notes
                  coach.
                </p>
                <div className="settings-actions-row">
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => void handleManualRefresh()}
                    disabled={isSyncing}
                  >
                    <RefreshCw size={16} aria-hidden="true" />
                    {isSyncing ? 'Synchronisation...' : 'Synchroniser maintenant'}
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={handleDisconnect}
                    disabled={isSyncing}
                  >
                    <LogOut size={16} aria-hidden="true" />
                    Déconnecter cet appareil
                  </button>
                </div>
              </div>
            ) : (
              <form
                onSubmit={(e) => void handleConnectSubmit(e)}
                style={{ display: 'flex', flexDirection: 'column', gap: 12 }}
              >
                <div className="field-group">
                  <label htmlFor="intervals-api-key" className="field-label">
                    Clé API personnelle Intervals.icu
                  </label>
                  <div className="settings-key-input-wrap">
                    <input
                      id="intervals-api-key"
                      type={showKey ? 'text' : 'password'}
                      className="input settings-key-input"
                      placeholder="Colle ta clé API Intervals.icu..."
                      value={apiKeyInput}
                      onChange={(e) => setApiKeyInput(e.target.value)}
                      autoComplete="off"
                      spellCheck={false}
                    />
                    <button
                      type="button"
                      className="settings-key-toggle"
                      aria-label={showKey ? 'Masquer la clé API' : 'Afficher la clé API'}
                      onClick={() => setShowKey((prev) => !prev)}
                    >
                      {showKey ? <EyeOff size={17} /> : <Eye size={17} />}
                    </button>
                  </div>
                </div>

                <p className="settings-guide">
                  <strong>Intervals.icu → Paramètres → Developer Settings → API Key</strong>.
                  <br />
                  Stockée uniquement localement sur l&apos;appareil (<code>localStorage</code>),
                  jamais envoyée à un serveur tiers.
                </p>

                <div className="settings-actions-row">
                  <button
                    type="submit"
                    className="btn btn-primary"
                    disabled={isConnecting || isSyncing}
                  >
                    {isConnecting || isSyncing ? 'Test de connexion...' : 'Tester & Connecter'}
                  </button>
                </div>
              </form>
            )}

            {localError && (
              <div className="notice-banner is-alert" role="alert">
                <AlertTriangle size={17} style={{ flexShrink: 0, marginTop: 1 }} />
                <span>{localError}</span>
              </div>
            )}

            {localSuccess && (
              <div className="notice-banner is-ok" role="status">
                <CheckCircle2 size={17} style={{ flexShrink: 0, marginTop: 1 }} />
                <span>{localSuccess}</span>
              </div>
            )}
          </section>

          {/* Apparence & Installation Pixel 11 Pro */}
          <section className="settings-section" aria-label="Apparence et installation mobile">
            <h3 className="settings-section-title">Apparence &amp; Installation Pixel 11 Pro</h3>

            <div className="settings-theme-row">
              <div>
                <div style={{ fontWeight: 600, fontSize: '0.9rem' }}>Thème d&apos;affichage</div>
                <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                  Actuellement : {theme === 'light' ? 'Clair éditorial (Daylight)' : 'Sombre'}
                </div>
              </div>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={toggleTheme}
                aria-pressed={theme === 'dark'}
              >
                {theme === 'light' ? (
                  <>
                    <Moon size={16} aria-hidden="true" />
                    Passer en Sombre
                  </>
                ) : (
                  <>
                    <Sun size={16} aria-hidden="true" />
                    Passer en Clair
                  </>
                )}
              </button>
            </div>

            <div className="settings-pwa-box">
              <Smartphone
                size={19}
                style={{ color: 'var(--accent)', flexShrink: 0, marginTop: 2 }}
                aria-hidden="true"
              />
              <div>
                <strong>Installer sur Google Pixel 11 Pro</strong>
                <br />
                Dans <strong>Chrome</strong> → menu <code>⋮</code> →{' '}
                <em>Ajouter à l&apos;écran d&apos;accueil</em> → icône dédiée plein écran (accès
                direct en mode app sans barre d&apos;adresse).
              </div>
            </div>
          </section>
        </div>

        <footer className="modal-footer">
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            Fermer
          </button>
        </footer>
      </div>
    </div>
  );
}

export function SettingsModal({ isOpen, onClose }: SettingsModalProps) {
  if (!isOpen) {
    return null;
  }
  return <SettingsModalContent onClose={onClose} />;
}
