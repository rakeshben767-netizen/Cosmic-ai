import { useState } from 'react';
import type { ConfirmationResult } from 'firebase/auth';
import {
  CheckCircle2,
  Flame,
  Loader2,
  Phone,
  ShieldCheck,
  Sparkles,
  Trash2,
} from 'lucide-react';

interface AuthGateScreenProps {
  authLoading: boolean;
  onGoogleSignIn: () => Promise<void>;
  onStartPhoneOtp: (phoneNumber: string, recaptchaContainerId: string) => Promise<ConfirmationResult>;
  onConfirmPhoneOtp: (confirmation: ConfirmationResult, otpCode: string) => Promise<void>;
  onOpenPrivacyPolicy: () => void;
  onClearAllData: () => Promise<{ ok: boolean; message: string }>;
}

function formatGateAuthError(err: unknown): string {
  const code = (err as { code?: string })?.code || '';
  const currentHost =
    typeof window !== 'undefined' && window.location?.hostname
      ? window.location.hostname
      : 'this domain';
  if (code === 'auth/operation-not-allowed') {
    return 'Phone Sign-In is disabled in Firebase Console -> Authentication -> Sign-in method (or requires Blaze SMS plan). You can sign in directly using Continue with Google above.';
  }
  if (code === 'auth/billing-not-enabled') {
    return 'Phone SMS OTP requires upgrading Firebase project to Blaze plan in Firebase Console. Use Continue with Google above for instant free sign-in.';
  }
  if (code === 'auth/unauthorized-domain') {
    return `Domain "${currentHost}" is not yet authorized in Firebase Console -> Authentication -> Settings -> Authorized domains.`;
  }
  if (code === 'auth/invalid-phone-number' || code === 'auth/missing-phone-number') {
    return 'Enter a valid phone number with country code, e.g. +919876543210.';
  }
  if (code === 'auth/captcha-check-failed') {
    return 'reCAPTCHA verification could not complete here. Please try Continue with Google or open in Chrome.';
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
    return 'Network error while connecting to sign-in. Check your internet and try again.';
  }
  if (code === 'auth/invalid-verification-code') {
    return 'Invalid OTP code. Please check the SMS code and try again.';
  }
  if (code === 'auth/too-many-requests') {
    return 'Too many attempts right now. Wait a few moments and try again.';
  }
  const rawMsg = err instanceof Error ? err.message : String(err ?? '');
  if (rawMsg.includes('INTERNAL ASSERTION FAILED')) {
    return 'Sign-in window was interrupted. Please tap Continue with Google again.';
  }
  return rawMsg || 'Authentication failed. Please try again.';
}

export function AuthGateScreen({
  authLoading,
  onGoogleSignIn,
  onStartPhoneOtp,
  onConfirmPhoneOtp,
  onOpenPrivacyPolicy,
  onClearAllData,
}: AuthGateScreenProps) {
  const [phoneInput, setPhoneInput] = useState('+91');
  const [otpInput, setOtpInput] = useState('');
  const [pendingConfirmation, setPendingConfirmation] = useState<ConfirmationResult | null>(null);
  const [busyAction, setBusyAction] = useState<'google' | 'send_otp' | 'verify_otp' | 'clear' | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  if (authLoading) {
    return (
      <div
        data-testid="auth-gate-loading"
        className="flex h-[100dvh] w-screen flex-col items-center justify-center bg-[#060913] px-4 text-slate-100"
      >
        <img
          src="/assets/aistudio/IMG_20261129_155457_c3c357ce.png"
          alt="Cosmic AI"
          className="mb-4 h-20 w-20 rounded-full object-cover shadow-[0_0_32px_rgba(56,189,248,0.35)]"
        />
        <Loader2 className="mb-2 h-6 w-6 animate-spin text-sky-400" />
        <p className="font-mono text-xs tracking-wider text-slate-300 uppercase">
          Initializing COSMIC AI...
        </p>
      </div>
    );
  }

  const handleGoogle = async () => {
    setErrorMsg(null);
    setStatusMsg(null);
    setBusyAction('google');
    try {
      await onGoogleSignIn();
    } catch (err) {
      setErrorMsg(formatGateAuthError(err));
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
      const confirmation = await onStartPhoneOtp(phoneInput, 'cosmic-auth-gate-recaptcha');
      setPendingConfirmation(confirmation);
      setStatusMsg('OTP sent via SMS. Enter the 6-digit code below.');
    } catch (err) {
      setErrorMsg(formatGateAuthError(err));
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
    } catch (err) {
      setErrorMsg(formatGateAuthError(err));
    } finally {
      setBusyAction(null);
    }
  };

  const handleClearLocal = async () => {
    setErrorMsg(null);
    setBusyAction('clear');
    try {
      const res = await onClearAllData();
      setStatusMsg(res.message);
    } catch (err) {
      setErrorMsg(formatGateAuthError(err));
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <div
      data-testid="auth-gate-screen"
      className="relative flex min-h-[100dvh] w-screen items-center justify-center overflow-y-auto bg-[#060913] px-4 py-8 text-slate-100"
    >
      {/* Subtle Cosmic Horizon Glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 bg-[radial-gradient(circle_at_50%_18%,rgba(56,189,248,0.16),transparent_55%),radial-gradient(circle_at_80%_82%,rgba(168,85,247,0.14),transparent_50%)]"
      />

      <div className="relative z-10 grid w-full max-w-4xl grid-cols-1 gap-6 lg:grid-cols-12 lg:items-center">
        {/* Left Identity Column */}
        <section className="flex flex-col items-center text-center lg:col-span-6 lg:items-start lg:text-left">
          <div className="mb-4 flex items-center gap-3.5">
            <img
              src="/assets/aistudio/IMG_20261129_155457_c3c357ce.png"
              alt="Cosmic AI Neural Brain"
              className="h-16 w-16 rounded-full border border-sky-400/40 object-cover shadow-[0_0_28px_rgba(56,189,248,0.3)] sm:h-20 sm:w-20"
            />
            <div className="text-left">
              <h1 className="font-display text-2xl font-bold tracking-[0.14em] text-white uppercase sm:text-3xl">
                COSMIC AI
              </h1>
              <p className="font-mono text-xs text-sky-300">
                Hinglish Voice &amp; Live Intelligence
              </p>
            </div>
          </div>

          <p className="max-w-md text-sm leading-relaxed text-slate-300">
            Sign in or create your account to unlock Normal Mode, Badmash Mode (15+), 3D Cosmic Ball
            live voice, and synced text &amp; voice history across devices.
          </p>

          <div className="mt-5 grid w-full max-w-md grid-cols-1 gap-2.5 text-left text-xs">
            <div className="flex items-start gap-2.5 rounded-xl border border-white/10 bg-[#0b1120]/85 px-3.5 py-2.5">
              <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-sky-400" />
              <div>
                <div className="font-semibold text-white">Separate Normal &amp; Badmash Histories</div>
                <div className="text-slate-400">
                  Your text chats and live voice sessions stay neatly separated by mode.
                </div>
              </div>
            </div>

            <div className="flex items-start gap-2.5 rounded-xl border border-white/10 bg-[#0b1120]/85 px-3.5 py-2.5">
              <Flame className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
              <div>
                <div className="font-semibold text-white">Account-Linked Limits &amp; Cosmic Pro</div>
                <div className="text-slate-400">
                  Free daily access included; upgrade anytime via Google Play Billing.
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Right Sign-In & Sign-Up Card */}
        <section className="rounded-2xl border border-white/14 bg-[#0d1323]/95 p-5 shadow-2xl backdrop-blur-xl sm:p-6 lg:col-span-6">
          <div className="mb-4 border-b border-white/10 pb-3">
            <h2 className="font-display text-base font-bold text-white">
              Sign In or Create Account
            </h2>
            <p className="mt-0.5 text-xs text-slate-400">
              Account sign-in is required before opening COSMIC AI.
            </p>
          </div>

          {statusMsg && (
            <div className="mb-3 flex items-start gap-2 rounded-xl border border-emerald-400/40 bg-emerald-500/15 px-3 py-2 text-xs text-emerald-100">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-300" />
              <span>{statusMsg}</span>
            </div>
          )}

          {errorMsg && (
            <div
              role="alert"
              className="mb-3 rounded-xl border border-red-500/45 bg-red-500/15 px-3 py-2 text-xs text-red-200"
            >
              {errorMsg}
            </div>
          )}

          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() => void handleGoogle()}
            data-testid="auth-gate-google-button"
            className="flex min-h-[46px] w-full items-center justify-center gap-2.5 rounded-xl bg-white px-4 py-2.5 text-sm font-bold text-slate-950 shadow-lg transition-colors hover:bg-slate-100 disabled:opacity-60"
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

          <div className="my-4 flex items-center gap-3 text-[11px] font-mono text-slate-500 uppercase">
            <span className="h-px flex-1 bg-white/10" />
            <span>OR</span>
            <span className="h-px flex-1 bg-white/10" />
          </div>

          {/* Phone Number Sign-In / Sign-Up */}
          <div className="rounded-xl border border-white/10 bg-[#090e1a] p-3.5">
            <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-slate-200">
              <Phone className="h-3.5 w-3.5 text-sky-400" />
              <span>Mobile Number Sign Up / Login</span>
            </div>

            {!pendingConfirmation ? (
              <form onSubmit={(e) => void handleSendOtp(e)} className="flex flex-col gap-2 sm:flex-row">
                <input
                  type="tel"
                  value={phoneInput}
                  onChange={(e) => setPhoneInput(e.target.value)}
                  placeholder="+919876543210"
                  aria-label="Phone number with country code"
                  className="min-h-[44px] min-w-0 flex-1 rounded-xl border border-white/15 bg-black/45 px-3 text-sm text-white placeholder:text-slate-500 focus:border-sky-400/60 focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={busyAction !== null}
                  className="min-h-[44px] shrink-0 rounded-xl border border-sky-400/50 bg-sky-500/20 px-4 text-xs font-bold text-sky-100 transition-colors hover:bg-sky-500/30 disabled:opacity-60"
                >
                  {busyAction === 'send_otp' ? 'Sending...' : 'Send OTP'}
                </button>
              </form>
            ) : (
              <form onSubmit={(e) => void handleVerifyOtp(e)} className="space-y-2">
                <div className="flex flex-col gap-2 sm:flex-row">
                  <input
                    type="text"
                    inputMode="numeric"
                    value={otpInput}
                    onChange={(e) => setOtpInput(e.target.value)}
                    placeholder="Enter 6-digit OTP"
                    aria-label="SMS verification code"
                    className="min-h-[44px] min-w-0 flex-1 rounded-xl border border-white/15 bg-black/45 px-3 text-sm text-white placeholder:text-slate-500 focus:border-sky-400/60 focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={busyAction !== null}
                    className="min-h-[44px] shrink-0 rounded-xl bg-sky-500 px-4 text-xs font-bold text-slate-950 hover:bg-sky-400 disabled:opacity-60"
                  >
                    {busyAction === 'verify_otp' ? 'Verifying...' : 'Verify OTP'}
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setPendingConfirmation(null);
                    setOtpInput('');
                  }}
                  className="text-xs text-slate-400 hover:text-white"
                >
                  Use another phone number
                </button>
              </form>
            )}
            <div id="cosmic-auth-gate-recaptcha" />
            <p className="mt-2 text-[10px] leading-relaxed text-slate-500">
              Google Sign-In works immediately on Firebase free plan. Phone SMS OTP requires enabling Phone provider (Blaze plan) in Firebase Console.
            </p>
          </div>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-white/10 pt-3 text-[11px] text-slate-400">
            <button
              type="button"
              onClick={onOpenPrivacyPolicy}
              className="inline-flex min-h-[36px] items-center gap-1.5 text-sky-300 hover:text-sky-200"
            >
              <ShieldCheck className="h-3.5 w-3.5" />
              <span>Privacy Policy &amp; 15+ Safety</span>
            </button>

            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => void handleClearLocal()}
              className="inline-flex min-h-[36px] items-center gap-1 text-red-300 hover:text-red-200 disabled:opacity-60"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>Clear Local Data</span>
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}
