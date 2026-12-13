import { useCallback, useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  X,
} from 'lucide-react';
import {
  buildFallbackApkReleaseInfo,
  formatApkFileSize,
  getClientGitHubRepoSlug,
  type GitHubApkReleaseInfo,
} from '../utils/apkDownload.ts';

interface ApkDownloadModalProps {
  open: boolean;
  isOwner?: boolean;
  backendBaseUrl?: string;
  onClose: () => void;
}

export function ApkDownloadModal({
  open,
  isOwner = false,
  backendBaseUrl = '',
  onClose,
}: ApkDownloadModalProps) {
  const [releaseInfo, setReleaseInfo] = useState<GitHubApkReleaseInfo>(() =>
    buildFallbackApkReleaseInfo(getClientGitHubRepoSlug()),
  );
  const [loading, setLoading] = useState(false);
  const [copiedTarget, setCopiedTarget] = useState<'user' | 'admin' | null>(null);

  const loadLatestRelease = useCallback(
    async (forceRefresh = false) => {
      setLoading(true);
      try {
        const base = backendBaseUrl.trim().replace(/\/+$/, '');
        const url = `${base}/api/apk/latest${forceRefresh ? '?refresh=1' : ''}`;
        const res = await fetch(url, { method: 'GET' });
        if (!res.ok) return;
        const parsed = (await res.json()) as GitHubApkReleaseInfo;
        if (parsed && parsed.userApk?.downloadUrl) {
          setReleaseInfo(parsed);
        }
      } catch {
        // Keep immediate GitHub direct fallback URLs on network failure
      } finally {
        setLoading(false);
      }
    },
    [backendBaseUrl],
  );

  useEffect(() => {
    if (!open) return;
    setCopiedTarget(null);
    void loadLatestRelease(false);
  }, [open, loadLatestRelease]);

  if (!open) return null;

  const userSizeLabel = formatApkFileSize(releaseInfo.userApk.sizeBytes);
  const adminSizeLabel = formatApkFileSize(releaseInfo.adminApk.sizeBytes);
  const publishedDateLabel = releaseInfo.publishedAt
    ? new Date(releaseInfo.publishedAt).toLocaleString(undefined, {
        dateStyle: 'medium',
        timeStyle: 'short',
      })
    : null;

  const handleCopyUrl = async (target: 'user' | 'admin', url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      setCopiedTarget(target);
      window.setTimeout(() => setCopiedTarget((prev) => (prev === target ? null : prev)), 2200);
    } catch {
      // Ignore clipboard failures cleanly
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Download COSMIC AI Android APK from GitHub"
      data-testid="apk-download-modal"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 px-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex max-h-[88vh] w-full max-w-md flex-col overflow-hidden rounded-2xl border border-sky-400/30 bg-[#0d1323] text-slate-100 shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-white/10 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-sky-400/40 bg-sky-500/15 text-sky-300">
              <Smartphone className="h-4.5 w-4.5" />
            </div>
            <div>
              <h2 className="font-display text-sm font-bold text-white">
                Download COSMIC AI APK
              </h2>
              <p className="font-mono text-[10px] text-sky-300">
                GitHub Releases · {releaseInfo.repo}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => void loadLatestRelease(true)}
              disabled={loading}
              aria-label="Refresh latest GitHub APK release"
              title="Check latest GitHub release"
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/10 text-slate-300 hover:bg-white/10 hover:text-white disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close APK download dialog"
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/10 text-slate-400 hover:bg-white/10 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="cosmic-scroll space-y-3.5 overflow-y-auto px-5 py-4 text-xs">
          {/* Release Metadata Strip */}
          <div className="rounded-xl border border-white/10 bg-[#080d19] px-3.5 py-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-white">{releaseInfo.releaseName}</span>
              <span className="rounded-md border border-emerald-400/35 bg-emerald-500/15 px-2 py-0.5 font-mono text-[10px] text-emerald-300">
                {releaseInfo.tagName}
              </span>
            </div>
            {publishedDateLabel && (
              <p className="mt-1 font-mono text-[10px] text-slate-400">
                Published: {publishedDateLabel}
              </p>
            )}
          </div>

          {/* Primary Consumer APK Download Card */}
          <div className="rounded-xl border border-sky-400/35 bg-[#0b1224] p-3.5">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-white">{releaseInfo.userApk.label}</h3>
                <p className="mt-0.5 font-mono text-[11px] text-slate-400">
                  {releaseInfo.userApk.fileName} · {releaseInfo.userApk.packageId}
                  {userSizeLabel ? ` · ${userSizeLabel}` : ''}
                </p>
              </div>
            </div>

            <div className="mt-3 flex flex-col gap-2 sm:flex-row">
              <a
                href={releaseInfo.userApk.downloadUrl}
                target="_blank"
                rel="noopener noreferrer"
                download={releaseInfo.userApk.fileName}
                data-testid="github-user-apk-download-link"
                className="flex min-h-[42px] flex-1 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-sky-500 to-blue-600 px-4 text-xs font-bold text-white shadow-lg transition hover:from-sky-400 hover:to-blue-500"
              >
                <Download className="h-4 w-4" />
                <span>Download APK from GitHub</span>
              </a>

              <button
                type="button"
                onClick={() => void handleCopyUrl('user', releaseInfo.userApk.downloadUrl)}
                data-testid="copy-user-apk-link-button"
                className="flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border border-white/15 bg-white/[0.06] px-3.5 text-xs font-semibold text-slate-200 hover:bg-white/10"
              >
                {copiedTarget === 'user' ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-400" />
                    <span className="text-emerald-300">Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5 text-slate-300" />
                    <span>Copy Link</span>
                  </>
                )}
              </button>
            </div>
          </div>

          {/* Owner-Only Admin APK Card */}
          {isOwner && (
            <div className="rounded-xl border border-emerald-400/35 bg-[#091815] p-3.5">
              <div className="flex items-center gap-1.5 text-emerald-300">
                <ShieldCheck className="h-4 w-4" />
                <h3 className="font-bold text-white">{releaseInfo.adminApk.label}</h3>
              </div>
              <p className="mt-0.5 font-mono text-[11px] text-slate-400">
                {releaseInfo.adminApk.fileName} · {releaseInfo.adminApk.packageId}
                {adminSizeLabel ? ` · ${adminSizeLabel}` : ''}
              </p>

              <div className="mt-3 flex flex-col gap-2 sm:flex-row">
                <a
                  href={releaseInfo.adminApk.downloadUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  download={releaseInfo.adminApk.fileName}
                  data-testid="github-admin-apk-download-link"
                  className="flex min-h-[40px] flex-1 items-center justify-center gap-2 rounded-xl border border-emerald-400/50 bg-emerald-500/20 px-3.5 text-xs font-bold text-emerald-100 hover:bg-emerald-500/30"
                >
                  <Download className="h-4 w-4" />
                  <span>Download Owner Admin APK</span>
                </a>

                <button
                  type="button"
                  onClick={() => void handleCopyUrl('admin', releaseInfo.adminApk.downloadUrl)}
                  data-testid="copy-admin-apk-link-button"
                  className="flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl border border-white/15 bg-white/[0.06] px-3 text-xs font-semibold text-slate-200 hover:bg-white/10"
                >
                  {copiedTarget === 'admin' ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-emerald-400" />
                      <span className="text-emerald-300">Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5 text-slate-300" />
                      <span>Copy Link</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          )}

          {/* Quick Install Steps */}
          <div className="rounded-xl border border-white/10 bg-black/30 px-3.5 py-2.5 text-[11px] leading-relaxed text-slate-300">
            <div className="font-semibold text-white">Android Install Guide</div>
            <p className="mt-1 text-slate-400">
              1. Tap <span className="text-slate-200">Download APK from GitHub</span> above.
              <br />
              2. Open the downloaded <span className="font-mono text-sky-300">app-debug.apk</span> file.
              <br />
              3. Allow &ldquo;Install from this source&rdquo; if Android asks, then tap Install.
            </p>
          </div>

          {/* Direct GitHub Pages Footer */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/10 pt-3 text-[11px]">
            <a
              href={releaseInfo.releasesPageUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 font-semibold text-sky-300 hover:text-sky-200"
            >
              <span>All GitHub Releases</span>
              <ExternalLink className="h-3 w-3" />
            </a>
            <a
              href={releaseInfo.actionsPageUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 font-semibold text-slate-300 hover:text-white"
            >
              <span>GitHub Actions Builds</span>
              <ExternalLink className="h-3 w-3" />
            </a>
          </div>
        </div>
      </div>
    </div>
  );
}
