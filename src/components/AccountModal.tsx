import { useState } from 'react';
import type { ConfirmationResult } from 'firebase/auth';
import {
  CheckCircle2,
  Cloud,
  Crown,
  Loader2,
  LogOut,
  Phone,
  ShieldCheck,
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

  if (!open) return null;

  const formatAuthError = (err: unknown): string => {
    const code = (err as { code?: string })?.code || '';
    if (code === 'auth/operation-not-allowed') {
      return 'Phone Sign-In needs to be enabled in Firebase Console -> Authentication -> Sign-in method.';
    }
    if (code === 'auth/popup-closed-by-user') {
      return 'Sign-in window was closed before finishing.';
    }
    if (code === 'auth/popup-blocked') {
      return 'Sign-in popup was blocked by browser settings.';
    }
    return err instanceof Error ? err.message : 'Authentication request failed.';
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
                Account, Sync &amp; Privacy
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
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="truncate font-semibold text-white">{userProfile.displayName}</div>
                  <div className="truncate font-mono text-[11px] text-slate-400">
                    {userProfile.email || userProfile.phoneNumber || userProfile.uid}
                  </div>
                </div>
                <span className="inline-flex items-center gap-1 rounded-lg border border-emerald-400/35 bg-emerald-500/15 px-2 py-1 text-[10px] font-semibold text-emerald-300">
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
                  <div className="mt-0.5 font-semibold uppercase text-slate-100">
                    {userProfile.subscriptionTier}
                  </div>
                </div>
              </div>

              <button
                type="button"
                disabled={busyAction !== null}
                onClick={() => void onSignOut()}
                className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3 py-2 font-semibold text-slate-200 hover:bg-white/10 disabled:opacity-60"
              >
                <LogOut className="h-3.5 w-3.5" />
                <span>Sign Out</span>
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="rounded-xl border border-white/10 bg-[#0b1120] p-3.5">
                <p className="mb-3 leading-relaxed text-slate-300">
                  Sign in with Google or your mobile number to back up chats across devices and keep
                  your Cosmic AI account linked.
                </p>

                <button
                  type="button"
                  disabled={authLoading || busyAction !== null}
                  onClick={() => void handleGoogleClick()}
                  data-testid="google-signin-button"
                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-white px-4 py-2.5 text-xs font-bold text-slate-900 shadow hover:bg-slate-100 disabled:opacity-60"
                >
                  {busyAction === 'google' ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <ShieldCheck className="h-4 w-4 text-sky-600" />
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
