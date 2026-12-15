import type { ReactNode } from 'react';
import {
  CalendarDays,
  Dumbbell,
  HeartPulse,
  Home,
  Moon,
  RefreshCw,
  Settings,
  Sun,
  TrendingUp,
} from 'lucide-react';
import { useTraining } from '../../context/TrainingContext';
import type { AppTab } from '../../types/training';
import { daysBetween, toLocalDateIso } from '../../utils/formatters';

export interface AppShellProps {
  activeTab: AppTab;
  onSelectTab: (tab: AppTab) => void;
  onOpenSettings: () => void;
  children: ReactNode;
}

interface NavItem {
  id: AppTab;
  label: string;
  mobileLabel: string;
  icon: typeof Home;
}

const NAV_ITEMS: NavItem[] = [
  { id: 'overview', label: "Aujourd'hui", mobileLabel: "Aujourd'hui", icon: Home },
  { id: 'planning', label: 'Planning', mobileLabel: 'Planning', icon: CalendarDays },
  { id: 'progress', label: 'Progrès & Sorties', mobileLabel: 'Progrès', icon: TrendingUp },
  { id: 'strength', label: 'Renfo & Guide Visuel', mobileLabel: 'Renfo', icon: Dumbbell },
  { id: 'health', label: 'Santé & Coach', mobileLabel: 'Santé', icon: HeartPulse },
];

export function AppShell({ activeTab, onSelectTab, onOpenSettings, children }: AppShellProps) {
  const { events, syncMode, isSyncing, hasPendingLocalChanges, theme, toggleTheme, refreshData } =
    useTraining();

  const todayIso = toLocalDateIso();
  const raceEvent =
    events.find((ev) => ev.category === 'RACE_A') ??
    events.find((ev) => ev.name.toLowerCase().includes('semi-marathon'));
  const raceDateIso = raceEvent ? raceEvent.start_date_local.slice(0, 10) : '2027-03-07';
  const daysToRace = daysBetween(todayIso, raceDateIso);

  const countdownLabel =
    daysToRace > 0 ? `J-${daysToRace}` : daysToRace === 0 ? 'Jour J' : `J+${Math.abs(daysToRace)}`;

  return (
    <div className="app-shell">
      {/* Desktop Navigation Rail */}
      <aside className="app-sidebar" aria-label="Navigation principale">
        <div className="sidebar-top">
          <div className="brand-lockup">
            <div className="brand-mark" aria-hidden="true">
              <TrendingUp size={18} strokeWidth={2.4} />
            </div>
            <div className="brand-text">
              <span className="brand-title">Cadence</span>
              <span className="brand-subtitle">Prépa Pablo · Paris</span>
            </div>
          </div>

          <div className="sidebar-race-box">
            <span className="sidebar-race-label">Objectif principal</span>
            <span className="sidebar-race-days mono">{countdownLabel}</span>
            <span className="sidebar-race-name">
              {raceEvent?.name ?? 'HOKA Semi-Marathon de Paris 2027'}
            </span>
          </div>

          <nav className="sidebar-nav">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  className={`sidebar-nav-btn ${isActive ? 'is-active' : ''}`}
                  onClick={() => onSelectTab(item.id)}
                  aria-current={isActive ? 'page' : undefined}
                >
                  <Icon size={18} strokeWidth={2.1} aria-hidden="true" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        <div className="sidebar-footer">
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={syncMode === 'live' ? () => void refreshData() : onOpenSettings}
            disabled={isSyncing}
            style={{ justifyContent: 'space-between', width: '100%' }}
          >
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <span
                style={{
                  width: 8,
                  height: 8,
                  borderRadius: '50%',
                  background: syncMode === 'live' ? 'var(--status-ok)' : 'var(--status-warn)',
                }}
              />
              {syncMode === 'live'
                ? isSyncing
                  ? 'Synchro...'
                  : 'Live Intervals.icu'
                : hasPendingLocalChanges
                  ? 'Aperçu (modifs locales)'
                  : 'Mode Aperçu'}
            </span>
            <RefreshCw size={14} className={isSyncing ? 'spin-icon' : ''} />
          </button>

          <div style={{ display: 'flex', gap: 8 }}>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={toggleTheme}
              style={{ flex: 1 }}
              aria-label={theme === 'light' ? 'Activer le thème sombre' : 'Activer le thème clair'}
            >
              {theme === 'light' ? <Moon size={15} /> : <Sun size={15} />}
              <span>{theme === 'light' ? 'Sombre' : 'Clair'}</span>
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={onOpenSettings}
              style={{ flex: 1 }}
            >
              <Settings size={15} />
              <span>Réglages</span>
            </button>
          </div>
        </div>
      </aside>

      {/* Mobile Top Bar (Pixel 11 Pro & tablet) */}
      <header className="mobile-topbar">
        <div className="brand-lockup">
          <div className="brand-mark" aria-hidden="true">
            <TrendingUp size={17} strokeWidth={2.4} />
          </div>
          <div className="brand-text">
            <span className="brand-title">Cadence</span>
            <span className="brand-subtitle mono">
              {countdownLabel} · Semi Paris
            </span>
          </div>
        </div>

        <div className="mobile-topbar-actions">
          <button
            type="button"
            className="badge"
            onClick={onOpenSettings}
            style={{
              background: syncMode === 'live' ? 'var(--status-ok-soft)' : 'var(--surface-2)',
              color: syncMode === 'live' ? 'var(--status-ok)' : 'var(--text-secondary)',
              borderColor: 'var(--border)',
              minHeight: 34,
            }}
            aria-label="Statut de synchronisation et paramètres"
          >
            <span
              style={{
                width: 7,
                height: 7,
                borderRadius: '50%',
                background: syncMode === 'live' ? 'var(--status-ok)' : 'var(--status-warn)',
              }}
            />
            <span>{syncMode === 'live' ? 'Live' : 'Aperçu'}</span>
          </button>

          <button
            type="button"
            className="icon-btn"
            onClick={toggleTheme}
            aria-label={theme === 'light' ? 'Activer le thème sombre' : 'Activer le thème clair'}
          >
            {theme === 'light' ? <Moon size={17} /> : <Sun size={17} />}
          </button>

          <button
            type="button"
            className="icon-btn"
            onClick={onOpenSettings}
            aria-label="Paramètres et connexion Intervals.icu"
          >
            <Settings size={17} />
          </button>
        </div>
      </header>

      {/* Main Content */}
      <main className="app-main">{children}</main>

      {/* Mobile Bottom Tab Bar */}
      <nav className="mobile-bottombar" aria-label="Navigation mobile">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              className={`mobile-nav-btn ${isActive ? 'is-active' : ''}`}
              onClick={() => onSelectTab(item.id)}
              aria-current={isActive ? 'page' : undefined}
            >
              <Icon size={19} strokeWidth={isActive ? 2.3 : 1.9} aria-hidden="true" />
              <span>{item.mobileLabel}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}
