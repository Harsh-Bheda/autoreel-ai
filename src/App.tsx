import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  Clapperboard,
  History,
  Settings,
  SlidersHorizontal,
} from 'lucide-react';
import { OverviewTab } from './components/OverviewTab';
import { ScriptStudioTab } from './components/ScriptStudioTab';
import { ChannelConfigTab } from './components/ChannelConfigTab';
import { TopicHistoryTab } from './components/TopicHistoryTab';
import type {
  ChannelConfig,
  GitHubSettings,
  TabId,
  TopicHistoryEntry,
} from './types';
import { DEFAULT_CHANNEL_CONFIG, STORAGE_KEYS } from './utils/config';

const NAV_ITEMS: Array<{
  id: TabId;
  label: string;
  shortLabel: string;
  icon: typeof Activity;
}> = [
  { id: 'overview', label: 'Overview & Trigger', shortLabel: 'Overview', icon: Activity },
  { id: 'studio', label: 'Live Script Studio', shortLabel: 'Script Studio', icon: Clapperboard },
  { id: 'config', label: 'Channel Config', shortLabel: 'Config', icon: SlidersHorizontal },
  { id: 'history', label: 'Topic History', shortLabel: 'History', icon: History },
];

function loadSavedConfig(): ChannelConfig {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.channelConfig);
    if (!raw) return DEFAULT_CHANNEL_CONFIG;
    const parsed = JSON.parse(raw) as Partial<ChannelConfig>;
    return {
      ...DEFAULT_CHANNEL_CONFIG,
      ...parsed,
      dryRun: typeof parsed.dryRun === 'boolean' ? parsed.dryRun : DEFAULT_CHANNEL_CONFIG.dryRun,
    };
  } catch {
    return DEFAULT_CHANNEL_CONFIG;
  }
}

function loadSavedGitHubSettings(): GitHubSettings {
  try {
    return {
      repoPath: localStorage.getItem(STORAGE_KEYS.githubRepo) ?? '',
      token: localStorage.getItem(STORAGE_KEYS.githubToken) ?? '',
    };
  } catch {
    return { repoPath: '', token: '' };
  }
}

export default function App() {
  const [activeTab, setActiveTab] = useState<TabId>('overview');
  const [config, setConfig] = useState<ChannelConfig>(() => loadSavedConfig());
  const [githubSettings, setGitHubSettings] = useState<GitHubSettings>(() =>
    loadSavedGitHubSettings()
  );
  const [history, setHistory] = useState<TopicHistoryEntry[]>([]);
  const [isLoadingHistory, setIsLoadingHistory] = useState(true);
  const [historyError, setHistoryError] = useState<string | null>(null);

  const handleUpdateConfig = useCallback((next: ChannelConfig) => {
    setConfig(next);
    try {
      localStorage.setItem(STORAGE_KEYS.channelConfig, JSON.stringify(next));
    } catch {
      // ignore storage quota failures
    }
  }, []);

  const handleUpdateGitHubSettings = useCallback((next: GitHubSettings) => {
    setGitHubSettings(next);
    try {
      localStorage.setItem(STORAGE_KEYS.githubRepo, next.repoPath);
      if (next.token) {
        localStorage.setItem(STORAGE_KEYS.githubToken, next.token);
      } else {
        localStorage.removeItem(STORAGE_KEYS.githubToken);
      }
    } catch {
      // ignore storage quota failures
    }
  }, []);

  const handleClearGitHubToken = useCallback(() => {
    setGitHubSettings((prev) => ({ ...prev, token: '' }));
    try {
      localStorage.removeItem(STORAGE_KEYS.githubToken);
    } catch {
      // ignore storage failures
    }
  }, []);

  const fetchHistory = useCallback(async () => {
    setIsLoadingHistory(true);
    setHistoryError(null);
    try {
      const response = await fetch('/api/history');
      const data = (await response.json()) as {
        items?: TopicHistoryEntry[];
        error?: string;
      };
      if (!response.ok) {
        throw new Error(data.error || 'Could not load automation/history.json.');
      }
      setHistory(Array.isArray(data.items) ? data.items : []);
    } catch (err) {
      setHistoryError(err instanceof Error ? err.message : 'Unable to read topic history.');
    } finally {
      setIsLoadingHistory(false);
    }
  }, []);

  useEffect(() => {
    void fetchHistory();
  }, [fetchHistory]);

  const activeNav = NAV_ITEMS.find((item) => item.id === activeTab) ?? NAV_ITEMS[0];

  return (
    <div className="min-h-screen bg-[#0B0D11] text-[#F1F3F7] flex flex-col lg:flex-row">
      <aside
        aria-label="Primary navigation"
        className="hidden lg:flex lg:w-[248px] lg:shrink-0 lg:flex-col lg:justify-between border-r border-[#1E2430] bg-[#0F1218] px-4 py-6 lg:sticky lg:top-0 lg:h-screen"
      >
        <div className="space-y-8">
          <div className="px-2">
            <a
              href="#overview"
              onClick={(e) => {
                e.preventDefault();
                setActiveTab('overview');
              }}
              className="text-lg font-bold tracking-tight text-[#F1F3F7] whitespace-nowrap shrink-0"
            >
              AutoReel AI
            </a>
          </div>

          <nav role="tablist" aria-label="Dashboard sections" className="space-y-1">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  onClick={() => setActiveTab(item.id)}
                  className={`w-full flex items-center gap-3 h-10 px-3 rounded-md text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    isActive
                      ? 'bg-[#1B212D] text-[#F1F3F7]'
                      : 'text-[#8B96A8] hover:text-[#E5E9F0] hover:bg-[#151A23]'
                  }`}
                >
                  <Icon
                    className={`w-4 h-4 shrink-0 ${isActive ? 'text-[#E86A33]' : 'text-[#6E7A8E]'}`}
                    aria-hidden="true"
                  />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        <div className="border-t border-[#1E2430] pt-4 px-2 space-y-1 text-xs text-[#6E7A8E]">
          <div className="font-medium text-[#A6B0C2] tabular-nums">6:00 PM IST schedule</div>
          <div>{config.dryRun ? 'Dry-Run preview active' : 'Live publishing enabled'}</div>
        </div>
      </aside>

      <div className="flex-1 flex flex-col min-w-0">
        <header className="sticky top-0 z-20 border-b border-[#1E2430] bg-[#0B0D11]/95 backdrop-blur-sm">
          <div className="h-14 px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3 min-w-0">
              <span className="lg:hidden text-base font-bold tracking-tight text-[#F1F3F7] whitespace-nowrap shrink-0">
                AutoReel AI
              </span>
              <span className="lg:hidden text-[#3A4356]" aria-hidden="true">
                /
              </span>
              <div className="hidden lg:flex items-center gap-2 text-sm text-[#8B96A8]">
                <span>AutoReel AI</span>
                <span aria-hidden="true">/</span>
                <span className="text-[#F1F3F7] font-medium whitespace-nowrap">
                  {activeNav.label}
                </span>
              </div>
              <span className="lg:hidden text-sm font-medium text-[#CBD2DF] truncate">
                {activeNav.shortLabel}
              </span>
            </div>

            {activeTab !== 'studio' ? (
              <button
                key="header-cta-studio"
                type="button"
                onClick={() => setActiveTab('studio')}
                className="h-9 px-3.5 rounded-md bg-[#E86A33] hover:bg-[#D85C26] text-xs font-semibold text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                New Script Test
              </button>
            ) : (
              <button
                key="header-cta-config"
                type="button"
                onClick={() => setActiveTab('config')}
                className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-md border border-[#2B3342] bg-[#181D27] hover:bg-[#202633] text-xs font-medium text-[#E5E9F0] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Settings className="w-3.5 h-3.5" aria-hidden="true" />
                Channel Config
              </button>
            )}
          </div>

          <nav
            role="tablist"
            aria-label="Mobile dashboard sections"
            className="lg:hidden flex items-center gap-1 px-3 pb-2 overflow-x-auto"
          >
            {NAV_ITEMS.map((item) => {
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  onClick={() => setActiveTab(item.id)}
                  className={`h-9 px-3 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    isActive
                      ? 'bg-[#1B212D] text-[#F1F3F7]'
                      : 'text-[#8B96A8] hover:text-[#E5E9F0]'
                  }`}
                >
                  {item.shortLabel}
                </button>
              );
            })}
          </nav>
        </header>

        <main className="flex-1 w-full max-w-[1200px] mx-auto px-4 sm:px-6 lg:px-8 py-5 lg:py-7">
          <div className="mb-5">
            <h1 className="text-2xl sm:text-[28px] font-bold tracking-tight text-[#F1F3F7]">
              {activeNav.label}
            </h1>
          </div>

          {activeTab === 'overview' ? (
            <OverviewTab
              config={config}
              githubSettings={githubSettings}
              onUpdateGitHubSettings={handleUpdateGitHubSettings}
              onClearGitHubToken={handleClearGitHubToken}
              onNavigateTab={(tab) => setActiveTab(tab)}
              historyCount={history.length}
            />
          ) : null}

          {activeTab === 'studio' ? (
            <ScriptStudioTab config={config} history={history} />
          ) : null}

          {activeTab === 'config' ? (
            <ChannelConfigTab config={config} onChangeConfig={handleUpdateConfig} />
          ) : null}

          {activeTab === 'history' ? (
            <TopicHistoryTab
              history={history}
              isLoading={isLoadingHistory}
              errorMessage={historyError}
              onRefresh={() => void fetchHistory()}
            />
          ) : null}
        </main>
      </div>
    </div>
  );
}
