import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  buildFallbackApkReleaseInfo,
  DEFAULT_GITHUB_REPO,
  formatApkFileSize,
  parseGitHubReleasePayload,
  resolveGitHubRepoSlug,
} from './apkDownload.ts';

describe('GitHub APK download helpers', () => {
  it('builds fallback GitHub Releases download links cleanly', () => {
    const info = buildFallbackApkReleaseInfo();
    assert.equal(info.repo, DEFAULT_GITHUB_REPO);
    assert.equal(
      info.userApk.downloadUrl,
      `https://github.com/${DEFAULT_GITHUB_REPO}/releases/latest/download/app-debug.apk`,
    );
    assert.equal(
      info.adminApk.downloadUrl,
      `https://github.com/${DEFAULT_GITHUB_REPO}/releases/latest/download/cosmic-admin-debug.apk`,
    );
    assert.equal(info.releasesPageUrl, `https://github.com/${DEFAULT_GITHUB_REPO}/releases`);
  });

  it('normalizes GitHub repository overrides and rejects invalid slugs', () => {
    assert.equal(resolveGitHubRepoSlug('https://github.com/owner/repo/'), 'owner/repo');
    assert.equal(resolveGitHubRepoSlug('invalid slug with spaces'), DEFAULT_GITHUB_REPO);
  });

  it('parses GitHub release API payload for user and admin APKs', () => {
    const parsed = parseGitHubReleasePayload({
      tag_name: 'debug-apk-build-72-1',
      name: 'COSMIC AI User & Admin APKs #72',
      html_url: 'https://github.com/rakeshben767-netizen/Cosmic-ai/releases/tag/debug-apk-build-72-1',
      published_at: '2026-12-13T11:58:44Z',
      assets: [
        {
          name: 'app-debug.apk',
          size: 12042036,
          download_count: 14,
          browser_download_url:
            'https://github.com/rakeshben767-netizen/Cosmic-ai/releases/download/debug-apk-build-72-1/app-debug.apk',
        },
        {
          name: 'cosmic-admin-debug.apk',
          size: 12042072,
          download_count: 3,
          browser_download_url:
            'https://github.com/rakeshben767-netizen/Cosmic-ai/releases/download/debug-apk-build-72-1/cosmic-admin-debug.apk',
        },
      ],
    });
    assert.ok(parsed);
    assert.equal(parsed.liveFetched, true);
    assert.equal(parsed.tagName, 'debug-apk-build-72-1');
    assert.equal(parsed.userApk.sizeBytes, 12042036);
    assert.equal(parsed.adminApk.sizeBytes, 12042072);
    assert.equal(formatApkFileSize(parsed.userApk.sizeBytes), '11.5 MB');
  });
});
