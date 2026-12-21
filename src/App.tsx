import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Eye, EyeOff, KeyRound, Moon, RefreshCw, ShieldCheck, Sun } from 'lucide-react';
import { AppShell } from './components/layout/AppShell';
import { BrandMark } from './components/layout/BrandMark';
import { SettingsModal } from './components/settings/SettingsModal';
import { useTraining } from './context/TrainingContext';
import { ActivityDetailModal } from './components/progress/ActivityDetailModal';
import type { Activity, AppTab, CalendarEvent } from './types/training';
import { HealthCoachView } from './views/HealthCoachView';
import { OverviewView } from './views/OverviewView';
import { PlanningView } from './views/PlanningView';
import { ProgressView } from './views/ProgressView';
import { StrengthView } from './views/StrengthView';

const VALID_TABS = new Set<AppTab>(['overview', 'planning', 'progress', 'strength', 'health']);

function readInitialTab(): AppTab {
  if (typeof window === 'undefined') return 'overview';
  const rawHash = window.location.hash.replace(/^#/, '').trim().toLowerCase() as AppTab;
  return VALID_TABS.has(rawHash) ? rawHash : 'overview';
}

function WelcomeConnectScreen() {
  const { connectApiKey, isSyncing, syncError, theme, toggleTheme } = useTraining();
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = apiKeyInput.trim();
    if (!trimmed) {
      setLocalError('Colle ta clé API Intervals.icu pour continuer.');
      return;
    }
    setLocalError(null);
    const res = await connectApiKey(trimmed);
    if (!res.ok) {
      setLocalError(res.error ?? 'Impossible de vérifier cette clé API.');
    }
  };

  const displayError = localError ?? syncError;

  return (
    <div
      style={{
        minHeight: '100dvh',
        display: 'grid',
        placeItems: 'center',
        padding: '24px 16px',
        background: 'var(--bg)',
      }}
    >
      <div className="card" style={{ maxWidth: 460, width: '100%', padding: 26 }}>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            marginBottom: 20,
          }}
        >
          <div className="brand-lockup">
            <div className="brand-mark" aria-hidden="true">
              <BrandMark />
            </div>
            <div className="brand-text">
              <span className="brand-title">Cadence</span>
              <span className="brand-subtitle">Tableau de bord running</span>
            </div>
          </div>

          <button
            type="button"
            className="icon-btn"
            onClick={toggleTheme}
            aria-label={theme === 'light' ? 'Activer le thème sombre' : 'Activer le thème clair'}
          >
            {theme === 'light' ? <Moon size={17} /> : <Sun size={17} />}
          </button>
        </div>

        <h1 style={{ fontSize: '1.48rem', marginBottom: 8 }}>
          Connecte ton compte Intervals.icu
        </h1>
        <p className="view-subtitle" style={{ marginBottom: 18 }}>
          Accède à tes séances planifiées, tes courbes de charge/récupération, tes 15 guides
          visuels de renforcement et ton suivi santé en temps réel.
        </p>

        <form onSubmit={(e) => void handleSubmit(e)} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div className="field-group">
            <label htmlFor="welcome-api-key" className="field-label">
              Clé API personnelle Intervals.icu
            </label>
            <div style={{ display: 'flex', gap: 8 }}>
              <input
                id="welcome-api-key"
                type={showKey ? 'text' : 'password'}
                className="input mono"
                value={apiKeyInput}
                onChange={(e) => setApiKeyInput(e.target.value)}
                placeholder="Colle ta clé API ici…"
                autoComplete="off"
                spellCheck={false}
              />
              <button
                type="button"
                className="icon-btn"
                style={{ width: 42, height: 42, flexShrink: 0 }}
                onClick={() => setShowKey((prev) => !prev)}
                aria-label={showKey ? 'Masquer la clé API' : 'Afficher la clé API'}
              >
                {showKey ? <EyeOff size={17} /> : <Eye size={17} />}
              </button>
            </div>
            <span style={{ fontSize: '0.79rem', color: 'var(--text-secondary)' }}>
              Où la trouver : Intervals.icu → Paramètres → <strong>Developer Settings</strong> → API Key.
            </span>
          </div>

          {displayError && (
            <div className="notice-banner is-alert" role="alert">
              <span>{displayError}</span>
            </div>
          )}

          <button
            type="submit"
            className="btn btn-primary"
            disabled={isSyncing}
            style={{ width: '100%', minHeight: 44 }}
          >
            {isSyncing ? (
              <RefreshCw size={16} className="spin-icon" />
            ) : (
              <KeyRound size={16} />
            )}
            <span>{isSyncing ? 'Connexion et synchronisation…' : 'Connecter & synchroniser'}</span>
          </button>
        </form>

        <div
          style={{
            marginTop: 18,
            paddingTop: 14,
            borderTop: '1px solid var(--border)',
            display: 'flex',
            alignItems: 'flex-start',
            gap: 10,
            fontSize: '0.8rem',
            color: 'var(--text-secondary)',
          }}
        >
          <ShieldCheck size={17} style={{ color: 'var(--status-ok)', flexShrink: 0, marginTop: 1 }} />
          <span>
            Confidentialité : ta clé API reste stockée uniquement dans ce navigateur ({' '}
            <code>localStorage</code>). Aucune donnée personnelle ni clé n&apos;est hébergée sur
            GitHub.
          </span>
        </div>
      </div>
    </div>
  );
}

export function App() {
  const { loading, athlete, activities } = useTraining();
  const [activeTab, setActiveTab] = useState<AppTab>(readInitialTab);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [pendingStrengthEvent, setPendingStrengthEvent] = useState<CalendarEvent | null>(null);
  const [pendingExerciseId, setPendingExerciseId] = useState<string | null>(null);
  const [pendingHealthAnchor, setPendingHealthAnchor] = useState<string | null>(null);
  const [activeActivityModal, setActiveActivityModal] = useState<{
    activityId: string;
    plannedEvent?: CalendarEvent | null;
  } | null>(null);

  useEffect(() => {
    const syncFromHash = () => {
      const next = readInitialTab();
      setActiveTab((prev) => (prev === next ? prev : next));
    };
    window.addEventListener('hashchange', syncFromHash);
    window.addEventListener('popstate', syncFromHash);
    return () => {
      window.removeEventListener('hashchange', syncFromHash);
      window.removeEventListener('popstate', syncFromHash);
    };
  }, []);

  useEffect(() => {
    if (!pendingHealthAnchor) {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }, [activeTab, pendingHealthAnchor]);

  const handleSelectTab = useCallback((tab: AppTab, anchor?: string) => {
    setPendingHealthAnchor(tab === 'health' && anchor ? anchor : null);
    setActiveTab(tab);
    if (typeof window !== 'undefined') {
      const nextHash = `#${tab}`;
      if (window.location.hash !== nextHash) {
        window.history.pushState({ cadenceTab: tab }, '', nextHash);
      }
    }
  }, []);

  const handleClearHealthAnchor = useCallback(() => {
    setPendingHealthAnchor(null);
  }, []);

  const handleOpenStrengthEvent = useCallback((event: CalendarEvent) => {
    setPendingStrengthEvent(event);
    setPendingExerciseId(null);
    setActiveTab('strength');
    if (typeof window !== 'undefined' && window.location.hash !== '#strength') {
      window.history.pushState({ cadenceTab: 'strength' }, '', '#strength');
    }
  }, []);

  const handleClearStrengthInitial = useCallback(() => {
    setPendingStrengthEvent(null);
    setPendingExerciseId(null);
  }, []);

  const handleOpenActivity = useCallback(
    (activity: Activity, plannedEvent?: CalendarEvent | null) => {
      setActiveActivityModal({
        activityId: activity.id,
        plannedEvent: plannedEvent ?? null,
      });
    },
    []
  );

  const resolvedActivity = activeActivityModal
    ? activities.find((a) => a.id === activeActivityModal.activityId) ?? null
    : null;

  if (loading && !athlete) {
    return (
      <div
        style={{
          minHeight: '100dvh',
          display: 'grid',
          placeItems: 'center',
          padding: 24,
          background: 'var(--bg)',
        }}
      >
        <div className="card" style={{ maxWidth: 420, width: '100%', textAlign: 'center' }}>
          <div style={{ display: 'flex', justifyContent: 'center', marginBottom: 12 }}>
            <RefreshCw size={26} className="spin-icon" style={{ color: 'var(--accent)' }} />
          </div>
          <h2>Chargement de Cadence</h2>
          <p className="view-subtitle">
            Synchronisation de ton plan et de tes séances…
          </p>
        </div>
      </div>
    );
  }

  if (!athlete && !loading) {
    return <WelcomeConnectScreen />;
  }

  return (
    <AppShell
      activeTab={activeTab}
      onSelectTab={(tab) => handleSelectTab(tab)}
      onOpenSettings={() => setIsSettingsOpen(true)}
    >
      {activeTab === 'overview' && (
        <OverviewView
          onNavigateTab={handleSelectTab}
          onOpenStrengthEvent={handleOpenStrengthEvent}
          onOpenActivity={handleOpenActivity}
        />
      )}
      {activeTab === 'planning' && (
        <PlanningView
          onOpenStrengthEvent={handleOpenStrengthEvent}
          onOpenActivity={handleOpenActivity}
        />
      )}
      {activeTab === 'progress' && <ProgressView />}
      {activeTab === 'strength' && (
        <StrengthView
          initialExerciseId={pendingExerciseId}
          initialRoutineEvent={pendingStrengthEvent}
          onClearInitial={handleClearStrengthInitial}
        />
      )}
      {activeTab === 'health' && (
        <HealthCoachView
          initialAnchor={pendingHealthAnchor}
          onClearAnchor={handleClearHealthAnchor}
        />
      )}

      <SettingsModal isOpen={isSettingsOpen} onClose={() => setIsSettingsOpen(false)} />

      {resolvedActivity && (
        <ActivityDetailModal
          key={resolvedActivity.id}
          activity={resolvedActivity}
          plannedEvent={activeActivityModal?.plannedEvent ?? null}
          onClose={() => setActiveActivityModal(null)}
        />
      )}
    </AppShell>
  );
}

export default App;
