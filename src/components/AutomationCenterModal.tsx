import { useState } from 'react';
import {
  Activity,
  BatteryCharging,
  Bell,
  Bot,
  Camera,
  CheckCircle2,
  Clock,
  ExternalLink,
  Eye,
  FileText,
  Flashlight,
  Globe,
  History,
  Layers,
  Lock,
  Music,
  Pause,
  Play,
  RefreshCw,
  Send,
  ShieldAlert,
  ShieldCheck,
  SkipBack,
  SkipForward,
  Smartphone,
  StopCircle,
  Trash2,
  Volume2,
  Wifi,
  X,
} from 'lucide-react';
import type {
  AutomationHistoryEntry,
  AutomationRuntimeStatus,
  CosmicMode,
  LiveAlertRule,
  LiveKnowledgeSearchResult,
} from '../types/cosmic.ts';
import {
  formatHoursMinutes,
  formatMinutesSeconds,
  type BackgroundAssistantStatusView,
} from '../utils/backgroundAssistantQuota.ts';

interface AutomationCenterModalProps {
  open: boolean;
  onClose: () => void;
  mode: CosmicMode;
  hasNativeBridge: boolean;
  automationStatus: AutomationRuntimeStatus | null;
  automationHistory: AutomationHistoryEntry[];
  liveKnowledge: LiveKnowledgeSearchResult | null;
  liveAlerts: LiveAlertRule[];
  onRunSafeAction: (name: string, args: Record<string, unknown>) => void;
  onStopAllAutomation: () => Promise<unknown>;
  onStartBackgroundAssistant: (showOverlay: boolean) => Promise<unknown>;
  onStopBackgroundAssistant: () => Promise<unknown>;
  onOpenNativeControlCenter: () => Promise<unknown>;
  onClearHistory: () => Promise<unknown>;
  onUpdateBlockedApps: (packages: string[]) => Promise<unknown>;
  onRunLiveEngineSearch?: (
    route: 'search' | 'weather' | 'sports' | 'youtube' | 'currency' | 'world-time',
    query: string,
  ) => Promise<LiveKnowledgeSearchResult>;
  onAddLiveAlert?: (payload: {
    category: LiveAlertRule['category'];
    title: string;
    query: string;
    city?: string;
    intervalMinutes: number;
  }) => Promise<unknown>;
  onToggleLiveAlert?: (alertId: string, enabled: boolean) => Promise<unknown>;
  onDeleteLiveAlert?: (alertId: string) => Promise<unknown>;
  onRunLiveAlertNow?: (alertId: string) => Promise<unknown>;
  onRefresh: () => Promise<unknown>;
  bgAssistantStatus?: BackgroundAssistantStatusView;
  bgAssistantNotice?: string | null;
  bgAssistantAdBusy?: boolean;
  onWatchBgAssistantUnlockAd?: () => Promise<unknown>;
}

const DEFAULT_PROTECTED_APPS = [
  'com.google.android.apps.nbu.paisa.user',
  'com.phonepe.app',
  'net.one97.paytm',
  'in.org.npci.upiapp',
  'com.android.packageinstaller',
  'com.google.android.packageinstaller',
];

export function AutomationCenterModal({
  open,
  onClose,
  mode,
  hasNativeBridge,
  automationStatus,
  automationHistory,
  liveKnowledge,
  liveAlerts,
  onRunSafeAction,
  onStopAllAutomation,
  onStartBackgroundAssistant,
  onStopBackgroundAssistant,
  onOpenNativeControlCenter,
  onClearHistory,
  onUpdateBlockedApps,
  onRunLiveEngineSearch,
  onAddLiveAlert,
  onToggleLiveAlert,
  onDeleteLiveAlert,
  onRunLiveAlertNow,
  onRefresh,
  bgAssistantStatus,
  bgAssistantNotice,
  bgAssistantAdBusy,
  onWatchBgAssistantUnlockAd,
}: AutomationCenterModalProps) {
  const [tab, setTab] = useState<'controls' | 'live' | 'permissions' | 'history' | 'safety'>(
    'controls',
  );
  const [commandInput, setCommandInput] = useState('');
  const [torchOn, setTorchOn] = useState(false);
  const [blockedPkgInput, setBlockedPkgInput] = useState('');
  const [liveRoute, setLiveRoute] = useState<
    'search' | 'weather' | 'sports' | 'youtube' | 'currency' | 'world-time'
  >('weather');
  const [liveQueryInput, setLiveQueryInput] = useState('');
  const [liveBusy, setLiveBusy] = useState(false);
  const [alertCategory, setAlertCategory] = useState<LiveAlertRule['category']>('weather');
  const [alertTitleInput, setAlertTitleInput] = useState('');
  const [alertQueryInput, setAlertQueryInput] = useState('');
  const [alertCityInput, setAlertCityInput] = useState('Mumbai');
  const [alertInterval, setAlertInterval] = useState(60);
  const [alertFeedback, setAlertFeedback] = useState<string | null>(null);

  if (!open) return null;

  const isBadmash = mode === 'badmash';
  const perms = automationStatus?.permissions;
  const blockedApps = automationStatus?.blockedApps ?? DEFAULT_PROTECTED_APPS;
  const isBgRunning = Boolean(automationStatus?.backgroundServiceRunning);
  const isAutomating = Boolean(automationStatus?.isAutomating);

  const permissionItems: Array<{ label: string; detail: string; granted: boolean }> = [
    {
      label: 'Accessibility Automation Service',
      detail: 'Inspects non-password UI trees, taps buttons, scrolls & helps automate apps.',
      granted: Boolean(perms?.accessibilityEnabled),
    },
    {
      label: 'Microphone Access',
      detail: 'Activated only when you start Voice Mode or Voice Commands.',
      granted: Boolean(perms?.microphoneGranted),
    },
    {
      label: 'Contacts Lookup',
      detail: 'Resolves contact names on-device before calls or WhatsApp messages.',
      granted: Boolean(perms?.contactsGranted),
    },
    {
      label: 'Phone Call Permission',
      detail: 'Places confirmed calls when approved; dialer stays available otherwise.',
      granted: Boolean(perms?.callPhoneGranted),
    },
    {
      label: 'Calendar Access',
      detail: 'Reads upcoming events on-device for briefings and meeting questions.',
      granted: Boolean(perms?.calendarGranted),
    },
    {
      label: 'Notifications (STOP Bar)',
      detail: 'Displays persistent notification with immediate STOP action.',
      granted: Boolean(perms?.notificationsGranted),
    },
    {
      label: 'Floating Overlay (Draw Over Apps)',
      detail: 'Shows draggable Speak / Hub / STOP pill over other apps.',
      granted: Boolean(perms?.overlayGranted),
    },
    {
      label: 'Modify System Settings',
      detail: 'Adjusts screen brightness & screen timeout directly.',
      granted: Boolean(perms?.writeSettingsGranted),
    },
    {
      label: 'Battery Optimization Exemption',
      detail: 'Allows background multi-step automations to finish safely.',
      granted: Boolean(perms?.batteryOptimizationIgnored),
    },
    {
      label: 'Screen Capture Consent',
      detail: 'OS per-session consent for screen recording or capture.',
      granted: Boolean(perms?.screenCaptureConsentActive),
    },
  ];

  const handleRunCommand = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = commandInput.trim();
    if (!trimmed) return;
    setCommandInput('');
    onRunSafeAction('runMultiStepAutomation', { command: trimmed });
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="COSMIC AI Phone Control and Automation Center"
      data-testid="automation-center-modal"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-3 sm:p-5"
    >
      <div
        className={`flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border bg-[#0b101d] text-slate-100 shadow-2xl ${
          isBadmash ? 'border-rose-500/45' : 'border-sky-400/35'
        }`}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-white/10 px-4 py-3">
          <div className="flex items-center gap-2.5">
            <span
              className={`flex h-9 w-9 items-center justify-center rounded-xl border ${
                isBadmash
                  ? 'border-rose-400/45 bg-rose-500/15 text-rose-300'
                  : 'border-sky-400/45 bg-sky-500/15 text-sky-300'
              }`}
            >
              <Smartphone className="h-4.5 w-4.5" />
            </span>
            <div>
              <h2 className="font-display text-sm font-bold tracking-wide text-white uppercase">
                Phone Control &amp; Automation Hub
              </h2>
              <p className="font-mono text-[10px] text-slate-400">
                {hasNativeBridge
                  ? isBgRunning
                    ? 'Android Native Engine · Background Service Active'
                    : 'Android Native Engine Ready'
                  : 'Web Preview · Full Device Control runs inside COSMIC Android APK'}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => void onRefresh()}
              aria-label="Refresh automation status"
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/10 text-slate-300 hover:bg-white/10"
            >
              <RefreshCw className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close automation hub"
              className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-white/10 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Emergency Stop + Command Input */}
        <div className="space-y-2.5 border-b border-white/10 bg-[#080c17] px-4 py-3">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              data-testid="stop-all-automation-button"
              onClick={() => void onStopAllAutomation()}
              className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-red-600 px-4 py-2 text-xs font-bold text-white shadow-lg transition hover:bg-red-500"
            >
              <StopCircle className="h-4 w-4" />
              <span>
                {isAutomating || isBgRunning ? 'STOP ALL AUTOMATION NOW' : 'STOP ALL AUTOMATION'}
              </span>
            </button>

            {hasNativeBridge && (
              <button
                type="button"
                onClick={() => void onOpenNativeControlCenter()}
                className="flex items-center gap-1.5 rounded-xl border border-sky-400/45 bg-sky-500/20 px-3 py-2 text-xs font-semibold text-sky-100 hover:bg-sky-500/30"
              >
                <Layers className="h-3.5 w-3.5" />
                <span>Native Compose Hub</span>
              </button>
            )}
          </div>

          <form onSubmit={handleRunCommand} className="flex items-center gap-2">
            <input
              type="text"
              value={commandInput}
              onChange={(e) => setCommandInput(e.target.value)}
              placeholder="e.g. YouTube kholo aur CarryMinati latest video play karo..."
              className="min-w-0 flex-1 rounded-xl border border-white/15 bg-[#0e1424] px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:border-sky-400/60 focus:outline-none"
            />
            <button
              type="submit"
              disabled={!commandInput.trim()}
              className="flex items-center gap-1 rounded-xl bg-sky-500 px-3.5 py-2 text-xs font-bold text-slate-950 hover:bg-sky-400 disabled:opacity-50"
            >
              <Send className="h-3.5 w-3.5" />
              <span>Run</span>
            </button>
          </form>
        </div>

        {/* Navigation Tabs */}
        <div className="grid grid-cols-5 gap-1 border-b border-white/10 bg-[#090d18] p-1.5 text-[10.5px]">
          <button
            type="button"
            onClick={() => setTab('controls')}
            className={`flex items-center justify-center gap-1 rounded-lg py-2 font-semibold ${
              tab === 'controls' ? 'bg-white/12 text-white' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Activity className="h-3.5 w-3.5" />
            <span>Controls</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('live')}
            data-testid="tab-live-alerts"
            className={`flex items-center justify-center gap-1 rounded-lg py-2 font-semibold ${
              tab === 'live' ? 'bg-white/12 text-white' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Globe className="h-3.5 w-3.5" />
            <span>Live</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('permissions')}
            className={`flex items-center justify-center gap-1 rounded-lg py-2 font-semibold ${
              tab === 'permissions'
                ? 'bg-white/12 text-white'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <ShieldCheck className="h-3.5 w-3.5" />
            <span>Access</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('history')}
            className={`flex items-center justify-center gap-1 rounded-lg py-2 font-semibold ${
              tab === 'history' ? 'bg-white/12 text-white' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <History className="h-3.5 w-3.5" />
            <span>Logs ({automationHistory.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('safety')}
            className={`flex items-center justify-center gap-1 rounded-lg py-2 font-semibold ${
              tab === 'safety' ? 'bg-white/12 text-white' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Lock className="h-3.5 w-3.5" />
            <span>Safety</span>
          </button>
        </div>

        <div className="cosmic-scroll flex-1 overflow-y-auto p-4 text-xs">
          {tab === 'controls' && (
            <div className="space-y-3.5">
              {/* Background Assistant Card */}
              <div className="rounded-xl border border-white/10 bg-[#12192d] p-3">
                <div className="mb-2 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 font-semibold text-white">
                    <Bot className="h-4 w-4 text-sky-400" />
                    <span>Background Assistant &amp; Floating Overlay</span>
                  </div>
                  <span
                    className={`rounded px-2 py-0.5 font-mono text-[10px] ${
                      isBgRunning
                        ? 'bg-emerald-500/20 text-emerald-300'
                        : 'bg-slate-700/40 text-slate-400'
                    }`}
                  >
                    {isBgRunning ? 'RUNNING' : 'IDLE'}
                  </span>
                </div>
                <p className="mb-2.5 text-[11px] text-slate-400">
                  {bgAssistantStatus
                    ? `${bgAssistantStatus.statusLabel} · Normal ("${bgAssistantStatus.normalWakeWord}"): ${formatMinutesSeconds(bgAssistantStatus.normalRemainingMs)}/30:00 · Badmash ("${bgAssistantStatus.badmashWakeWord}"): ${formatMinutesSeconds(bgAssistantStatus.badmashRemainingMs)}/30:00 · Reset: ${formatHoursMinutes(bgAssistantStatus.nextResetInMs)}`
                    : 'Runs as a visible Android foreground service with an immediate STOP notification and optional floating assistant pill (requires Overlay permission).'}
                </p>
                {bgAssistantNotice && (
                  <p className="mb-2 rounded border border-sky-400/35 bg-sky-500/15 px-2.5 py-1 text-[11px] text-sky-100">
                    {bgAssistantNotice}
                  </p>
                )}
                <div className="flex flex-wrap gap-2">
                  {bgAssistantStatus && !bgAssistantStatus.isUnlocked && (
                    <button
                      type="button"
                      disabled={bgAssistantAdBusy}
                      onClick={() => void onWatchBgAssistantUnlockAd?.()}
                      className="rounded-lg border border-amber-400/55 bg-amber-500/20 px-3 py-1.5 font-semibold text-amber-100 hover:bg-amber-500/30 disabled:opacity-50"
                    >
                      {bgAssistantAdBusy
                        ? 'Loading Ad...'
                        : `Watch Rewarded Ad (${bgAssistantStatus.adsRemaining} left)`}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => void onStartBackgroundAssistant(true)}
                    className="rounded-lg border border-sky-400/50 bg-sky-500/20 px-3 py-1.5 font-semibold text-sky-100 hover:bg-sky-500/30"
                  >
                    Start Background + Overlay
                  </button>
                  <button
                    type="button"
                    onClick={() => void onStopBackgroundAssistant()}
                    className="rounded-lg border border-red-400/45 bg-red-500/15 px-3 py-1.5 font-semibold text-red-200 hover:bg-red-500/25"
                  >
                    Stop Background Service
                  </button>
                </div>
              </div>

              {/* System & Hardware */}
              <div className="rounded-xl border border-white/10 bg-[#12192d] p-3">
                <h3 className="mb-2.5 font-semibold text-white">Device &amp; System Controls</h3>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const next = !torchOn;
                      setTorchOn(next);
                      onRunSafeAction('controlDeviceSetting', {
                        setting: 'flashlight',
                        action: next ? 'on' : 'off',
                      });
                    }}
                    className="flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 hover:bg-white/10"
                  >
                    <Flashlight className="h-3.5 w-3.5 text-amber-300" />
                    <span>{torchOn ? 'Torch OFF' : 'Torch ON'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onRunSafeAction('controlDeviceSetting', {
                        setting: 'media_volume',
                        action: 'set',
                        value: 50,
                      })
                    }
                    className="flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 hover:bg-white/10"
                  >
                    <Volume2 className="h-3.5 w-3.5 text-sky-300" />
                    <span>Volume 50%</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onRunSafeAction('controlDeviceSetting', { setting: 'battery', action: 'get' })
                    }
                    className="flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 hover:bg-white/10"
                  >
                    <BatteryCharging className="h-3.5 w-3.5 text-emerald-300" />
                    <span>Battery Info</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onRunSafeAction('controlDeviceSetting', {
                        setting: 'device_info',
                        action: 'get',
                      })
                    }
                    className="rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 hover:bg-white/10"
                  >
                    RAM &amp; Storage
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onRunSafeAction('controlDeviceSetting', { setting: 'wifi', action: 'open' })
                    }
                    className="flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 hover:bg-white/10"
                  >
                    <Wifi className="h-3.5 w-3.5 text-sky-300" />
                    <span>Wi-Fi Panel</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onRunSafeAction('controlDeviceSetting', {
                        setting: 'display_settings',
                        action: 'open',
                      })
                    }
                    className="rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 hover:bg-white/10"
                  >
                    Display / Dark Mode
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onRunSafeAction('controlDeviceSetting', {
                        setting: 'screen_recording',
                        action: 'on',
                      })
                    }
                    className="rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 hover:bg-white/10"
                  >
                    Screen Recording
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onRunSafeAction('inspectScreen', {
                        question: 'What is visible on screen right now?',
                        includeScreenshot: false,
                      })
                    }
                    className="flex items-center gap-1.5 rounded-lg border border-sky-400/40 bg-sky-500/15 px-3 py-1.5 text-sky-100 hover:bg-sky-500/25"
                  >
                    <Eye className="h-3.5 w-3.5" />
                    <span>Inspect Screen</span>
                  </button>
                </div>
              </div>

              {/* Music, Apps, Camera & Files */}
              <div className="rounded-xl border border-white/10 bg-[#12192d] p-3">
                <h3 className="mb-2.5 font-semibold text-white">Music, Apps &amp; Utilities</h3>
                <div className="mb-2.5 flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      onRunSafeAction('controlMediaPlayback', { command: 'previous' })
                    }
                    className="flex items-center gap-1 rounded-lg border border-white/15 bg-white/5 px-2.5 py-1.5 hover:bg-white/10"
                  >
                    <SkipBack className="h-3.5 w-3.5" />
                    <span>Prev</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onRunSafeAction('controlMediaPlayback', { command: 'resume' })}
                    className="flex items-center gap-1 rounded-lg border border-sky-400/40 bg-sky-500/20 px-3 py-1.5 text-sky-100 hover:bg-sky-500/30"
                  >
                    <Play className="h-3.5 w-3.5" />
                    <Pause className="h-3.5 w-3.5" />
                    <span>Play/Pause</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onRunSafeAction('controlMediaPlayback', { command: 'next' })}
                    className="flex items-center gap-1 rounded-lg border border-white/15 bg-white/5 px-2.5 py-1.5 hover:bg-white/10"
                  >
                    <SkipForward className="h-3.5 w-3.5" />
                    <span>Next</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onRunSafeAction('playMusic', { query: 'Arijit Singh', appName: 'spotify' })
                    }
                    className="flex items-center gap-1 rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 hover:bg-white/10"
                  >
                    <Music className="h-3.5 w-3.5 text-emerald-300" />
                    <span>Spotify</span>
                  </button>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => onRunSafeAction('openWhatsApp', {})}
                    className="rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 hover:bg-white/10"
                  >
                    WhatsApp
                  </button>
                  <button
                    type="button"
                    onClick={() => onRunSafeAction('openApp', { appName: 'Camera' })}
                    className="flex items-center gap-1 rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 hover:bg-white/10"
                  >
                    <Camera className="h-3.5 w-3.5" />
                    <span>Camera</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onRunSafeAction('setAlarmOrTimer', { kind: 'open_clock' })
                    }
                    className="flex items-center gap-1 rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 hover:bg-white/10"
                  >
                    <Clock className="h-3.5 w-3.5" />
                    <span>Clock / Alarms</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onRunSafeAction('manageFilesAndNotes', { operation: 'open_files' })
                    }
                    className="flex items-center gap-1 rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 hover:bg-white/10"
                  >
                    <FileText className="h-3.5 w-3.5" />
                    <span>Pick File / PDF</span>
                  </button>
                </div>
              </div>
            </div>
          )}

          {tab === 'live' && (
            <div className="space-y-3.5">
              {/* Real-Time Data Search Card */}
              <div className="rounded-xl border border-white/10 bg-[#12192d] p-3">
                <div className="mb-2 flex items-center gap-2 font-semibold text-white">
                  <Globe className="h-4 w-4 text-sky-400" />
                  <span>Real-Time Web, Weather, Sports, YouTube &amp; Markets</span>
                </div>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!onRunLiveEngineSearch || !liveQueryInput.trim() || liveBusy) return;
                    setLiveBusy(true);
                    void onRunLiveEngineSearch(liveRoute, liveQueryInput.trim()).finally(() =>
                      setLiveBusy(false),
                    );
                  }}
                  className="flex flex-wrap gap-2"
                >
                  <select
                    aria-label="Live data source"
                    value={liveRoute}
                    onChange={(e) => setLiveRoute(e.target.value as typeof liveRoute)}
                    className="rounded-lg border border-white/15 bg-[#090d18] px-2.5 py-1.5 text-xs text-slate-100"
                  >
                    <option value="weather">Live Weather</option>
                    <option value="sports">Cricket / Sports</option>
                    <option value="youtube">YouTube Videos</option>
                    <option value="search">Web &amp; News</option>
                    <option value="currency">Currency FX</option>
                    <option value="world-time">World Time</option>
                  </select>
                  <input
                    type="text"
                    value={liveQueryInput}
                    onChange={(e) => setLiveQueryInput(e.target.value)}
                    placeholder="e.g. Mumbai weather, IPL score, USD to INR..."
                    className="min-w-[160px] flex-1 rounded-lg border border-white/15 bg-[#090d18] px-2.5 py-1.5 text-xs text-white placeholder:text-slate-500"
                  />
                  <button
                    type="submit"
                    disabled={liveBusy || !liveQueryInput.trim()}
                    className="rounded-lg bg-sky-500 px-3 py-1.5 font-bold text-slate-950 hover:bg-sky-400 disabled:opacity-50"
                  >
                    {liveBusy ? 'Fetching...' : 'Fetch Live'}
                  </button>
                </form>

                {liveKnowledge && (
                  <div className="mt-3 space-y-2 rounded-lg border border-white/10 bg-[#090d18] p-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[10.5px]">
                      <span className="font-semibold text-sky-300">
                        {liveKnowledge.ok ? 'Verified Live Data' : 'Live Verification Unavailable'}
                      </span>
                      <span className="font-mono text-slate-400">
                        {liveKnowledge.lastUpdatedLabel || liveKnowledge.fetchedAt}
                      </span>
                    </div>
                    <p className="text-[11px] leading-relaxed text-slate-200">
                      {liveKnowledge.summary}
                    </p>
                    {liveKnowledge.items.slice(0, 3).map((item, idx) => (
                      <a
                        key={`${item.url}-${idx}`}
                        href={item.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex items-center justify-between gap-2 rounded border border-white/8 bg-[#101729] px-2 py-1 text-[10.5px] text-slate-200 hover:border-sky-400/50"
                      >
                        <span className="truncate">
                          {item.source}: {item.headline}
                        </span>
                        <ExternalLink className="h-3 w-3 shrink-0 text-sky-400" />
                      </a>
                    ))}
                  </div>
                )}
              </div>

              {/* Background Monitoring Alerts (WorkManager) */}
              <div className="rounded-xl border border-white/10 bg-[#12192d] p-3">
                <div className="mb-1 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 font-semibold text-white">
                    <Bell className="h-4 w-4 text-amber-300" />
                    <span>Background Live Alerts (WorkManager)</span>
                  </div>
                  <span className="font-mono text-[10px] text-slate-400">
                    {hasNativeBridge ? 'Android WorkManager Active' : 'Battery-Aware Schedule'}
                  </span>
                </div>
                <p className="mb-2.5 text-[11px] text-slate-400">
                  Schedule optional periodic weather, news, cricket/IPL score, or custom checks
                  respecting Android battery optimization.
                </p>

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!onAddLiveAlert) return;
                    const query =
                      alertQueryInput.trim() ||
                      (alertCategory === 'weather'
                        ? `${alertCityInput.trim() || 'Mumbai'} weather forecast`
                        : alertCategory === 'sports'
                          ? 'IPL live cricket match score'
                          : 'India breaking news');
                    const title =
                      alertTitleInput.trim() ||
                      (alertCategory === 'weather'
                        ? `Weather · ${alertCityInput.trim() || 'Mumbai'}`
                        : query);
                    void onAddLiveAlert({
                      category: alertCategory,
                      title,
                      query,
                      city: alertCategory === 'weather' ? alertCityInput.trim() || 'Mumbai' : undefined,
                      intervalMinutes: alertInterval,
                    }).then((res) => {
                      const msg = (res as { message?: string } | undefined)?.message;
                      if (msg) setAlertFeedback(msg);
                      setAlertTitleInput('');
                      setAlertQueryInput('');
                    });
                  }}
                  className="mb-3 grid grid-cols-1 gap-2 sm:grid-cols-2"
                >
                  <select
                    aria-label="Alert category"
                    value={alertCategory}
                    onChange={(e) =>
                      setAlertCategory(e.target.value as LiveAlertRule['category'])
                    }
                    className="rounded-lg border border-white/15 bg-[#090d18] px-2.5 py-1.5 text-xs text-slate-100"
                  >
                    <option value="weather">Weather Alert</option>
                    <option value="sports">Match Score Alert</option>
                    <option value="news">Breaking News Alert</option>
                    <option value="custom">Custom Topic Alert</option>
                  </select>

                  <select
                    aria-label="Alert check interval"
                    value={alertInterval}
                    onChange={(e) => setAlertInterval(Number(e.target.value))}
                    className="rounded-lg border border-white/15 bg-[#090d18] px-2.5 py-1.5 text-xs text-slate-100"
                  >
                    <option value={15}>Every 15 min</option>
                    <option value={30}>Every 30 min</option>
                    <option value={60}>Every 1 hour</option>
                    <option value={180}>Every 3 hours</option>
                    <option value={360}>Every 6 hours</option>
                  </select>

                  {alertCategory === 'weather' && (
                    <input
                      type="text"
                      value={alertCityInput}
                      onChange={(e) => setAlertCityInput(e.target.value)}
                      placeholder="City (e.g. Mumbai, Delhi)"
                      className="rounded-lg border border-white/15 bg-[#090d18] px-2.5 py-1.5 text-xs text-white"
                    />
                  )}

                  <input
                    type="text"
                    value={alertTitleInput}
                    onChange={(e) => setAlertTitleInput(e.target.value)}
                    placeholder="Alert title (optional)"
                    className="rounded-lg border border-white/15 bg-[#090d18] px-2.5 py-1.5 text-xs text-white"
                  />

                  <input
                    type="text"
                    value={alertQueryInput}
                    onChange={(e) => setAlertQueryInput(e.target.value)}
                    placeholder="Watch query (e.g. India vs Australia score, gold rate)..."
                    className="rounded-lg border border-white/15 bg-[#090d18] px-2.5 py-1.5 text-xs text-white sm:col-span-2"
                  />

                  <button
                    type="submit"
                    className="rounded-lg border border-amber-400/50 bg-amber-500/20 px-3 py-1.5 font-semibold text-amber-100 hover:bg-amber-500/30 sm:col-span-2"
                  >
                    Schedule Background Alert
                  </button>
                </form>

                {alertFeedback && (
                  <div className="mb-2.5 rounded-lg border border-emerald-400/35 bg-emerald-500/15 px-2.5 py-1.5 text-[11px] text-emerald-200">
                    {alertFeedback}
                  </div>
                )}

                <div className="space-y-2">
                  {liveAlerts.length === 0 ? (
                    <div className="rounded-lg border border-white/8 bg-[#090d18] p-3 text-center text-[11px] text-slate-400">
                      No background live alerts configured yet.
                    </div>
                  ) : (
                    liveAlerts.map((rule) => (
                      <div
                        key={rule.id}
                        className="rounded-lg border border-white/10 bg-[#090d18] p-2.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div>
                            <span className="font-semibold text-white">{rule.title}</span>
                            <span className="ml-2 font-mono text-[10px] text-sky-300 uppercase">
                              {rule.category} · {rule.intervalMinutes}m
                            </span>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                void onRunLiveAlertNow?.(rule.id).then((res) => {
                                  const msg = (res as { message?: string } | undefined)?.message;
                                  if (msg) setAlertFeedback(msg);
                                });
                              }}
                              className="rounded border border-sky-400/40 bg-sky-500/15 px-2 py-0.5 text-[10px] font-semibold text-sky-200 hover:bg-sky-500/25"
                            >
                              Check Now
                            </button>
                            <button
                              type="button"
                              onClick={() => void onToggleLiveAlert?.(rule.id, !rule.enabled)}
                              className={`rounded border px-2 py-0.5 text-[10px] font-bold ${
                                rule.enabled
                                  ? 'border-emerald-400/50 bg-emerald-500/20 text-emerald-200'
                                  : 'border-white/15 bg-white/5 text-slate-400'
                              }`}
                            >
                              {rule.enabled ? 'ON' : 'OFF'}
                            </button>
                            <button
                              type="button"
                              onClick={() => void onDeleteLiveAlert?.(rule.id)}
                              aria-label="Delete alert"
                              className="rounded p-1 text-slate-400 hover:bg-red-500/15 hover:text-red-300"
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          </div>
                        </div>
                        <div className="mt-1 text-[10.5px] text-slate-400">
                          Query: {rule.query}
                          {rule.lastCheckedAt ? ` · Last checked: ${rule.lastCheckedAt.slice(0, 16).replace('T', ' ')}` : ''}
                        </div>
                        {rule.lastSummary && (
                          <p className="mt-1 text-[10.5px] text-slate-300">{rule.lastSummary}</p>
                        )}
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          )}

          {tab === 'permissions' && (
            <div className="space-y-2.5">
              {hasNativeBridge && (
                <div className="flex items-center justify-between rounded-xl border border-sky-400/35 bg-sky-500/10 p-3">
                  <span className="text-[11px] text-sky-100">
                    Open Native Compose Control Hub to grant Android Accessibility, Overlay &amp;
                    System permissions in one tap.
                  </span>
                  <button
                    type="button"
                    onClick={() => void onOpenNativeControlCenter()}
                    className="shrink-0 rounded-lg bg-sky-500 px-3 py-1.5 font-bold text-slate-950 hover:bg-sky-400"
                  >
                    Open Setup
                  </button>
                </div>
              )}
              {permissionItems.map((item) => (
                <div
                  key={item.label}
                  className="flex items-center justify-between gap-3 rounded-xl border border-white/10 bg-[#12192d] p-3"
                >
                  <div>
                    <div className="font-semibold text-white">{item.label}</div>
                    <p className="mt-0.5 text-[11px] text-slate-400">{item.detail}</p>
                  </div>
                  <span
                    className={`flex shrink-0 items-center gap-1 rounded-lg border px-2.5 py-1 font-mono text-[10px] font-bold ${
                      item.granted
                        ? 'border-emerald-400/45 bg-emerald-500/15 text-emerald-300'
                        : 'border-amber-400/40 bg-amber-500/10 text-amber-200'
                    }`}
                  >
                    {item.granted ? <CheckCircle2 className="h-3 w-3" /> : null}
                    <span>{item.granted ? 'GRANTED' : 'NOT SET'}</span>
                  </span>
                </div>
              ))}
            </div>
          )}

          {tab === 'history' && (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-white">Executed Action History</span>
                <button
                  type="button"
                  onClick={() => void onClearHistory()}
                  disabled={automationHistory.length === 0}
                  className="flex items-center gap-1 rounded-lg border border-red-400/40 bg-red-500/10 px-2.5 py-1 text-[11px] font-semibold text-red-200 hover:bg-red-500/20 disabled:opacity-40"
                >
                  <Trash2 className="h-3 w-3" />
                  <span>Clear History</span>
                </button>
              </div>
              {automationHistory.length === 0 ? (
                <div className="rounded-xl border border-white/10 bg-[#12192d] p-6 text-center text-slate-400">
                  No automation actions recorded yet.
                </div>
              ) : (
                automationHistory.map((item) => (
                  <div
                    key={item.id}
                    className="rounded-xl border border-white/10 bg-[#12192d] p-3"
                  >
                    <div className="mb-1 flex items-center justify-between">
                      <span className="font-mono text-[10px] text-sky-300">
                        {item.applicationUsed}
                      </span>
                      <span
                        className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-bold ${
                          item.status === 'SUCCESS'
                            ? 'bg-emerald-500/20 text-emerald-300'
                            : item.status === 'FAILED'
                              ? 'bg-red-500/20 text-red-300'
                              : item.status === 'CANCELLED'
                                ? 'bg-amber-500/20 text-amber-200'
                                : 'bg-sky-500/20 text-sky-200'
                        }`}
                      >
                        {item.status}
                      </span>
                    </div>
                    <div className="font-semibold text-white">{item.userCommand}</div>
                    <div className="mt-0.5 text-[11px] text-slate-300">
                      {item.actionPerformed}
                    </div>
                    <div className="mt-1 font-mono text-[10px] text-slate-500">
                      {new Date(item.timestamp).toLocaleString()}
                    </div>
                    {item.errorDetails && (
                      <div className="mt-1 text-[11px] text-red-300">{item.errorDetails}</div>
                    )}
                  </div>
                ))
              )}
            </div>
          )}

          {tab === 'safety' && (
            <div className="space-y-3">
              <div className="rounded-xl border border-emerald-400/35 bg-[#0c1a16] p-3">
                <div className="mb-1 flex items-center gap-1.5 font-semibold text-emerald-300">
                  <ShieldAlert className="h-4 w-4" />
                  <span>Protected Privacy &amp; Security Policy</span>
                </div>
                <p className="text-[11px] leading-relaxed text-slate-300">
                  COSMIC AI strictly blocks reading or automating lock screens, password fields,
                  OTPs, banking apps, UPI wallets, or payment confirmations, and requires explicit
                  confirmation before calls or sending WhatsApp messages.
                </p>
              </div>

              <div className="rounded-xl border border-white/10 bg-[#12192d] p-3">
                <div className="mb-2 font-semibold text-white">Blocked App Package List</div>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const clean = blockedPkgInput.trim().toLowerCase();
                    if (!clean) return;
                    setBlockedPkgInput('');
                    void onUpdateBlockedApps([...blockedApps, clean]);
                  }}
                  className="mb-2.5 flex gap-2"
                >
                  <input
                    type="text"
                    value={blockedPkgInput}
                    onChange={(e) => setBlockedPkgInput(e.target.value)}
                    placeholder="com.example.sensitiveapp"
                    className="min-w-0 flex-1 rounded-lg border border-white/15 bg-[#090d18] px-2.5 py-1.5 text-xs text-white"
                  />
                  <button
                    type="submit"
                    className="rounded-lg bg-sky-500 px-3 py-1.5 font-bold text-slate-950 hover:bg-sky-400"
                  >
                    Block
                  </button>
                </form>

                <div className="space-y-1.5">
                  {blockedApps.map((pkg) => {
                    const isCore = DEFAULT_PROTECTED_APPS.includes(pkg);
                    return (
                      <div
                        key={pkg}
                        className="flex items-center justify-between rounded-lg border border-white/8 bg-[#090d18] px-2.5 py-1.5 font-mono text-[11px]"
                      >
                        <span className="truncate text-slate-200">{pkg}</span>
                        {isCore ? (
                          <span className="text-[10px] text-emerald-400">CORE GUARD</span>
                        ) : (
                          <button
                            type="button"
                            onClick={() =>
                              void onUpdateBlockedApps(blockedApps.filter((x) => x !== pkg))
                            }
                            className="text-[10px] font-semibold text-red-300 hover:underline"
                          >
                            Remove
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
