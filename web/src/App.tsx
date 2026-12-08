import { useState } from 'react';
import type { ReactNode } from 'react';
import {
  loadConnectionSettings,
  saveConnectionSettings
} from './api/gasClient';
import { DiscoverView } from './components/DiscoverView';
import { LogsView } from './components/LogsView';
import { SettingsView } from './components/SettingsView';
import { StatsView } from './components/StatsView';
import { WatchlistView } from './components/WatchlistView';
import { CineLogProvider, useCineLogStore } from './state/CineLogContext';
import type { ConnectionSettings, NavTabId } from './types/models';

interface NavItem {
  id: NavTabId;
  label: string;
  icon: ReactNode;
}

const NAV_ITEMS: NavItem[] = [
  {
    id: 'logs',
    label: 'ログ',
    icon: (
      <svg
        className="bottom-nav__icon"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <rect x="4" y="4" width="16" height="16" rx="2" />
        <line x1="4" y1="9" x2="20" y2="9" />
        <line x1="8" y1="14" x2="16" y2="14" />
      </svg>
    )
  },
  {
    id: 'watchlist',
    label: 'Watchlist',
    icon: (
      <svg
        className="bottom-nav__icon"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M6 4h12a1 1 0 0 1 1 1v15l-7-4-7 4V5a1 1 0 0 1 1-1z" />
      </svg>
    )
  },
  {
    id: 'discover',
    label: '発見',
    icon: (
      <svg
        className="bottom-nav__icon"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <circle cx="12" cy="12" r="8.5" />
        <polygon points="14.8 9.2 13 13 9.2 14.8 11 11 14.8 9.2" />
      </svg>
    )
  },
  {
    id: 'stats',
    label: '統計',
    icon: (
      <svg
        className="bottom-nav__icon"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <line x1="6" y1="19" x2="6" y2="12" />
        <line x1="12" y1="19" x2="12" y2="6" />
        <line x1="18" y1="19" x2="18" y2="14" />
      </svg>
    )
  },
  {
    id: 'settings',
    label: '設定',
    icon: (
      <svg
        className="bottom-nav__icon"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <line x1="4" y1="7" x2="20" y2="7" />
        <circle cx="9" cy="7" r="2" fill="var(--bg-primary)" />
        <line x1="4" y1="17" x2="20" y2="17" />
        <circle cx="15" cy="17" r="2" fill="var(--bg-primary)" />
      </svg>
    )
  }
];

interface AppShellInnerProps {
  settings: ConnectionSettings;
  onSettingsChange: (next: ConnectionSettings) => void;
  activeTab: NavTabId;
  setActiveTab: (next: NavTabId) => void;
  onEnableDemoMode: () => void;
}

function AppShellInner({
  settings,
  onSettingsChange,
  activeTab,
  setActiveTab,
  onEnableDemoMode
}: AppShellInnerProps) {
  const { resetDemoData, isOnline } = useCineLogStore();
  const hasCredentials = Boolean(settings.gasUrl && settings.passcode);

  return (
    <div className="app-shell">
      {settings.demoMode && (
        <div className="demo-banner" role="region" aria-label="Demo モード通知">
          <div className="demo-banner__inner">
            <span className="demo-banner__status">
              <span className="accent-dot" aria-hidden="true" />
              <span>DEMO MODE — ローカルモック表示中（GAS 未通信）</span>
            </span>
            <div className="demo-banner__actions">
              <button
                id="btn-demo-banner-reset"
                type="button"
                className="demo-banner__link"
                onClick={resetDemoData}
              >
                初期データに戻す
              </button>
              {activeTab !== 'settings' && (
                <button
                  id="btn-demo-banner-settings"
                  type="button"
                  className="demo-banner__link"
                  onClick={() => setActiveTab('settings')}
                >
                  設定を開く
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {!isOnline && (
        <div
          id="offline-status-banner"
          className="offline-banner"
          role="status"
          aria-live="polite"
        >
          <div className="offline-banner__inner">
            <span className="status-dot status-dot--offline" aria-hidden="true" />
            <span>
              オフライン閲覧モード — キャッシュ済みのログ・Watchlistを閲覧中（追加・編集・AI機能はオンライン時に利用できます）
            </span>
          </div>
        </div>
      )}

      <header className="masthead">
        <div className="masthead__inner">
          <div className="masthead__brand">
            <span className="masthead__wordmark">CINE LOG</span>
            <span className="masthead__edition">v2.0</span>
          </div>

          <nav className="desktop-nav" aria-label="メインナビゲーション">
            {NAV_ITEMS.map((item) => (
              <button
                key={item.id}
                id={`desktop-tab-${item.id}`}
                type="button"
                className="desktop-nav__btn"
                aria-current={activeTab === item.id ? 'page' : undefined}
                onClick={() => setActiveTab(item.id)}
              >
                {item.label}
              </button>
            ))}
          </nav>

          <div className="masthead__connection-pill" aria-live="polite">
            <span
              className={`status-dot ${
                settings.demoMode
                  ? 'status-dot--demo'
                  : !isOnline
                    ? 'status-dot--offline'
                    : hasCredentials
                      ? 'status-dot--connected'
                      : ''
              }`}
              aria-hidden="true"
            />
            <span>
              {settings.demoMode
                ? 'Demo'
                : !isOnline
                  ? 'オフライン'
                  : hasCredentials
                    ? 'GAS 設定済'
                    : '未接続'}
            </span>
          </div>
        </div>
      </header>

      <main
        className={`editorial-main ${
          activeTab === 'logs' ||
          activeTab === 'watchlist' ||
          activeTab === 'discover' ||
          activeTab === 'stats'
            ? 'editorial-main--wide'
            : ''
        }`.trim()}
      >
        {activeTab === 'settings' ? (
          <SettingsView settings={settings} onSettingsChange={onSettingsChange} />
        ) : activeTab === 'logs' ? (
          <LogsView
            onOpenSettings={() => setActiveTab('settings')}
            onEnableDemoMode={onEnableDemoMode}
          />
        ) : activeTab === 'watchlist' ? (
          <WatchlistView
            onOpenSettings={() => setActiveTab('settings')}
            onEnableDemoMode={onEnableDemoMode}
          />
        ) : activeTab === 'discover' ? (
          <DiscoverView
            onOpenSettings={() => setActiveTab('settings')}
            onEnableDemoMode={onEnableDemoMode}
          />
        ) : (
          <StatsView
            onOpenSettings={() => setActiveTab('settings')}
            onEnableDemoMode={onEnableDemoMode}
          />
        )}
      </main>

      <nav className="bottom-nav" aria-label="モバイルナビゲーション">
        <ul className="bottom-nav__list">
          {NAV_ITEMS.map((item) => (
            <li key={item.id} className="bottom-nav__item">
              <button
                id={`mobile-tab-${item.id}`}
                type="button"
                className="bottom-nav__btn"
                aria-current={activeTab === item.id ? 'page' : undefined}
                onClick={() => setActiveTab(item.id)}
              >
                {item.icon}
                <span className="bottom-nav__label">{item.label}</span>
              </button>
            </li>
          ))}
        </ul>
      </nav>
    </div>
  );
}

export function App() {
  const [settings, setSettings] = useState<ConnectionSettings>(() =>
    loadConnectionSettings()
  );
  const [activeTab, setActiveTab] = useState<NavTabId>(() => {
    const initial = loadConnectionSettings();
    return initial.gasUrl || initial.demoMode ? 'logs' : 'settings';
  });

  function handleEnableDemoMode() {
    const updated = saveConnectionSettings({
      ...settings,
      demoMode: true
    });
    setSettings(updated);
  }

  return (
    <CineLogProvider settings={settings}>
      <AppShellInner
        settings={settings}
        onSettingsChange={setSettings}
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        onEnableDemoMode={handleEnableDemoMode}
      />
    </CineLogProvider>
  );
}
