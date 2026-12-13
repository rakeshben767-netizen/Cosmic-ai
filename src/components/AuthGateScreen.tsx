import { useState } from 'react';
import {
  CheckCircle2,
  Download,
  Eye,
  EyeOff,
  Flame,
  Loader2,
  Mail,
  ShieldCheck,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { CosmicEmblemImage } from './CosmicEmblemImage.tsx';

interface AuthGateScreenProps {
  authLoading: boolean;
  onEmailSignUp: (displayName: string, email: string, password: string) => Promise<void>;
  onEmailSignIn: (email: string, password: string) => Promise<void>;
  onResetPassword: (email: string) => Promise<void>;
  onOpenPrivacyPolicy: () => void;
  onOpenApkDownload?: () => void;
  onClearAllData: () => Promise<{ ok: boolean; message: string }>;
}

function formatGateAuthError(err: unknown): string {
  const code = (err as { code?: string })?.code || '';
  const currentHost =
    typeof window !== 'undefined' && window.location?.hostname
      ? window.location.hostname
      : 'this domain';
  if (code === 'auth/operation-not-allowed') {
    return 'Email/Password sign-up is not enabled yet in Firebase Console -> Authentication -> Sign-in method -> Email/Password.';
  }
  if (code === 'auth/email-already-in-use') {
    return 'An account already exists with this email. Switch to Sign In below or use Continue with Google.';
  }
  if (code === 'auth/invalid-email') {
    return 'Please enter a valid email address.';
  }
  if (code === 'auth/weak-password') {
    return 'Password is too weak. Use at least 6 characters.';
  }
  if (
    code === 'auth/user-not-found' ||
    code === 'auth/wrong-password' ||
    code === 'auth/invalid-credential'
  ) {
    return 'Incorrect email or password. Double-check your details or switch to Create Account.';
  }
  if (code === 'auth/unauthorized-domain') {
    return `Domain "${currentHost}" is not yet authorized in Firebase Console -> Authentication -> Settings -> Authorized domains.`;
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
  onEmailSignUp,
  onEmailSignIn,
  onResetPassword,
  onOpenPrivacyPolicy,
  onOpenApkDownload,
  onClearAllData,
}: AuthGateScreenProps) {
  const [authTab, setAuthTab] = useState<'signup' | 'signin'>('signup');
  const [nameInput, setNameInput] = useState('');
  const [emailInput, setEmailInput] = useState('');
  const [passwordInput, setPasswordInput] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busyAction, setBusyAction] = useState<'email' | 'reset' | 'clear' | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  if (authLoading) {
    return (
      <div
        data-testid="auth-gate-loading"
        className="flex h-[100dvh] w-screen flex-col items-center justify-center bg-[#060913] px-4 text-slate-100"
      >
        <CosmicEmblemImage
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

  const handleEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setStatusMsg(null);
    setBusyAction('email');
    try {
      if (authTab === 'signup') {
        await onEmailSignUp(nameInput, emailInput, passwordInput);
      } else {
        await onEmailSignIn(emailInput, passwordInput);
      }
    } catch (err) {
      setErrorMsg(formatGateAuthError(err));
    } finally {
      setBusyAction(null);
    }
  };

  const handleReset = async () => {
    setErrorMsg(null);
    setStatusMsg(null);
    setBusyAction('reset');
    try {
      await onResetPassword(emailInput);
      setStatusMsg('Password reset link sent to your email.');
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
      className="relative flex h-[100dvh] w-full items-start justify-center overflow-x-hidden overflow-y-auto bg-[#060913] px-4 py-4 text-slate-100 sm:items-center sm:py-8"
    >
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 bg-[radial-gradient(circle_at_50%_18%,rgba(56,189,248,0.16),transparent_55%),radial-gradient(circle_at_80%_82%,rgba(168,85,247,0.14),transparent_50%)]"
      />

      <div className="relative z-10 my-auto grid w-full max-w-4xl grid-cols-1 gap-3.5 sm:gap-6 lg:grid-cols-12 lg:items-center">
        {/* Left Identity Column */}
        <section className="flex flex-col items-center text-center lg:col-span-6 lg:items-start lg:text-left">
          <div className="mb-2 flex items-center gap-3 sm:mb-4 sm:gap-3.5">
            <CosmicEmblemImage
              alt="Cosmic AI Neural Brain"
              className="h-12 w-12 rounded-full border border-sky-400/40 object-cover shadow-[0_0_28px_rgba(56,189,248,0.3)] sm:h-20 sm:w-20"
            />
            <div className="text-left">
              <h1 className="font-display text-xl font-bold tracking-[0.14em] text-white uppercase sm:text-3xl">
                COSMIC AI
              </h1>
              <p className="font-mono text-[11px] text-sky-300 sm:text-xs">
                Hinglish Voice &amp; Live Intelligence
              </p>
            </div>
          </div>

          <p className="max-w-md text-xs leading-relaxed text-slate-300 sm:text-sm">
            Create your account or sign in to unlock Normal Mode, Badmash Mode (15+), 3D Cosmic Ball
            live voice, and synced chat history.
          </p>

          <div className="mt-2.5 flex flex-wrap items-center justify-center gap-2 text-[11px] text-slate-300 lg:hidden">
            <span className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-[#0b1120]/85 px-2.5 py-1">
              <Sparkles className="h-3.5 w-3.5 text-sky-400" />
              Separate Mode History
            </span>
            <span className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-[#0b1120]/85 px-2.5 py-1">
              <Flame className="h-3.5 w-3.5 text-rose-400" />
              Play Billing &amp; Sync
            </span>
          </div>

          <div className="mt-5 hidden w-full max-w-md grid-cols-1 gap-2.5 text-left text-xs lg:grid">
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

          {onOpenApkDownload && (
            <button
              type="button"
              onClick={onOpenApkDownload}
              data-testid="auth-gate-apk-download-button"
              className="mt-3 inline-flex min-h-[40px] items-center justify-center gap-2 rounded-xl border border-sky-400/45 bg-sky-500/15 px-4 text-xs font-bold text-sky-100 transition hover:bg-sky-500/25 lg:mt-4"
            >
              <Download className="h-4 w-4 text-sky-300" />
              <span>Download Android APK (GitHub)</span>
            </button>
          )}
        </section>

        {/* Right Create Account & Sign In Card */}
        <section className="rounded-2xl border border-white/14 bg-[#0d1323]/95 p-4 shadow-2xl backdrop-blur-xl sm:p-6 lg:col-span-6">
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

          {/* Email Sign-Up / Sign-In Panel */}
          <div className="rounded-xl border border-white/10 bg-[#090e1a] p-3.5">
            <div className="mb-3 grid grid-cols-2 gap-1 rounded-lg border border-white/10 bg-black/40 p-1 text-xs">
              <button
                type="button"
                onClick={() => {
                  setAuthTab('signup');
                  setErrorMsg(null);
                  setStatusMsg(null);
                }}
                data-testid="auth-tab-signup"
                className={`min-h-[36px] rounded-md font-semibold transition-colors ${
                  authTab === 'signup'
                    ? 'bg-sky-500/25 text-sky-100'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                Create Account
              </button>
              <button
                type="button"
                onClick={() => {
                  setAuthTab('signin');
                  setErrorMsg(null);
                  setStatusMsg(null);
                }}
                data-testid="auth-tab-signin"
                className={`min-h-[36px] rounded-md font-semibold transition-colors ${
                  authTab === 'signin'
                    ? 'bg-sky-500/25 text-sky-100'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                Sign In
              </button>
            </div>

            <form onSubmit={(e) => void handleEmailSubmit(e)} className="space-y-2.5">
              {authTab === 'signup' && (
                <input
                  type="text"
                  value={nameInput}
                  onChange={(e) => setNameInput(e.target.value)}
                  placeholder="Your Name (e.g. Ramesh)"
                  aria-label="Full Name"
                  autoComplete="name"
                  className="min-h-[44px] w-full rounded-xl border border-white/15 bg-black/45 px-3 text-sm text-white placeholder:text-slate-500 focus:border-sky-400/60 focus:outline-none"
                />
              )}

              <input
                type="email"
                value={emailInput}
                onChange={(e) => setEmailInput(e.target.value)}
                placeholder="Email address (you@gmail.com)"
                aria-label="Email address"
                autoComplete="email"
                className="min-h-[44px] w-full rounded-xl border border-white/15 bg-black/45 px-3 text-sm text-white placeholder:text-slate-500 focus:border-sky-400/60 focus:outline-none"
              />

              <div className="relative">
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={passwordInput}
                  onChange={(e) => setPasswordInput(e.target.value)}
                  placeholder={authTab === 'signup' ? 'Create password (6+ chars)' : 'Enter password'}
                  aria-label="Password"
                  autoComplete={authTab === 'signup' ? 'new-password' : 'current-password'}
                  className="min-h-[44px] w-full rounded-xl border border-white/15 bg-black/45 pr-10 pl-3 text-sm text-white placeholder:text-slate-500 focus:border-sky-400/60 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute top-1/2 right-2.5 -translate-y-1/2 p-1 text-slate-400 hover:text-white"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>

              <button
                type="submit"
                disabled={busyAction !== null}
                data-testid="auth-email-submit"
                className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-sky-400/50 bg-sky-500/20 px-4 text-xs font-bold text-sky-100 transition-colors hover:bg-sky-500/30 disabled:opacity-60"
              >
                {busyAction === 'email' ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Mail className="h-4 w-4 text-sky-300" />
                )}
                <span>
                  {busyAction === 'email'
                    ? authTab === 'signup'
                      ? 'Creating Account...'
                      : 'Signing In...'
                    : authTab === 'signup'
                      ? 'Sign Up with Email'
                      : 'Sign In with Email'}
                </span>
              </button>

              {authTab === 'signin' && (
                <div className="flex justify-end">
                  <button
                    type="button"
                    disabled={busyAction !== null}
                    onClick={() => void handleReset()}
                    className="text-[11px] text-sky-300 hover:text-sky-200 disabled:opacity-60"
                  >
                    {busyAction === 'reset' ? 'Sending reset link...' : 'Forgot password?'}
                  </button>
                </div>
              )}
            </form>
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
