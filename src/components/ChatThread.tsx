import { useEffect, useRef, useState } from 'react';
import {
  Check,
  Copy,
  ExternalLink,
  Flag,
  Globe,
  Mic,
  RotateCw,
  Share2,
  ThumbsDown,
  ThumbsUp,
  Type,
  Volume2,
  X,
} from 'lucide-react';
import type {
  CosmicMode,
  LiveKnowledgeSearchResult,
  LiveSearchStatus,
  TranscriptEntry,
} from '../types/cosmic.ts';
import { getCosmicNativeBridge } from '../utils/androidBridge.ts';
import { CosmicEmblemImage } from './CosmicEmblemImage.tsx';

interface ChatThreadProps {
  messages: TranscriptEntry[];
  mode: CosmicMode;
  isResponding: boolean;
  streamingReply?: string | null;
  liveSearchStatus?: LiveSearchStatus | null;
  liveKnowledge: LiveKnowledgeSearchResult | null;
  blockedMessageIds?: Set<string>;
  onClearLiveKnowledge: () => void;
  onQuickPrompt: (prompt: string) => void;
  onSpeakMessage: (text: string, msgMode: CosmicMode) => void;
  onRetryPrompt?: (prompt: string) => void;
  onReportMessage?: (entry: TranscriptEntry) => void;
}

function formatMessageTime(ts: number): string {
  const date = new Date(ts);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

async function copyTextToClipboard(text: string): Promise<boolean> {
  const nativeBridge = getCosmicNativeBridge();
  if (nativeBridge?.copyToClipboard) {
    try {
      const res = await nativeBridge.copyToClipboard(text);
      if (res.ok) return true;
    } catch {
      // Fallback to browser clipboard APIs below
    }
  }
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fallback below
    }
  }
  if (typeof document !== 'undefined') {
    try {
      const textarea = document.createElement('textarea');
      textarea.value = text;
      textarea.setAttribute('readonly', 'true');
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      const copied = document.execCommand('copy');
      document.body.removeChild(textarea);
      return copied;
    } catch {
      return false;
    }
  }
  return false;
}

export function ChatThread({
  messages,
  mode,
  isResponding,
  streamingReply,
  liveSearchStatus,
  liveKnowledge,
  blockedMessageIds,
  onClearLiveKnowledge,
  onQuickPrompt,
  onSpeakMessage,
  onRetryPrompt,
  onReportMessage,
}: ChatThreadProps) {
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [reactions, setReactions] = useState<Record<string, 'up' | 'down'>>({});
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const bottomAnchorRef = useRef<HTMLDivElement | null>(null);
  const longPressTimerRef = useRef<number | null>(null);

  const isBadmash = mode === 'badmash';
  const visibleMessages = blockedMessageIds
    ? messages.filter((entry) => !blockedMessageIds.has(entry.id))
    : messages;
  const lastMessage = visibleMessages[visibleMessages.length - 1];

  useEffect(() => {
    const container = scrollContainerRef.current;
    if (container) {
      container.scrollTo({ top: container.scrollHeight, behavior: 'smooth' });
    }
    bottomAnchorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [
    messages.length,
    lastMessage?.text,
    streamingReply,
    liveSearchStatus?.phase,
    isResponding,
    liveKnowledge?.fetchedAt,
  ]);

  useEffect(() => {
    return () => {
      if (longPressTimerRef.current !== null) {
        window.clearTimeout(longPressTimerRef.current);
      }
    };
  }, []);

  const handleCopy = async (id: string, text: string) => {
    const ok = await copyTextToClipboard(text);
    if (ok) {
      setCopiedId(id);
      window.setTimeout(() => {
        setCopiedId((prev) => (prev === id ? null : prev));
      }, 1600);
    }
  };

  const handleShare = async (id: string, text: string) => {
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({ title: 'COSMIC AI', text });
        return;
      } catch {
        // User cancelled or unsupported; fallback to copy
      }
    }
    await handleCopy(id, text);
  };

  const handlePressStart = (id: string, text: string) => {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
    }
    longPressTimerRef.current = window.setTimeout(() => {
      longPressTimerRef.current = null;
      void handleCopy(id, text);
    }, 520);
  };

  const handlePressEnd = () => {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };

  const lastUserMessage = [...visibleMessages].reverse().find((m) => m.speaker === 'user');
  const latestCosmicId = [...visibleMessages].reverse().find((m) => m.speaker === 'cosmic')?.id;

  const followUps = isBadmash
    ? [
        'Isko aur short aur savage kar',
        'Ispe ek mast joke maar',
        'Live update check kar',
      ]
    : [
        'Isko aur detail me samjhao',
        'Short bullet points me do',
        'Ek real example batao',
      ];

  const isEmptyState = visibleMessages.length === 0 && !isResponding;

  return (
    <div
      ref={scrollContainerRef}
      data-testid="cosmic-chat-thread"
      className="cosmic-scroll flex-1 min-h-0 overflow-y-auto px-3 py-3 sm:px-6"
    >
      <div
        data-testid="chat-messages-scroll"
        className={`mx-auto flex min-h-full w-full max-w-3xl flex-col gap-4 pb-2 ${
          isEmptyState ? 'justify-center' : 'justify-end'
        }`}
      >
        {!isEmptyState ? (
          <div className="flex flex-col gap-3.5 pt-1">
            {visibleMessages.map((entry) => {
              const isUser = entry.speaker === 'user';
              const entryBadmash = entry.mode === 'badmash';
              const isVoice = entry.messageType === 'VOICE';
              const isCopied = copiedId === entry.id;
              const reaction = reactions[entry.id];
              const isLatestCosmic = entry.id === latestCosmicId;

              return (
                <div
                  key={entry.id}
                  data-testid={`chat-bubble-${entry.speaker}`}
                  data-mode={entry.mode}
                  className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}
                >
                  <div
                    onTouchStart={() => handlePressStart(entry.id, entry.text)}
                    onTouchEnd={handlePressEnd}
                    onTouchCancel={handlePressEnd}
                    onTouchMove={handlePressEnd}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      void handleCopy(entry.id, entry.text);
                    }}
                    className={`group relative max-w-[90%] rounded-2xl border px-3.5 py-2.5 text-sm leading-relaxed shadow-md transition-colors sm:max-w-[82%] ${
                      isUser
                        ? 'rounded-br-sm border-cyan-400/40 bg-gradient-to-br from-sky-900/80 via-cyan-950/85 to-[#0b162a]/95 text-slate-50 shadow-[0_4px_20px_rgba(34,211,238,0.12)]'
                        : entryBadmash
                          ? 'rounded-bl-sm border-rose-500/40 bg-gradient-to-br from-[#230b19]/92 via-[#190b24]/90 to-[#11081b]/95 text-rose-50 shadow-[0_4px_22px_rgba(244,63,94,0.14)]'
                          : 'rounded-bl-sm border-sky-400/35 bg-gradient-to-br from-[#0b1830]/92 via-[#091326]/90 to-[#080f1e]/95 text-slate-50 shadow-[0_4px_22px_rgba(56,189,248,0.12)]'
                    }`}
                  >
                    {/* Header Metadata Row */}
                    <div className="mb-1 flex items-center justify-between gap-4 text-[11px]">
                      <div className="flex items-center gap-1.5 font-mono">
                        <span
                          className={`font-semibold ${
                            isUser
                              ? 'text-cyan-300'
                              : entryBadmash
                                ? 'text-rose-300'
                                : 'text-sky-300'
                          }`}
                        >
                          {isUser ? 'You' : entryBadmash ? 'Cosmic · Badmash' : 'Cosmic'}
                        </span>
                        <span className="text-slate-600">·</span>
                        <span
                          className="inline-flex items-center gap-0.5 text-[10px] text-slate-400"
                          title={isVoice ? 'Voice Turn' : 'Text Turn'}
                        >
                          {isVoice ? <Mic className="h-2.5 w-2.5" /> : <Type className="h-2.5 w-2.5" />}
                          <span>{isVoice ? 'Voice' : 'Text'}</span>
                        </span>
                      </div>

                      <div className="flex items-center gap-2">
                        <span className="font-mono text-[10px] tabular-nums text-slate-400/85">
                          {formatMessageTime(entry.timestamp)}
                        </span>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            void handleCopy(entry.id, entry.text);
                          }}
                          data-testid={`copy-message-${entry.id}`}
                          aria-label={isUser ? 'Copy message' : 'Copy response'}
                          title={isCopied ? 'Copied!' : 'Copy to clipboard'}
                          className={`inline-flex min-h-[26px] items-center gap-1 rounded-md px-1.5 py-0.5 font-mono text-[10px] transition-colors ${
                            isCopied
                              ? 'bg-emerald-500/20 text-emerald-300'
                              : 'text-slate-400 hover:bg-white/10 hover:text-white'
                          }`}
                        >
                          {isCopied ? (
                            <>
                              <Check className="h-3 w-3 text-emerald-400" />
                              <span>Copied</span>
                            </>
                          ) : (
                            <>
                              <Copy className="h-3 w-3" />
                              <span>Copy</span>
                            </>
                          )}
                        </button>
                      </div>
                    </div>

                    {/* Selectable Message Body */}
                    <p className="select-text break-words whitespace-pre-wrap text-[13.5px] leading-relaxed sm:text-[14px]">
                      {entry.text}
                    </p>
                  </div>

                  {/* Interactive Action Strip Below Each Cosmic AI Response */}
                  {!isUser && (
                    <div className="mt-1.5 flex flex-wrap items-center gap-1 pl-1">

                      <button
                        type="button"
                        onClick={() =>
                          setReactions((prev) => ({
                            ...prev,
                            [entry.id]: prev[entry.id] === 'up' ? undefined! : 'up',
                          }))
                        }
                        aria-label="Like reply"
                        title="Helpful"
                        className={`flex h-8 w-8 items-center justify-center rounded-lg transition-colors ${
                          reaction === 'up'
                            ? 'bg-emerald-500/20 text-emerald-300'
                            : 'text-slate-400 hover:bg-white/8 hover:text-white'
                        }`}
                      >
                        <ThumbsUp className="h-3.5 w-3.5" />
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          setReactions((prev) => ({
                            ...prev,
                            [entry.id]: prev[entry.id] === 'down' ? undefined! : 'down',
                          }))
                        }
                        aria-label="Dislike reply"
                        title="Not helpful"
                        className={`flex h-8 w-8 items-center justify-center rounded-lg transition-colors ${
                          reaction === 'down'
                            ? 'bg-rose-500/20 text-rose-300'
                            : 'text-slate-400 hover:bg-white/8 hover:text-white'
                        }`}
                      >
                        <ThumbsDown className="h-3.5 w-3.5" />
                      </button>

                      <button
                        type="button"
                        onClick={() => onSpeakMessage(entry.text, entry.mode)}
                        aria-label="Speak reply aloud"
                        title="Listen aloud"
                        className={`flex h-8 w-8 items-center justify-center rounded-lg transition-colors ${
                          entryBadmash
                            ? 'text-slate-400 hover:bg-rose-500/15 hover:text-rose-200'
                            : 'text-slate-400 hover:bg-sky-500/15 hover:text-sky-200'
                        }`}
                      >
                        <Volume2 className="h-3.5 w-3.5" />
                      </button>

                      <button
                        type="button"
                        onClick={() => void handleShare(entry.id, entry.text)}
                        aria-label="Share reply"
                        title="Share"
                        className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-white/8 hover:text-white"
                      >
                        <Share2 className="h-3.5 w-3.5" />
                      </button>

                      {isLatestCosmic && lastUserMessage && onRetryPrompt && !isResponding && (
                        <button
                          type="button"
                          onClick={() => onRetryPrompt(lastUserMessage.text)}
                          aria-label="Retry response"
                          title="Generate another response"
                          className="flex h-8 items-center gap-1 rounded-lg px-2 text-[11px] text-slate-400 transition-colors hover:bg-white/8 hover:text-white"
                        >
                          <RotateCw className="h-3.5 w-3.5" />
                          <span className="hidden sm:inline">Retry</span>
                        </button>
                      )}

                      {onReportMessage && (
                        <button
                          type="button"
                          onClick={() => onReportMessage(entry)}
                          data-testid={`report-message-${entry.id}`}
                          aria-label="Report or block reply"
                          title="Report or Block Response"
                          className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-amber-500/15 hover:text-amber-300"
                        >
                          <Flag className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}

            {/* Live Search Sources, Weather & YouTube Cards */}
            {liveKnowledge &&
              (liveKnowledge.items.length > 0 ||
                Boolean(liveKnowledge.weatherData) ||
                Boolean(liveKnowledge.youtubeItems?.length)) && (
              <div
                data-testid="live-knowledge-card"
                className="w-full space-y-2 rounded-xl border border-sky-400/25 bg-[#0a1222]/85 px-3 py-2.5 text-xs shadow-lg"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="flex flex-wrap items-center gap-1.5 font-semibold text-sky-300">
                    <Globe className="h-3.5 w-3.5 shrink-0" />
                    <span>
                      Sources for &ldquo;{liveKnowledge.query}&rdquo;
                    </span>
                    <span className="font-mono text-[10px] font-normal text-slate-400">
                      · {liveKnowledge.lastUpdatedLabel || liveKnowledge.items[0]?.dateLabel || liveKnowledge.fetchedAt.slice(0, 16).replace('T', ' ')}
                    </span>
                  </span>
                  <button
                    type="button"
                    onClick={onClearLiveKnowledge}
                    aria-label="Dismiss live sources"
                    className="text-slate-400 hover:text-white"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>

                {liveKnowledge.weatherData && (
                  <div className="rounded-lg border border-cyan-400/25 bg-[#0e1a30] px-2.5 py-2 text-[11px] text-slate-100">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-cyan-200">
                        {liveKnowledge.weatherData.city}, {liveKnowledge.weatherData.country}
                      </span>
                      <span className="font-mono font-bold text-white">
                        {liveKnowledge.weatherData.temperatureC}°C · {liveKnowledge.weatherData.condition}
                      </span>
                    </div>
                    <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-[10px] text-slate-300">
                      <span>Feels {liveKnowledge.weatherData.feelsLikeC}°C</span>
                      <span>Humidity {liveKnowledge.weatherData.humidityPercent}%</span>
                      <span>Wind {liveKnowledge.weatherData.windKmh} km/h</span>
                      <span>Today Rain {liveKnowledge.weatherData.rainChanceTodayPercent}%</span>
                      <span>
                        Tomorrow {liveKnowledge.weatherData.tomorrowMinC}–{liveKnowledge.weatherData.tomorrowMaxC}°C (Rain {liveKnowledge.weatherData.rainChanceTomorrowPercent}%)
                      </span>
                    </div>
                  </div>
                )}

                {liveKnowledge.youtubeItems && liveKnowledge.youtubeItems.length > 0 && (
                  <div className="space-y-1.5">
                    {liveKnowledge.youtubeItems.slice(0, 4).map((video) => (
                      <div
                        key={video.videoId}
                        className="flex items-start justify-between gap-2 rounded-lg border border-rose-400/20 bg-[#151226] p-2"
                      >
                        <div className="min-w-0 flex-1">
                          <a
                            href={video.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="block truncate font-semibold text-slate-100 hover:text-sky-300"
                          >
                            {video.isShort ? '[Short] ' : ''}
                            {video.title}
                          </a>
                          <div className="mt-0.5 text-[10px] text-slate-400">
                            {video.channelTitle}
                            {video.publishedAt ? ` · ${video.publishedAt.slice(0, 10)}` : ''}
                          </div>
                          {video.summary && (
                            <p className="mt-1 line-clamp-2 text-[10.5px] text-slate-300">
                              {video.summary}
                            </p>
                          )}
                        </div>
                        <a
                          href={video.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="shrink-0 rounded-md border border-rose-400/40 bg-rose-500/20 px-2 py-1 text-[10px] font-semibold text-rose-100 hover:bg-rose-500/35"
                        >
                          Watch
                        </a>
                      </div>
                    ))}
                  </div>
                )}

                {liveKnowledge.items.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {liveKnowledge.items.slice(0, 4).map((item, idx) => (
                      <a
                        key={`${item.url}-${idx}`}
                        href={item.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex max-w-full items-center gap-1 truncate rounded-lg border border-white/12 bg-[#121a2d] px-2.5 py-1 text-[11px] text-slate-200 hover:border-sky-400/50 hover:text-white"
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
            )}

            {isResponding && streamingReply && (
              <div
                data-testid="chat-streaming-bubble"
                className="flex flex-col items-start"
              >
                <div
                  className={`relative max-w-[90%] rounded-2xl rounded-bl-sm border px-3.5 py-2.5 text-sm leading-relaxed shadow-md sm:max-w-[82%] ${
                    isBadmash
                      ? 'border-rose-500/40 bg-gradient-to-br from-[#230b19]/92 via-[#190b24]/90 to-[#11081b]/95 text-rose-50'
                      : 'border-sky-400/35 bg-gradient-to-br from-[#0b1830]/92 via-[#091326]/90 to-[#080f1e]/95 text-slate-50'
                  }`}
                >
                  <div className="mb-1 flex items-center gap-2 font-mono text-[11px]">
                    <span className={isBadmash ? 'font-semibold text-rose-300' : 'font-semibold text-sky-300'}>
                      {isBadmash ? 'Cosmic · Badmash' : 'Cosmic'}
                    </span>
                    <span className="text-[10px] text-emerald-300">· Live Streaming</span>
                  </div>
                  <p className="select-text break-words whitespace-pre-wrap text-[13.5px] leading-relaxed sm:text-[14px]">
                    {streamingReply}
                  </p>
                </div>
              </div>
            )}

            {isResponding && !streamingReply && (
              <div
                data-testid="chat-loading-indicator"
                role="status"
                aria-live="polite"
                className="flex items-start"
              >
                <div
                  className={`flex items-center gap-3 rounded-2xl rounded-bl-sm border px-3.5 py-2.5 text-xs shadow-md backdrop-blur-sm ${
                    isBadmash
                      ? 'border-rose-500/40 bg-gradient-to-r from-[#230b1c]/92 via-[#1a0a22]/90 to-[#230b1c]/92 text-rose-100 shadow-[0_4px_18px_rgba(244,63,94,0.14)]'
                      : 'border-sky-400/35 bg-gradient-to-r from-[#0b162c]/92 via-[#091b33]/90 to-[#0b162c]/92 text-sky-100 shadow-[0_4px_18px_rgba(56,189,248,0.12)]'
                  }`}
                >
                  {/* Subtle cosmic equalizer wave (compositor-only transform/opacity) */}
                  <span
                    aria-hidden="true"
                    className="flex h-4 items-center gap-1"
                  >
                    <span
                      className={`h-2.5 w-1 origin-center animate-[pulse_1.1s_ease-in-out_infinite] rounded-full motion-reduce:animate-none ${
                        isBadmash ? 'bg-rose-400' : 'bg-sky-400'
                      }`}
                    />
                    <span
                      className={`h-3.5 w-1 origin-center animate-[pulse_1.1s_ease-in-out_200ms_infinite] rounded-full motion-reduce:animate-none ${
                        isBadmash ? 'bg-fuchsia-400' : 'bg-cyan-300'
                      }`}
                    />
                    <span
                      className={`h-2 w-1 origin-center animate-[pulse_1.1s_ease-in-out_400ms_infinite] rounded-full motion-reduce:animate-none ${
                        isBadmash ? 'bg-violet-400' : 'bg-sky-300'
                      }`}
                    />
                  </span>
                  <span className="text-[12px] font-medium tracking-wide">
                    {liveSearchStatus?.message || 'Cosmic is thinking...'}
                  </span>
                </div>
              </div>
            )}

            {/* Quick Interactive Follow-Up Buttons below latest AI reply */}
            {!isResponding && lastMessage?.speaker === 'cosmic' && (
              <div className="flex flex-wrap items-center gap-1.5 pt-1">
                {followUps.map((chip) => (
                  <button
                    key={chip}
                    type="button"
                    onClick={() => onQuickPrompt(chip)}
                    className={`rounded-xl border px-3 py-1.5 text-[11px] font-medium transition-colors ${
                      isBadmash
                        ? 'border-rose-400/25 bg-[#190b1d]/80 text-rose-200 hover:border-rose-400/55 hover:bg-rose-500/15'
                        : 'border-sky-400/25 bg-[#0b1528]/80 text-sky-200 hover:border-sky-400/55 hover:bg-sky-500/15'
                    }`}
                  >
                    {chip}
                  </button>
                ))}
              </div>
            )}
          </div>
        ) : (
          <div
            data-testid="chat-empty-emblem"
            className="flex flex-1 flex-col items-center justify-center py-6"
          >
            <div className="relative flex items-center justify-center">
              <div
                aria-hidden="true"
                className={`pointer-events-none absolute -inset-6 rounded-full blur-2xl transition-colors duration-700 ${
                  isBadmash
                    ? 'bg-gradient-to-tr from-rose-500/25 via-fuchsia-500/20 to-violet-500/25'
                    : 'bg-gradient-to-tr from-sky-500/25 via-cyan-400/20 to-indigo-500/25'
                }`}
              />
              <div
                className={`relative h-44 w-44 overflow-hidden rounded-full border p-1 shadow-2xl transition-all duration-500 sm:h-52 sm:w-52 ${
                  isBadmash
                    ? 'border-rose-400/45 bg-rose-950/30 shadow-[0_0_45px_rgba(244,63,94,0.28)]'
                    : 'border-sky-400/45 bg-sky-950/30 shadow-[0_0_45px_rgba(56,189,248,0.26)]'
                }`}
              >
                <CosmicEmblemImage
                  mode={mode}
                  alt="COSMIC AI"
                  className="h-full w-full rounded-full object-cover"
                />
              </div>
            </div>
          </div>
        )}

        <div ref={bottomAnchorRef} />
      </div>
    </div>
  );
}
