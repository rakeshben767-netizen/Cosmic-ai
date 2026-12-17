import { getApp, getApps, initializeApp, type FirebaseApp } from 'firebase/app';
import {
  browserLocalPersistence,
  browserPopupRedirectResolver,
  browserSessionPersistence,
  createUserWithEmailAndPassword,
  deleteUser,
  getAuth,
  GoogleAuthProvider,
  indexedDBLocalPersistence,
  initializeAuth,
  onAuthStateChanged,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithCredential,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  type Auth,
  type PopupRedirectResolver,
  type User,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  getFirestore,
  increment,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Firestore,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import type {
  AdminUserRecord,
  ConversationEntity,
  CosmicUserProfile,
  MessageEntity,
  SafetyReportRecord,
  SubscriptionEntitlementState,
  SubscriptionPlanId,
  UsageQuotaSnapshot,
} from '../types/cosmic.ts';
import {
  clearAllUnifiedConversations,
  sortConversationsNewestFirst,
} from '../utils/chatHistoryDb.ts';
import { createResilientPopupResolverClass } from '../utils/firebasePopupGuard.ts';
import { getCosmicNativeBridge } from '../utils/androidBridge.ts';
import {
  buildConversationSyncPayloads,
  safeFirestoreDocId,
} from '../utils/firestoreSyncHelpers.ts';
import {
  CACHED_AUTH_PROFILE_KEY,
  getTrustedNowMs,
  isOwnerAdminEmail,
  isValidSubscriptionPlanId,
  mergeUsageQuotas,
  sanitizeUsageQuota,
} from '../utils/subscriptionEntitlements.ts';

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

const app: FirebaseApp = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
const ResilientPopupRedirectResolver = createResilientPopupResolverClass(
  browserPopupRedirectResolver,
) as unknown as PopupRedirectResolver | null;

function initCosmicAuth(firebaseApp: FirebaseApp): Auth {
  const resolver = ResilientPopupRedirectResolver ?? browserPopupRedirectResolver;
  try {
    return initializeAuth(firebaseApp, {
      popupRedirectResolver: resolver,
      persistence: [
        indexedDBLocalPersistence,
        browserLocalPersistence,
        browserSessionPersistence,
      ],
    });
  } catch {
    return getAuth(firebaseApp);
  }
}

export const firebaseAuth: Auth = initCosmicAuth(app);
export const firestoreDb: Firestore = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const firebaseAppInstance: FirebaseApp = app;

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: firebaseAuth.currentUser?.uid,
      email: firebaseAuth.currentUser?.email,
      emailVerified: firebaseAuth.currentUser?.emailVerified,
      isAnonymous: firebaseAuth.currentUser?.isAnonymous,
      tenantId: firebaseAuth.currentUser?.tenantId,
      providerInfo:
        firebaseAuth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function testFirestoreConnectionOnBoot(): Promise<void> {
  if (typeof window === 'undefined') return;
  try {
    await getDocFromServer(doc(firestoreDb, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

void testFirestoreConnectionOnBoot();

function detectProvider(user: User): 'google' | 'email' | 'phone' | 'unknown' {
  const ids = user.providerData.map((p) => p.providerId);
  if (ids.includes('google.com')) return 'google';
  if (ids.includes('password')) return 'email';
  if (ids.includes('phone') || user.phoneNumber) return 'phone';
  return 'unknown';
}

function safeFirestoreId(raw: string, prefix = 'id'): string {
  return safeFirestoreDocId(raw, prefix);
}

export async function getCurrentUserIdToken(): Promise<string | null> {
  const user = firebaseAuth.currentUser;
  if (!user) return null;
  try {
    return await user.getIdToken();
  } catch {
    return null;
  }
}

export function subscribeAuthState(
  cb: (user: User | null) => void,
): () => void {
  return onAuthStateChanged(firebaseAuth, cb);
}

function parseTimestampMs(raw: unknown, fallback = 0): number {
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
  if (raw && typeof raw === 'object' && typeof (raw as { toMillis?: () => number }).toMillis === 'function') {
    try {
      return (raw as { toMillis: () => number }).toMillis();
    } catch {
      return fallback;
    }
  }
  return fallback;
}

function normalizePlanIdField(raw: unknown): SubscriptionPlanId | 'owner_unlimited' | null {
  if (raw === 'owner_unlimited') return 'owner_unlimited';
  return isValidSubscriptionPlanId(raw) ? raw : null;
}

export async function ensureUserProfile(
  user: User,
  ageAcknowledged15Plus = false,
): Promise<CosmicUserProfile> {
  const userPath = `users/${user.uid}`;
  const ref = doc(firestoreDb, 'users', user.uid);

  const displayName = (
    user.displayName?.trim() ||
    user.email?.split('@')[0]?.trim() ||
    user.phoneNumber?.trim() ||
    'Cosmic User'
  ).slice(0, 120);
  const provider = detectProvider(user);
  const nowMs = getTrustedNowMs();
  const verifiedOwner = Boolean(user.emailVerified && isOwnerAdminEmail(user.email));

  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      const payload: Record<string, unknown> = {
        uid: user.uid,
        displayName,
        provider,
        subscriptionTier: 'free',
        ageAcknowledged15Plus,
        adsWatchedCount: 0,
        lastActiveAtMs: nowMs,
        isBanned: false,
        deviceTampered: false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (user.email) payload.email = user.email.slice(0, 160);
      if (user.phoneNumber) payload.phoneNumber = user.phoneNumber.slice(0, 32);
      if (user.photoURL) payload.photoURL = user.photoURL.slice(0, 512);

      await setDoc(ref, payload);
      if (verifiedOwner) {
        await updateDoc(ref, {
          subscriptionTier: 'pro',
          activePlanId: 'owner_unlimited',
          isBanned: false,
          updatedAt: serverTimestamp(),
        }).catch(() => {});
      }
      return {
        uid: user.uid,
        displayName,
        email: user.email,
        phoneNumber: user.phoneNumber,
        photoURL: user.photoURL,
        provider,
        subscriptionTier: verifiedOwner ? 'pro' : 'free',
        activePlanId: verifiedOwner ? 'owner_unlimited' : null,
        ageAcknowledged15Plus,
        adsWatchedCount: 0,
        lastActiveAtMs: nowMs,
        isBanned: false,
        bannedReason: null,
        securityFlag: null,
        deviceTampered: false,
      };
    }

    const data = snap.data() as Record<string, unknown>;
    const mergedAck = Boolean(data.ageAcknowledged15Plus || ageAcknowledged15Plus);
    const patch: Record<string, unknown> = {
      displayName,
      ageAcknowledged15Plus: mergedAck,
      lastActiveAtMs: nowMs,
      updatedAt: serverTimestamp(),
    };
    if (user.email) patch.email = user.email.slice(0, 160);
    if (user.phoneNumber) patch.phoneNumber = user.phoneNumber.slice(0, 32);
    if (user.photoURL) patch.photoURL = user.photoURL.slice(0, 512);
    if (verifiedOwner) {
      patch.subscriptionTier = 'pro';
      patch.activePlanId = 'owner_unlimited';
      patch.isBanned = false;
    }

    await updateDoc(ref, patch);

    return {
      uid: user.uid,
      displayName,
      email: (data.email as string | undefined) ?? user.email,
      phoneNumber: (data.phoneNumber as string | undefined) ?? user.phoneNumber,
      photoURL: (data.photoURL as string | undefined) ?? user.photoURL,
      provider: (data.provider as CosmicUserProfile['provider']) ?? provider,
      subscriptionTier: verifiedOwner ? 'pro' : data.subscriptionTier === 'pro' ? 'pro' : 'free',
      activePlanId: verifiedOwner ? 'owner_unlimited' : normalizePlanIdField(data.activePlanId),
      ageAcknowledged15Plus: mergedAck,
      adsWatchedCount: typeof data.adsWatchedCount === 'number' ? data.adsWatchedCount : 0,
      lastActiveAtMs: nowMs,
      isBanned: verifiedOwner ? false : Boolean(data.isBanned),
      bannedReason: typeof data.bannedReason === 'string' ? data.bannedReason : null,
      securityFlag: typeof data.securityFlag === 'string' ? data.securityFlag : null,
      deviceTampered: Boolean(data.deviceTampered),
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, userPath);
  }
}

export function subscribeToUserProfileStatus(
  uid: string,
  onStatus: (patch: Partial<CosmicUserProfile>) => void,
): () => void {
  if (!uid) return () => {};
  const userPath = `users/${uid}`;
  return onSnapshot(
    doc(firestoreDb, 'users', uid),
    (snap) => {
      if (!snap.exists()) return;
      const d = snap.data() as Record<string, unknown>;
      onStatus({
        subscriptionTier: d.subscriptionTier === 'pro' ? 'pro' : 'free',
        activePlanId: normalizePlanIdField(d.activePlanId),
        adsWatchedCount: typeof d.adsWatchedCount === 'number' ? d.adsWatchedCount : 0,
        lastActiveAtMs: typeof d.lastActiveAtMs === 'number' ? d.lastActiveAtMs : undefined,
        isBanned: Boolean(d.isBanned),
        bannedReason: typeof d.bannedReason === 'string' ? d.bannedReason : null,
        securityFlag: typeof d.securityFlag === 'string' ? d.securityFlag : null,
        deviceTampered: Boolean(d.deviceTampered),
      });
    },
    (err) => {
      console.warn(`[COSMIC:firestore] Status listener warning (${userPath}):`, err.message);
    },
  );
}

export async function recordAdWatchInCloud(uid: string): Promise<void> {
  if (!uid || !firebaseAuth.currentUser || firebaseAuth.currentUser.uid !== uid) return;
  const userPath = `users/${uid}`;
  try {
    await updateDoc(doc(firestoreDb, 'users', uid), {
      adsWatchedCount: increment(1),
      lastActiveAtMs: getTrustedNowMs(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    console.warn(`[COSMIC:firestore] Ad watch increment warning (${userPath}):`, err);
  }
}

export async function touchUserActivityInCloud(
  uid: string,
  securityStatus?: { compromised?: boolean; flag?: string | null },
): Promise<void> {
  if (!uid || !firebaseAuth.currentUser || firebaseAuth.currentUser.uid !== uid) return;
  const patch: Record<string, unknown> = {
    lastActiveAtMs: getTrustedNowMs(),
    updatedAt: serverTimestamp(),
  };
  if (securityStatus?.compromised) {
    patch.deviceTampered = true;
    if (securityStatus.flag) {
      patch.securityFlag = securityStatus.flag.slice(0, 240);
    }
  }
  try {
    await updateDoc(doc(firestoreDb, 'users', uid), patch);
  } catch {
    // non-fatal heartbeat
  }
}

export async function saveVerifiedSubscriptionReceiptToCloud(
  uid: string,
  entitlement: SubscriptionEntitlementState,
): Promise<void> {
  if (
    !uid ||
    !firebaseAuth.currentUser ||
    firebaseAuth.currentUser.uid !== uid ||
    !entitlement.isPremium ||
    !entitlement.planId ||
    !entitlement.entitlementToken
  ) {
    return;
  }
  const receiptId = safeFirestoreDocId(entitlement.planId, 'plan');
  const receiptRef = doc(firestoreDb, 'users', uid, 'subscriptionReceipts', receiptId);
  const expiresAtMs = Math.max(Date.now() + 60_000, Math.floor(entitlement.expiresAt ?? Date.now() + 86_400_000));
  const verifiedAtMs = Math.max(1, Math.floor(entitlement.verifiedAt ?? Date.now()));
  try {
    const existingSnap = await getDoc(receiptRef);
    if (!existingSnap.exists()) {
      await setDoc(receiptRef, {
        receiptId,
        userId: uid,
        planId: entitlement.planId,
        entitlementToken: entitlement.entitlementToken.slice(0, 1024),
        expiresAtMs,
        verifiedAtMs,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(receiptRef, {
        planId: entitlement.planId,
        entitlementToken: entitlement.entitlementToken.slice(0, 1024),
        expiresAtMs,
        verifiedAtMs,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    console.warn('[COSMIC:firestore] Could not persist subscription receipt:', err);
  }
}

export async function sendOwnerVerificationEmail(): Promise<void> {
  const user = firebaseAuth.currentUser;
  if (!user) throw new Error('Please sign in first.');
  await sendEmailVerification(user);
}

export async function fetchAllUsersForAdmin(
  backendBaseUrl = '',
): Promise<AdminUserRecord[]> {
  const user = firebaseAuth.currentUser;
  if (!user || !isOwnerAdminEmail(user.email)) {
    throw new Error('Only the verified Cosmic AI owner can view the Admin Panel.');
  }
  if (!user.emailVerified) {
    throw new Error(
      'Please verify your owner email or sign in via Continue with Google (rakeshben35@gmail.com) to unlock Admin Dashboard data.',
    );
  }

  try {
    const usersSnap = await getDocs(collection(firestoreDb, 'users'));
    const rawUsers: AdminUserRecord[] = [];
    const receiptInputs: Array<{ uid: string; entitlementToken: string }> = [];

    for (const uDoc of usersSnap.docs) {
      const d = uDoc.data() as Record<string, unknown>;
      const uid = String(d.uid || uDoc.id);
      const isRowOwner = isOwnerAdminEmail(typeof d.email === 'string' ? d.email : null);

      let planId = normalizePlanIdField(d.activePlanId);
      let tier: 'free' | 'pro' = d.subscriptionTier === 'pro' ? 'pro' : 'free';
      if (isRowOwner) {
        tier = 'pro';
        planId = 'owner_unlimited';
      }

      rawUsers.push({
        uid,
        displayName: String(d.displayName || 'Cosmic User'),
        email: typeof d.email === 'string' ? d.email : null,
        phoneNumber: typeof d.phoneNumber === 'string' ? d.phoneNumber : null,
        photoURL: typeof d.photoURL === 'string' ? d.photoURL : null,
        provider:
          d.provider === 'google' || d.provider === 'email' || d.provider === 'phone'
            ? d.provider
            : 'unknown',
        subscriptionTier: tier,
        activePlanId: planId,
        adsWatchedCount: typeof d.adsWatchedCount === 'number' ? d.adsWatchedCount : 0,
        lastActiveAtMs: parseTimestampMs(d.lastActiveAtMs, parseTimestampMs(d.updatedAt, 0)),
        createdAtMs: parseTimestampMs(d.createdAt, 0),
        isBanned: isRowOwner ? false : Boolean(d.isBanned),
        bannedReason: typeof d.bannedReason === 'string' ? d.bannedReason : null,
        securityFlag: typeof d.securityFlag === 'string' ? d.securityFlag : null,
        deviceTampered: Boolean(d.deviceTampered),
      });
    }

    // Load subscriptionReceipts per user (non-blocking) to verify paid Google Play plans cryptographically
    await Promise.all(
      rawUsers.map(async (u) => {
        if (u.activePlanId === 'owner_unlimited') return;
        try {
          const recSnap = await getDocs(collection(firestoreDb, 'users', u.uid, 'subscriptionReceipts'));
          const latest = recSnap.docs
            .map((r) => r.data() as Record<string, unknown>)
            .sort((a, b) => Number(b.verifiedAtMs || 0) - Number(a.verifiedAtMs || 0))[0];
          if (latest && typeof latest.entitlementToken === 'string') {
            receiptInputs.push({ uid: u.uid, entitlementToken: latest.entitlementToken });
          }
        } catch {
          // ignore per-user receipt fetch errors
        }
      }),
    );

    if (receiptInputs.length > 0) {
      try {
        const idToken = await user.getIdToken();
        const res = await fetch(`${backendBaseUrl}/api/admin/verify-receipts`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify({ receipts: receiptInputs }),
        });
        if (res.ok) {
          const data = (await res.json()) as {
            ok?: boolean;
            verifiedByUid?: Record<string, { planId?: string; expiresAt?: number }>;
          };
          if (data.ok && data.verifiedByUid) {
            for (const row of rawUsers) {
              const verified = data.verifiedByUid[row.uid];
              if (verified && isValidSubscriptionPlanId(verified.planId)) {
                row.subscriptionTier = 'pro';
                row.activePlanId = verified.planId;
              }
            }
          }
        }
      } catch {
        // Fallback cleanly to Firestore fields if backend verification endpoint unreachable
      }
    }

    return rawUsers.sort((a, b) => b.lastActiveAtMs - a.lastActiveAtMs);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'users');
  }
}

export function subscribeAllUsersForAdmin(
  onUsers: (users: AdminUserRecord[]) => void,
  onError: (message: string) => void,
  backendBaseUrl = '',
): () => void {
  const user = firebaseAuth.currentUser;
  if (!user || !isOwnerAdminEmail(user.email)) {
    onError('Only the verified Cosmic AI owner can view the Admin Panel.');
    return () => {};
  }
  if (!user.emailVerified) {
    onError(
      'Please verify your owner email or sign in via Continue with Google (rakeshben35@gmail.com) to unlock Live Admin Report.',
    );
    return () => {};
  }

  let unsubscribed = false;
  const verifiedCache = new Map<string, SubscriptionPlanId>();

  const unsub = onSnapshot(
    collection(firestoreDb, 'users'),
    (usersSnap) => {
      if (unsubscribed) return;
      const rawUsers: AdminUserRecord[] = [];
      for (const uDoc of usersSnap.docs) {
        const d = uDoc.data() as Record<string, unknown>;
        const uid = String(d.uid || uDoc.id);
        const isRowOwner = isOwnerAdminEmail(typeof d.email === 'string' ? d.email : null);

        let planId = normalizePlanIdField(d.activePlanId);
        let tier: 'free' | 'pro' = d.subscriptionTier === 'pro' ? 'pro' : 'free';
        const cachedPlan = verifiedCache.get(uid);
        if (cachedPlan) {
          tier = 'pro';
          planId = cachedPlan;
        }
        if (isRowOwner) {
          tier = 'pro';
          planId = 'owner_unlimited';
        }

        rawUsers.push({
          uid,
          displayName: String(d.displayName || 'Cosmic User'),
          email: typeof d.email === 'string' ? d.email : null,
          phoneNumber: typeof d.phoneNumber === 'string' ? d.phoneNumber : null,
          photoURL: typeof d.photoURL === 'string' ? d.photoURL : null,
          provider:
            d.provider === 'google' || d.provider === 'email' || d.provider === 'phone'
              ? d.provider
              : 'unknown',
          subscriptionTier: tier,
          activePlanId: planId,
          adsWatchedCount: typeof d.adsWatchedCount === 'number' ? d.adsWatchedCount : 0,
          lastActiveAtMs: parseTimestampMs(d.lastActiveAtMs, parseTimestampMs(d.updatedAt, 0)),
          createdAtMs: parseTimestampMs(d.createdAt, 0),
          isBanned: isRowOwner ? false : Boolean(d.isBanned),
          bannedReason: typeof d.bannedReason === 'string' ? d.bannedReason : null,
          securityFlag: typeof d.securityFlag === 'string' ? d.securityFlag : null,
          deviceTampered: Boolean(d.deviceTampered),
        });
      }

      const sortUsers = (list: AdminUserRecord[]) =>
        [...list].sort((a, b) => {
          if (a.deviceTampered !== b.deviceTampered) return a.deviceTampered ? -1 : 1;
          if (a.isBanned !== b.isBanned) return a.isBanned ? -1 : 1;
          return b.lastActiveAtMs - a.lastActiveAtMs;
        });

      onUsers(sortUsers(rawUsers));

      // Background enrichment for verified Google Play subscriptionReceipts
      void (async () => {
        const receiptInputs: Array<{ uid: string; entitlementToken: string }> = [];
        await Promise.all(
          rawUsers.map(async (u) => {
            if (u.activePlanId === 'owner_unlimited' || verifiedCache.has(u.uid)) return;
            try {
              const recSnap = await getDocs(
                collection(firestoreDb, 'users', u.uid, 'subscriptionReceipts'),
              );
              const latest = recSnap.docs
                .map((r) => r.data() as Record<string, unknown>)
                .sort((a, b) => Number(b.verifiedAtMs || 0) - Number(a.verifiedAtMs || 0))[0];
              if (latest && typeof latest.entitlementToken === 'string') {
                receiptInputs.push({ uid: u.uid, entitlementToken: latest.entitlementToken });
              }
            } catch {
              // ignore per-user receipt fetch error
            }
          }),
        );
        if (unsubscribed || receiptInputs.length === 0) return;
        try {
          const idToken = await user.getIdToken();
          const res = await fetch(`${backendBaseUrl}/api/admin/verify-receipts`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${idToken}`,
            },
            body: JSON.stringify({ receipts: receiptInputs }),
          });
          if (!res.ok || unsubscribed) return;
          const data = (await res.json()) as {
            ok?: boolean;
            verifiedByUid?: Record<string, { planId?: string }>;
          };
          if (data.ok && data.verifiedByUid) {
            let changed = false;
            for (const row of rawUsers) {
              const verified = data.verifiedByUid[row.uid];
              if (verified && isValidSubscriptionPlanId(verified.planId)) {
                verifiedCache.set(row.uid, verified.planId);
                row.subscriptionTier = 'pro';
                row.activePlanId = verified.planId;
                changed = true;
              }
            }
            if (changed && !unsubscribed) {
              onUsers(sortUsers(rawUsers));
            }
          }
        } catch {
          // non-fatal
        }
      })();
    },
    (error) => {
      if (unsubscribed) return;
      const errInfo: FirestoreErrorInfo = {
        error: error instanceof Error ? error.message : String(error),
        authInfo: {
          userId: firebaseAuth.currentUser?.uid,
          email: firebaseAuth.currentUser?.email,
          emailVerified: firebaseAuth.currentUser?.emailVerified,
          isAnonymous: firebaseAuth.currentUser?.isAnonymous,
          tenantId: firebaseAuth.currentUser?.tenantId,
          providerInfo:
            firebaseAuth.currentUser?.providerData?.map((provider) => ({
              providerId: provider.providerId,
              email: provider.email,
            })) || [],
        },
        operationType: OperationType.LIST,
        path: 'users',
      };
      console.error('Firestore Error: ', JSON.stringify(errInfo));
      onError(error.message || 'Permission error reading live user data.');
    },
  );

  return () => {
    unsubscribed = true;
    unsub();
  };
}

export async function setUserBanStatusInCloud(
  targetUid: string,
  banned: boolean,
  reason = 'Suspended by administrator for policy or tamper violation.',
): Promise<void> {
  const user = firebaseAuth.currentUser;
  if (!user || !isOwnerAdminEmail(user.email) || !user.emailVerified) {
    throw new Error('Verified owner sign-in required to ban or unban users.');
  }
  if (targetUid === user.uid) {
    throw new Error('You cannot ban the owner admin account.');
  }

  const userPath = `users/${targetUid}`;
  try {
    const cleanReason = reason.trim().slice(0, 240) || 'Banned by administrator.';
    await updateDoc(doc(firestoreDb, 'users', targetUid), {
      isBanned: banned,
      bannedReason: banned ? cleanReason : deleteField(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, userPath);
  }
}

export async function setUserPlanByAdminInCloud(
  targetUid: string,
  tier: 'free' | 'pro',
  planId?: SubscriptionPlanId | 'owner_unlimited' | null,
): Promise<void> {
  const user = firebaseAuth.currentUser;
  if (!user || !isOwnerAdminEmail(user.email) || !user.emailVerified) {
    throw new Error('Verified owner sign-in required to change plans.');
  }

  const userPath = `users/${targetUid}`;
  try {
    await updateDoc(doc(firestoreDb, 'users', targetUid), {
      subscriptionTier: tier,
      activePlanId: tier === 'pro' && planId ? planId : deleteField(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, userPath);
  }
}

interface NativeGoogleSignInCallbackPayload {
  ok: boolean;
  idToken?: string;
  email?: string;
  displayName?: string;
  cancelled?: boolean;
  fallbackToWebPopup?: boolean;
  message?: string;
}

async function tryNativeAndroidGoogleSignIn(
  serverClientId: string,
): Promise<{ status: 'success'; idToken: string } | { status: 'fallback' }> {
  const bridge = getCosmicNativeBridge();
  if (!bridge?.signInWithGoogleNative || typeof window === 'undefined' || !serverClientId) {
    return { status: 'fallback' };
  }

  return new Promise((resolve, reject) => {
    const win = window as unknown as {
      __onCosmicNativeGoogleSignIn?: (payload: NativeGoogleSignInCallbackPayload) => void;
    };
    const previousHandler = win.__onCosmicNativeGoogleSignIn;
    let settled = false;

    const cleanup = () => {
      globalThis.clearTimeout(timeoutId);
      if (win.__onCosmicNativeGoogleSignIn === handler) {
        win.__onCosmicNativeGoogleSignIn = previousHandler;
      }
    };

    const handler = (payload: NativeGoogleSignInCallbackPayload) => {
      if (settled) return;
      settled = true;
      cleanup();
      if (payload?.ok && payload.idToken) {
        resolve({ status: 'success', idToken: payload.idToken });
        return;
      }
      if (payload?.cancelled) {
        const cancelledErr = new Error(payload.message || 'Sign-in cancelled.') as Error & {
          code?: string;
        };
        cancelledErr.code = 'auth/popup-closed-by-user';
        reject(cancelledErr);
        return;
      }
      resolve({ status: 'fallback' });
    };

    const timeoutId = globalThis.setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve({ status: 'fallback' });
    }, 90_000);

    win.__onCosmicNativeGoogleSignIn = handler;

    void bridge
      .signInWithGoogleNative!(serverClientId)
      .then((res) => {
        if (!res.ok || res.fallbackToWebPopup) {
          if (!settled) {
            settled = true;
            cleanup();
            resolve({ status: 'fallback' });
          }
        }
      })
      .catch(() => {
        if (!settled) {
          settled = true;
          cleanup();
          resolve({ status: 'fallback' });
        }
      });
  });
}

let googleSignInInFlight: Promise<{ user: User; profile: CosmicUserProfile }> | null = null;

export async function signInWithGoogleAccount(
  ageAcknowledged15Plus = false,
): Promise<{ user: User; profile: CosmicUserProfile }> {
  if (googleSignInInFlight) {
    return googleSignInInFlight;
  }

  googleSignInInFlight = (async () => {
    await firebaseAuth.authStateReady();

    // Try native Android Credential Manager account chooser first when running inside APK
    const nativeAttempt = await tryNativeAndroidGoogleSignIn(firebaseConfig.oAuthClientId || '');
    if (nativeAttempt.status === 'success') {
      const credential = GoogleAuthProvider.credential(nativeAttempt.idToken);
      const cred = await signInWithCredential(firebaseAuth, credential);
      const profile = await ensureUserProfile(cred.user, ageAcknowledged15Plus);
      return { user: cred.user, profile };
    }

    const bridge = getCosmicNativeBridge();
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });
    const resolver = ResilientPopupRedirectResolver ?? browserPopupRedirectResolver;
    try {
      const cred = await signInWithPopup(firebaseAuth, provider, resolver);
      void bridge?.notifyAuthComplete?.().catch(() => {});
      const profile = await ensureUserProfile(cred.user, ageAcknowledged15Plus);
      return { user: cred.user, profile };
    } catch (err) {
      const code = (err as { code?: string } | null)?.code || '';
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        for (let attempt = 0; attempt < 8; attempt++) {
          await new Promise((resolve) => setTimeout(resolve, 250));
          await firebaseAuth.authStateReady();
          if (firebaseAuth.currentUser) {
            void bridge?.notifyAuthComplete?.().catch(() => {});
            const profile = await ensureUserProfile(
              firebaseAuth.currentUser,
              ageAcknowledged15Plus,
            );
            return { user: firebaseAuth.currentUser, profile };
          }
        }
      }
      throw err;
    }
  })();

  try {
    return await googleSignInInFlight;
  } finally {
    googleSignInInFlight = null;
  }
}

export async function signUpWithEmailAccount(
  rawDisplayName: string,
  rawEmail: string,
  password: string,
  ageAcknowledged15Plus = false,
): Promise<{ user: User; profile: CosmicUserProfile }> {
  const displayName = rawDisplayName.trim();
  const email = rawEmail.trim();
  if (displayName.length < 2) {
    throw new Error('Please enter your name (at least 2 characters).');
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error('Please enter a valid email address.');
  }
  if (password.length < 6) {
    throw new Error('Password must be at least 6 characters long.');
  }

  await firebaseAuth.authStateReady();
  const cred = await createUserWithEmailAndPassword(firebaseAuth, email, password);
  await updateProfile(cred.user, { displayName: displayName.slice(0, 60) });
  await cred.user.reload().catch(() => {});
  const current = firebaseAuth.currentUser ?? cred.user;
  const profile = await ensureUserProfile(current, ageAcknowledged15Plus);
  return { user: current, profile };
}

export async function signInWithEmailAccount(
  rawEmail: string,
  password: string,
  ageAcknowledged15Plus = false,
): Promise<{ user: User; profile: CosmicUserProfile }> {
  const email = rawEmail.trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error('Please enter a valid email address.');
  }
  if (!password) {
    throw new Error('Please enter your password.');
  }

  await firebaseAuth.authStateReady();
  const cred = await signInWithEmailAndPassword(firebaseAuth, email, password);
  const profile = await ensureUserProfile(cred.user, ageAcknowledged15Plus);
  return { user: cred.user, profile };
}

export async function sendAccountPasswordReset(rawEmail: string): Promise<void> {
  const email = rawEmail.trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error('Enter your email address first to receive a password reset link.');
  }
  await sendPasswordResetEmail(firebaseAuth, email);
}

export async function signOutFirebaseUser(): Promise<void> {
  await signOut(firebaseAuth);
}

const conversationSyncQueues = new Map<string, Promise<void>>();

export function syncConversationToCloud(
  userId: string,
  conversation: ConversationEntity,
): Promise<void> {
  const convId = safeFirestoreId(conversation.conversationId, 'conv');
  const queueKey = `${userId}:${convId}`;
  const prev = conversationSyncQueues.get(queueKey) ?? Promise.resolve();

  const next = prev
    .catch(() => {})
    .then(() => executeSyncConversationToCloud(userId, convId, conversation));

  const tracked = next.finally(() => {
    if (conversationSyncQueues.get(queueKey) === tracked) {
      conversationSyncQueues.delete(queueKey);
    }
  });
  conversationSyncQueues.set(queueKey, tracked);
  return tracked;
}

async function executeSyncConversationToCloud(
  userId: string,
  convId: string,
  conversation: ConversationEntity,
): Promise<void> {
  if (!firebaseAuth.currentUser || firebaseAuth.currentUser.uid !== userId) {
    return;
  }
  if (conversation.messages.length === 0) {
    return;
  }

  const convPath = `users/${userId}/conversations/${convId}`;
  const convRef = doc(firestoreDb, 'users', userId, 'conversations', convId);

  try {
    const existingSnap = await getDoc(convRef);
    const existingMsgsMap = new Map<string, { messageText?: unknown; timestamp?: unknown }>();

    if (existingSnap.exists()) {
      const existingMsgsSnap = await getDocs(
        query(
          collection(firestoreDb, 'users', userId, 'conversations', convId, 'messages'),
          where('userId', '==', userId),
        ),
      );
      for (const mDoc of existingMsgsSnap.docs) {
        existingMsgsMap.set(mDoc.id, mDoc.data());
      }
    }

    const payloads = buildConversationSyncPayloads({
      userId,
      conversation,
      existingConversation: existingSnap.exists()
        ? (existingSnap.data() as { clientCreatedAt?: unknown; clientUpdatedAt?: unknown })
        : null,
      existingMessages: existingMsgsMap,
    });

    const batch = writeBatch(firestoreDb);

    if (payloads.convCreate) {
      batch.set(convRef, {
        ...payloads.convCreate,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else if (payloads.convUpdate) {
      batch.update(convRef, {
        ...payloads.convUpdate,
        updatedAt: serverTimestamp(),
      });
    }

    for (const msgPayload of payloads.messageCreates) {
      const msgRef = doc(
        firestoreDb,
        'users',
        userId,
        'conversations',
        convId,
        'messages',
        msgPayload.messageId,
      );
      batch.set(msgRef, {
        ...msgPayload,
        createdAt: serverTimestamp(),
      });
    }

    for (const msgUpdate of payloads.messageUpdates) {
      const msgRef = doc(
        firestoreDb,
        'users',
        userId,
        'conversations',
        convId,
        'messages',
        msgUpdate.messageId,
      );
      batch.update(msgRef, { ...msgUpdate.data });
    }

    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, convPath);
  }
}

export async function fetchConversationsFromCloud(
  userId: string,
): Promise<ConversationEntity[]> {
  const convColPath = `users/${userId}/conversations`;
  try {
    const convQuery = query(
      collection(firestoreDb, 'users', userId, 'conversations'),
      where('userId', '==', userId),
      orderBy('clientUpdatedAt', 'desc'),
    );
    const convSnaps = await getDocs(convQuery);
    const list: ConversationEntity[] = [];

    for (const cDoc of convSnaps.docs.slice(0, 25)) {
      const cData = cDoc.data();
      const convId = String(cData.conversationId || cDoc.id);
      const msgsQuery = query(
        collection(firestoreDb, 'users', userId, 'conversations', convId, 'messages'),
        where('userId', '==', userId),
        orderBy('messageOrder', 'asc'),
      );
      const msgSnaps = await getDocs(msgsQuery);
      const messages: MessageEntity[] = msgSnaps.docs.map((mDoc, idx) => {
        const m = mDoc.data();
        return {
          messageId: String(m.messageId || mDoc.id),
          conversationId: convId,
          messageText: String(m.messageText || ''),
          sender: m.sender === 'user' ? 'user' : 'cosmic',
          messageType:
            m.messageType === 'TEXT' || m.messageType === 'VOICE'
              ? m.messageType
              : 'AI_RESPONSE',
          activeMode: m.activeMode === 'badmash' ? 'badmash' : 'normal',
          timestamp: typeof m.timestamp === 'number' ? m.timestamp : Date.now(),
          messageOrder: typeof m.messageOrder === 'number' ? m.messageOrder : idx,
        };
      });

      if (messages.length > 0) {
        list.push({
          conversationId: convId,
          title: String(cData.title || 'Cosmic Conversation'),
          createdAt: typeof cData.clientCreatedAt === 'number' ? cData.clientCreatedAt : messages[0].timestamp,
          updatedAt:
            typeof cData.clientUpdatedAt === 'number'
              ? cData.clientUpdatedAt
              : messages[messages.length - 1].timestamp,
          activeMode: cData.activeMode === 'badmash' ? 'badmash' : 'normal',
          conversationType:
            cData.conversationType === 'VOICE' || cData.conversationType === 'MIXED'
              ? cData.conversationType
              : 'TEXT',
          messages,
        });
      }
    }

    return sortConversationsNewestFirst(list);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, convColPath);
  }
}

export async function deleteConversationFromCloud(
  userId: string,
  conversationId: string,
): Promise<void> {
  const convId = safeFirestoreId(conversationId, 'conv');
  const convPath = `users/${userId}/conversations/${convId}`;
  try {
    const msgsQuery = query(
      collection(firestoreDb, 'users', userId, 'conversations', convId, 'messages'),
      where('userId', '==', userId),
    );
    const msgSnaps = await getDocs(msgsQuery);
    const batch = writeBatch(firestoreDb);
    for (const m of msgSnaps.docs) {
      batch.delete(m.ref);
    }
    batch.delete(doc(firestoreDb, 'users', userId, 'conversations', convId));
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, convPath);
  }
}

export async function saveSafetyReportToCloud(
  userId: string,
  report: SafetyReportRecord,
): Promise<void> {
  const reportId = safeFirestoreId(report.reportId, 'rep');
  const path = `users/${userId}/safetyReports/${reportId}`;
  try {
    await setDoc(doc(firestoreDb, 'users', userId, 'safetyReports', reportId), {
      reportId,
      userId,
      messageId: safeFirestoreId(report.messageId, 'msg'),
      conversationId: safeFirestoreId(report.conversationId || 'active', 'conv'),
      messageExcerpt: report.messageExcerpt.slice(0, 500) || '[empty]',
      mode: report.mode,
      reason: report.reason.slice(0, 120),
      actionTaken: report.actionTaken,
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

const dailyQuotaSyncQueues = new Map<string, Promise<void>>();

export async function loadDailyQuotaFromCloud(
  userId: string,
  dateKey: string,
): Promise<UsageQuotaSnapshot | null> {
  if (!firebaseAuth.currentUser || firebaseAuth.currentUser.uid !== userId) {
    return null;
  }
  const cleanDateKey = dateKey.replace(/[^0-9-]/g, '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(cleanDateKey)) return null;
  const path = `users/${userId}/dailyUsage/${cleanDateKey}`;
  const trustedNow = getTrustedNowMs();
  try {
    const snap = await getDocFromServer(doc(firestoreDb, 'users', userId, 'dailyUsage', cleanDateKey));
    if (!snap.exists()) return null;
    const d = snap.data();
    return sanitizeUsageQuota(
      {
        dateKey: String(d.dateKey || cleanDateKey),
        normalTextMs: Number(d.normalTextMs || 0),
        normalVoiceMs: Number(d.normalVoiceMs || 0),
        badmashTextCount: Number(d.badmashTextCount || 0),
        badmashVoiceMs: Number(d.badmashVoiceMs || 0),
        liveSearchCount: Number(d.liveSearchCount || 0),
        normalBonusAdsCount: Number(d.normalBonusAdsCount || 0),
        badmashBonusAdsCount: Number(d.badmashBonusAdsCount || 0),
        badmashTextBonusUntilMs: Number(d.badmashTextBonusUntilMs || 0),
        updatedAt: trustedNow,
      },
      trustedNow,
    );
  } catch (err) {
    try {
      const cachedSnap = await getDoc(doc(firestoreDb, 'users', userId, 'dailyUsage', cleanDateKey));
      if (cachedSnap.exists()) {
        const d = cachedSnap.data();
        return sanitizeUsageQuota(
          {
            dateKey: String(d.dateKey || cleanDateKey),
            normalTextMs: Number(d.normalTextMs || 0),
            normalVoiceMs: Number(d.normalVoiceMs || 0),
            badmashTextCount: Number(d.badmashTextCount || 0),
            badmashVoiceMs: Number(d.badmashVoiceMs || 0),
            liveSearchCount: Number(d.liveSearchCount || 0),
            normalBonusAdsCount: Number(d.normalBonusAdsCount || 0),
            badmashBonusAdsCount: Number(d.badmashBonusAdsCount || 0),
            badmashTextBonusUntilMs: Number(d.badmashTextBonusUntilMs || 0),
            updatedAt: trustedNow,
          },
          trustedNow,
        );
      }
      return null;
    } catch {
      handleFirestoreError(err, OperationType.GET, path);
    }
  }
}

export function syncDailyQuotaToCloud(
  userId: string,
  quota: UsageQuotaSnapshot,
): Promise<void> {
  const cleanDateKey = quota.dateKey.replace(/[^0-9-]/g, '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(cleanDateKey)) return Promise.resolve();
  const queueKey = `${userId}:${cleanDateKey}`;
  const prev = dailyQuotaSyncQueues.get(queueKey) ?? Promise.resolve();

  const next = prev
    .catch(() => {})
    .then(async () => {
      if (!firebaseAuth.currentUser || firebaseAuth.currentUser.uid !== userId) {
        return;
      }
      const docPath = `users/${userId}/dailyUsage/${cleanDateKey}`;
      const docRef = doc(firestoreDb, 'users', userId, 'dailyUsage', cleanDateKey);
      try {
        const snap = await getDoc(docRef);
        const nowMs = getTrustedNowMs();
        if (!snap.exists()) {
          const clean = sanitizeUsageQuota({ ...quota, dateKey: cleanDateKey }, nowMs);
          await setDoc(docRef, {
            userId,
            dateKey: cleanDateKey,
            normalTextMs: Math.min(86_400_000, clean.normalTextMs),
            normalVoiceMs: Math.min(86_400_000, clean.normalVoiceMs),
            badmashTextCount: Math.min(10_000, clean.badmashTextCount),
            badmashVoiceMs: Math.min(86_400_000, clean.badmashVoiceMs),
            liveSearchCount: Math.min(10_000, clean.liveSearchCount),
            normalBonusAdsCount: Math.min(20, clean.normalBonusAdsCount),
            badmashBonusAdsCount: Math.min(10, clean.badmashBonusAdsCount),
            badmashTextBonusUntilMs: Math.min(9_999_999_999_999, clean.badmashTextBonusUntilMs),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          return;
        }
        const existingData = snap.data();
        const merged = mergeUsageQuotas(
          {
            dateKey: cleanDateKey,
            normalTextMs: Number(existingData.normalTextMs || 0),
            normalVoiceMs: Number(existingData.normalVoiceMs || 0),
            badmashTextCount: Number(existingData.badmashTextCount || 0),
            badmashVoiceMs: Number(existingData.badmashVoiceMs || 0),
            liveSearchCount: Number(existingData.liveSearchCount || 0),
            normalBonusAdsCount: Number(existingData.normalBonusAdsCount || 0),
            badmashBonusAdsCount: Number(existingData.badmashBonusAdsCount || 0),
            badmashTextBonusUntilMs: Number(existingData.badmashTextBonusUntilMs || 0),
            updatedAt: nowMs,
          },
          { ...quota, dateKey: cleanDateKey },
          nowMs,
        );
        await updateDoc(docRef, {
          normalTextMs: Math.min(86_400_000, merged.normalTextMs),
          normalVoiceMs: Math.min(86_400_000, merged.normalVoiceMs),
          badmashTextCount: Math.min(10_000, merged.badmashTextCount),
          badmashVoiceMs: Math.min(86_400_000, merged.badmashVoiceMs),
          liveSearchCount: Math.min(10_000, merged.liveSearchCount),
          normalBonusAdsCount: Math.min(20, merged.normalBonusAdsCount),
          badmashBonusAdsCount: Math.min(10, merged.badmashBonusAdsCount),
          badmashTextBonusUntilMs: Math.min(9_999_999_999_999, merged.badmashTextBonusUntilMs),
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, docPath);
      }
    });

  const tracked = next.finally(() => {
    if (dailyQuotaSyncQueues.get(queueKey) === tracked) {
      dailyQuotaSyncQueues.delete(queueKey);
    }
  });
  dailyQuotaSyncQueues.set(queueKey, tracked);
  return tracked;
}

export async function deleteAllUserDataAndAccount(): Promise<{
  ok: boolean;
  requiresRecentLogin?: boolean;
  message: string;
}> {
  const user = firebaseAuth.currentUser;

  // 1. Always wipe all local device storage & IndexedDB cleanly (never wipe dailyUsage cloud records)
  await clearAllUnifiedConversations();
  if (typeof window !== 'undefined') {
    try {
      const keysToClear = [
        'cosmic_session_duration_v1',
        'cosmic_features_config',
        'cosmic_badmash_15plus_ack',
        'cosmic_blocked_messages_v1',
        'cosmic_safety_reports_v1',
        'cosmic_perm_disclosure_mic_v1',
        'cosmic_perm_disclosure_contacts_v1',
        CACHED_AUTH_PROFILE_KEY,
      ];
      for (const k of keysToClear) {
        window.localStorage.removeItem(k);
      }
    } catch {
      // ignore storage errors
    }
  }

  if (!user) {
    return {
      ok: true,
      message: 'All local chat history and preferences have been permanently cleared.',
    };
  }

  const uid = user.uid;

  // 2. Delete cloud safety reports
  try {
    const repQuery = query(
      collection(firestoreDb, 'users', uid, 'safetyReports'),
      where('userId', '==', uid),
    );
    const repSnaps = await getDocs(repQuery);
    for (const r of repSnaps.docs) {
      await deleteDoc(r.ref);
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `users/${uid}/safetyReports`);
  }

  // 3. Delete all cloud conversations & subcollection messages
  try {
    const convQuery = query(
      collection(firestoreDb, 'users', uid, 'conversations'),
      where('userId', '==', uid),
    );
    const convSnaps = await getDocs(convQuery);
    for (const c of convSnaps.docs) {
      await deleteConversationFromCloud(uid, c.id);
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `users/${uid}/conversations`);
  }

  // 4. Delete user profile document
  try {
    await deleteDoc(doc(firestoreDb, 'users', uid));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `users/${uid}`);
  }

  // 5. Delete Firebase Auth account
  try {
    await deleteUser(user);
    return {
      ok: true,
      message: 'Your COSMIC AI account and all local & cloud data have been permanently deleted.',
    };
  } catch (err) {
    const code = (err as { code?: string })?.code || '';
    if (code === 'auth/requires-recent-login') {
      return {
        ok: false,
        requiresRecentLogin: true,
        message:
          'Cloud and local data were cleared. Please sign out and sign back in once, then tap Delete Account to finalize Auth removal.',
      };
    }
    throw err;
  }
}
