import { useEffect, useState } from 'react';
import type { ConfirmationResult } from 'firebase/auth';
import {
  CheckCircle2,
  Cloud,
  Crown,
  Loader2,
  LogOut,
  Phone,
  Trash2,
  UserCheck,
  X,
} from 'lucide-react';
import type { CosmicUserProfile } from '../types/cosmic.ts';

interface AccountModalProps {
  open: boolean;
  userProfile: CosmicUserProfile | null;
  authLoading: boolean;
  syncingCloud: boolean;
  isPremium?: boolean;
  activePlanLabel?: string | null;
  onOpenSubscription?: () => void;
  onClose: () => void;
  onGoogleSignIn: () => Promise<void>;
  onStartPhoneOtp: (phoneNumber: string, recaptchaContainerId: string) => Promise<ConfirmationResult>;
  onConfirmPhoneOtp: (confirmation: ConfirmationResult, otpCode: string) => Promise<void>;
  onSignOut: () => Promise<void>;
  onDeleteAccountAndData: () => Promise<{ ok: boolean; message: string }>;
}

export function AccountModal({
  open,
  userProfile,
  authLoading,
  syncingCloud,
  isPremium = false,
  activePlanLabel = null,
  onOpenSubscription,
  onClose,
  onGoogleSignIn,
  onStartPhoneOtp,
  onConfirmPhoneOtp,
  onSignOut,
  onDeleteAccountAndData,
}: AccountModalProps) {
  const [phoneInput, setPhoneInput] = useState('+91');
  const [otpInput, setOtpInput] = useState('');
  const [pendingConfirmation, setPendingConfirmation] = useState<ConfirmationResult | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);

  useEffect(() => {
    if (userProfile) {
      setErrorMsg(null);
      setPendingConfirmation(null);
    }
  }, [userProfile]);

  if (!open) return null;

  const formatAuthError = (err: unknown): string => {
    const code = (err as { code?: string })?.code || '';
    const currentHost =
      typeof window !== 'undefined' && window.location?.hostname
        ? window.location.hostname
        : 'this domain';
    if (code === 'auth/operation-not-allowed') {
      return 'Phone Sign-In is disabled in Firebase Console -> Authentication -> Sign-in method (or requires Blaze SMS plan). You can sign in using Google above.';
    }
    if (code === 'auth/billing-not-enabled') {
      return 'Phone SMS OTP requires upgrading Firebase project to Blaze plan in Firebase Console. Use Google Sign-In for instant free login.';
    }
    if (code === 'auth/unauthorized-domain') {
      return `Domain "${currentHost}" is not yet authorized in Firebase Console -> Authentication -> Settings -> Authorized domains.`;
    }
    if (code === 'auth/invalid-phone-number' || code === 'auth/missing-phone-number') {
      return 'Enter a valid phone number with country code, e.g. +919876543210.';
    }
    if (code === 'auth/captcha-check-failed') {
      return 'reCAPTCHA verification could not complete here. Please use Google Sign-In or try again.';
    }
    if (code === 'auth/popup-closed-by-user') {
      return 'Sign-in window was closed before finishing.';
    }
    if (code === 'auth/cancelled-popup-request') {
      return 'Another sign-in window is already open. Finish or close it and try again.';
    }
    if (code === 'auth/popup-blocked') {
      return 'Sign-in popup was blocked by browser settings. Allow popups for this site and try again.';
    }
    if (code === 'auth/web-storage-unsupported') {
      return 'Browser storage or third-party cookies are blocked for sign-in. Allow site storage or open COSMIC AI in a standalone tab.';
    }
    if (code === 'auth/network-request-failed') {
      return 'Network request failed while reaching Google Sign-In. Check your connection and try again.';
    }
    if (code === 'auth/account-exists-with-different-credential') {
      return 'An account already exists with this email using another sign-in method.';
    }
    if (code === 'auth/invalid-verification-code') {
      return 'Invalid OTP code. Check the SMS code and try again.';
    }
    if (code === 'auth/too-many-requests') {
      return 'Too many attempts right now. Please wait a moment before trying again.';
    }
    const rawMsg = err instanceof Error ? err.message : String(err ?? '');
    if (rawMsg.includes('INTERNAL ASSERTION FAILED')) {
      return 'Sign-in window was interrupted. Please try signing in again.';
    }
    return rawMsg || 'Authentication request failed.';
  };

  const handleGoogleClick = async () => {
    setErrorMsg(null);
    setStatusMsg(null);
    setBusyAction('google');
    try {
      await onGoogleSignIn();
      setStatusMsg('Signed in with Google. Cloud history sync is active.');
    } catch (err) {
      setErrorMsg(formatAuthError(err));
    } finally {
      setBusyAction(null);
    }
  };

  const handleSendOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setStatusMsg(null);
    setBusyAction('send_otp');
    try {
      const conf = await onStartPhoneOtp(phoneInput, 'cosmic-phone-recaptcha');
      setPendingConfirmation(conf);
      setStatusMsg('OTP sent. Enter the verification code below.');
    } catch (err) {
      setErrorMsg(formatAuthError(err));
    } finally {
      setBusyAction(null);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pendingConfirmation) return;
    setErrorMsg(null);
    setStatusMsg(null);
    setBusyAction('verify_otp');
    try {
      await onConfirmPhoneOtp(pendingConfirmation, otpInput);
      setPendingConfirmation(null);
      setOtpInput('');
      setStatusMsg('Phone number verified. Cloud sync active.');
    } catch (err) {
      setErrorMsg(formatAuthError(err));
    } finally {
      setBusyAction(null);
    }
  };

  const handleDeleteAll = async () => {
    setErrorMsg(null);
    setStatusMsg(null);
    setBusyAction('delete');
    try {
      const res = await onDeleteAccountAndData();
      setConfirmDeleteOpen(false);
      if (res.ok) {
        setStatusMsg(res.message);
      } else {
        setErrorMsg(res.message);
      }
    } catch (err) {
      setErrorMsg(formatAuthError(err));
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Account and Data Controls"
      data-testid="account-modal"
      className="fixed inset-0 z-40 flex items-center justify-center bg-black/80 px-4"
    >
      <div className="flex max-h-[88vh] w-full max-w-md flex-col overflow-hidden rounded-2xl border border-white/15 bg-[#101627] text-slate-100 shadow-2xl">
        <div className="flex items-center justify-between border-b border-white/10 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <UserCheck className="h-5 w-5 text-sky-400" />
            <div>
              <h2 className="font-display text-sm font-bold text-white">
                {userProfile ? 'Account & Cloud Sync' : 'Sign In to COSMIC AI'}
              </h2>
              <p className="font-mono text-[10px] text-slate-400">
                Google / Phone Login · Data Deletion
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close account dialog"
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/10 text-slate-400 hover:bg-white/10 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="cosmic-scroll space-y-4 overflow-y-auto px-5 py-4 text-xs">
          {statusMsg && (
            <div className="rounded-xl border border-emerald-400/40 bg-emerald-500/15 px-3 py-2 text-emerald-200">
              {statusMsg}
            </div>
          )}
          {errorMsg && (
            <div className="rounded-xl border border-red-500/40 bg-red-500/15 px-3 py-2 text-red-200">
              {errorMsg}
            </div>
          )}

          {userProfile ? (
            <div className="space-y-3 rounded-xl border border-sky-400/30 bg-[#0b1120] p-3.5">
              <div className="flex items-center justify-between gap-2.5">
                <div className="flex min-w-0 items-center gap-2.5">
                  {userProfile.photoURL ? (
                    <img
                      src={userProfile.photoURL}
                      alt={userProfile.displayName}
                      referrerPolicy="no-referrer"
                      className="h-9 w-9 shrink-0 rounded-full border border-sky-400/40 object-cover"
                    />
                  ) : (
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-sky-400/40 bg-sky-500/20 text-xs font-bold text-sky-200 uppercase">
                      {userProfile.displayName.slice(0, 1)}
                    </span>
                  )}
                  <div className="min-w-0">
                    <div className="truncate font-semibold text-white">{userProfile.displayName}</div>
                    <div className="truncate font-mono text-[11px] text-slate-400">
                      {userProfile.email || userProfile.phoneNumber || userProfile.uid}
                    </div>
                  </div>
                </div>
                <span className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-emerald-400/35 bg-emerald-500/15 px-2 py-1 text-[10px] font-semibold text-emerald-300">
                  <CheckCircle2 className="h-3 w-3" />
                  Synced
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2 text-[11px]">
                <div className="rounded-lg border border-white/10 bg-white/[0.03] px-2.5 py-2">
                  <div className="flex items-center gap-1 text-slate-400">
                    <Cloud className="h-3 w-3 text-sky-400" />
                    <span>Cloud History</span>
                  </div>
                  <div className="mt-0.5 font-semibold text-slate-100">
                    {syncingCloud ? 'Syncing...' : 'Enabled'}
                  </div>
                </div>
                <div className="rounded-lg border border-white/10 bg-white/[0.03] px-2.5 py-2">
                  <div className="flex items-center gap-1 text-slate-400">
                    <Crown className="h-3 w-3 text-amber-300" />
                    <span>Account Plan</span>
                  </div>
                  <div className="mt-0.5 flex items-center justify-between gap-2">
                    <span className="font-semibold uppercase text-slate-100">
                      {isPremium ? activePlanLabel || 'PRO' : 'FREE'}
                    </span>
                    {onOpenSubscription && (
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onOpenSubscription();
                        }}
                        className="font-semibold text-amber-300 hover:text-amber-200"
                      >
                        {isPremium ? 'Manage' : 'Upgrade'}
                      </button>
                    )}
                  </div>
                </div>
              </div>

              <button
                type="button"
                disabled={busyAction !== null}
                onClick={() => {
                  setErrorMsg(null);
                  setStatusMsg(null);
                  setBusyAction('signout');
                  void onSignOut()
                    .then(() => {
                      setStatusMsg('Signed out cleanly. Local chats remain available.');
                    })
                    .catch((err) => {
                      setErrorMsg(formatAuthError(err));
                    })
                    .finally(() => {
                      setBusyAction(null);
                    });
                }}
                data-testid="signout-button"
                className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3 py-2 font-semibold text-slate-200 hover:bg-white/10 disabled:opacity-60"
              >
                <LogOut className="h-3.5 w-3.5" />
                <span>{busyAction === 'signout' ? 'Signing Out...' : 'Sign Out'}</span>
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="rounded-xl border border-white/10 bg-[#0b1120] p-3.5">
                <p className="mb-3 leading-relaxed text-slate-300">
                  Sign in with Google or your mobile number to back up chats across devices and keep
                  your COSMIC AI profile synced.
                </p>

                <button
                  type="button"
                  disabled={authLoading || busyAction !== null}
                  onClick={() => void handleGoogleClick()}
                  data-testid="google-signin-button"
                  className="flex w-full items-center justify-center gap-2.5 rounded-xl bg-white px-4 py-2.5 text-xs font-bold text-slate-900 shadow hover:bg-slate-100 disabled:opacity-60"
                >
                  {busyAction === 'google' ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <svg viewBox="0 0 24 24" className="h-4 w-4 shrink-0" aria-hidden="true">
                      <path
                        fill="#4285F4"
                        d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
                      />
                      <path
                        fill="#34A853"
                        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
                      />
                      <path
                        fill="#FBBC05"
                        d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
                      />
                      <path
                        fill="#EA4335"
                        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
                      />
                    </svg>
                  )}
                  <span>Continue with Google</span>
                </button>
              </div>

              <div className="rounded-xl border border-white/10 bg-[#0b1120] p-3.5">
                <div className="mb-2 flex items-center gap-1.5 font-semibold text-slate-200">
                  <Phone className="h-3.5 w-3.5 text-sky-400" />
                  <span>Phone Number Login</span>
                </div>

                {!pendingConfirmation ? (
                  <form onSubmit={(e) => void handleSendOtp(e)} className="flex gap-2">
                    <input
                      type="tel"
                      value={phoneInput}
                      onChange={(e) => setPhoneInput(e.target.value)}
                      placeholder="+919876543210"
                      aria-label="Phone number with country code"
                      className="min-w-0 flex-1 rounded-xl border border-white/15 bg-black/40 px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:border-sky-400/60 focus:outline-none"
                    />
                    <button
                      type="submit"
                      disabled={busyAction !== null}
                      className="shrink-0 rounded-xl border border-sky-400/50 bg-sky-500/20 px-3.5 py-2 font-semibold text-sky-100 hover:bg-sky-500/30 disabled:opacity-60"
                    >
                      {busyAction === 'send_otp' ? 'Sending...' : 'Send OTP'}
                    </button>
                  </form>
                ) : (
                  <form onSubmit={(e) => void handleVerifyOtp(e)} className="space-y-2">
                    <div className="flex gap-2">
                      <input
                        type="text"
                        inputMode="numeric"
                        value={otpInput}
                        onChange={(e) => setOtpInput(e.target.value)}
                        placeholder="Enter 6-digit OTP"
                        aria-label="SMS verification code"
                        className="min-w-0 flex-1 rounded-xl border border-white/15 bg-black/40 px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:border-sky-400/60 focus:outline-none"
                      />
                      <button
                        type="submit"
                        disabled={busyAction !== null}
                        className="shrink-0 rounded-xl bg-sky-500 px-3.5 py-2 font-bold text-slate-950 hover:bg-sky-400 disabled:opacity-60"
                      >
                        {busyAction === 'verify_otp' ? 'Verifying...' : 'Verify'}
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setPendingConfirmation(null);
                        setOtpInput('');
                      }}
                      className="text-[11px] text-slate-400 hover:text-white"
                    >
                      Change phone number
                    </button>
                  </form>
                )}
                <div id="cosmic-phone-recaptcha" />
              </div>
            </div>
          )}

          {/* Delete Account / Clear All Data Section (Google Play Policy Mandatory) */}
          <div className="rounded-xl border border-red-500/30 bg-[#1a0b12]/70 p-3.5">
            <h3 className="font-semibold text-red-200">Delete Account &amp; Clear All Data</h3>
            <p className="mt-1 text-[11px] leading-relaxed text-slate-300">
              Permanently erase all local chat history, preferences, cloud conversations, and your
              signed-in COSMIC AI profile.
            </p>

            {!confirmDeleteOpen ? (
              <button
                type="button"
                onClick={() => setConfirmDeleteOpen(true)}
                data-testid="delete-account-open-confirm"
                className="mt-3 flex items-center gap-1.5 rounded-xl border border-red-500/50 bg-red-500/15 px-3 py-2 text-xs font-semibold text-red-200 hover:bg-red-500/25"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Delete Account / Clear All Data</span>
              </button>
            ) : (
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={busyAction === 'delete'}
                  onClick={() => void handleDeleteAll()}
                  data-testid="delete-account-confirm-button"
                  className="rounded-xl bg-red-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-red-500 disabled:opacity-60"
                >
                  {busyAction === 'delete' ? 'Deleting...' : 'Yes, Delete Everything'}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDeleteOpen(false)}
                  className="rounded-xl border border-white/15 px-3 py-2 text-xs text-slate-300 hover:bg-white/10"
                >
                  Cancel
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
