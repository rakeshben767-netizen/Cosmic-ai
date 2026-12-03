export type CosmicAppFlavor = 'user' | 'admin' | 'web';

export function getAppFlavor(): CosmicAppFlavor {
  const raw =
    typeof import.meta !== 'undefined' && import.meta.env
      ? (import.meta.env.VITE_APP_FLAVOR as string | undefined)
      : undefined;
  const normalized = (raw || '').trim().toLowerCase();
  if (normalized === 'admin') return 'admin';
  if (normalized === 'user') return 'user';
  return 'web';
}

export function isAdminApkFlavor(): boolean {
  return getAppFlavor() === 'admin';
}

export function isUserApkFlavor(): boolean {
  return getAppFlavor() === 'user';
}
