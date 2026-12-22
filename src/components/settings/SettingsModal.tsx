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
          <h2 id="settings-modal-title" className="card-title">
            Réglages
          </h2>
          <button
            type="button"
            className="modal-close-btn"
            onClick={onClose}
            aria-label="Fermer les paramètres"
          >
            <X size={17} />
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
                Statut
              </h3>
              <span className={`badge ${syncMode === 'live' ? 'badge-ok' : 'badge-warn'}`}>
                {syncMode === 'live' ? 'Connecté' : 'Aperçu'}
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
                      <span className="badge badge-warn">modifs en attente</span>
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
                      Snapshot du{' '}
                      <strong className="mono">{formatSyncTimestamp(fetchedAt)}</strong>
                    </span>
                    {hasPendingLocalChanges && (
                      <span className="badge badge-warn">modifs en attente</span>
                    )}
                  </div>
                  <div style={{ fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
                    {displayName} (<span className="mono">{displayId}</span>)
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

          {/* Clé API Intervals.icu */}
          <section className="settings-section" aria-label="Connexion Directe Intervals.icu">
            <div className="settings-section-header">
              <h3 className="settings-section-title">
                <KeyRound size={17} style={{ color: 'var(--accent)' }} aria-hidden="true" />
                Clé API Intervals.icu
              </h3>
            </div>

            {syncMode === 'live' ? (
              <div className="settings-actions-row">
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => void handleManualRefresh()}
                  disabled={isSyncing}
                >
                  <RefreshCw size={16} aria-hidden="true" />
                  {isSyncing ? 'Synchronisation…' : 'Synchroniser'}
                </button>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={handleDisconnect}
                  disabled={isSyncing}
                >
                  <LogOut size={16} aria-hidden="true" />
                  Déconnecter
                </button>
              </div>
            ) : (
              <form
                onSubmit={(e) => void handleConnectSubmit(e)}
                style={{ display: 'flex', flexDirection: 'column', gap: 12 }}
              >
                <div className="field-group">
                  <label htmlFor="intervals-api-key" className="field-label">
                    Clé API
                  </label>
                  <div className="settings-key-input-wrap">
                    <input
                      id="intervals-api-key"
                      type={showKey ? 'text' : 'password'}
                      className="input settings-key-input"
                      placeholder="Clé API Intervals.icu…"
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
                  Intervals.icu → Paramètres → Developer Settings → API Key. Stockée uniquement dans
                  ce navigateur.
                </p>

                <div className="settings-actions-row">
                  <button
                    type="submit"
                    className="btn btn-primary"
                    disabled={isConnecting || isSyncing}
                  >
                    {isConnecting || isSyncing ? 'Connexion…' : 'Connecter'}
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

          {/* Apparence */}
          <section className="settings-section" aria-label="Apparence">
            <h3 className="settings-section-title">Apparence</h3>

            <div className="settings-theme-row">
              <div>
                <div style={{ fontWeight: 600, fontSize: '0.9rem' }}>Thème</div>
                <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                  {theme === 'light' ? 'Clair' : 'Sombre'}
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
                    Sombre
                  </>
                ) : (
                  <>
                    <Sun size={16} aria-hidden="true" />
                    Clair
                  </>
                )}
              </button>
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
