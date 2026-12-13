export const DEFAULT_GITHUB_REPO = 'rakeshben767-netizen/Cosmic-ai';

export interface ApkAssetInfo {
  fileName: string;
  packageId: string;
  label: string;
  downloadUrl: string;
  sizeBytes: number | null;
  downloadCount: number | null;
}

export interface GitHubApkReleaseInfo {
  ok: boolean;
  liveFetched: boolean;
  repo: string;
  tagName: string;
  releaseName: string;
  publishedAt: string | null;
  releaseUrl: string;
  releasesPageUrl: string;
  actionsPageUrl: string;
  userApk: ApkAssetInfo;
  adminApk: ApkAssetInfo;
  error?: string;
}

export function resolveGitHubRepoSlug(overrideRepo?: string | null): string {
  const candidate = (overrideRepo || '').trim().replace(/^https?:\/\/github\.com\//i, '').replace(/\/+$/, '');
  if (/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(candidate)) {
    return candidate;
  }
  return DEFAULT_GITHUB_REPO;
}

export function getClientGitHubRepoSlug(): string {
  const envRepo =
    typeof import.meta !== 'undefined' && import.meta.env
      ? (import.meta.env.VITE_GITHUB_REPO as string | undefined)
      : undefined;
  return resolveGitHubRepoSlug(envRepo);
}

export function buildFallbackApkReleaseInfo(repoInput?: string | null): GitHubApkReleaseInfo {
  const repo = resolveGitHubRepoSlug(repoInput);
  const baseUrl = `https://github.com/${repo}`;
  return {
    ok: true,
    liveFetched: false,
    repo,
    tagName: 'latest',
    releaseName: 'COSMIC AI Latest Android Release',
    publishedAt: null,
    releaseUrl: `${baseUrl}/releases/latest`,
    releasesPageUrl: `${baseUrl}/releases`,
    actionsPageUrl: `${baseUrl}/actions`,
    userApk: {
      fileName: 'app-debug.apk',
      packageId: 'com.cosmicai.app',
      label: 'COSMIC AI (Android User APK)',
      downloadUrl: `${baseUrl}/releases/latest/download/app-debug.apk`,
      sizeBytes: null,
      downloadCount: null,
    },
    adminApk: {
      fileName: 'cosmic-admin-debug.apk',
      packageId: 'com.cosmicai.admin',
      label: 'COSMIC Admin (Owner Console APK)',
      downloadUrl: `${baseUrl}/releases/latest/download/cosmic-admin-debug.apk`,
      sizeBytes: null,
      downloadCount: null,
    },
  };
}

interface GitHubReleaseAssetRaw {
  name?: unknown;
  browser_download_url?: unknown;
  size?: unknown;
  download_count?: unknown;
}

interface GitHubReleaseRaw {
  tag_name?: unknown;
  name?: unknown;
  html_url?: unknown;
  published_at?: unknown;
  assets?: unknown;
}

export function parseGitHubReleasePayload(
  raw: unknown,
  repoInput?: string | null,
): GitHubApkReleaseInfo | null {
  if (!raw || typeof raw !== 'object') return null;
  const release = raw as GitHubReleaseRaw;
  const fallback = buildFallbackApkReleaseInfo(repoInput);

  const rawAssets = Array.isArray(release.assets) ? (release.assets as GitHubReleaseAssetRaw[]) : [];
  const findAsset = (expectedName: string): GitHubReleaseAssetRaw | undefined =>
    rawAssets.find(
      (a) => typeof a?.name === 'string' && a.name.trim().toLowerCase() === expectedName,
    );

  const userAsset = findAsset('app-debug.apk');
  const adminAsset = findAsset('cosmic-admin-debug.apk');

  const tagName =
    typeof release.tag_name === 'string' && release.tag_name.trim()
      ? release.tag_name.trim()
      : fallback.tagName;
  const releaseName =
    typeof release.name === 'string' && release.name.trim()
      ? release.name.trim()
      : fallback.releaseName;
  const releaseUrl =
    typeof release.html_url === 'string' && /^https:\/\/github\.com\//i.test(release.html_url)
      ? release.html_url
      : fallback.releaseUrl;
  const publishedAt =
    typeof release.published_at === 'string' && release.published_at.trim()
      ? release.published_at.trim()
      : null;

  return {
    ...fallback,
    liveFetched: true,
    tagName,
    releaseName,
    publishedAt,
    releaseUrl,
    userApk: {
      ...fallback.userApk,
      downloadUrl:
        typeof userAsset?.browser_download_url === 'string' &&
        /^https:\/\/github\.com\//i.test(userAsset.browser_download_url)
          ? userAsset.browser_download_url
          : fallback.userApk.downloadUrl,
      sizeBytes: typeof userAsset?.size === 'number' && Number.isFinite(userAsset.size) ? userAsset.size : null,
      downloadCount:
        typeof userAsset?.download_count === 'number' && Number.isFinite(userAsset.download_count)
          ? userAsset.download_count
          : null,
    },
    adminApk: {
      ...fallback.adminApk,
      downloadUrl:
        typeof adminAsset?.browser_download_url === 'string' &&
        /^https:\/\/github\.com\//i.test(adminAsset.browser_download_url)
          ? adminAsset.browser_download_url
          : fallback.adminApk.downloadUrl,
      sizeBytes:
        typeof adminAsset?.size === 'number' && Number.isFinite(adminAsset.size)
          ? adminAsset.size
          : null,
      downloadCount:
        typeof adminAsset?.download_count === 'number' && Number.isFinite(adminAsset.download_count)
          ? adminAsset.download_count
          : null,
    },
  };
}

export function formatApkFileSize(bytes?: number | null): string | null {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes <= 0) {
    return null;
  }
  const mb = bytes / (1024 * 1024);
  if (mb >= 1) {
    return `${mb.toFixed(1)} MB`;
  }
  const kb = bytes / 1024;
  return `${Math.round(kb)} KB`;
}
