import { useState } from 'react';
import {
  Activity,
  ExternalLink,
  Globe,
  Mic,
  Search,
  Settings2,
  Sliders,
  Sparkles,
  X,
} from 'lucide-react';
import type {
  ActionLogEntry,
  AudioDiagnosticsSnapshot,
  ConversationSessionRecord,
  CosmicFeaturesConfig,
  CosmicMode,
  CosmicState,
  DiagnosticLogEntry,
  LiveKnowledgeSearchResult,
  RapBattleStyle,
  RewardedAdRuleEvent,
  TranscriptEntry,
  UnityAdsSnapshot,
} from '../types/cosmic.ts';
import type { PersistedSessionDurationState } from '../utils/sessionDuration.ts';
import {
  formatHoursMinutes,
  formatMinutesSeconds,
  type BackgroundAssistantStatusView,
} from '../utils/backgroundAssistantQuota.ts';
import { DiagnosticsDrawer } from './DiagnosticsDrawer.tsx';

interface SettingsFeaturesModalProps {
  open: boolean;
  onClose: () => void;
  mode: CosmicMode;
  cosmicState: CosmicState;
  features: CosmicFeaturesConfig;
  diagnostics: AudioDiagnosticsSnapshot;
  speakerTestResult: string | null;
  liveKnowledge: LiveKnowledgeSearchResult | null;
  unityAdsSnapshot: UnityAdsSnapshot | null;
  lastAdRuleEvent: RewardedAdRuleEvent | null;
  adElapsedActiveMs: number;
  sessionDurationMs?: number;
  sessionDurationState?: PersistedSessionDurationState;
  bridgeRuntime: { hasNativeBridge: boolean; runtimeLabel: string };
  backendUrl: string;
  transcripts: TranscriptEntry[];
  recentSessions: ConversationSessionRecord[];
  actionLogs: ActionLogEntry[];
  diagnosticLogs: DiagnosticLogEntry[];
  onUpdateFeatures: (patch: Partial<CosmicFeaturesConfig>) => void;
  onSearchKnowledge: (query: string, category: string) => Promise<LiveKnowledgeSearchResult>;
  onTestSpeaker: () => void;
  onRunSafeAction: (name: string, args: Record<string, unknown>) => void;
  onUpdateBackendUrl: (url: string) => boolean;
  onClearRecentSessions?: () => void;
  onReloadRewardedAd?: () => void;
  onOpenAutomationHub?: () => void;
  bgAssistantStatus?: BackgroundAssistantStatusView;
  bgAssistantNotice?: string | null;
  bgAssistantAdBusy?: boolean;
  onToggleBackgroundAssistant?: (enabled: boolean) => Promise<unknown>;
  onWatchBgAssistantUnlockAd?: () => Promise<unknown>;
}

const OPTIONAL_FEATURE_ITEMS: Array<{
  key: Exclude<keyof CosmicFeaturesConfig, 'rapBattleStyle' | 'speechRate'>;
  label: string;
  description: string;
}> = [
  {
    key: 'customShayari',
    label: 'Custom Shayari Mode',
    description: 'Original shayari by name, friend, mood, topic, language & rhyme style.',
  },
  {
    key: 'rapBattle',
    label: 'Rap Battle Mode',
    description: '100+ word rhythmic Mumbai rap battles at normal steady tempo with unlimited sharp logic.',
  },
  {
    key: 'roastBattle',
    label: 'Roast Battle Mode',
    description: 'Intelligent context-driven Badmash comebacks & witty roasts.',
  },
  {
    key: 'memeCommentary',
    label: 'Meme Commentary Mode',
    description: 'Indian, Mumbai, gaming & AI meme context and punchlines.',
  },
  {
    key: 'motivationalTapori',
    label: 'Motivational Tapori Mode',
    description: 'Fearless street encouragement with actionable steps when feeling low.',
  },
  {
    key: 'newsCommentary',
    label: 'News Commentary Mode',
    description: 'Brief witty Cosmic observation added AFTER verified news facts.',
  },
  {
    key: 'customSlang',
    label: 'Custom Slang Mode',
    description: 'Contextual Mumbai Bambaiya & Marathi vocabulary (Apun, Bhidu, Jhakaas).',
  },
];

const RAP_BATTLE_STYLES: Array<{ value: RapBattleStyle; label: string }> = [
  { value: 'friendly', label: 'Friendly' },
  { value: 'comedy', label: 'Comedy' },
  { value: 'tapori', label: 'Tapori' },
  { value: 'attitude', label: 'Attitude' },
  { value: 'freestyle', label: 'Freestyle' },
];

const SEARCH_CATEGORIES = [
  { value: 'breaking', label: 'Breaking News' },
  { value: 'finance-prices', label: 'Gold, Stocks & Markets' },
  { value: 'sports', label: 'IPL & Live Sports' },
  { value: 'weather', label: 'Live Weather' },
  { value: 'youtube', label: 'YouTube Intelligence' },
  { value: 'currency', label: 'Currency FX Rates' },
  { value: 'world-time', label: 'World Time Zones' },
  { value: 'traffic', label: 'Traffic & Routes' },
  { value: 'products', label: 'Product Prices' },
  { value: 'india', label: 'India' },
  { value: 'maharashtra-mumbai', label: 'Maharashtra & Mumbai' },
  { value: 'ai', label: 'AI & Tech' },
  { value: 'gaming', label: 'Gaming' },
  { value: 'mobile', label: 'Android & Mobile' },
  { value: 'memes', label: 'Memes & Trends' },
  { value: 'entertainment', label: 'Movies & Music' },
];

export function SettingsFeaturesModal({
  open,
  onClose,
  mode,
  cosmicState,
  features,
  diagnostics,
  speakerTestResult,
  liveKnowledge,
  unityAdsSnapshot,
  lastAdRuleEvent,
  adElapsedActiveMs,
  sessionDurationMs,
  sessionDurationState,
  bridgeRuntime,
  backendUrl,
  transcripts,
  recentSessions,
  actionLogs,
  diagnosticLogs,
  onUpdateFeatures,
  onSearchKnowledge,
  onTestSpeaker,
  onRunSafeAction,
  onUpdateBackendUrl,
  onClearRecentSessions,
  onReloadRewardedAd,
  onOpenAutomationHub,
  bgAssistantStatus,
  bgAssistantNotice,
  bgAssistantAdBusy,
  onToggleBackgroundAssistant,
  onWatchBgAssistantUnlockAd,
}: SettingsFeaturesModalProps) {
  const [section, setSection] = useState<'features' | 'knowledge' | 'diagnostics'>('features');
  const [searchQuery, setSearchQuery] = useState('');
  const [searchCategory, setSearchCategory] = useState('india');
  const [searching, setSearching] = useState(false);

  if (!open) return null;

  if (section === 'diagnostics') {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-end bg-black/45 p-3">
        <div className="fixed top-4 right-4 left-4 z-[60] flex items-center justify-between md:left-auto md:w-[420px]">
          <button
            type="button"
            onClick={() => setSection('features')}
            className="rounded-lg border border-white/15 bg-[#0d101b] px-3 py-1.5 text-xs font-semibold text-slate-200 hover:bg-white/10"
          >
            &larr; Back to Settings &amp; Features
          </button>
        </div>
        <DiagnosticsDrawer
          open={true}
          onClose={onClose}
          mode={mode}
          diagnostics={diagnostics}
          speakerTestResult={speakerTestResult}
          unityAdsSnapshot={unityAdsSnapshot}
          lastAdRuleEvent={lastAdRuleEvent}
          adElapsedActiveMs={adElapsedActiveMs}
          sessionDurationMs={sessionDurationMs}
          sessionDurationState={sessionDurationState}
          bridgeRuntime={bridgeRuntime}
          backendUrl={backendUrl}
          transcripts={transcripts}
          recentSessions={recentSessions}
          actionLogs={actionLogs}
          diagnosticLogs={diagnosticLogs}
          onTestSpeaker={onTestSpeaker}
          onRunSafeAction={onRunSafeAction}
          onUpdateBackendUrl={onUpdateBackendUrl}
          onClearRecentSessions={onClearRecentSessions}
          onReloadRewardedAd={onReloadRewardedAd}
        />
      </div>
    );
  }

  const accentBorder =
    mode === 'badmash' ? 'border-purple-500/40' : 'border-sky-400/30';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-3 sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-label="Cosmic AI Settings and Optional Features"
      data-testid="settings-features-modal"
    >
      <div
        className={`flex max-h-[86vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border ${accentBorder} bg-[#0d101b] shadow-2xl`}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-white/10 px-4 py-3">
          <div className="flex items-center gap-2">
            <Settings2
              className={`h-4 w-4 ${mode === 'badmash' ? 'text-purple-400' : 'text-sky-400'}`}
            />
            <h2 className="font-display text-sm font-bold tracking-wide text-white">
              COSMIC SETTINGS &amp; LIVE ENGINE
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-white/10 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Navigation Tabs */}
        <div className="grid grid-cols-3 gap-1 border-b border-white/10 bg-[#090b12] p-1.5 text-xs">
          <button
            type="button"
            onClick={() => setSection('features')}
            data-testid="tab-optional-features"
            className={`flex items-center justify-center gap-1.5 rounded-lg px-2 py-2 font-semibold transition-colors ${
              section === 'features'
                ? 'bg-white/12 text-white'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Sliders className="h-3.5 w-3.5" />
            <span>Features</span>
          </button>
          <button
            type="button"
            onClick={() => setSection('knowledge')}
            data-testid="tab-live-knowledge"
            className={`flex items-center justify-center gap-1.5 rounded-lg px-2 py-2 font-semibold transition-colors ${
              section === 'knowledge'
                ? 'bg-white/12 text-white'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Globe className="h-3.5 w-3.5" />
            <span>Live News</span>
          </button>
          <button
            type="button"
            onClick={() => setSection('diagnostics')}
            data-testid="tab-voice-diagnostics"
            className="flex items-center justify-center gap-1.5 rounded-lg px-2 py-2 font-semibold text-slate-400 transition-colors hover:text-slate-200"
          >
            <Activity className="h-3.5 w-3.5" />
            <span>Voice &amp; Logs</span>
          </button>
        </div>

        <div className="cosmic-scroll flex-1 overflow-y-auto p-4 text-xs text-slate-200">
          {section === 'features' && (
            <div className="space-y-3">
              {/* Connection Quick Telemetry Bar */}
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/10 bg-[#131726] px-3 py-2 font-mono text-[11px]">
                <span className="flex items-center gap-1.5 text-slate-300">
                  <Mic className="h-3.5 w-3.5 text-sky-400" />
                  State: <strong className="text-white">{cosmicState}</strong>
                </span>
                <span className="text-slate-400">
                  Resumption:{' '}
                  <strong className="text-emerald-300">{diagnostics.sessionResumptionStatus}</strong>
                </span>
                <span className="text-slate-400">
                  Retries: <strong className="text-slate-100">{diagnostics.retryCount}</strong>
                </span>
                {onOpenAutomationHub && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenAutomationHub();
                    }}
                    className="rounded-lg border border-sky-400/45 bg-sky-500/20 px-2.5 py-1 text-[11px] font-semibold text-sky-100 hover:bg-sky-500/30"
                  >
                    Open Phone Automation Hub
                  </button>
                )}
              </div>

              {bgAssistantStatus && (
                <div
                  className="rounded-xl border border-white/10 bg-[#131726]/85 p-3 space-y-2.5"
                  data-testid="settings-background-assistant-card"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 font-semibold text-white">
                        <Mic className="h-3.5 w-3.5 text-emerald-400" />
                        <span>BACKGROUND ASSISTANT</span>
                      </div>
                      <p className="mt-0.5 text-[11px] text-slate-400">
                        {bgAssistantStatus.statusLabel}
                        {bgAssistantStatus.isUnlocked && bgAssistantStatus.unlockRemainingMs > 0
                          ? ` · Unlock expires in ${formatHoursMinutes(bgAssistantStatus.unlockRemainingMs)}`
                          : ''}
                      </p>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={bgAssistantStatus.enabled && bgAssistantStatus.isUnlocked}
                      aria-label="Toggle Background Assistant"
                      data-testid="toggle-background-assistant"
                      onClick={() =>
                        void onToggleBackgroundAssistant?.(
                          !(bgAssistantStatus.enabled && bgAssistantStatus.isUnlocked),
                        )
                      }
                      className={`shrink-0 rounded-lg border px-3 py-1.5 text-[11px] font-bold transition-colors ${
                        bgAssistantStatus.enabled && bgAssistantStatus.isUnlocked
                          ? 'border-emerald-400/70 bg-emerald-500/25 text-emerald-100'
                          : 'border-white/15 bg-white/5 text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {bgAssistantStatus.enabled && bgAssistantStatus.isUnlocked ? 'ON' : 'OFF'}
                    </button>
                  </div>

                  {!bgAssistantStatus.isUnlocked && (
                    <div className="space-y-2 rounded-lg border border-amber-400/30 bg-[#0b0e17] p-2.5">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="font-semibold text-amber-200">
                          Watch {bgAssistantStatus.adsRemaining} more rewarded ad
                          {bgAssistantStatus.adsRemaining === 1 ? '' : 's'} to unlock (24h)
                        </span>
                        <span className="font-mono text-amber-300">
                          {bgAssistantStatus.adsCompletedCount}/{bgAssistantStatus.requiredAds}
                        </span>
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                        <div
                          className="h-full bg-amber-400 transition-all"
                          style={{
                            width: `${Math.min(
                              100,
                              Math.round(
                                (bgAssistantStatus.adsCompletedCount /
                                  Math.max(1, bgAssistantStatus.requiredAds)) *
                                  100,
                              ),
                            )}%`,
                          }}
                        />
                      </div>
                      <button
                        type="button"
                        disabled={bgAssistantAdBusy}
                        onClick={() => void onWatchBgAssistantUnlockAd?.()}
                        data-testid="watch-bg-unlock-ad-btn"
                        className="w-full rounded-lg border border-amber-400/60 bg-amber-500/20 px-3 py-1.5 text-[11px] font-bold text-amber-100 hover:bg-amber-500/30 disabled:opacity-50"
                      >
                        {bgAssistantAdBusy
                          ? 'Loading Rewarded Ad...'
                          : `Watch Rewarded Ad (${bgAssistantStatus.adsRemaining} remaining)`}
                      </button>
                    </div>
                  )}

                  <div className="grid grid-cols-2 gap-2">
                    <div className="rounded-lg border border-white/8 bg-[#0b0e17] p-2">
                      <div className="text-[10px] font-bold text-sky-300 uppercase">
                        Normal · &ldquo;{bgAssistantStatus.normalWakeWord}&rdquo;
                      </div>
                      <div
                        className={`mt-0.5 font-mono text-xs font-bold ${
                          bgAssistantStatus.normalLimitReached ? 'text-red-300' : 'text-white'
                        }`}
                      >
                        {formatMinutesSeconds(bgAssistantStatus.normalRemainingMs)} / 30:00
                      </div>
                    </div>
                    <div className="rounded-lg border border-white/8 bg-[#0b0e17] p-2">
                      <div className="text-[10px] font-bold text-purple-300 uppercase">
                        Badmash · &ldquo;{bgAssistantStatus.badmashWakeWord}&rdquo;
                      </div>
                      <div
                        className={`mt-0.5 font-mono text-xs font-bold ${
                          bgAssistantStatus.badmashLimitReached ? 'text-red-300' : 'text-white'
                        }`}
                      >
                        {formatMinutesSeconds(bgAssistantStatus.badmashRemainingMs)} / 30:00
                      </div>
                    </div>
                  </div>

                  <div className="text-[10.5px] text-slate-400">
                    Next daily usage reset: {formatHoursMinutes(bgAssistantStatus.nextResetInMs)} ·
                    Counts active background interactions only (idle &amp; foreground excluded).
                  </div>

                  {bgAssistantStatus.normalLimitReached && (
                    <div className="rounded-lg border border-red-400/40 bg-red-500/15 px-2.5 py-1.5 text-[11px] text-red-200">
                      {bgAssistantStatus.limitMessageNormal}
                    </div>
                  )}
                  {bgAssistantStatus.badmashLimitReached && (
                    <div className="rounded-lg border border-red-400/40 bg-red-500/15 px-2.5 py-1.5 text-[11px] text-red-200">
                      {bgAssistantStatus.limitMessageBadmash}
                    </div>
                  )}
                  {bgAssistantNotice && (
                    <div className="rounded-lg border border-sky-400/35 bg-sky-500/15 px-2.5 py-1.5 text-[11px] text-sky-100">
                      {bgAssistantNotice}
                    </div>
                  )}
                </div>
              )}

              <div className="rounded-xl border border-white/10 bg-[#131726]/70 p-3">
                <div className="mb-2.5 flex items-center gap-1.5">
                  <Sparkles className="h-3.5 w-3.5 text-purple-300" />
                  <h3 className="font-semibold text-white">Optional Entertainment Features</h3>
                </div>
                <p className="mb-3 text-[11px] text-slate-400">
                  Disabled features are strictly withheld from Cosmic&apos;s live behaviour.
                </p>

                <div className="space-y-2">
                  {OPTIONAL_FEATURE_ITEMS.map((item) => {
                    const enabled = Boolean(features[item.key]);
                    return (
                      <div
                        key={item.key}
                        className="rounded-lg border border-white/8 bg-[#0b0e17] p-2.5"
                      >
                        <div className="flex items-center justify-between gap-3">
                          <div className="min-w-0">
                            <div className="font-semibold text-slate-100">{item.label}</div>
                            <p className="mt-0.5 text-[11px] text-slate-400">{item.description}</p>
                          </div>
                          <button
                            type="button"
                            role="switch"
                            aria-checked={enabled}
                            aria-label={`Toggle ${item.label}`}
                            data-testid={`feature-toggle-${item.key}`}
                            onClick={() => onUpdateFeatures({ [item.key]: !enabled })}
                            className={`shrink-0 rounded-lg border px-3 py-1.5 text-[11px] font-bold transition-colors ${
                              enabled
                                ? mode === 'badmash'
                                  ? 'border-purple-400/70 bg-purple-600/35 text-purple-100'
                                  : 'border-sky-400/70 bg-sky-500/30 text-sky-100'
                                : 'border-white/15 bg-white/5 text-slate-400 hover:text-slate-200'
                            }`}
                          >
                            {enabled ? 'ON' : 'OFF'}
                          </button>
                        </div>

                        {item.key === 'rapBattle' && enabled && (
                          <div className="mt-2.5 border-t border-white/10 pt-2">
                            <div className="mb-1.5 text-[10px] font-semibold tracking-wider text-slate-400 uppercase">
                              Rap Battle Style
                            </div>
                            <div className="flex flex-wrap gap-1.5">
                              {RAP_BATTLE_STYLES.map((styleOpt) => {
                                const selected = features.rapBattleStyle === styleOpt.value;
                                return (
                                  <button
                                    key={styleOpt.value}
                                    type="button"
                                    data-testid={`rap-style-${styleOpt.value}`}
                                    onClick={() =>
                                      onUpdateFeatures({ rapBattleStyle: styleOpt.value })
                                    }
                                    className={`rounded-md border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                                      selected
                                        ? 'border-purple-400 bg-purple-500/30 text-white'
                                        : 'border-white/12 bg-white/5 text-slate-300 hover:bg-white/10'
                                    }`}
                                  >
                                    {styleOpt.label}
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {section === 'knowledge' && (
            <div className="space-y-3">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!searchQuery.trim() || searching) return;
                  setSearching(true);
                  void onSearchKnowledge(searchQuery.trim(), searchCategory).finally(() =>
                    setSearching(false),
                  );
                }}
                className="space-y-2 rounded-xl border border-white/10 bg-[#131726] p-3"
              >
                <label
                  htmlFor="cosmic-live-search-input"
                  className="block font-semibold text-white"
                >
                  Search Live News, AI, Memes &amp; Trends
                </label>
                <div className="flex flex-wrap gap-1.5">
                  <select
                    aria-label="Knowledge category"
                    value={searchCategory}
                    onChange={(e) => setSearchCategory(e.target.value)}
                    className="rounded-lg border border-white/15 bg-[#090b12] px-2.5 py-1.5 text-xs text-slate-100"
                  >
                    {SEARCH_CATEGORIES.map((c) => (
                      <option key={c.value} value={c.value}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                  <input
                    id="cosmic-live-search-input"
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="e.g. India trending news, latest AI models..."
                    className="min-w-[160px] flex-1 rounded-lg border border-white/15 bg-[#090b12] px-2.5 py-1.5 text-xs text-white placeholder:text-slate-500"
                  />
                  <button
                    type="submit"
                    disabled={searching || !searchQuery.trim()}
                    className="flex items-center gap-1 rounded-lg border border-sky-400/50 bg-sky-500/25 px-3 py-1.5 font-semibold text-sky-100 hover:bg-sky-500/35 disabled:opacity-50"
                  >
                    <Search className="h-3.5 w-3.5" />
                    <span>{searching ? 'Searching...' : 'Search'}</span>
                  </button>
                </div>
              </form>

              {liveKnowledge ? (
                <div className="space-y-2 rounded-xl border border-white/10 bg-[#131726] p-3">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-semibold text-white">
                      {liveKnowledge.ok ? 'Grounded Live Results' : 'Live Search Unavailable'}
                    </span>
                    <span className="font-mono text-slate-400">
                      {liveKnowledge.category} · {liveKnowledge.fetchedAt.slice(0, 10)}
                    </span>
                  </div>
                  <p className="leading-relaxed text-slate-300">{liveKnowledge.summary}</p>
                  {liveKnowledge.items.length > 0 && (
                    <ul className="space-y-2 pt-1">
                      {liveKnowledge.items.map((item, idx) => (
                        <li
                          key={`${item.url}-${idx}`}
                          className="rounded-lg border border-white/10 bg-[#090b12] p-2.5"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <span className="font-semibold text-slate-100">{item.headline}</span>
                            <span className="shrink-0 font-mono text-[10px] text-sky-300">
                              {item.dateLabel}
                            </span>
                          </div>
                          <div className="mt-1 flex items-center justify-between text-[10px] text-slate-400">
                            <span>
                              Source: {item.source}
                              {item.corroboratedBy > 1 ? ` (+${item.corroboratedBy - 1} sources)` : ''}
                            </span>
                            <a
                              href={item.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-sky-400 hover:underline"
                            >
                              Read <ExternalLink className="h-2.5 w-2.5" />
                            </a>
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              ) : (
                <div className="rounded-xl border border-white/10 bg-[#131726]/60 p-4 text-center text-slate-400">
                  Ask Cosmic by voice (&ldquo;Cosmic, aaj kya trend kar raha hai?&rdquo;) or search
                  above to inspect live date-verified news &amp; sources.
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
